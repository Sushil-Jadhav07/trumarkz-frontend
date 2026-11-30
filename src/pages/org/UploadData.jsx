import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { useNavigate } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { StepWizard } from '@/components/ui/StepWizard';
import { ArrowLeft, ArrowRight, Download, Eye, FileImage, Info, Pencil, Plus, RefreshCw, Upload, X, AlertTriangle, Camera, Layers, Images, FileSpreadsheet, FileText } from 'lucide-react';
import toast from 'react-hot-toast';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { TemplatePreview } from '@/components/shared/TemplatePreview';
import { CreatedBatchLock } from '@/components/shared/CreatedBatchLock';
import { useHumanTemplates } from '@/hooks/useHumanTemplates';
import { resolveTemplateChoice, templateChoiceOf } from '@/utils/humanTemplates';
import { emptyUploadDraft, hasUploadData, sameUploadSource, uploadSource, withCurrentPhotos } from '@/utils/uploadDraft';
import { HUMAN_VERIFICATION_STEPS, HUMAN_VERIFICATION_STEP_META, HUMAN_VERIFICATION_STEP_ROUTES } from '@/data/humanVerificationFlow';
import { verificationAPI, triggerBlobDownload, getApiError } from '@/services/api';
import { getVerificationApiTypes } from '@/utils/verificationFlow';
import { extractOcrDraft } from '@/utils/ocrSubmission';
import { OcrAssignmentGroups, OcrAppliedAssignments } from '@/components/shared/OcrAssignmentGroups';
import { OcrReviewGrid } from '@/components/shared/OcrReviewGrid';
import { gridColumns, fillGridKeys, gridCustomFields, validateGrid, setCell, dobError } from '@/utils/ocrReviewGrid';
import { OcrRecordReview, OcrFinalPreview } from '@/components/shared/OcrRecordReview';
import { buildOcrAssignments, applyOcrAssignmentsToPreview } from '@/utils/ocrAssignments';
import { humanEmailRequired, humanEmailError, withHumanEmailField, validateHumanExcelEmails } from '@/utils/humanEmail';
import { humanPhoneRequired, humanPhoneError, withHumanPhoneField, validateHumanExcelPhones, humanPhoneBackendMessage } from '@/utils/humanPhone';
import { missingRequiredColumns, schemaSourceColumns, visibleCustomFields } from '@/utils/schemaConfig';
import { uploadErrorText } from '@/utils/uploadErrors';

// photo is appended automatically by the API — never pass it in headers.
// required: true matches PATCH /verification/batch-users/{user_id}'s own
// mandatory set (full_name, gender, dob, nationality — confirmed 2026-10) —
// those stay locked on in the template (no toggle, can't be removed), since
// a record can't be confirmed without them anyway (see REVIEW_FIELDS /
// DOC_TYPE_FIELDS below, which enforce the same set at review time). Listed
// required-first so the Base Fields grid groups them together, ahead of the
// toggleable ones.
const BASE_FIELDS = [
  { key: 'full_name',     label: 'Full Name', required: true },
  { key: 'dob',           label: 'Date of Birth', hint: 'YYYY-MM-DD', required: true },
  { key: 'gender',        label: 'Gender', required: true },
  { key: 'nationality',   label: 'Nationality', required: true },
  { key: 'email',         label: 'Email' },
  { key: 'phone_number',  label: 'Phone Number' },
  { key: 'aadhar_number', label: 'Aadhar Number' },
  { key: 'pan_number',    label: 'PAN Number' },
  { key: 'license_no',    label: 'DL Number' },
];

// Editable fields offered in the OCR review popup — this is the exact set
// PATCH /verification/batch-users/{user_id} accepts. `required: true` marks
// the backend's own mandatory set for this endpoint (full_name, gender, dob,
// nationality — confirmed 2026-10, everything else is optional); shown with
// an asterisk and enforced before Confirm/Continue (see getMissingRequired).
const REVIEW_FIELDS = [
  { key: 'full_name',      label: 'Full Name', required: true },
  { key: 'email',          label: 'Email' },
  { key: 'phone_number',   label: 'Phone Number' },
  { key: 'dob',            label: 'Date of Birth', hint: 'YYYY-MM-DD', required: true },
  { key: 'gender',         label: 'Gender', required: true },
  { key: 'nationality',    label: 'Nationality', required: true },
  { key: 'aadhar_number',  label: 'Aadhar Number' },
  { key: 'pan_number',     label: 'PAN Number' },
  { key: 'address_line1',  label: 'Address Line 1' },
  { key: 'address_line2',  label: 'Address Line 2' },
  { key: 'pincode',        label: 'Pincode' },
  { key: 'state',          label: 'State' },
];

// OCR's `extracted` blob has no fixed schema — key names vary per document
// type/model run (e.g. "mobile" not "phone_number", "aadhaar_number" not
// "aadhar_number"). Try each known alias in order when prefilling a field.
const FIELD_ALIASES = {
  full_name:      ['full_name', 'name', 'recipient_name'],
  email:          ['email'],
  phone_number:   ['phone_number', 'mobile', 'phone', 'mobile_number'],
  dob:            ['dob', 'date_of_birth'],
  aadhar_number:  ['aadhar_number', 'aadhaar_number', 'aadhaar_no', 'aadhar_no'],
  pan_number:     ['pan_number', 'pan'],
  address_line1:  ['address_line1', 'address'],
  address_line2:  ['address_line2'],
  pincode:        ['pincode', 'pin_code'],
  state:          ['state'],
};

// Document-type-aware field sets. The backend classifies each uploaded
// document and returns `document_type` on every successful_users[] entry
// (canonical: "driving_license" | "aadhaar" | "pan"); we render ONLY that
// type's fields — the type is never inferred from OCR field names, formats,
// or filenames. `custom: true` marks a field whose value lives in
// custom_fields (both when reading it back and when PATCHing) rather than as
// a top-level batch-user column. `aliases` are the OCR `extracted`-blob key
// variants to prefill from. `required: true` marks PATCH
// /verification/batch-users/{user_id}'s own mandatory set (full_name,
// gender, dob, nationality — confirmed 2026-10); gender and nationality are
// top-level fields here (not custom), matching that contract, and are
// offered on every document type since the backend requires them regardless
// of which document produced the record.
const DOC_TYPE_FIELDS = {
  driving_license: [
    { key: 'full_name',      label: 'Full Name', required: true, aliases: ['full_name', 'name'] },
    { key: 'dob',            label: 'Date of Birth', hint: 'YYYY-MM-DD', required: true, aliases: ['dob', 'date_of_birth'] },
    { key: 'gender',         label: 'Gender', required: true, aliases: ['gender', 'sex'] },
    { key: 'nationality',    label: 'Nationality', required: true, aliases: ['nationality'] },
    { key: 'license_number', label: 'License Number', aliases: ['license_number', 'license_no', 'dl_number', 'dl_no', 'licence_number', 'dl'] },
    { key: 'issue_date',     label: 'Issue Date',     custom: true, aliases: ['issue_date', 'doi', 'date_of_issue'] },
    { key: 'valid_till',     label: 'Valid Till',     custom: true, aliases: ['valid_till', 'valid_upto', 'doe', 'date_of_expiry', 'expiry_date'] },
    { key: 'address_line1',  label: 'Address',        aliases: ['address_line1', 'address', 'full_address'] },
    { key: 'pincode',        label: 'Pincode',        aliases: ['pincode', 'pin_code', 'pin'] },
  ],
  aadhaar: [
    { key: 'full_name',     label: 'Full Name', required: true, aliases: ['full_name', 'name'] },
    { key: 'dob',           label: 'Date of Birth', hint: 'YYYY-MM-DD', required: true, aliases: ['dob', 'date_of_birth'] },
    { key: 'gender',        label: 'Gender', required: true, aliases: ['gender', 'sex'] },
    { key: 'nationality',   label: 'Nationality', required: true, aliases: ['nationality'] },
    { key: 'birth_year',    label: 'Birth Year',     custom: true, aliases: ['birth_year', 'year_of_birth', 'yob'] },
    { key: 'aadhar_number', label: 'Aadhaar Number', aliases: ['aadhar_number', 'aadhaar_number', 'aadhaar_no', 'aadhar_no', 'uid'] },
    { key: 'address_line1', label: 'Address',        aliases: ['address_line1', 'address', 'full_address'] },
    { key: 'pincode',       label: 'Pincode',        aliases: ['pincode', 'pin_code', 'pin'] },
  ],
  pan: [
    { key: 'full_name',   label: 'Full Name', required: true, aliases: ['full_name', 'name'] },
    { key: 'dob',         label: 'Date of Birth', hint: 'YYYY-MM-DD', required: true, aliases: ['dob', 'date_of_birth'] },
    { key: 'gender',      label: 'Gender', required: true, aliases: ['gender', 'sex'] },
    { key: 'nationality', label: 'Nationality', required: true, aliases: ['nationality'] },
    { key: 'father_name', label: "Father's Name", custom: true, aliases: ['father_name', 'fathers_name', 'father_s_name', 'father'] },
    { key: 'pan_number',  label: 'PAN Number',    aliases: ['pan_number', 'pan', 'pan_no'] },
  ],
};

const DOC_TYPE_LABELS = {
  driving_license: 'Driving License',
  aadhaar: 'Aadhaar',
  pan: 'PAN',
};

const normalizeDocType = (value) =>
  (typeof value === 'string' ? value.trim().toLowerCase() : '');

// Only the backend value decides. Anything that isn't one of the three
// canonical types — including "document", null, undefined, "" — falls back
// to the existing generic field list. We never guess DL/Aadhaar/PAN.
const getReviewFields = (documentType, permission) => {
  const dt = normalizeDocType(documentType);
  return withHumanPhoneField(withHumanEmailField(DOC_TYPE_FIELDS[dt] || REVIEW_FIELDS, permission), permission);
};

// OCR commonly returns DOB as DD/MM/YYYY or DD-MM-YYYY — PATCH expects
// YYYY-MM-DD (per the documented example "1998-04-12").
const normalizeDob = (value) => {
  const match = String(value || '').match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!match) return value || '';
  const [, day, month, year] = match;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
};

const sanitizeKey = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

// Builds each user's editable form. Which fields are shown is decided
// solely by the backend's `document_type` (getReviewFields). Each field is
// prefilled from the top-level user column (or custom_fields for `custom`
// fields), falling back to any alias against the raw `extracted` blob.
// Anything in `extracted` that no field consumed — plus any pre-existing
// custom_fields not surfaced as an editable field — is kept in
// `_customFields` so it's never silently lost; it goes out under PATCH's
// `custom_fields` on confirm and is shown in the "Also Extracted" row.
const buildInitialForms = (result) => {
  const users = result?.successful_users || [];
  const map = {};
  users.forEach((u) => {
    const extracted = (u.extracted && typeof u.extracted === 'object') ? u.extracted : {};
    // __schema_record__ is the backend's own nested copy — never shown, never PATCHed back.
    const existingCustom = visibleCustomFields(u.custom_fields);
    const docType = normalizeDocType(u.document_type);
    const fields = getReviewFields(docType);
    const consumedKeys = new Set();
    const values = {};
    fields.forEach((f) => {
      const aliases = f.aliases || FIELD_ALIASES[f.key] || [f.key];
      let value = f.custom ? existingCustom[f.key] : u[f.key];
      if (value === undefined || value === null || value === '') {
        const aliasKey = aliases.find((a) => extracted[a] !== undefined && extracted[a] !== null && extracted[a] !== '');
        if (aliasKey) {
          value = extracted[aliasKey];
          consumedKeys.add(aliasKey);
        }
      }
      // `dob` is always normalized DD/MM/YYYY → YYYY-MM-DD (both generic and
      // document-typed flows, PATCH expects the ISO form). Everything else,
      // including issue_date / valid_till, is shown exactly as extracted.
      values[f.key] = f.key === 'dob' ? normalizeDob(value) : (value ?? '');
    });

    const leftover = Object.fromEntries(
      Object.entries(extracted).filter(([k]) => !consumedKeys.has(k))
    );
    const surfacedCustomKeys = new Set(fields.filter((f) => f.custom).map((f) => f.key));
    Object.entries(existingCustom).forEach(([k, v]) => {
      if (!surfacedCustomKeys.has(k) && !(k in leftover)) leftover[k] = v;
    });

    values._docType = DOC_TYPE_FIELDS[docType] ? docType : '';
    values._customKeys = fields.filter((f) => f.custom).map((f) => f.key);
    values._customFields = leftover;
    map[u.id] = values;
  });
  return map;
};

// OCR draft review: extraction and confirmation do not create a batch.
const ReviewOcrModal = ({ isOpen, ocrResult, sourceEntries = {}, onClose, onDone, permission, schemaConfig, onReplacePhoto }) => {
  const [forms, setForms] = useState({});
  // Box review and spreadsheet review are two views of the same `forms` draft.
  const [view, setView] = useState('box');
  const [gridTouched, setGridTouched] = useState(false);
  const [showGridErrors, setShowGridErrors] = useState(false);
  // Record review: which record is open, and which have been tried (their empty required fields then show "Required").
  const [activeId, setActiveId] = useState(null);
  const [attemptedIds, setAttemptedIds] = useState(new Set());
  const [attemptedAll, setAttemptedAll] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);
  const [confirmedIds, setConfirmedIds] = useState(new Set());
  const [finishing, setFinishing] = useState(false);
  const [finalPreview, setFinalPreview] = useState(false);
  const [attachments, setAttachments] = useState({});
  const attachmentsRef = useRef({});

  const clearAttachments = () => {
    Object.values(attachmentsRef.current).forEach((attachment) => URL.revokeObjectURL(attachment.previewUrl));
    attachmentsRef.current = {};
  };

  useEffect(() => () => clearAttachments(), []);

  // ReviewOcrModal stays mounted the whole time (visibility is just the
  // `isOpen` prop passed to <Modal>), so a lazy useState initializer would
  // only ever run once with ocrResult still null — forms must be rebuilt
  // whenever a fresh upload result actually arrives.
  useEffect(() => {
    setForms(buildInitialForms(ocrResult));
    setView('box');
    setGridTouched(false);
    setShowGridErrors(false);
    setActiveId(null);
    setAttemptedIds(new Set());
    setAttemptedAll(false);
    setConfirmedIds(new Set());
    setFinalPreview(false);
    clearAttachments();
    const restored = Object.fromEntries((ocrResult?.successful_users || []).flatMap((user) => {
      const attachment = sourceEntries[user.id]?.reviewAttachment;
      return attachment?.file ? [[user.id, { ...attachment, previewUrl: URL.createObjectURL(attachment.file), uploaded: false }]] : [];
    }));
    attachmentsRef.current = restored;
    setAttachments(restored);
  }, [ocrResult]);

  const users = ocrResult?.successful_users || [];
  const skipped = ocrResult?.skipped_users || [];
  const errors = ocrResult?.errors || [];

  const columns = useMemo(() => gridColumns({ permission, schemaConfig }), [permission, schemaConfig]);
  const gridValidation = useMemo(() => validateGrid({
    rows: users.map((user) => ({ id: user.id, name: forms[user.id]?.full_name || user.full_name })),
    forms, columns, permission,
  }), [users, forms, columns, permission]);

  const openGrid = () => {
    if (view === 'grid') return;
    // Adds the columns this document type did not offer, from the same OCR result. Only absent keys are filled.
    setForms((previous) => fillGridKeys(previous, users, columns));
    setGridTouched(true);
    setView('grid');
  };

  const gridChange = (userId, column, value) => {
    setForms((previous) => ({ ...previous, [userId]: setCell(previous[userId], column, value) }));
    setConfirmedIds((previous) => {
      if (!previous.has(userId)) return previous;
      const next = new Set(previous);
      next.delete(userId);
      return next;
    });
  };

  const unconfirm = (userId) => setConfirmedIds((previous) => {
    if (!previous.has(userId)) return previous;
    const next = new Set(previous);
    next.delete(userId);
    return next;
  });

  // The photo is only uploaded after the batch exists, so this is a plain swap of the draft's file.
  const replacePhoto = (userId, file) => {
    if (file && !file.type.startsWith('image/')) { toast.error('Choose an image file for the photo'); return; }
    onReplacePhoto(userId, file);
    unconfirm(userId);
  };

  const updateField = (userId, key, value) => {
    setForms((prev) => ({ ...prev, [userId]: { ...prev[userId], [key]: value } }));
    unconfirm(userId);
  };

  const setAttachment = (userId, attachment) => {
    const previous = attachmentsRef.current[userId];
    if (previous && previous.previewUrl !== attachment?.previewUrl) URL.revokeObjectURL(previous.previewUrl);
    const next = { ...attachmentsRef.current };
    if (attachment) next[userId] = attachment;
    else delete next[userId];
    attachmentsRef.current = next;
    setAttachments(next);
    setConfirmedIds((prev) => {
      const nextIds = new Set(prev);
      nextIds.delete(userId);
      return nextIds;
    });
  };

  const selectAttachment = (userId, file) => {
    if (!file) return;
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
      toast.error('Choose a document image or PDF');
      return;
    }
    setAttachment(userId, { file, previewUrl: URL.createObjectURL(file), label: 'supporting_document', uploaded: false });
  };

  // Split the form back into top-level batch-user fields and custom_fields:
  // fields flagged `custom` in DOC_TYPE_FIELDS (issue_date, valid_till,
  // father_name, birth_year) are merged into custom_fields alongside the
  // untouched leftover OCR data, never sent as top-level PATCH keys.
  // `_docType` / `_customKeys` are internal-only and never sent.
  const buildPayload = (userId) => {
    const { _customFields, _customKeys, _docType, _schemaValues, ...allFields } = forms[userId] || {};
    const customKeySet = new Set(_customKeys || []);
    const topLevel = {};
    const customFromForm = {};
    Object.entries(allFields).forEach(([k, v]) => {
      if (customKeySet.has(k)) {
        // Only carry a non-empty edit into custom_fields — mirrors how
        // cleanObject already drops empty top-level fields, so an untouched
        // empty field never overwrites anything server-side.
        if (v !== undefined && v !== null && String(v).trim() !== '') customFromForm[k] = v;
      } else {
        topLevel[k] = v;
      }
    });
    if ('email' in topLevel) topLevel.email = String(topLevel.email ?? '').trim();
    // The spreadsheet's licence number and schema fields travel inside custom_fields (guide §5.3).
    const gridExtras = gridTouched ? gridCustomFields(forms[userId] || {}, columns) : {};
    if (gridTouched) delete topLevel.dl_number;
    return {
      ...topLevel,
      custom_fields: { ...visibleCustomFields(_customFields), ...customFromForm, ...gridExtras,
        ...Object.fromEntries(['gender', 'nationality'].filter((key) => String(allFields[key] ?? '').trim()).map((key) => [key, allFields[key]])) },
      mark_reviewed: true,
    };
  };

  // PATCH /verification/batch-users/{user_id}'s own mandatory set
  // (full_name, gender, dob, nationality) — checked against this record's
  // own document-type field list (not a hardcoded list) so the user always
  // sees labels that match what's actually on screen for them.
  const getMissingRequiredFields = (userId, documentType) => {
    const fields = getReviewFields(documentType, permission);
    const values = forms[userId] || {};
    const missing = fields.filter((f) => f.required && !String(values[f.key] ?? '').trim()).map((f) => f.label);
    if (String(values.dob ?? '').trim() && dobError(values.dob)) missing.push('Valid Date of Birth');
    if (String(values.email ?? '').trim() && humanEmailError(values.email, permission)) missing.push('Valid Email');
    if (String(values.phone_number ?? '').trim() && humanPhoneError(values.phone_number, permission)) missing.push('Valid Phone Number');
    return missing;
  };

  // Empty required fields only say "Required" once the record (or Confirm All) has been tried; a value that is
  // filled in but wrong is flagged straight away.
  const fieldErrors = (user) => {
    const show = attemptedAll || attemptedIds.has(user.id);
    const values = forms[user.id] || {};
    const out = {};
    getReviewFields(user.document_type, permission).forEach((field) => {
      const value = String(values[field.key] ?? '').trim();
      if (!value) { if (field.required && show) out[field.key] = 'Required'; return; }
      if (field.key === 'email' && humanEmailError(value, permission)) out.email = humanEmailError(value, permission);
      if (field.key === 'phone_number' && humanPhoneError(value, permission)) out.phone_number = humanPhoneError(value, permission);
      if (field.key === 'dob' && dobError(value)) out.dob = dobError(value);
    });
    return out;
  };

  const recordStatus = (user) => {
    if (confirmedIds.has(user.id)) return 'confirmed';
    return getMissingRequiredFields(user.id, user.document_type).length > 0 ? 'needs' : 'ready';
  };

  const confirmUser = async (userId, documentType) => {
    const missing = getMissingRequiredFields(userId, documentType);
    if (missing.length > 0) {
      setAttemptedIds((previous) => new Set(previous).add(userId));
      toast.error(`Fill in required field${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}`);
      return;
    }
    setConfirmingId(userId);
    try {
      await saveRecord(userId);
      setConfirmedIds((prev) => new Set(prev).add(userId));
    } catch (err) {
      toast.error(getApiError(err, err?.message || 'Failed to confirm this record'));
    } finally {
      setAttachments({ ...attachmentsRef.current });
      setConfirmingId(null);
    }
  };

  const saveRecord = async (userId) => {
    const attachment = attachmentsRef.current[userId];
    if (attachment && !attachment.label.trim()) throw new Error('Enter a label for the additional document');
    // Confirmation is local. No batch, photo, or attachment write happens
    // until the organization approves costing.
  };

  const handleFinish = async () => {
    const remaining = users.filter((u) => !confirmedIds.has(u.id));
    const incomplete = users.filter((u) => getMissingRequiredFields(u.id, u.document_type).length > 0);
    if (incomplete.length > 0) {
      setAttemptedAll(true);
      if (view === 'box') setActiveId(incomplete[0].id);
      toast.error(`${incomplete.length} record${incomplete.length === 1 ? '' : 's'} missing required fields: ${incomplete.map((u) => forms[u.id]?.full_name || u.full_name || 'Unnamed record').join(', ')}`);
      return;
    }
    setFinishing(true);
    const results = await Promise.allSettled(
      remaining.map((u) => saveRecord(u.id))
    );
    const failed = results.filter((r) => r.status === 'rejected').length;
    setConfirmedIds((prev) => {
      const next = new Set(prev);
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') next.add(remaining[index].id);
      });
      return next;
    });
    setFinishing(false);
    setAttachments({ ...attachmentsRef.current });
    if (failed > 0) {
      toast.error(`${failed} record${failed === 1 ? '' : 's'} could not be confirmed. Check the document labels and retry.`);
      return;
    }
    setFinalPreview(true);
  };

  const handleGridSubmit = () => {
    setShowGridErrors(true);
    if (!gridValidation.valid) {
      const rows = new Set(gridValidation.errors.map((error) => error.rowId)).size;
      toast.error(`${gridValidation.errors.length} problem${gridValidation.errors.length === 1 ? '' : 's'} in ${rows} row${rows === 1 ? '' : 's'}. Fix the highlighted cells to continue.`);
      return;
    }
    handleFinish();
  };

  const continueFromPreview = () => {
    if (users.some((user) => getMissingRequiredFields(user.id, user.document_type).length > 0)) {
      toast.error('Check the required fields, email addresses and phone numbers before continuing.');
      setFinalPreview(false);
      setConfirmedIds(new Set());
      return;
    }
    onDone({
      records: users.map((user) => ({
        localId: user.id,
        file: sourceEntries[user.id].file,
        photo: sourceEntries[user.id].photo,
        document_type: user.document_type,
        payload: buildPayload(user.id),
        attachment: attachmentsRef.current[user.id] ? {
          file: attachmentsRef.current[user.id].file,
          label: attachmentsRef.current[user.id].label.trim(),
        } : null,
      })),
    });
  };

  const busy = finishing || confirmingId !== null;
  const boxEditing = view === 'box' && !finalPreview;
  const currentId = users.some((user) => user.id === activeId) ? activeId : users[0]?.id;
  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const tabClass = (active) => `px-4 py-2 font-inter text-sm font-semibold transition-colors ${active ? 'bg-brand-blue text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`;

  const problems = (
    <>
      {skipped.length > 0 && (
        <div className="rounded-2xl border border-amber-100 bg-amber-50/60 p-3.5">
          <h4 className="flex items-center gap-2 text-xs font-semibold text-amber-700">
            <AlertTriangle size={13} /> Skipped Images ({skipped.length})
          </h4>
          <div className="mt-2 space-y-1.5">
            {skipped.map((item, index) => (
              <p key={index} className="font-inter text-xs text-amber-800">{item.file}: {item.reason}</p>
            ))}
          </div>
        </div>
      )}
      {errors.length > 0 && (
        <div className="rounded-2xl border border-red-100 bg-red-50/60 p-3.5">
          <h4 className="flex items-center gap-2 text-xs font-semibold text-red-600">
            <X size={13} /> Errors ({errors.length})
          </h4>
          <div className="mt-2 space-y-1.5">
            {errors.map((item, index) => (
              <p key={index} className="font-inter text-xs text-red-700">{uploadErrorText(item)}</p>
            ))}
          </div>
        </div>
      )}
    </>
  );

  return (
    <Modal
      isOpen={isOpen} onClose={busy ? () => {} : onClose} size="full" bodyClassName={boxEditing ? '!p-0' : ''}
      containerClassName={`w-full transition-[max-width] duration-200 ${view === 'grid' && !finalPreview ? 'max-w-[min(99vw,2200px)]' : 'max-w-[min(96vw,1400px)]'}`}
      title={(
        <span className="flex flex-wrap items-center gap-3">
          {finalPreview ? 'Final Preview' : 'Review Extracted Documents'}
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-inter text-xs font-medium text-slate-600">{plural(users.length, 'record')}</span>
        </span>
      )}
      description={finalPreview
        ? 'Check the details and attachments before costing. Your batch is created only after you approve the total cost.'
        : 'Confirming saves a local draft. Submission follows costing approval.'}
      headerActions={!finalPreview && (
        <div role="tablist" aria-label="Review style" className="inline-flex overflow-hidden rounded-lg border border-slate-300">
          <button type="button" role="tab" aria-selected={view === 'box'} disabled={busy} onClick={() => setView('box')} className={tabClass(view === 'box')}>Record review</button>
          <button type="button" role="tab" aria-selected={view === 'grid'} disabled={busy} onClick={openGrid} className={`flex items-center gap-1.5 ${tabClass(view === 'grid')}`}><FileSpreadsheet size={14} /> Spreadsheet</button>
        </div>
      )}
    >
      {boxEditing ? (
        <>
          {(skipped.length > 0 || errors.length > 0) && <div className="space-y-3 px-6 pt-4">{problems}</div>}
          <OcrRecordReview
            users={users} forms={forms} sourceEntries={sourceEntries} attachments={attachments} confirmedIds={confirmedIds}
            activeId={currentId} onSelect={setActiveId}
            fieldsFor={(user) => getReviewFields(user.document_type, permission)}
            docLabel={(user) => DOC_TYPE_LABELS[normalizeDocType(user.document_type)] || ''}
            statusFor={recordStatus} errorsFor={fieldErrors}
            extrasFor={(user) => forms[user.id]?._customFields || {}}
            batchNote={humanEmailRequired(permission) ? 'Email and phone are required for this batch.' : 'Email and phone are optional for Open Search.'}
            onField={updateField} onConfirm={(user) => confirmUser(user.id, user.document_type)} onPhoto={replacePhoto}
            onAttach={selectAttachment} onAttachmentLabel={(userId, label) => setAttachment(userId, { ...attachments[userId], label })}
            onRemoveAttachment={(userId) => setAttachment(userId, null)}
            busy={busy} confirmingId={confirmingId}
          />
        </>
      ) : (
        <div className="space-y-4">
          {view === 'grid' ? (
            <div className="space-y-3">
              <OcrReviewGrid users={users} forms={forms} columns={columns} sourceEntries={sourceEntries} attachments={attachments}
                cellErrors={showGridErrors && !finalPreview ? gridValidation.cells : {}} readOnly={finalPreview} onCellChange={gridChange}
                onReplacePhoto={replacePhoto} disabled={busy} />
              {showGridErrors && !finalPreview && gridValidation.errors.length > 0 && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3">
                  <p className="font-inter text-xs font-semibold text-red-700">{plural(gridValidation.errors.length, 'problem')} to fix before continuing</p>
                  <ul className="mt-1.5 max-h-32 list-disc space-y-0.5 overflow-y-auto pl-5 font-inter text-xs text-red-700">
                    {gridValidation.errors.map((error) => <li key={`${error.rowId}-${error.key}`}>{error.text}</li>)}
                  </ul>
                </div>
              )}
              {!finalPreview && <p className="font-inter text-[11px] text-slate-500">Fields marked * are required. Dates use DD/MM/YYYY. This is the same draft as Record review: switching views keeps every edit.</p>}
            </div>
          ) : (
            <OcrFinalPreview users={users} forms={forms} sourceEntries={sourceEntries} attachments={attachments}
              fieldsFor={(user) => getReviewFields(user.document_type, permission)}
              docLabel={(user) => DOC_TYPE_LABELS[normalizeDocType(user.document_type)] || ''} />
          )}
          {problems}
        </div>
      )}

      <Modal.Footer className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><FileText size={20} /></span>
          <div>
            <p className="font-inter text-sm font-bold text-slate-900">
              {finalPreview ? `${plural(users.length, 'confirmed record')}` : view === 'box' ? `${confirmedIds.size} / ${users.length} records confirmed` : plural(users.length, 'record')}
            </p>
            <p className="font-inter text-xs text-slate-500">
              {finalPreview ? 'Nothing is created until you approve the cost.' : view === 'box' ? 'A local draft will be saved for these records.' : 'Edits here are shared with Record review.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {finalPreview ? (
            <>
              <Button variant="outline" size="lg" onClick={() => { setFinalPreview(false); setConfirmedIds(new Set()); }}>Back to Review</Button>
              <Button variant="primary" size="lg" icon={ArrowRight} onClick={continueFromPreview}>Continue to Costing</Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="lg" disabled={busy} onClick={onClose}>Cancel</Button>
              <Button variant="primary" size="lg" loading={finishing} disabled={confirmingId !== null || users.length === 0} icon={ArrowRight} onClick={view === 'grid' ? handleGridSubmit : handleFinish}>
                Confirm All &amp; Preview
              </Button>
            </>
          )}
        </div>
      </Modal.Footer>
    </Modal>
  );
};

// ── Multi-image dropzone for the OCR document-upload path ───────────────────
// Two modes, same underlying entries array ({ id, file, previewUrl, photo,
// photoPreviewUrl }) either way — mode only changes how entries get added:
//  - 'single': the original flow — one document at a time ("+ Add User"),
//    with its own optional photo attached right there, per row.
//  - 'bulk': a true multi-select for documents (adds every picked file at
//    once, in selection order) and a second multi-select for photos, which
//    fills the entries' empty photo slots in order — the Nth photo picked
//    goes to the Nth entry that doesn't have one yet. Both still collapse to
//    the same flat `files[]` array bulk-upload/documents expects (1 image =
//    1 user) when submitted — see handleUploadDocuments for how photos are
//    then matched back to the real batch_user_ids once upload confirms
//    which documents actually succeeded.
const UserDocumentEntries = ({ mode, entries, onEntriesChange, selectedIds = [], onToggleSelect, assignmentGroups = [] }) => {
  const singleDocInputRef = useRef(null);
  const bulkDocInputRef = useRef(null);
  const bulkPhotoInputRef = useRef(null);
  const photoInputRefs = useRef({});
  const viewDocInputRef = useRef(null);
  const viewPhotoInputRef = useRef(null);
  const [viewEntryId, setViewEntryId] = useState(null);
  const viewEntry = entries.find((e) => e.id === viewEntryId) || null;
  const assignedById = useMemo(() => {
    const values = new Map();
    assignmentGroups.forEach((group) => group.entryIds.forEach((id) => {
      values.set(id, { ...values.get(id), ...(group.gender ? { gender: group.gender } : {}), ...(group.nationality ? { nationality: group.nationality } : {}) });
    }));
    return values;
  }, [assignmentGroups]);

  const makeEntry = (file) => ({
    id: `${Date.now()}-${Math.random()}`, file, previewUrl: URL.createObjectURL(file), photo: null, photoPreviewUrl: null,
  });

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) onEntriesChange((prev) => [...prev, makeEntry(file)]);
    e.target.value = '';
  };

  const handleBulkFilesChange = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) onEntriesChange((prev) => [...prev, ...files.map(makeEntry)]);
    e.target.value = '';
  };

  // Dropping works like picking: one document in Single, all of them in Bulk.
  const { getRootProps, isDragActive } = useDropzone({
    accept: { 'image/*': [] }, noClick: true, noKeyboard: true,
    onDrop: (accepted) => {
      const files = mode === 'bulk' ? accepted : accepted.slice(0, 1);
      if (files.length > 0) onEntriesChange((prev) => [...prev, ...files.map(makeEntry)]);
    },
  });

  // Fills each entry without a photo yet, in order, one selected file per slot.
  const handleBulkPhotosChange = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) { e.target.value = ''; return; }
    onEntriesChange((prev) => {
      const next = [...prev];
      let fileIdx = 0;
      for (let i = 0; i < next.length && fileIdx < files.length; i += 1) {
        if (!next[i].photo) {
          next[i] = { ...next[i], photo: files[fileIdx], photoPreviewUrl: URL.createObjectURL(files[fileIdx]) };
          fileIdx += 1;
        }
      }
      return next;
    });
    e.target.value = '';
  };

  const setEntryPhoto = (id, file) => {
    onEntriesChange((prev) => prev.map((entry) => {
      if (entry.id !== id) return entry;
      if (entry.photoPreviewUrl) URL.revokeObjectURL(entry.photoPreviewUrl);
      return { ...entry, photo: file, photoPreviewUrl: file ? URL.createObjectURL(file) : null };
    }));
  };

  // Replaces the document itself (not the photo) — used by the View Detail
  // popup's "Replace Document" control.
  const setEntryFile = (id, file) => {
    if (!file) return;
    onEntriesChange((prev) => prev.map((entry) => {
      if (entry.id !== id) return entry;
      URL.revokeObjectURL(entry.previewUrl);
      return { ...entry, file, previewUrl: URL.createObjectURL(file) };
    }));
  };

  const removeEntry = (id) => {
    onEntriesChange((prev) => {
      const target = prev.find((entry) => entry.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        if (target.photoPreviewUrl) URL.revokeObjectURL(target.photoPreviewUrl);
      }
      return prev.filter((entry) => entry.id !== id);
    });
  };

  return (
    <div>
      <input ref={singleDocInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
      <input ref={bulkDocInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleBulkFilesChange} />
      <input ref={bulkPhotoInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleBulkPhotosChange} />

      {entries.length === 0 ? (
        <div {...getRootProps({ className: dropArea(isDragActive) })}>
          <FileImage size={22} className="text-slate-500" aria-hidden="true" />
          <p className="font-inter text-sm font-medium text-brand-dark">{mode === 'bulk' ? 'Drag and drop document images' : 'Drag and drop a document image'}</p>
          <button type="button" onClick={() => (mode === 'bulk' ? bulkDocInputRef : singleDocInputRef).current?.click()} className="font-inter text-sm font-semibold text-brand-blue hover:underline">Browse files</button>
          <p className="font-inter text-xs text-slate-500">{mode === 'bulk' ? 'Select every document at once. Photos can be added afterwards.' : '1 document = 1 user. Add one person at a time.'}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {entries.map((entry, i) => (
            <div key={entry.id} className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 transition-colors ${selectedIds.includes(entry.id) ? 'border-brand-blue bg-blue-50/40' : 'border-gray-200 bg-white'}`}>
              <input
                type="checkbox"
                checked={selectedIds.includes(entry.id)}
                onChange={() => onToggleSelect?.(entry.id)}
                aria-label={`Select User ${i + 1} for bulk assignment`}
                className="h-4 w-4 shrink-0 accent-blue-600"
              />
              <img src={entry.previewUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg border border-gray-100 object-cover" />
              <div className="min-w-[6rem] flex-1">
                <p className="font-inter text-xs font-semibold text-brand-dark">User {i + 1}</p>
                <p className="truncate font-inter text-[11px] text-gray-400">{entry.file.name}</p>
                {assignedById.has(entry.id) && <p className="mt-1 break-words font-inter text-[11px] font-medium text-blue-700">{Object.values(assignedById.get(entry.id)).join(' · ')}</p>}
              </div>

              <button
                type="button"
                onClick={() => setViewEntryId(entry.id)}
                title="View document and photo"
                className="flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2 py-1.5 font-inter text-[10px] font-semibold text-gray-500 transition-colors hover:border-brand-blue hover:text-brand-blue"
              >
                <Eye size={11} /> View Detail
              </button>

              {/* Photo slot — optional, per entry. Bulk mode's "Select
                  Photos" picker auto-fills these; single mode fills them
                  one at a time right here. */}
              {entry.photo ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <img src={entry.photoPreviewUrl} alt="" className="h-8 w-8 rounded-full border border-gray-100 object-cover" title={entry.photo.name} />
                  <button type="button" onClick={() => setEntryPhoto(entry.id, null)} title="Remove photo" className="text-gray-300 transition-colors hover:text-red-500">
                    <X size={12} />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => photoInputRefs.current[entry.id]?.click()}
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-dashed border-gray-300 px-2 py-1.5 font-inter text-[10px] font-semibold text-gray-500 transition-colors hover:border-brand-blue hover:text-brand-blue"
                  >
                    <Camera size={11} /> Photo
                  </button>
                  <input
                    ref={(el) => { photoInputRefs.current[entry.id] = el; }}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setEntryPhoto(entry.id, f); }}
                  />
                </>
              )}

              <button type="button" onClick={() => removeEntry(entry.id)} title="Remove document" className="shrink-0 text-gray-300 transition-colors hover:text-red-500">
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      {entries.length === 0 ? null : mode === 'bulk' ? (
        <>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => bulkDocInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-gray-300 py-3 font-inter text-sm font-semibold text-brand-blue transition-colors hover:border-brand-blue hover:bg-blue-50/40"
            >
              <Plus size={14} /> Select Documents
            </button>
            <button
              type="button"
              disabled={entries.length === 0}
              onClick={() => bulkPhotoInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-gray-300 py-3 font-inter text-sm font-semibold text-brand-blue transition-colors hover:border-brand-blue hover:bg-blue-50/40 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Camera size={14} /> Select Photos
            </button>
          </div>
          <p className="mt-1.5 font-inter text-[11px] text-gray-400">
            Photos are matched to documents in the order each was selected — pick photos in the same order as the documents above.
          </p>
        </>
      ) : (
        <button
          type="button"
          onClick={() => singleDocInputRef.current?.click()}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-gray-300 py-3 font-inter text-sm font-semibold text-brand-blue transition-colors hover:border-brand-blue hover:bg-blue-50/40"
        >
          <Plus size={14} /> Add User
        </button>
      )}

      {/* Document + photo side by side, each with its own edit control right
          there — replace the document, or add/replace/remove the photo —
          without closing the popup and hunting for the row again. */}
      <input
        ref={viewDocInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && viewEntryId) setEntryFile(viewEntryId, f); }}
      />
      <input
        ref={viewPhotoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && viewEntryId) setEntryPhoto(viewEntryId, f); }}
      />
      <Modal isOpen={!!viewEntry} onClose={() => setViewEntryId(null)} title="Document & Photo" size="lg">
        {viewEntry && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-2 font-inter text-[11px] font-semibold uppercase tracking-wide text-gray-400">Document</p>
              <img src={viewEntry.previewUrl} alt="" className="w-full rounded-xl border border-gray-100 object-contain max-h-[50vh]" />
              <p className="mt-1.5 truncate font-inter text-xs text-gray-500">{viewEntry.file.name}</p>
              <button
                type="button"
                onClick={() => viewDocInputRef.current?.click()}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-gray-200 py-1.5 font-inter text-xs font-semibold text-gray-600 transition-colors hover:border-brand-blue hover:text-brand-blue"
              >
                <RefreshCw size={11} /> Replace Document
              </button>
            </div>
            <div>
              <p className="mb-2 font-inter text-[11px] font-semibold uppercase tracking-wide text-gray-400">Photo</p>
              {viewEntry.photo ? (
                <>
                  <img src={viewEntry.photoPreviewUrl} alt="" className="w-full rounded-xl border border-gray-100 object-contain max-h-[50vh]" />
                  <p className="mt-1.5 truncate font-inter text-xs text-gray-500">{viewEntry.photo.name}</p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => viewPhotoInputRef.current?.click()}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-gray-200 py-1.5 font-inter text-xs font-semibold text-gray-600 transition-colors hover:border-brand-blue hover:text-brand-blue"
                    >
                      <RefreshCw size={11} /> Replace
                    </button>
                    <button
                      type="button"
                      onClick={() => setEntryPhoto(viewEntry.id, null)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-red-200 py-1.5 font-inter text-xs font-semibold text-red-500 transition-colors hover:bg-red-50"
                    >
                      <X size={11} /> Remove
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-200 text-center">
                    <Camera size={20} className="text-gray-300" />
                    <p className="max-w-[180px] font-inter text-xs text-gray-400">No photo attached yet</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => viewPhotoInputRef.current?.click()}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-gray-300 py-1.5 font-inter text-xs font-semibold text-brand-blue transition-colors hover:border-brand-blue hover:bg-blue-50/40"
                  >
                    <Camera size={11} /> Add Photo
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

// One dashed drop area, shared by the spreadsheet and the documents.
const dropArea = (active) => `flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-8 text-center transition-colors ${active ? 'border-brand-blue bg-blue-50/60' : 'border-slate-300 bg-slate-50/50'}`;
const EXCEL_TYPES = { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'], 'text/csv': ['.csv'] };

const ExcelDrop = ({ file, onSelect }) => {
  const { getRootProps, getInputProps, isDragActive, open, fileRejections } = useDropzone({
    accept: EXCEL_TYPES, maxSize: 5242880, multiple: false, noClick: true,
    onDrop: (accepted) => { if (accepted.length) onSelect(accepted[0]); },
  });
  return (
    <div>
      {file ? (
        <div className="flex items-center gap-3 rounded-xl border border-brand-blue bg-blue-50/50 p-3">
          <FileSpreadsheet size={20} className="shrink-0 text-brand-blue" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-inter text-sm font-medium text-brand-dark">{file.name}</p>
            <p className="font-inter text-xs text-slate-500">{(file.size / 1024).toFixed(1)} KB</p>
          </div>
          <button type="button" onClick={() => onSelect(null)} aria-label={`Remove ${file.name}`} className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500"><X size={16} /></button>
        </div>
      ) : (
        <div {...getRootProps({ className: dropArea(isDragActive) })}>
          <input {...getInputProps()} />
          <Upload size={22} className="text-slate-500" aria-hidden="true" />
          <p className="font-inter text-sm font-medium text-brand-dark">Drag and drop your completed file</p>
          <button type="button" onClick={open} className="font-inter text-sm font-semibold text-brand-blue hover:underline">Browse files</button>
          <p className="font-inter text-xs text-slate-500">.xlsx or .csv · Maximum 5 MB</p>
        </div>
      )}
      {!file && fileRejections.length > 0 && <p role="alert" className="mt-2 font-inter text-xs text-red-600">Use one .xlsx or .csv file of up to 5 MB.</p>}
    </div>
  );
};

// Step 4: the batch name and its records, from a spreadsheet or from document images.
export const UploadData = () => {
  const navigate  = useNavigate();
  const inputRef  = useRef(null);
  const {
    selectedPermission: storedPermission, humanPermission, selectedVerifications,
    batchData, setBatchData, setSelectedHumanTemplate, templateChoice, setTemplateChoice, uploadDraft, updateUploadDraft,
  } = useApp();
  const selectedPermission = humanPermission ?? storedPermission;
  const { user } = useAuth();

  // Decided on arrival, so the page does not swap views while it is leaving.
  const [created] = useState(() => (batchData?.ocrSubmission?.response && !batchData.uploadResponse ? batchData : null));
  const [redirect] = useState(() => {
    if (created) return '';
    if (selectedVerifications.length === 0) return '/org/verifications';
    return templateChoice?.ownerId === user?.id ? '' : '/org/template';
  });
  useEffect(() => {
    if (redirect) navigate(redirect, { replace: true });
  }, [redirect, navigate]);

  // Everything typed or picked here lives in the app, so it is still here after visiting other steps.
  const stored = uploadDraft?.ownerId === user?.id ? uploadDraft : null;
  const [blank] = useState(() => emptyUploadDraft(user?.id));
  const draft = stored || blank;
  const { excelFile, batchName: batchNameValue, uploadMode, docEntries, assignmentGroups, customFields, baseToggles } = draft;
  const field = (key) => (value) => updateUploadDraft(key, value);
  const setExcelFile = field('excelFile');
  const setBatchNameValue = field('batchName');
  const setDocEntries = field('docEntries');
  const setAssignmentGroups = field('assignmentGroups');
  const setCustomFields = field('customFields');
  const setBaseToggles = field('baseToggles');

  // The template chosen on step 3.
  const templates = useHumanTemplates(user?.id);
  const choice = templateChoice?.ownerId === user?.id ? templateChoice : null;
  const resolved = templates.status === 'ok' ? resolveTemplateChoice(templates.options, choice) : null;
  const option = resolved && resolved.status !== 'missing' ? resolved.option : null;
  // With the list unavailable, only "no template name" (the organization's default) can still be used.
  const template = option || (templates.status === 'error' && choice && !choice.label ? choice : null);
  const schemaName = template?.label || '';
  const schemaConfig = option?.config || null;
  useEffect(() => {
    if (option && choice && (choice.label !== option.label || choice.id !== option.id)) setTemplateChoice(templateChoiceOf(option, user.id));
  }, [option, choice, setTemplateChoice, user?.id]);

  const baseFields = useMemo(() => withHumanPhoneField(BASE_FIELDS.map((item) => item.key === 'email'
    ? { ...item, required: humanEmailRequired(selectedPermission) }
    : item), selectedPermission), [selectedPermission]);

  const [phoneError, setPhoneError] = useState('');
  useEffect(() => { setPhoneError(''); }, [selectedPermission, excelFile, schemaName]);
  const [fieldInput,     setFieldInput]     = useState('');
  const [modalOpen,      setModalOpen]      = useState(false);
  const [downloading,    setDownloading]    = useState(false);

  // Checked straight off each entry row (UserDocumentEntries' checkboxes) —
  // this is what the Gender/Nationality bar in OcrAssignmentGroups turns
  // into a new group on Apply. Lives here, not inside OcrAssignmentGroups,
  // because the checkboxes themselves render inside UserDocumentEntries, a
  // sibling component.
  const [selectedEntryIds, setSelectedEntryIds] = useState([]);
  const [reviewAssignmentGroups, setReviewAssignmentGroups] = useState([]);
  const [uploading,  setUploading]  = useState(false);
  const [ocrResult,  setOcrResult]  = useState(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewEntries, setReviewEntries] = useState({});
  // Actions that would remove something ask first: 'mode' (switching Single/Bulk) or 'reread'.
  const [confirm, setConfirm] = useState(null);
  useEffect(() => {
    const ids = new Set(docEntries.map((entry) => entry.id));
    if (assignmentGroups.some((group) => group.entryIds.some((id) => !ids.has(id)))) {
      setAssignmentGroups((previous) => previous.flatMap((group) => {
        const entryIds = group.entryIds.filter((id) => ids.has(id));
        return group.entryIds.length && !entryIds.length ? [] : [{ ...group, entryIds }];
      }));
    }
    setSelectedEntryIds((previous) => previous.filter((id) => ids.has(id)));
    // Only a changed document list needs pruning.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docEntries]);

  // Switching tabs is a fresh start — the two modes build their entries
  // differently enough (one-at-a-time vs multi-select) that carrying partial
  // state across would be confusing, so any added documents are removed
  // (after asking). Revoke every blob URL before clearing so nothing leaks.
  const applyUploadMode = (nextMode) => {
    docEntries.forEach((entry) => {
      URL.revokeObjectURL(entry.previewUrl);
      if (entry.photoPreviewUrl) URL.revokeObjectURL(entry.photoPreviewUrl);
    });
    setDocEntries([]);
    setAssignmentGroups([]);
    setSelectedEntryIds([]);
    updateUploadDraft('uploadMode', nextMode);
  };
  const switchUploadMode = (nextMode) => {
    if (nextMode === uploadMode) return;
    if (docEntries.length) setConfirm({ type: 'mode', nextMode });
    else applyUploadMode(nextMode);
  };

  const toggleEntrySelect = (id) =>
    setSelectedEntryIds((previous) => (previous.includes(id) ? previous.filter((x) => x !== id) : [...previous, id]));
  const allEntriesSelected = docEntries.length > 0 && selectedEntryIds.length === docEntries.length;
  const toggleSelectAllEntries = () => setSelectedEntryIds(allEntriesSelected ? [] : docEntries.map((entry) => entry.id));

  // Same per-entry resolution UserDocumentEntries uses to show "Male ·
  // Indian" under a row (later groups win over earlier ones for the same
  // field) — duplicated here at the parent level because Continue/handle
  // Upload need to gate on it too, not just display it. OCR extraction can
  // guess gender/nationality from the document itself, but that guess is
  // never trusted as final — every uploaded user must be EXPLICITLY
  // assigned both fields via a group before the batch can proceed.
  const ocrAssignedById = useMemo(() => {
    const values = new Map();
    assignmentGroups.forEach((group) => group.entryIds.forEach((id) => {
      values.set(id, { ...values.get(id), ...(group.gender ? { gender: group.gender } : {}), ...(group.nationality ? { nationality: group.nationality } : {}) });
    }));
    return values;
  }, [assignmentGroups]);
  const unassignedDocCount = docEntries.filter((entry) => {
    const a = ocrAssignedById.get(entry.id);
    return !a || !a.gender || !a.nationality;
  }).length;
  const allDocEntriesAssigned = docEntries.length > 0 && unassignedDocCount === 0;

  // Required fields (full_name, dob, gender, nationality) can't be toggled
  // off — see BASE_FIELDS.
  const toggleBase = (key) => {
    const target = baseFields.find((f) => f.key === key);
    if (target?.required) return;
    setBaseToggles((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const selectedVerificationTypes = getVerificationApiTypes(selectedVerifications);
  const templateHeaders = useMemo(
    () => [
      ...baseFields.filter((f) => f.required || baseToggles[f.key]).map((f) => f.key),
      ...customFields,
    ],
    [baseFields, baseToggles, customFields]
  );

  const handleAddField = () => {
    const key = sanitizeKey(fieldInput);
    if (!key) { toast.error('Enter a valid field name'); return; }
    if (templateHeaders.includes(key)) { toast.error('Field already exists'); return; }
    setCustomFields((prev) => [...prev, key]);
    setFieldInput('');
    inputRef.current?.focus();
  };

  const handleKeyDown = (e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddField(); } };

  const handleRemoveField = (key) => setCustomFields((prev) => prev.filter((f) => f !== key));

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const { data } = await verificationAPI.generateHumanTemplate(templateHeaders, selectedVerificationTypes, schemaName);
      triggerBlobDownload(data, 'trumarkz-human-template.xlsx');
      toast.success('Template downloaded');
    } catch (err) {
      toast.error(getApiError(err, 'Failed to download template'));
    } finally {
      setDownloading(false);
    }
  };

  // What Costing is prepared from. A prepared batch that still matches is kept as it is, including the
  // reviewed document details.
  const source = uploadSource({ draft, templateLabel: schemaName, permission: selectedPermission });
  const prepared = batchData && !batchData.uploadResponse && !batchData.ocrSubmission?.response ? batchData : null;
  const unchanged = !!prepared && sameUploadSource(prepared.source, source);

  const handleExcelSubmit = async () => {
    try {
      const arrayBuffer = await excelFile.arrayBuffer();
      const workbook   = XLSX.read(arrayBuffer, { type: 'array' });
      const worksheet  = workbook.Sheets[workbook.SheetNames[0]];
      const rows       = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

      // Validate columns right here — the backend only checks this at final
      // submit, which is too late to be useful; catching it immediately on
      // upload lets the org fix the file before going any further through
      // Costing.
      // Only block on the fields PATCH /verification/batch-users/{user_id}
      // actually requires (full_name, dob, gender, nationality — see
      // baseFields). Email and Phone Number are additionally required in
      // Permission Required Human batches. Phone aliases and template mappings
      // are checked separately below. Other selected columns (
      // aadhar_number, pan_number, license_no, and any custom
      // fields the org added) are optional — their absence from the uploaded
      // file is fine and must never block Continue.
      // Some headers carry a format hint from the generated spreadsheet (e.g.
      // "DOB (YYYY-MM-DD)" sanitizes to "dob_yyyy_mm_dd") — match by prefix,
      // not exact equality, so those still count as present.
      // With a configured template, the org's own mapped/aliased column names count too (the server maps
      // them before its own required-column check). Anything still unrecognised is left to the server
      // rather than blocked here — it validates against the template with its exact message.
      const requiredHeaders = baseFields.filter((f) => f.required && f.key !== 'phone_number').map((f) => f.key);
      const missingHeaders = missingRequiredColumns(rows[0], requiredHeaders, schemaConfig, { prefixOk: true });
      if (missingHeaders.length > 0) {
        if (!schemaConfig) {
          toast.error(`Missing required columns: ${missingHeaders.join(', ')}`);
          return;
        }
        toast(`Couldn't find a column for ${missingHeaders.join(', ')} — the server will check it against the "${schemaConfig.label}" template when the batch is created.`, { icon: 'ℹ️', duration: 7000 });
      }
      validateHumanExcelEmails(rows, selectedPermission, {
        emailColumns: schemaSourceColumns(schemaConfig).email || [],
        schemaApplies: !!schemaConfig,
      });
      const phoneColumns = schemaSourceColumns(schemaConfig).phone_number || [];
      validateHumanExcelPhones(rows, selectedPermission, { phoneColumns });

      const recordCount = rows
        .slice(1)
        .filter((row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== ''))
        .length;
      if (recordCount <= 0) { toast.error('The uploaded file has no data rows'); return; }
      setBatchData({
        file: excelFile, batchName: batchNameValue, schemaName, templateName: template.name, source,
        description: '', recordCount, templateHeaders, phoneColumns,
        fileName: excelFile.name, costConfirmed: false, uploadResponse: null,
      });
      setSelectedHumanTemplate('classic-blue');
      navigate('/org/costing');
    } catch (err) {
      const phoneMessage = humanPhoneBackendMessage(err);
      setPhoneError(phoneMessage);
      toast.error(phoneMessage || getApiError(err, err?.message || 'Failed to read the uploaded file'));
    }
  };

  // Extraction reads each document independently; it creates no batch.
  const handleUploadDocuments = async () => {
    if (!docEntries.length) { toast.error('Add at least one user document'); return; }
    if (!batchNameValue.trim()) { toast.error('Enter a batch name'); return; }
    if (!allDocEntriesAssigned) {
      toast.error(`Assign Gender & Nationality for all ${docEntries.length} user${docEntries.length === 1 ? '' : 's'} before continuing`);
      return;
    }
    setUploading(true);
    try {
      const groups = assignmentGroups.map((group) => ({ ...group, entryIds: [...group.entryIds] }));
      buildOcrAssignments(groups, docEntries); // Validate before any extraction requests.
      const records = await extractOcrDraft(docEntries, verificationAPI);
      const previews = applyOcrAssignmentsToPreview(records, docEntries, groups);
      setReviewAssignmentGroups(groups);
      setReviewEntries(Object.fromEntries(docEntries.map((entry) => [entry.id, entry])));
      setOcrResult({ successful_users: previews, errors: [], skipped_users: [] });
      setReviewOpen(true);
    } catch (err) {
      toast.error(getApiError(err, err?.message || 'Failed to extract document details'));
    } finally {
      setUploading(false);
    }
  };

  // Review-time photo edits. Both the review copy and the upload list are updated, so closing the review or
  // going back to edit documents shows the same photo that will be submitted.
  const swapEntry = (id, change) => {
    const apply = (entry) => (entry.id === id ? { ...entry, ...change } : entry);
    setDocEntries((previous) => previous.map(apply));
    setReviewEntries((previous) => (previous[id] ? { ...previous, [id]: apply(previous[id]) } : previous));
  };

  const replaceReviewPhoto = (id, file) => {
    const current = reviewEntries[id];
    if (current?.photoPreviewUrl) URL.revokeObjectURL(current.photoPreviewUrl);
    swapEntry(id, { photo: file || null, photoPreviewUrl: file ? URL.createObjectURL(file) : null });
  };

  const handleReviewDone = (reviewedDraft) => {
    setReviewOpen(false);
    setBatchData({
      batchName: batchNameValue.trim(), schemaName, templateName: template.name, source, description: '', recordCount: reviewedDraft.records.length,
      costConfirmed: false, uploadResponse: null, ocrDraft: { ...reviewedDraft, assignmentGroups: reviewAssignmentGroups },
      ocrSubmission: { response: null, completedIds: [], photoSavedIds: [], savedAttachments: {} },
    });
    setSelectedHumanTemplate('classic-blue');
    navigate('/org/costing');
  };

  // Excel and Documents sit side-by-side — Continue uses whichever one the
  // org actually filled in. Excel takes priority if both happen to have data.
  const handleContinue = () => {
    if (unchanged) {
      if (prepared.ocrDraft && !batchNameValue.trim()) { toast.error('Enter a batch name'); return undefined; }
      setBatchData({
        ...prepared,
        batchName: prepared.ocrDraft ? batchNameValue.trim() : batchNameValue,
        ...(prepared.ocrDraft ? { ocrDraft: withCurrentPhotos(prepared.ocrDraft, draft) } : {}),
      });
      return navigate('/org/costing');
    }
    if (excelFile) return handleExcelSubmit();
    if (docEntries.length > 0) return handleUploadDocuments();
    toast.error('Upload an Excel file or add document images to continue');
    return undefined;
  };

  if (redirect) return <AuthLayout title="Create batch" />;

  const hasData = hasUploadData(draft);
  const needsAssignment = !excelFile && docEntries.length > 0 && !allDocEntriesAssigned;
  const blocker = !hasData ? 'Upload data to continue'
    : needsAssignment ? 'Assign Gender & Nationality to continue'
      : !template ? 'Choose a template to continue' : '';
  const tab = (active) => `flex items-center gap-1.5 border-b-2 px-3 py-2 font-inter text-[13px] font-semibold transition-colors ${active ? 'border-brand-blue text-brand-blue' : 'border-transparent text-slate-500 hover:text-brand-dark'}`;
  const link = 'inline-flex items-center gap-1.5 font-inter text-[13px] font-semibold text-brand-blue hover:underline disabled:opacity-50';
  const notice = 'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 font-inter text-[13px] text-amber-800';
  const reviewedCount = prepared?.ocrDraft?.records.length || 0;

  return (
    <AuthLayout title="Create batch">
      <div className="mx-auto w-full max-w-[1120px]">
        <StepWizard
          steps={HUMAN_VERIFICATION_STEPS}
          currentStep={HUMAN_VERIFICATION_STEP_META.data.currentStep}
          stepRoutes={HUMAN_VERIFICATION_STEP_ROUTES}
          variant="numbered"
        />
        <p className="font-inter text-xs uppercase tracking-wide text-slate-500">{HUMAN_VERIFICATION_STEP_META.data.label}</p>
        <h1 className="mt-1 font-sora text-2xl font-bold text-brand-dark">Upload verification data</h1>
        <p className="mt-1 font-inter text-sm text-slate-500">Name your batch and choose an upload method.</p>

        {created ? <CreatedBatchLock batchName={created.batchName} /> : (
          <>
            <div className="mt-4 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 md:flex-row md:items-center">
              <div className="min-w-0 flex-1">
                <label htmlFor="batch-name" className="mb-1.5 block font-inter text-sm font-semibold text-brand-dark">Batch name</label>
                <input
                  id="batch-name"
                  value={batchNameValue}
                  onChange={(e) => setBatchNameValue(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-inter text-sm text-brand-dark outline-none transition-colors placeholder:text-slate-400 focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/15"
                  placeholder="e.g. Healthcare Batch June 2026"
                />
              </div>
              <div className="flex min-w-0 items-center gap-4 border-slate-200 md:w-[45%] md:border-l md:pl-5">
                <TemplatePreview orgId={user?.id} option={option} compact className="h-20 w-28 shrink-0 bg-white" />
                <div className="min-w-0">
                  <p className="font-inter text-xs text-slate-500">Selected template</p>
                  <p className="font-sora text-base font-semibold text-brand-dark [overflow-wrap:anywhere]">
                    {template?.name || (templates.status === 'loading' ? 'Loading…' : choice?.name || 'Not available')}
                  </p>
                  <button type="button" disabled={uploading} onClick={() => navigate('/org/template')} className={`mt-1 ${link}`}><Pencil size={14} /> Change template</button>
                </div>
              </div>
            </div>

            <div className="mt-3 space-y-2">
              {resolved?.status === 'missing' && (
                <div role="alert" className={notice}>
                  <span>The template “{choice?.name || choice?.label || 'Standard template'}” is no longer available. Choose another before continuing; your data is kept.</span>
                </div>
              )}
              {templates.status === 'error' && (
                <div role="alert" className={notice}>
                  <span>Templates couldn’t be loaded{template ? '' : ', so your selected template can’t be checked'}.</span>
                  <button type="button" onClick={templates.retry} className={link}><RefreshCw size={13} /> Retry</button>
                </div>
              )}
              {!hasData && draft.lostFiles?.length > 0 && (
                <div role="status" className={notice}>
                  <span className="[overflow-wrap:anywhere]">Files can’t be kept after a page refresh. Add again: {draft.lostFiles.join(', ')}</span>
                </div>
              )}
              {unchanged && reviewedCount > 0 && !excelFile && (
                <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-green-200 bg-green-50 px-4 py-3 font-inter text-[13px] text-green-800">
                  <span>Details reviewed for {reviewedCount} document{reviewedCount === 1 ? '' : 's'}. Continue to Costing keeps them.</span>
                  <button type="button" disabled={uploading} onClick={() => setConfirm({ type: 'reread' })} className={link}>Review again</button>
                </div>
              )}
              {prepared?.ocrDraft && !unchanged && hasData && (
                <div role="status" className={notice}>
                  <span>Your documents, assignments, template or permission changed since the review, so you’ll review the details again when you continue.</span>
                </div>
              )}
              {excelFile && docEntries.length > 0 && (
                <div role="status" className={notice}><span>Both are filled in. The spreadsheet is used; remove it to use the documents instead.</span></div>
              )}
            </div>

            <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:items-start">
              {/* ── Spreadsheet ── */}
              <section aria-label="Excel or CSV" className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-green-50 text-green-600"><FileSpreadsheet size={20} /></span>
                  <div className="min-w-[180px] flex-1">
                    <h2 className="font-sora text-sm font-semibold text-brand-dark">Excel / CSV</h2>
                    <p className="font-inter text-xs text-slate-500">Upload multiple records using the spreadsheet format.</p>
                  </div>
                  <button type="button" disabled={!template} onClick={() => setModalOpen(true)} className={link}><Download size={14} /> Download Excel template</button>
                </div>
                <fieldset disabled={uploading} className="mt-4">
                  <ExcelDrop file={excelFile} onSelect={setExcelFile} />
                </fieldset>
                {humanPhoneRequired(selectedPermission) && <p className="mt-3 font-inter text-xs text-slate-600">Phone Number <span className="text-red-500">*</span>: include phone_number for every holder (phone, mobile and mobile_number also accepted).</p>}
                {phoneError && <p role="alert" className="mt-2 font-inter text-xs text-red-600">{phoneError}</p>}
                <p className="mt-3 flex items-center gap-2 font-inter text-xs text-slate-500"><Info size={15} className="shrink-0 text-brand-blue" /> Keep the required columns from the downloaded template.</p>
              </section>

              <div className="flex items-center justify-center xl:self-center" aria-hidden="true">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200/70 font-inter text-xs font-semibold text-slate-600">OR</span>
              </div>

              {/* ── Documents ── */}
              <section aria-label="Upload documents" className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-brand-blue"><FileImage size={20} /></span>
                  <div>
                    <h2 className="font-sora text-sm font-semibold text-brand-dark">Upload documents</h2>
                    <p className="font-inter text-xs text-slate-500">Extract verification data from document images.</p>
                  </div>
                </div>

                {/* Single: add one document (+ optional photo) at a time.
                    Bulk: multi-select every document at once, then multi-
                    select every photo at once — matched in selection order. */}
                <div className="mt-2 flex flex-wrap items-center gap-2 border-b border-slate-200" role="group" aria-label="OCR upload header">
                  <button type="button" onClick={() => switchUploadMode('single')} disabled={uploading} aria-pressed={uploadMode === 'single'} className={tab(uploadMode === 'single')}>
                    <Layers size={14} /> Single
                  </button>
                  <button type="button" onClick={() => switchUploadMode('bulk')} disabled={uploading} aria-pressed={uploadMode === 'bulk'} className={tab(uploadMode === 'bulk')}>
                    <Images size={14} /> Bulk
                  </button>
                  <button type="button" disabled={!template} onClick={() => setModalOpen(true)} className={`ml-auto py-2 ${link}`}><Download size={14} /> Download Template</button>
                </div>

                {docEntries.length > 0 && (
                  <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
                    <OcrAssignmentGroups
                      entries={docEntries}
                      groups={assignmentGroups}
                      onChange={setAssignmentGroups}
                      selectedIds={selectedEntryIds}
                      onClearSelection={() => setSelectedEntryIds([])}
                      disabled={uploading}
                    />
                    <label className="ml-auto flex items-center gap-1.5 font-inter text-xs font-semibold text-slate-600">
                      <input
                        type="checkbox"
                        checked={allEntriesSelected}
                        aria-label="Select all users"
                        ref={(node) => { if (node) node.indeterminate = selectedEntryIds.length > 0 && !allEntriesSelected; }}
                        onChange={toggleSelectAllEntries}
                        disabled={uploading}
                        className="h-3.5 w-3.5 accent-blue-600"
                      />
                      All users
                    </label>
                    <OcrAppliedAssignments groups={assignmentGroups} onChange={setAssignmentGroups} disabled={uploading} />
                  </div>
                )}

                <fieldset disabled={uploading} className="mt-3">
                  <UserDocumentEntries
                    mode={uploadMode}
                    entries={docEntries}
                    onEntriesChange={setDocEntries}
                    selectedIds={selectedEntryIds}
                    onToggleSelect={toggleEntrySelect}
                    assignmentGroups={assignmentGroups}
                  />
                </fieldset>

                {docEntries.length > 0 && (
                  <p className="mt-2 font-inter text-xs text-slate-500">{docEntries.length} user{docEntries.length === 1 ? '' : 's'} added</p>
                )}
                {docEntries.length > 0 && !allDocEntriesAssigned && (
                  <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-500" />
                    <p className="font-inter text-xs text-amber-700">
                      {unassignedDocCount} of {docEntries.length} user{docEntries.length === 1 ? '' : 's'} still need{unassignedDocCount === 1 ? 's' : ''} Gender &amp; Nationality assigned — select them above, choose both, and click Apply before you can continue.
                    </p>
                  </div>
                )}
              </section>
            </div>

            <p className="mt-3 flex items-center gap-2 rounded-xl bg-slate-200/60 px-4 py-2.5 font-inter text-xs text-slate-600"><Info size={15} className="shrink-0 text-brand-blue" /> Review your records before continuing.</p>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <Button variant="outline" disabled={uploading} onClick={() => navigate('/org/template')}><ArrowLeft size={16} /> Back to Template</Button>
              <div className="flex flex-wrap items-center gap-3">
                {blocker && <span className="font-inter text-[13px] text-slate-500">{blocker}</span>}
                <Button onClick={handleContinue} disabled={uploading || !!blocker}>
                  {uploading ? <><RefreshCw size={16} className="animate-spin" /> Uploading &amp; scanning…</> : <>Continue to Costing <ArrowRight size={16} /></>}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      {confirm && (
        <Modal isOpen onClose={() => setConfirm(null)} title={confirm.type === 'mode' ? 'Switch upload type?' : 'Review the documents again?'} size="md">
          <p className="font-inter text-sm leading-6 text-brand-dark">
            {confirm.type === 'mode'
              ? `Switching to ${confirm.nextMode === 'bulk' ? 'Bulk' : 'Single'} removes the ${docEntries.length} document${docEntries.length === 1 ? '' : 's'} you added, with their photos and assigned values${prepared?.ocrDraft ? ', and the details you reviewed' : ''}.`
              : 'The documents are read again, which replaces the corrections you made in the last review.'}
          </p>
          <Modal.Footer className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button onClick={() => {
              const action = confirm;
              setConfirm(null);
              if (action.type === 'mode') applyUploadMode(action.nextMode);
              else handleUploadDocuments();
            }}>{confirm.type === 'mode' ? 'Switch and remove' : 'Read again'}</Button>
          </Modal.Footer>
        </Modal>
      )}

      {/* ── Download Template Modal — action lives in the header next to
          Close now; the separate footer "Close" was redundant with the X. ── */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Setup Template"
        size="2xl"
        headerActions={
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownload}
            className="flex items-center gap-1.5 rounded-lg bg-brand-blue px-3 py-1.5 font-inter text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
          >
            {downloading ? <RefreshCw size={13} className="animate-spin" /> : <Download size={13} />}
            {downloading ? 'Downloading…' : 'Download Template'}
          </button>
        }
      >
        <div className="space-y-5">

          {/* Intro */}
          <p className="font-inter text-sm text-slate-500">
            Add any custom columns you need. Base fields are always included. Click Download when ready.
          </p>

          {/* Base fields — Required ones (full_name, dob, gender,
              nationality — PATCH's own mandatory set) stay locked on with a
              "Required" badge; everything else keeps its toggle. */}
          <div>
            <p className="font-inter text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
              Base Fields
            </p>
            <div className="grid grid-cols-2 gap-2">
              {baseFields.map((field) => (
                <div
                  key={field.key}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="font-inter text-xs font-medium text-slate-800 truncate">{field.label}{field.key === 'phone_number' && field.required && <span className="text-red-500"> *</span>}</p>
                    <p className="font-mono text-[10px] text-slate-400 truncate">
                      {field.key}{field.hint ? ` · ${field.hint}` : ''}
                    </p>
                  </div>
                  {field.required ? (
                    <span className="shrink-0 rounded-full bg-red-50 px-2.5 py-1 font-inter text-[10px] font-semibold uppercase text-red-500">
                      Required
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleBase(field.key)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        baseToggles[field.key] ? 'bg-brand-blue' : 'bg-slate-200'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                          baseToggles[field.key] ? 'translate-x-[18px]' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Add custom field input */}
          <div>
            <p className="font-inter text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
              Custom fields
            </p>
            <div className="flex gap-2">
              <input
                ref={inputRef}
                value={fieldInput}
                onChange={(e) => setFieldInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="e.g. employee_id"
                className="flex-1 rounded-xl border-2 border-slate-200 px-4 py-2.5 font-inter text-sm outline-none focus:border-brand-blue focus:ring-4 focus:ring-brand-blue/10 transition-all"
              />
              <Button variant="primary" size="sm" icon={Plus} onClick={handleAddField}>
                Add
              </Button>
            </div>
            <p className="font-inter text-[11px] text-slate-400 mt-1.5">
              Use snake_case — press Enter or click Add.
            </p>
          </div>

          {/* Added custom fields */}
          {customFields.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {customFields.map((field) => (
                <span
                  key={field}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 font-inter text-sm text-slate-700"
                >
                  {field}
                  <button
                    type="button"
                    onClick={() => handleRemoveField(field)}
                    className="text-slate-400 hover:text-red-500 transition-colors ml-0.5"
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Final columns summary */}
          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
            <p className="font-inter text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">
              Final columns ({templateHeaders.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {templateHeaders.map((col) => (
                <span
                  key={col}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 font-inter text-[11px] font-medium text-slate-600"
                >
                  {col}
                </span>
              ))}
            </div>
          </div>

        </div>
      </Modal>

      {/* ── OCR Review Modal ─────────────────────────────────────────────────── */}
      <ReviewOcrModal
        permission={selectedPermission}
        schemaConfig={schemaConfig}
        onReplacePhoto={replaceReviewPhoto}
        isOpen={reviewOpen}
        ocrResult={ocrResult}
        sourceEntries={reviewEntries}
        onClose={() => setReviewOpen(false)}
        onDone={handleReviewDone}
      />
    </AuthLayout>
  );
};

export default UploadData;
