// OCR review in Excel: pure helpers for the download / validate / confirm flow.
// Backend contract: "OCR review: Excel confirmation — Web changes". The server is
// the only judge of validity; nothing here re-implements its rules.

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const FIELD_LABELS = {
  full_name: 'Full name',
  dob: 'Date of birth (DD/MM/YYYY)',
  gender: 'Gender',
  nationality: 'Nationality',
  phone_number: 'Phone number',
  email: 'Email',
};

export const requiredFieldLabel = (field) => FIELD_LABELS[field] || String(field || '').replace(/_/g, ' ');

export const requiredFieldsText = (fields) => {
  const list = Array.isArray(fields) ? fields.map(requiredFieldLabel) : [];
  return list.length ? list.join(', ') : '';
};

export const isXlsxFile = (file) => !!file && /\.xlsx$/i.test(String(file.name || ''));

export const fileSizeLabel = (bytes) => {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size < 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

// Axios lower-cases response header names; tolerate plain objects too.
const readHeader = (headers, name) => {
  if (!headers) return undefined;
  if (typeof headers.get === 'function') return headers.get(name) ?? undefined;
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
};

const toCount = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
};

export const filenameFromDisposition = (disposition, fallback) => {
  const text = String(disposition || '');
  const encoded = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(text);
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(text);
  const raw = (encoded?.[1] || plain?.[1] || '').trim();
  if (!raw) return fallback;
  try { return decodeURIComponent(raw).replace(/[\\/]/g, '_') || fallback; } catch { return raw.replace(/[\\/]/g, '_') || fallback; }
};

export const defaultWorkbookName = (batchId) => `ocr_review_${String(batchId || '').slice(0, 8) || 'batch'}.xlsx`;

// Pulls what the user should be told out of the download response headers.
export const readDownloadInfo = (response, batchId) => ({
  rows: toCount(readHeader(response?.headers, 'x-ocr-review-rows')),
  photosOmitted: toCount(readHeader(response?.headers, 'x-ocr-review-photos-omitted')) || 0,
  fileName: filenameFromDisposition(readHeader(response?.headers, 'content-disposition'), defaultWorkbookName(batchId)),
});

const asText = (value) => (value === undefined || value === null ? '' : String(value));

const normalizeRowError = (error) => {
  if (typeof error === 'string') return { column: null, message: error };
  return { column: error?.column ? asText(error.column) : null, message: asText(error?.message || error?.detail || error?.error) };
};

const normalizeRow = (row) => ({
  row: row?.row ?? null,
  userId: row?.user_id ?? null,
  fullName: asText(row?.full_name),
  status: row?.status === 'invalid' || (Array.isArray(row?.errors) && row.errors.length) ? 'invalid' : 'valid',
  errors: (Array.isArray(row?.errors) ? row.errors : []).map(normalizeRowError).filter((error) => error.message),
  warnings: (Array.isArray(row?.warnings) ? row.warnings : []).map(asText).filter(Boolean),
  changes: (Array.isArray(row?.changes) ? row.changes : []).map(asText).filter(Boolean),
  photoChanged: !!row?.photo_changed,
});

// /validate 200 and the 422 body of /confirm share one report shape.
export const normalizeReport = (data) => {
  const report = data?.detail && typeof data.detail === 'object' && !Array.isArray(data.detail) && 'rows' in data.detail ? data.detail : data;
  const rows = (Array.isArray(report?.rows) ? report.rows : []).map(normalizeRow);
  const summary = report?.summary || {};
  const invalidRows = toCount(summary.invalid_rows) ?? rows.filter((row) => row.status === 'invalid').length;
  return {
    valid: report?.valid === true || (report?.valid === undefined && invalidRows === 0 && rows.length > 0),
    message: asText(report?.message),
    accessMode: asText(report?.access_mode),
    requiredFields: Array.isArray(report?.required_fields) ? report.required_fields.map(asText) : [],
    summary: {
      rows: toCount(summary.rows) ?? rows.length,
      validRows: toCount(summary.valid_rows) ?? rows.filter((row) => row.status === 'valid').length,
      invalidRows,
      changedRows: toCount(summary.changed_rows) ?? rows.filter((row) => row.changes.length).length,
      photoUpdates: toCount(summary.photo_updates) ?? rows.filter((row) => row.photoChanged).length,
    },
    rows,
  };
};

export const accessModeLabel = (mode) => {
  const value = String(mode || '').toLowerCase();
  if (value === 'open') return 'Open';
  if (value === 'permission' || value === 'permission_based' || value === 'permission-based') return 'Permission-based';
  return value ? value.replace(/[_-]/g, ' ') : '';
};

// One readable line for a row error: "DOB (DD/MM/YYYY): Invalid date …".
export const rowErrorText = (error) => (error.column ? `${error.column}: ${error.message}` : error.message);

export const changeLabel = (name) => {
  const text = String(name || '').replace(/\s*\*$/, '');
  return FIELD_LABELS[text] || text.replace(/_/g, ' ');
};

// Result of /confirm: what was saved and which photos need the single photo upload.
export const normalizeConfirmResult = (data) => {
  const rows = (Array.isArray(data?.rows) ? data.rows : []).map((row) => ({
    row: row?.row ?? null,
    userId: row?.user_id ?? null,
    fullName: asText(row?.full_name),
    changes: (Array.isArray(row?.changes) ? row.changes : []).map(asText).filter(Boolean),
    warnings: (Array.isArray(row?.warnings) ? row.warnings : []).map(asText).filter(Boolean),
    photo: ['updated', 'failed'].includes(row?.photo) ? row.photo : 'unchanged',
    photoError: row?.photo_error ? asText(row.photo_error) : '',
  }));
  const confirmed = toCount(data?.confirmed) ?? rows.length;
  return {
    message: asText(data?.message) || `${confirmed} holder${confirmed === 1 ? '' : 's'} confirmed.`,
    confirmed,
    rows,
    photoFailures: rows.filter((row) => row.photo === 'failed'),
  };
};

const readBlobText = async (blob) => {
  try { return typeof blob.text === 'function' ? await blob.text() : ''; } catch { return ''; }
};

const isBlob = (value) => typeof Blob !== 'undefined' && value instanceof Blob;

// Turns any failed call into one of:
//   { kind: 'report', report }   422: rows rejected, nothing saved
//   { kind: 'file',  message, errors }   400: the file/request itself is unusable
//   { kind: 'other', message, errors }   anything else
// The download asks for a blob, so its error bodies arrive as blobs and are parsed here.
export const readExcelError = async (error, fallback = 'Something went wrong. Please try again.') => {
  const status = error?.response?.status;
  let data = error?.response?.data;
  if (isBlob(data)) {
    const text = await readBlobText(data);
    try { data = JSON.parse(text); } catch { data = text ? { detail: text } : undefined; }
  }
  if (!error?.response) {
    return { kind: 'other', status: undefined, message: error?.message && !/^Network Error$/i.test(error.message) ? error.message : 'Could not reach the server. Check your connection and try again.', errors: [] };
  }
  const detail = data?.detail;
  if (status === 422 && detail && typeof detail === 'object' && !Array.isArray(detail) && Array.isArray(detail.rows)) {
    return { kind: 'report', status, message: asText(detail.message) || 'Nothing was saved. Correct the rows listed and upload again.', errors: [], report: normalizeReport(detail) };
  }
  let message = '';
  let errors = [];
  if (typeof detail === 'string') message = detail;
  else if (Array.isArray(detail)) message = detail.map((item) => item?.msg || item?.message || (typeof item === 'string' ? item : '')).filter(Boolean).join('. ');
  else if (detail && typeof detail === 'object') {
    message = asText(detail.message || detail.error);
    errors = (Array.isArray(detail.errors) ? detail.errors : []).map((item) => (typeof item === 'string' ? item : asText(item?.message || item?.error))).filter(Boolean);
  } else message = asText(data?.message);
  return { kind: status === 400 ? 'file' : 'other', status, message: message || fallback, errors };
};

export const serverIdsFromUpload = (response) => (response?.successful_users || []).map((user) => user?.id).filter(Boolean);

// What to tell the user when the workbook download fails. 400 carries the server's own reason
// (no OCR holders, unknown holder ids); 403/404 get a plain explanation of whose batch it is.
export const downloadErrorMessage = (read) => {
  if (read?.status === 403) return 'This account cannot download the workbook for this batch. Sign in again with the organization that owns it.';
  if (read?.status === 404) return 'This batch was not found for your organization.';
  return read?.message || 'Could not download the workbook.';
};
