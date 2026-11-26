// Spreadsheet-style view of the OCR review draft ("OCR review in an in-browser spreadsheet").
// The grid edits the SAME per-holder form map the box review edits; nothing here talks to the
// server. Rules are the backend's own (guide §2/§4); no extra rules are added.
import { humanEmailError, humanEmailRequired } from './humanEmail.js';
import { humanPhoneError, humanPhoneRequired } from './humanPhone.js';
import { OCR_GENDERS } from './ocrAssignments.js';

export const GRID_SCHEMA_PREFIX = 'schema:';

// Extracted-blob key variants per grid field, tried in order when the form has no value yet.
const GRID_ALIASES = {
  full_name: ['full_name', 'name', 'recipient_name'],
  dob: ['dob', 'date_of_birth'],
  gender: ['gender', 'sex'],
  nationality: ['nationality'],
  email: ['email', 'email_address'],
  phone_number: ['phone_number', 'mobile', 'phone', 'mobile_number'],
  aadhar_number: ['aadhar_number', 'aadhaar_number', 'aadhaar_no', 'aadhar_no', 'uid'],
  pan_number: ['pan_number', 'pan', 'pan_no'],
  dl_number: ['dl_number', 'license_number', 'license_no', 'dl_no', 'licence_number', 'dl'],
  address_line1: ['address_line1', 'address', 'full_address'],
  address_line2: ['address_line2'],
  address_line3: ['address_line3'],
  pincode: ['pincode', 'pin_code', 'pin'],
  state: ['state'],
  country: ['country'],
};

const isEmpty = (value) => value === undefined || value === null || String(value).trim() === '';
const text = (value) => (value === undefined || value === null ? '' : String(value));

// ── Dates ───────────────────────────────────────────────────────────────────
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

const realDate = (year, month, day) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

// The draft keeps dob as YYYY-MM-DD (what PATCH needs); the grid shows DD/MM/YYYY.
export const dobToDisplay = (value) => {
  const match = ISO_DATE.exec(text(value).trim());
  return match ? `${match[3]}/${match[2]}/${match[1]}` : text(value);
};

// Typed text becomes ISO only once it is a complete, real DD/MM/YYYY; anything else stays as typed.
export const dobFromInput = (input) => {
  const raw = text(input).trim();
  const match = DMY_DATE.exec(raw);
  if (match) {
    const [, day, month, year] = match;
    if (realDate(Number(year), Number(month), Number(day))) return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  return text(input);
};

export const dobError = (value, today = new Date()) => {
  const raw = text(value).trim();
  if (!raw) return '';
  const match = ISO_DATE.exec(raw);
  if (!match || !realDate(Number(match[1]), Number(match[2]), Number(match[3]))) return 'Enter a real date as DD/MM/YYYY.';
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return raw > todayIso ? 'The date cannot be in the future.' : '';
};

export const canonicalGender = (value) => {
  const raw = text(value).trim().toLowerCase();
  return OCR_GENDERS.find((gender) => gender.toLowerCase() === raw) || text(value).trim();
};

// ── Columns ─────────────────────────────────────────────────────────────────
// A schema field is a grid column when its path has no array segment and it is not already one of
// the built-in columns (those are the fields named in input_map).
export const schemaGridColumns = (schemaConfig) => {
  const fields = Array.isArray(schemaConfig?.local_fields) ? schemaConfig.local_fields : [];
  const builtIn = new Set(Object.entries(schemaConfig?.input_map || {}).flat().map(text));
  return fields
    .filter((field) => field?.name && !builtIn.has(field.name) && !(Array.isArray(field.path) && field.path.some((segment) => segment === null)))
    .map((field) => ({
      key: `${GRID_SCHEMA_PREFIX}${field.name}`,
      name: field.name,
      label: field.name,
      required: !!field.required,
      kind: 'schema',
      type: field.type || 'string',
      aliases: Array.isArray(field.aliases) ? field.aliases : [],
    }));
};

export const gridColumns = ({ permission, schemaConfig } = {}) => [
  { key: 'full_name', label: 'Full Name', required: true, kind: 'text' },
  { key: 'dob', label: 'Date of Birth', required: true, kind: 'date' },
  { key: 'gender', label: 'Gender', required: true, kind: 'gender' },
  { key: 'nationality', label: 'Nationality', required: true, kind: 'nationality' },
  { key: 'email', label: 'Email', required: humanEmailRequired(permission), kind: 'text' },
  { key: 'phone_number', label: 'Phone Number', required: humanPhoneRequired(permission), kind: 'phone' },
  { key: 'aadhar_number', label: 'Aadhar Number', required: false, kind: 'text' },
  { key: 'pan_number', label: 'PAN Number', required: false, kind: 'text' },
  { key: 'dl_number', label: 'DL Number', required: false, kind: 'text' },
  { key: 'address_line1', label: 'Address Line 1', required: false, kind: 'text' },
  { key: 'address_line2', label: 'Address Line 2', required: false, kind: 'text' },
  { key: 'address_line3', label: 'Address Line 3', required: false, kind: 'text' },
  { key: 'pincode', label: 'Pincode', required: false, kind: 'text' },
  { key: 'state', label: 'State', required: false, kind: 'text' },
  { key: 'country', label: 'Country', required: false, kind: 'text' },
  ...schemaGridColumns(schemaConfig),
];

// ── Cells ───────────────────────────────────────────────────────────────────
// A driving-licence draft already keeps its number under `license_number`; the grid column and the
// box field are the same value, so both views read and write whichever key the draft has.
const dlKey = (form) => ('license_number' in (form || {}) ? 'license_number' : 'dl_number');

export const getCell = (form, column) => {
  if (!form) return '';
  if (column.kind === 'schema') return text(form._schemaValues?.[column.name]);
  if (column.key === 'dl_number') return text(form[dlKey(form)]);
  return text(form[column.key]);
};

export const setCell = (form, column, value) => {
  const next = { ...(form || {}) };
  if (column.kind === 'schema') next._schemaValues = { ...(form?._schemaValues || {}), [column.name]: value };
  else if (column.key === 'dl_number') next[dlKey(form)] = value;
  else if (column.key === 'dob') next.dob = dobFromInput(value);
  else if (column.key === 'gender') next.gender = canonicalGender(value);
  else next[column.key] = value;
  return next;
};

// Opening the grid adds the columns the holder's document type did not offer, from the same OCR
// result the box review used. Only absent keys are filled, so nothing the user typed is replaced,
// and a cell with no OCR value stays empty (no guessing).
export const fillGridKeys = (forms, users, columns) => {
  const next = { ...forms };
  (users || []).forEach((user) => {
    const form = { ...(forms[user.id] || {}) };
    const extracted = user.extracted && typeof user.extracted === 'object' ? user.extracted : {};
    const custom = user.custom_fields && typeof user.custom_fields === 'object' ? user.custom_fields : {};
    const consumed = new Set();
    const pick = (aliases) => {
      const key = aliases.find((alias) => !isEmpty(extracted[alias]));
      if (key !== undefined) consumed.add(key);
      return key === undefined ? '' : text(extracted[key]);
    };
    columns.forEach((column) => {
      if (column.kind === 'schema') {
        const values = { ...(form._schemaValues || {}) };
        if (!(column.name in values)) {
          const own = [column.name, ...column.aliases].find((name) => !isEmpty(custom[name]) || !isEmpty(extracted[name]));
          values[column.name] = own === undefined ? '' : text(!isEmpty(custom[own]) ? custom[own] : extracted[own]);
        }
        form._schemaValues = values;
        return;
      }
      if (column.key === 'dl_number') {
        if (!('license_number' in form) && !('dl_number' in form)) form.dl_number = pick(GRID_ALIASES.dl_number);
        return;
      }
      if (column.key in form) return;
      const direct = user[column.key];
      const value = !isEmpty(direct) ? text(direct) : pick(GRID_ALIASES[column.key] || [column.key]);
      form[column.key] = column.key === 'dob' ? dobFromInput(value) : value;
    });
    if (form.gender) form.gender = canonicalGender(form.gender);
    // A value the grid now shows in its own column is no longer sent a second time as an "also extracted" leftover.
    if (consumed.size && form._customFields) form._customFields = Object.fromEntries(Object.entries(form._customFields).filter(([key]) => !consumed.has(key)));
    next[user.id] = form;
  });
  return next;
};

// What the grid adds to a holder's PATCH body: the licence number and schema fields, both inside
// custom_fields (guide §5.3). Object/array schema fields are typed as JSON text and sent parsed.
export const gridCustomFields = (form, columns) => {
  const out = {};
  const dl = text(getCell(form, { key: 'dl_number', kind: 'text' })).trim();
  if (dl) out.dl_number = dl;
  columns.filter((column) => column.kind === 'schema').forEach((column) => {
    const raw = getCell(form, column).trim();
    if (!raw) return;
    if (['object', 'array'].includes(String(column.type).toLowerCase())) {
      try { out[column.name] = JSON.parse(raw); } catch { out[column.name] = raw; }
    } else out[column.name] = raw;
  });
  return out;
};

// ── Validation ──────────────────────────────────────────────────────────────
export const validateCell = (form, column, { permission, today } = {}) => {
  const value = getCell(form, column);
  const blank = isEmpty(value);
  if (blank) return column.required ? 'Required.' : '';
  switch (column.kind) {
    case 'date': return dobError(value, today);
    case 'gender': return OCR_GENDERS.some((gender) => gender.toLowerCase() === value.trim().toLowerCase()) ? '' : 'Choose Male, Female or Other.';
    case 'text':
      return column.key === 'email' ? humanEmailError(value, permission) && 'Enter a valid email address.' : '';
    case 'phone': return humanPhoneError(value, permission) ? 'Enter 10–15 digits with an optional leading +.' : '';
    case 'schema':
      if (['object', 'array'].includes(String(column.type).toLowerCase())) {
        try { JSON.parse(value); } catch { return 'Enter valid JSON.'; }
      }
      return '';
    default: return '';
  }
};

// rows: [{ id, name }] in grid order. Returns per-cell messages (for highlighting) and a flat list
// worded "Row 3 · Asha Rao · Nationality: Required." for the error summary.
export const validateGrid = ({ rows, forms, columns, permission, today }) => {
  const cells = {};
  const errors = [];
  rows.forEach((row, index) => {
    columns.forEach((column) => {
      const message = validateCell(forms[row.id], column, { permission, today });
      if (!message) return;
      (cells[row.id] ||= {})[column.key] = message;
      errors.push({ rowId: row.id, rowNumber: index + 1, key: column.key, label: column.label, message,
        text: `Row ${index + 1} · ${row.name || 'Unnamed'} · ${column.label}: ${message}` });
    });
  });
  return { valid: errors.length === 0, cells, errors };
};
