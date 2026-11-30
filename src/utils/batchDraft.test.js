import test from 'node:test';
import assert from 'node:assert/strict';
import { isUnsentDraft, planHumanDraft } from './batchDraft.js';
import { batchIndustryFromProfile } from './industry.js';

const IT = [{ id: 'it', name: 'IT', ownerId: 'u1' }];
const HEALTH = [{ id: 'healthcare', name: 'Healthcare', ownerId: 'u1' }];
const excel = { batchName: 'June joiners', file: { name: 'a.xlsx' }, recordCount: 3 };
const documents = { batchName: 'Scans', ocrDraft: { records: [{}] } };

test('an upload counts as unsent until the batch has been created and saved', () => {
  assert.equal(isUnsentDraft(excel), true);
  assert.equal(isUnsentDraft(documents), true);
  assert.equal(isUnsentDraft({ ...documents, ocrSubmission: { response: { batch_id: 'b' } } }), true); // partly saved
  assert.equal(isUnsentDraft({ ...excel, uploadResponse: { batch_id: 'b' } }), false);
  assert.equal(isUnsentDraft(null), false);
});

test('New Batch with the same industry offers the unsent draft back and discards nothing', () => {
  const plan = planHumanDraft({ current: IT, next: [{ ...IT[0] }], batchData: excel, newBatch: true });
  assert.deepEqual(plan, { changed: false, reset: false, offerResume: true, lost: null });
});

test('saved Technology rewritten as IT keeps the draft: the canonical batch industry is the same', () => {
  const pick = (industry_type, status) => batchIndustryFromProfile({ service_type: 'human', industry_type, industry_type_status: status, batch_industry_type: 'IT' })
    .industries.map((industry) => ({ ...industry, ownerId: 'u1' }));
  const plan = planHumanDraft({ current: pick('Technology', 'mapped'), next: pick('IT', 'supported'), batchData: excel, newBatch: true });
  assert.deepEqual(plan, { changed: false, reset: false, offerResume: true, lost: null });
});

test('New Batch without an upload keeps the selected checks and asks nothing', () => {
  const plan = planHumanDraft({ current: IT, next: IT, batchData: null, newBatch: true });
  assert.deepEqual(plan, { changed: false, reset: false, offerResume: false, lost: null });
});

test('New Batch after a sent batch starts clean', () => {
  const plan = planHumanDraft({ current: IT, next: IT, batchData: { ...excel, uploadResponse: {} }, newBatch: true });
  assert.equal(plan.reset, true);
  assert.equal(plan.offerResume, false);
});

test('a reload re-check (not a New Batch) never discards a draft that still fits', () => {
  const plan = planHumanDraft({ current: IT, next: IT, batchData: { ...excel, uploadResponse: {} } });
  assert.equal(plan.reset, false);
  assert.equal(plan.offerResume, false);
});

test('a changed industry clears the draft and says which one was lost', () => {
  const plan = planHumanDraft({ current: IT, next: HEALTH, batchData: excel, newBatch: true });
  assert.equal(plan.reset, true);
  assert.equal(plan.offerResume, false);
  assert.deepEqual(plan.lost, { upload: true, created: false, name: 'June joiners', from: 'IT', to: 'Healthcare' });
});

test('a cleared draft whose batch already exists on the server is reported as created', () => {
  const partly = { ...documents, ocrSubmission: { response: { batch_id: 'b' } } };
  assert.equal(planHumanDraft({ current: IT, next: HEALTH, batchData: partly }).lost.created, true);
});

test('a changed industry explains cleared checks even before anything was uploaded', () => {
  const plan = planHumanDraft({ current: IT, next: HEALTH, batchData: null, selectedChecks: 2, newBatch: true });
  assert.deepEqual(plan.lost, { upload: false, created: false, name: '', from: 'IT', to: 'Healthcare' });
  // nothing to lose, nothing to explain
  assert.equal(planHumanDraft({ current: IT, next: HEALTH, batchData: null, newBatch: true }).lost, null);
  assert.equal(planHumanDraft({ current: IT, next: HEALTH, batchData: { ...excel, uploadResponse: {} }, newBatch: true }).lost, null);
});

test('files on the Data step are an unsent draft before Costing was ever reached', () => {
  const upload = { batchName: 'Half done', excelFile: { name: 'a.xlsx' }, docEntries: [] };
  assert.equal(planHumanDraft({ current: IT, next: IT, batchData: null, upload, newBatch: true }).offerResume, true);
  assert.deepEqual(planHumanDraft({ current: IT, next: HEALTH, batchData: null, upload, newBatch: true }).lost,
    { upload: true, created: false, name: 'Half done', from: 'IT', to: 'Healthcare' });
  const empty = { batchName: 'Name only', excelFile: null, docEntries: [] };
  assert.equal(planHumanDraft({ current: IT, next: IT, batchData: null, upload: empty, newBatch: true }).offerResume, false);
});

test('another account clears the draft and reports nothing about it', () => {
  const plan = planHumanDraft({ current: IT, next: [{ id: 'it', name: 'IT', ownerId: 'u2' }], batchData: excel, newBatch: true });
  assert.equal(plan.reset, true);
  assert.equal(plan.lost, null);
});

test('selections stored before owners were recorded are reset once, with no notice', () => {
  const plan = planHumanDraft({ current: [{ id: 'it', name: 'IT' }], next: IT, batchData: null });
  assert.equal(plan.reset, true);
  assert.equal(plan.lost, null);
});
