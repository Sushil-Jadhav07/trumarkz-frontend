// The Data step's unfinished input, kept while the user moves between steps. Files live in memory only;
// the batch name, column choices and file names are also stored, so after a refresh the page can say
// what has to be added again.

export const DEFAULT_BASE_TOGGLES = {
  full_name: true, email: true, phone_number: true,
  dob: true, aadhar_number: true, pan_number: true,
  license_no: true, gender: true, nationality: true,
};

export const defaultBatchName = (date = new Date()) => (
  `Human Verification Batch ${String(date.getDate()).padStart(2, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${date.getFullYear()}`
);

export const emptyUploadDraft = (ownerId, date = new Date()) => ({
  ownerId,
  batchName: defaultBatchName(date),
  excelFile: null,
  uploadMode: 'single',
  docEntries: [],
  assignmentGroups: [],
  customFields: [],
  baseToggles: DEFAULT_BASE_TOGGLES,
  lostFiles: [],
});

export const hasUploadData = (draft) => !!draft && (!!draft.excelFile || (draft.docEntries?.length || 0) > 0);

const fileNames = (draft) => (draft.excelFile
  ? [draft.excelFile.name]
  : draft.docEntries.map((entry) => entry.file?.name).filter(Boolean));

export const storedUploadDraft = (draft) => (draft ? {
  ownerId: draft.ownerId,
  batchName: draft.batchName,
  uploadMode: draft.uploadMode,
  customFields: draft.customFields,
  baseToggles: draft.baseToggles,
  // kept across a second refresh until new files are added
  lostFiles: hasUploadData(draft) ? fileNames(draft) : draft.lostFiles,
} : null);

export const restoreUploadDraft = (stored) => (stored?.ownerId
  ? { ...emptyUploadDraft(stored.ownerId), ...stored, excelFile: null, docEntries: [], assignmentGroups: [] }
  : null);

export const revokeDraftPreviews = (draft, revoke = (url) => URL.revokeObjectURL(url)) => {
  (draft?.docEntries || []).forEach((entry) => {
    if (entry.previewUrl) revoke(entry.previewUrl);
    if (entry.photoPreviewUrl) revoke(entry.photoPreviewUrl);
  });
};

// Gender and Nationality as they apply to each document, in order (later groups win).
const assignedValues = (draft) => draft.docEntries.map((entry) => (draft.assignmentGroups || []).reduce((value, group) => (
  group.entryIds.includes(entry.id)
    ? { gender: group.gender || value.gender, nationality: group.nationality || value.nationality }
    : value
), { gender: '', nationality: '' }));

// What Costing was prepared from. Excel takes priority over documents, as on submit. Photos are not part
// of it: they are copied into a reviewed draft without reading the documents again.
export const uploadSource = ({ draft, templateLabel, permission }) => ({
  templateLabel: templateLabel || '',
  permission: permission || '',
  excelFile: draft.excelFile || null,
  documents: draft.excelFile ? [] : draft.docEntries.map((entry) => entry.file),
  assignments: draft.excelFile ? '' : JSON.stringify(assignedValues(draft)),
});

export const sameUploadSource = (a, b) => !!a && !!b
  && a.templateLabel === b.templateLabel && a.permission === b.permission && a.excelFile === b.excelFile
  && a.documents.length === b.documents.length && a.documents.every((file, index) => file === b.documents[index])
  && a.assignments === b.assignments;

// A reviewed document draft with the photos as they are now.
export const withCurrentPhotos = (ocrDraft, draft) => ({
  ...ocrDraft,
  records: ocrDraft.records.map((record) => {
    const entry = draft.docEntries.find((item) => item.id === record.localId);
    return entry ? { ...record, photo: entry.photo || undefined } : record;
  }),
});

// Whether Costing may use the prepared batch: it matches what is on the Data step now, or it already
// exists on the server.
export const isReadyForCosting = ({ batchData, draft, templateLabel, permission }) => {
  if (!batchData) return false;
  if (batchData.uploadResponse || batchData.ocrSubmission?.response) return true;
  if (!(batchData.file || batchData.ocrDraft) || !batchData.recordCount || !draft) return false;
  return sameUploadSource(batchData.source, uploadSource({ draft, templateLabel, permission }));
};

// What New Batch shows about an unsent draft, and where Resume goes.
export const draftSummary = ({ batchData, draft, templateLabel, permission }) => {
  const ready = isReadyForCosting({ batchData, draft, templateLabel, permission });
  return {
    batchName: (ready ? batchData.batchName : draft?.batchName || batchData?.batchName) || '',
    recordCount: ready ? batchData.recordCount : draft && !draft.excelFile ? draft.docEntries.length : 0,
    fileName: !ready && draft?.excelFile ? draft.excelFile.name : '',
    partlyCreated: !!batchData?.ocrSubmission?.response && !batchData?.uploadResponse,
    resumeTo: ready ? '/org/costing' : '/org/data',
  };
};
