import { matchOcrEntries, saveOcrReviewRecord } from './ocrReview.js';
import { buildOcrAssignments } from './ocrAssignments.js';
import { validateOcrDraftEmails } from './humanEmail.js';
import { validateOcrDraftPhones } from './humanPhone.js';

// holder-<row>.<ext>, keeping the original extension. A real File is copied, never mutated.
export const renameForUpload = (file, index) => {
  const original = String(file?.name || '');
  const extension = /\.([A-Za-z0-9]{1,5})$/.exec(original)?.[1]?.toLowerCase()
    || ({ 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' })[file?.type] || 'jpg';
  const name = `holder-${index}.${extension}`;
  if (typeof File !== 'undefined' && file instanceof Blob) return new File([file], name, { type: file.type, lastModified: file.lastModified });
  return { ...file, name };
};

// Which holder a failed write belongs to, so the message can name them. The original error is kept.
const tagHolder = (error, record) => {
  const target = error && typeof error === 'object' ? error : new Error(String(error));
  target.holder = String(record?.payload?.full_name || '').trim() || undefined;
  return target;
};

export const buildOcrDraftRecord = (entry, data) => {
  const extracted = data?.extracted || data?.extracted_data || data?.fields || data;
  if (!extracted || typeof extracted !== 'object' || Array.isArray(extracted)
    || !Object.keys(extracted).some((key) => !['message', 'success', 'document_type'].includes(key))) {
    throw new Error('OCR did not return extracted fields for this document');
  }
  return { id: entry.id, document_type: data.document_type || extracted.document_type, extracted };
};

export const extractOcrDraft = async (entries, api) => {
  const results = await Promise.allSettled(entries.map(async (entry) => {
    const { data } = await api.extractOcrDocument(entry.file);
    return buildOcrDraftRecord(entry, data);
  }));
  const failed = results.filter((result) => result.status === 'rejected').length;
  if (failed) throw new Error(`${failed} document(s) could not be extracted. Retry before proceeding. No batch was created.`);
  return results.map((result) => result.value);
};

// Costing owns this operation. A checkpoint survives any attachment or
// correction failure, so retrying never repeats successful writes or creates
// a second batch. Draft IDs only identify local files; server IDs come from
// the batch upload response.
export const submitOcrDraft = async ({ draft, batchName, options, api, progress, checkpoint }) => {
  validateOcrDraftEmails(draft, options);
  validateOcrDraftPhones(draft, options);
  // One predictable, unique name per row (holder-0.jpg, holder-1.png ...). The server answers with the
  // file name of each created holder, so this is what pairs holders back to rows exactly — never a name.
  const uploads = draft.records.map((record, index) => ({ id: record.localId, file: renameForUpload(record.file, index) }));
  if (!progress.response) {
    const assignments = buildOcrAssignments(draft.assignmentGroups || [], draft.records);
    // Creation must receive each reviewed email (Permission Required holders use it to
    // approve report access). Never spread one person's email across a demographic group.
    if ((options?.batchType || options?.batch_type || 'human') === 'human') {
      draft.records.forEach((record, index) => {
        const email = String(record.payload?.email ?? '').trim();
        const phone = String(record.payload?.phone_number ?? '').trim();
        if (email) assignments.push({ file_indices: [index], email });
        if (phone) assignments.push({ file_index: index, phone_number: phone });
      });
    }
    const { data } = await api.bulkUploadDocuments(uploads.map((upload) => upload.file), batchName,
      { ...options, assignments });
    progress.response = data;
    checkpoint(progress);
  }
  const users = progress.response.successful_users || [];
  if (!users.length) throw new Error('No OCR records were created. Check the skipped document details.');
  const matches = matchOcrEntries(progress.response, uploads);
  for (const user of users) {
    if (progress.completedIds.includes(user.id)) continue;
    const source = matches[user.id];
    const record = draft.records.find((item) => item.localId === source?.id);
    if (!record) throw new Error('The server could not identify a document. The existing batch was kept; no duplicate batch will be created.');
    if (record.photo && !progress.photoSavedIds.includes(user.id)) {
      let data;
      try { ({ data } = await api.uploadOcrPhoto(user.id, record.photo)); } catch (error) { throw tagHolder(error, record); }
      if (!data?.document_id) throw tagHolder(new Error('The server did not confirm the photo was saved'), record);
      progress.photoSavedIds.push(user.id);
      checkpoint(progress);
    }
    const attachment = record.attachment ? {
      ...record.attachment, uploaded: !!progress.savedAttachments[user.id],
    } : null;
    try {
      await saveOcrReviewRecord({ userId: user.id, payload: record.payload, attachment,
        uploadDocument: api.uploadHumanDocument, updateUser: api.updateBatchUser });
    } catch (error) {
      throw tagHolder(error, record);
    } finally {
      if (attachment?.uploaded) progress.savedAttachments[user.id] = attachment.savedDocument || progress.savedAttachments[user.id];
      checkpoint(progress);
    }
    progress.completedIds.push(user.id);
    checkpoint(progress);
  }
  return progress.response;
};
