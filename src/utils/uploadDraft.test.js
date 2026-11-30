import test from 'node:test';
import assert from 'node:assert/strict';
import {
  draftSummary, emptyUploadDraft, hasUploadData, isReadyForCosting, restoreUploadDraft, revokeDraftPreviews,
  storedUploadDraft, uploadSource, withCurrentPhotos,
} from './uploadDraft.js';

const sheet = { name: 'people.xlsx' };
const scan = (id, extra = {}) => ({ id, file: { name: `${id}.png` }, previewUrl: `blob:${id}`, photo: null, photoPreviewUrl: null, ...extra });
const excelDraft = () => ({ ...emptyUploadDraft('u1', new Date(2026, 10, 30)), excelFile: sheet });
const documentDraft = () => ({
  ...emptyUploadDraft('u1'), docEntries: [scan('a'), scan('b')],
  assignmentGroups: [{ entryIds: ['a', 'b'], gender: 'Male', nationality: 'Indian' }],
});
const inputs = (draft, extra = {}) => ({ draft, templateLabel: 'Staff card', permission: 'private', ...extra });
const prepared = (draft, extra = {}) => ({ batchName: draft.batchName, recordCount: 2, file: draft.excelFile || undefined, ocrDraft: draft.excelFile ? undefined : { records: [] }, source: uploadSource(inputs(draft)), ...extra });

test('a new draft has the dated name and no data', () => {
  const draft = emptyUploadDraft('u1', new Date(2026, 10, 30));
  assert.equal(draft.batchName, 'Human Verification Batch 30-11-2026');
  assert.equal(hasUploadData(draft), false);
  assert.equal(hasUploadData(excelDraft()), true);
  assert.equal(hasUploadData(documentDraft()), true);
});

test('a refresh keeps the name and column choices and remembers which files to add again', () => {
  const draft = { ...excelDraft(), batchName: 'June joiners', customFields: ['employee_id'] };
  const restored = restoreUploadDraft(JSON.parse(JSON.stringify(storedUploadDraft(draft))));
  assert.equal(restored.batchName, 'June joiners');
  assert.deepEqual(restored.customFields, ['employee_id']);
  assert.equal(restored.excelFile, null);
  assert.deepEqual(restored.lostFiles, ['people.xlsx']);
  assert.deepEqual(storedUploadDraft(restored).lostFiles, ['people.xlsx']); // a second refresh
  assert.equal(restoreUploadDraft(null), null);
});

test('Costing is ready only while the Data step still holds what was prepared', () => {
  const draft = excelDraft();
  const batchData = prepared(draft);
  assert.equal(isReadyForCosting({ batchData, ...inputs(draft) }), true);
  assert.equal(isReadyForCosting({ batchData, ...inputs({ ...draft, batchName: 'Renamed' }) }), true);
  assert.equal(isReadyForCosting({ batchData, ...inputs({ ...draft, excelFile: { name: 'people.xlsx' } }) }), false);
  assert.equal(isReadyForCosting({ batchData, ...inputs(draft, { templateLabel: 'Driver card' }) }), false);
  assert.equal(isReadyForCosting({ batchData, ...inputs(draft, { permission: 'public' }) }), false);
  assert.equal(isReadyForCosting({ batchData: null, ...inputs(draft) }), false);
});

test('documents: files and assigned values matter, photos and Single or Bulk do not', () => {
  const draft = documentDraft();
  const batchData = prepared(draft);
  const ready = (next) => isReadyForCosting({ batchData, ...inputs(next) });
  assert.equal(ready({ ...draft, uploadMode: 'bulk' }), true);
  assert.equal(ready({ ...draft, docEntries: draft.docEntries.map((e) => ({ ...e, photo: { name: 'p.png' } })) }), true);
  assert.equal(ready({ ...draft, docEntries: [draft.docEntries[0]] }), false);
  assert.equal(ready({ ...draft, assignmentGroups: [...draft.assignmentGroups, { entryIds: ['a'], gender: 'Female' }] }), false);
});

test('a batch that exists on the server is always ready', () => {
  assert.equal(isReadyForCosting({ batchData: { ocrSubmission: { response: {} } }, ...inputs(emptyUploadDraft('u1')) }), true);
  assert.equal(isReadyForCosting({ batchData: { uploadResponse: {} }, draft: null }), true);
});

test('a reviewed draft takes the current photos', () => {
  const draft = documentDraft();
  const photo = { name: 'face.png' };
  draft.docEntries[0] = { ...draft.docEntries[0], photo };
  const out = withCurrentPhotos({ records: [{ localId: 'a', payload: 1 }, { localId: 'b', photo: { name: 'old' } }] }, draft);
  assert.equal(out.records[0].photo, photo);
  assert.equal(out.records[0].payload, 1);
  assert.equal(out.records[1].photo, undefined);
});

test('Resume goes to Costing when prepared, otherwise to Data', () => {
  const draft = excelDraft();
  assert.deepEqual(draftSummary({ batchData: prepared(draft), ...inputs(draft) }),
    { batchName: draft.batchName, recordCount: 2, fileName: '', partlyCreated: false, resumeTo: '/org/costing' });
  assert.deepEqual(draftSummary({ batchData: null, ...inputs(draft) }),
    { batchName: draft.batchName, recordCount: 0, fileName: 'people.xlsx', partlyCreated: false, resumeTo: '/org/data' });
  assert.equal(draftSummary({ batchData: { batchName: 'Scans', recordCount: 1, ocrSubmission: { response: {} } }, ...inputs(emptyUploadDraft('u1')) }).partlyCreated, true);
});

test('discarding releases the preview addresses', () => {
  const released = [];
  revokeDraftPreviews({ docEntries: [scan('a', { photoPreviewUrl: 'blob:photo' }), scan('b')] }, (url) => released.push(url));
  assert.deepEqual(released, ['blob:a', 'blob:photo', 'blob:b']);
});
