import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isXlsxFile, filenameFromDisposition, readDownloadInfo, normalizeReport, normalizeConfirmResult,
  readExcelError, requiredFieldsText, rowErrorText, changeLabel, serverIdsFromUpload, accessModeLabel, fileSizeLabel, downloadErrorMessage,
} from './ocrExcelReview.js';

const report = {
  batch_id: 'b1', valid: false, access_mode: 'open', required_fields: ['full_name', 'dob', 'gender', 'nationality'],
  summary: { rows: 3, valid_rows: 2, invalid_rows: 1, changed_rows: 2, photo_updates: 1 },
  rows: [
    { row: 2, user_id: 'u1', full_name: 'Sarah', status: 'valid', errors: [], warnings: ['The photo was removed'], changes: ['gender', 'photo'], photo_changed: true },
    { row: 4, user_id: 'u2', full_name: 'Asha', status: 'invalid', errors: [{ column: 'DOB (DD/MM/YYYY)', message: "Invalid date '31/02/1990'. Use DD/MM/YYYY." }, { column: null, message: 'Duplicate row' }], warnings: [], changes: ['gender'], photo_changed: false },
  ],
};

test('only .xlsx files are accepted', () => {
  assert.equal(isXlsxFile({ name: 'review.xlsx' }), true);
  assert.equal(isXlsxFile({ name: 'REVIEW.XLSX' }), true);
  assert.equal(isXlsxFile({ name: 'review.xlsm' }), false);
  assert.equal(isXlsxFile({ name: 'review.csv' }), false);
  assert.equal(isXlsxFile(null), false);
});

test('file name comes from Content-Disposition with a safe fallback', () => {
  assert.equal(filenameFromDisposition('attachment; filename="ocr_review_dc0e582d.xlsx"', 'x.xlsx'), 'ocr_review_dc0e582d.xlsx');
  assert.equal(filenameFromDisposition("attachment; filename*=UTF-8''my%20file.xlsx", 'x.xlsx'), 'my file.xlsx');
  assert.equal(filenameFromDisposition('', 'fallback.xlsx'), 'fallback.xlsx');
  assert.equal(filenameFromDisposition('attachment; filename="../evil.xlsx"', 'f.xlsx'), '.._evil.xlsx');
});

test('download headers give the row and omitted photo counts', () => {
  const info = readDownloadInfo({ headers: { 'x-ocr-review-rows': '12', 'x-ocr-review-photos-omitted': '2', 'content-disposition': 'attachment; filename="ocr_review_abc.xlsx"' } }, 'abcdef123456');
  assert.deepEqual(info, { rows: 12, photosOmitted: 2, fileName: 'ocr_review_abc.xlsx' });
  const bare = readDownloadInfo({ headers: {} }, 'abcdef123456');
  assert.deepEqual(bare, { rows: null, photosOmitted: 0, fileName: 'ocr_review_abcdef12.xlsx' });
});

test('validate report is normalised and keeps row numbers, column errors and changes', () => {
  const result = normalizeReport(report);
  assert.equal(result.valid, false);
  assert.equal(result.accessMode, 'open');
  assert.deepEqual(result.summary, { rows: 3, validRows: 2, invalidRows: 1, changedRows: 2, photoUpdates: 1 });
  assert.equal(result.rows[0].row, 2);
  assert.equal(result.rows[0].photoChanged, true);
  assert.deepEqual(result.rows[0].warnings, ['The photo was removed']);
  assert.equal(result.rows[1].status, 'invalid');
  assert.equal(rowErrorText(result.rows[1].errors[0]), "DOB (DD/MM/YYYY): Invalid date '31/02/1990'. Use DD/MM/YYYY.");
  assert.equal(rowErrorText(result.rows[1].errors[1]), 'Duplicate row');
});

test('a report is only valid when the server says so, never inferred from a missing flag with errors', () => {
  assert.equal(normalizeReport({ valid: true, rows: [{ row: 2, status: 'valid' }] }).valid, true);
  assert.equal(normalizeReport({ valid: false, rows: [{ row: 2, status: 'valid' }] }).valid, false);
  assert.equal(normalizeReport({ rows: [{ row: 2, status: 'invalid', errors: [{ message: 'x' }] }] }).valid, false);
  assert.equal(normalizeReport({}).valid, false);
});

test('labels for required fields and changed columns', () => {
  assert.equal(requiredFieldsText(['full_name', 'dob', 'phone_number']), 'Full name, Date of birth (DD/MM/YYYY), Phone number');
  assert.equal(changeLabel('nationality'), 'Nationality');
  assert.equal(changeLabel('photo'), 'photo');
  assert.equal(changeLabel('aadhar_number *'), 'aadhar number');
  assert.equal(accessModeLabel('open'), 'Open');
  assert.equal(accessModeLabel('permission'), 'Permission-based');
  assert.equal(fileSizeLabel(1536), '1.5 KB');
});

test('confirm result lists failed photos so the single photo upload can be offered', () => {
  const result = normalizeConfirmResult({
    message: '2 holder(s) confirmed.', confirmed: 2,
    rows: [
      { row: 2, user_id: 'u1', full_name: 'Sarah', changes: ['photo'], photo: 'failed', photo_error: 'Too large' },
      { row: 3, user_id: 'u2', full_name: 'Ravi', changes: [], photo: 'unchanged', photo_error: null },
    ],
  });
  assert.equal(result.confirmed, 2);
  assert.equal(result.photoFailures.length, 1);
  assert.equal(result.photoFailures[0].userId, 'u1');
  assert.equal(result.photoFailures[0].photoError, 'Too large');
});

test('422 from confirm becomes a row report; nothing is treated as saved', async () => {
  const error = { response: { status: 422, data: { detail: { ...report, message: 'Nothing was saved. Correct the rows listed and upload again.' } } } };
  const result = await readExcelError(error);
  assert.equal(result.kind, 'report');
  assert.match(result.message, /Nothing was saved/);
  assert.equal(result.report.rows.length, 2);
  assert.equal(result.report.valid, false);
});

test('400 shows the message together with every listed error', async () => {
  const result = await readExcelError({ response: { status: 400, data: { detail: { message: 'The workbook cannot be used.', errors: ['Missing column: gender', 'Unexpected column: foo'] } } } });
  assert.equal(result.kind, 'file');
  assert.equal(result.message, 'The workbook cannot be used.');
  assert.deepEqual(result.errors, ['Missing column: gender', 'Unexpected column: foo']);
});

test('error bodies that arrive as a blob (the download asks for one) are still read', async () => {
  const blob = new Blob([JSON.stringify({ detail: 'No OCR holders to review.' })], { type: 'application/json' });
  const result = await readExcelError({ response: { status: 400, data: blob } });
  assert.equal(result.kind, 'file');
  assert.equal(result.message, 'No OCR holders to review.');
});

test('network and unknown failures fall back to a readable message', async () => {
  const network = await readExcelError({ message: 'Network Error' });
  assert.match(network.message, /Could not reach the server/);
  const generic = await readExcelError({ response: { status: 500, data: {} } }, 'Could not confirm.');
  assert.equal(generic.kind, 'other');
  assert.equal(generic.message, 'Could not confirm.');
});

test('server ids come from the upload response', () => {
  assert.deepEqual(serverIdsFromUpload({ successful_users: [{ id: 'a' }, { id: 'b' }, {}] }), ['a', 'b']);
  assert.deepEqual(serverIdsFromUpload(null), []);
});

test('download failures explain 403 and 404, and keep the server reason for 400', () => {
  assert.match(downloadErrorMessage({ status: 403, message: 'Forbidden' }), /Sign in again with the organization/);
  assert.match(downloadErrorMessage({ status: 404, message: 'Not found' }), /not found for your organization/);
  assert.equal(downloadErrorMessage({ status: 400, message: 'There are no OCR holders to review in this batch.' }), 'There are no OCR holders to review in this batch.');
  assert.equal(downloadErrorMessage({}), 'Could not download the workbook.');
});
