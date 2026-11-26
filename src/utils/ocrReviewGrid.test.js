import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dobToDisplay, dobFromInput, dobError, gridColumns, schemaGridColumns, getCell, setCell, fillGridKeys,
  gridCustomFields, validateGrid, canonicalGender,
} from './ocrReviewGrid.js';

const TODAY = new Date(2026, 10, 16);
const col = (columns, key) => columns.find((column) => column.key === key);

test('dates show as DD/MM/YYYY and are stored as YYYY-MM-DD only when complete and real', () => {
  assert.equal(dobToDisplay('1990-07-02'), '02/07/1990');
  assert.equal(dobToDisplay('02/0'), '02/0'); // partial typing is left alone
  assert.equal(dobFromInput('02/07/1990'), '1990-07-02');
  assert.equal(dobFromInput('2-7-1990'), '1990-07-02');
  assert.equal(dobFromInput('31/02/1990'), '31/02/1990'); // not a real date: kept as typed, flagged by validation
  assert.equal(dobFromInput('02/07'), '02/07');
  assert.equal(dobError('1990-02-31', TODAY) !== '', true);
  assert.equal(dobError('31/02/1990', TODAY) !== '', true);
  assert.equal(dobError('2027-01-01', TODAY), 'The date cannot be in the future.');
  assert.equal(dobError('2026-11-16', TODAY), '');
  assert.equal(dobError('', TODAY), '');
});

test('email and phone are required columns only for Permission Required batches', () => {
  const open = gridColumns({ permission: 'public' });
  const permission = gridColumns({ permission: 'private' });
  assert.equal(col(open, 'email').required, false);
  assert.equal(col(open, 'phone_number').required, false);
  assert.equal(col(permission, 'email').required, true);
  assert.equal(col(permission, 'phone_number').required, true);
  ['full_name', 'dob', 'gender', 'nationality'].forEach((key) => assert.equal(col(open, key).required, true));
  assert.equal(col(open, 'photo'), undefined);
});

test('schema columns skip array paths and fields that are already built-in columns', () => {
  const schema = {
    input_map: { full_name: 'name', email: 'mail' },
    local_fields: [
      { name: 'name', type: 'string', required: true },
      { name: 'mail', type: 'string' },
      { name: 'employee_code', type: 'string', required: true, aliases: ['emp'] },
      { name: 'skills', type: 'array', path: ['skills', null] },
      { name: 'profile', type: 'object', path: ['profile'] },
    ],
  };
  const columns = schemaGridColumns(schema);
  assert.deepEqual(columns.map((column) => column.name), ['employee_code', 'profile']);
  assert.equal(columns[0].required, true);
  assert.equal(columns[0].key, 'schema:employee_code');
});

test('both views read and write the same draft values', () => {
  const columns = gridColumns({ permission: 'public' });
  let form = { full_name: 'Asha', license_number: 'MH01', _schemaValues: {} };
  form = setCell(form, col(columns, 'dl_number'), 'MH99');
  assert.equal(form.license_number, 'MH99'); // box key, not a second copy
  assert.equal('dl_number' in form, false);
  form = setCell(form, col(columns, 'dob'), '02/07/1990');
  assert.equal(form.dob, '1990-07-02');
  form = setCell(form, col(columns, 'gender'), 'female');
  assert.equal(form.gender, 'Female');
  assert.equal(getCell(form, col(columns, 'full_name')), 'Asha');
  const bare = setCell({}, col(columns, 'dl_number'), 'X1');
  assert.equal(bare.dl_number, 'X1');
});

test('opening the grid fills only missing columns from OCR and never replaces typed values', () => {
  const schema = { input_map: {}, local_fields: [{ name: 'employee_code', type: 'string', aliases: ['emp'] }] };
  const columns = gridColumns({ permission: 'public', schemaConfig: schema });
  const users = [{ id: 'u1', extracted: { name: 'OCR Name', address: 'Flat 1', pin: '400001', emp: 'E7', licence_no_x: 'not an alias' } }];
  const forms = { u1: { full_name: 'Typed Name', dob: '1990-07-02', gender: 'FEMALE', nationality: 'Indian' } };
  const next = fillGridKeys(forms, users, columns).u1;
  assert.equal(next.full_name, 'Typed Name');
  assert.equal(next.address_line1, 'Flat 1');
  assert.equal(next.pincode, '400001');
  assert.equal(next.gender, 'Female');
  assert.equal(next._schemaValues.employee_code, 'E7');
  assert.equal(next.country, ''); // OCR had nothing: stays empty
  assert.equal(next.dl_number, ''); // not guessed from a near-miss key
  const withLeftover = fillGridKeys({ u1: { _customFields: { address: 'Flat 1', pin: '400001', other: 'kept' } } }, users, columns).u1;
  assert.deepEqual(withLeftover._customFields, { other: 'kept' }); // consumed keys leave the leftovers; the rest stay
  const again = fillGridKeys({ u1: next }, users, columns).u1;
  assert.deepEqual(again, next); // idempotent
});

test('a licence number already in the draft is not duplicated into a new key', () => {
  const columns = gridColumns({ permission: 'public' });
  const next = fillGridKeys({ u1: { license_number: 'MH01' } }, [{ id: 'u1', extracted: { dl_number: 'OTHER' } }], columns).u1;
  assert.equal(next.license_number, 'MH01');
  assert.equal('dl_number' in next, false);
});

test('extra PATCH values: licence number and schema fields go in custom_fields, objects as JSON', () => {
  const schema = { input_map: {}, local_fields: [{ name: 'employee_code', type: 'string' }, { name: 'profile', type: 'object', path: ['profile'] }] };
  const columns = gridColumns({ permission: 'public', schemaConfig: schema });
  const form = { license_number: ' MH01 ', _schemaValues: { employee_code: 'EMP-7', profile: '{"a":1}' } };
  assert.deepEqual(gridCustomFields(form, columns), { dl_number: 'MH01', employee_code: 'EMP-7', profile: { a: 1 } });
  assert.deepEqual(gridCustomFields({ _schemaValues: {} }, columns), {});
});

test('validation names the row, holder and field, and blocks until every row is valid', () => {
  const columns = gridColumns({ permission: 'private', schemaConfig: { input_map: {}, local_fields: [{ name: 'employee_code', type: 'string', required: true }] } });
  const rows = [{ id: 'a', name: 'Asha Rao' }, { id: 'b', name: 'Ravi' }];
  const forms = {
    a: { full_name: 'Asha Rao', dob: '1990-07-02', gender: 'Female', nationality: 'Indian', email: 'asha@example.com', phone_number: '+91 98765-43210', _schemaValues: { employee_code: 'E1' } },
    b: { full_name: 'Ravi', dob: '31/02/1990', gender: 'Robot', nationality: '', email: 'nope', phone_number: '12', _schemaValues: {} },
  };
  const result = validateGrid({ rows, forms, columns, permission: 'private', today: TODAY });
  assert.equal(result.valid, false);
  assert.equal(result.cells.a, undefined);
  assert.deepEqual(Object.keys(result.cells.b).sort(), ['dob', 'email', 'gender', 'nationality', 'phone_number', 'schema:employee_code']);
  assert.ok(result.errors.some((error) => error.text === 'Row 2 · Ravi · Nationality: Required.'));
  forms.b = { full_name: 'Ravi', dob: '1991-01-01', gender: 'Male', nationality: 'Indian', email: 'r@example.com', phone_number: '9876543210', _schemaValues: { employee_code: 'E2' } };
  assert.equal(validateGrid({ rows, forms, columns, permission: 'private', today: TODAY }).valid, true);
});

test('Open batches do not require email or phone, but still check them when filled', () => {
  const columns = gridColumns({ permission: 'public' });
  const rows = [{ id: 'a', name: 'A' }];
  const base = { full_name: 'A', dob: '1990-01-01', gender: 'Other', nationality: 'Indian' };
  assert.equal(validateGrid({ rows, forms: { a: base }, columns, permission: 'public', today: TODAY }).valid, true);
  const bad = validateGrid({ rows, forms: { a: { ...base, email: 'x', phone_number: '12' } }, columns, permission: 'public', today: TODAY });
  assert.deepEqual(Object.keys(bad.cells.a).sort(), ['email', 'phone_number']);
});

test('gender matching ignores case but stores the backend spelling', () => {
  assert.equal(canonicalGender('MALE'), 'Male');
  assert.equal(canonicalGender('other'), 'Other');
  assert.equal(canonicalGender('M'), 'M');
});
