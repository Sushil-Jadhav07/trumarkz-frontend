import test from 'node:test';
import assert from 'node:assert/strict';
import { BatchChangedError, BatchCheckError, describeBatchChange, findBatchChange, guardRequests, verifyBatch } from './batchGuard.js';

const human = (extra = {}) => ({ id: 'u1', service_type: 'human', industry_type: 'Technology', industry_type_status: 'mapped', batch_industry_type: 'IT', ...extra });
const product = (extra = {}) => ({ id: 'p1', service_type: 'product', industry_type: 'Technology', industry_type_status: 'not_applicable', batch_industry_type: null, ...extra });
const HUMAN = { userId: 'u1', flow: 'human', industry: 'IT' };
const PRODUCT = { userId: 'p1', flow: 'product' };

test('an unchanged account passes; Technology rewritten as IT is the same industry', () => {
  assert.equal(findBatchChange(human(), HUMAN), null);
  assert.equal(findBatchChange(human({ industry_type: 'IT', industry_type_status: 'supported' }), HUMAN), null);
  assert.equal(findBatchChange(product(), PRODUCT), null);
  // the Profile industry plays no part in Product batches
  assert.equal(findBatchChange(product({ industry_type: 'Manufacturing' }), PRODUCT), null);
});

test('a different account, service type or batch industry is reported', () => {
  assert.deepEqual(findBatchChange(human({ id: 'u2' }), HUMAN), { type: 'account' });
  assert.deepEqual(findBatchChange(human({ service_type: 'product' }), HUMAN), { type: 'service', serviceType: 'product' });
  assert.deepEqual(findBatchChange(human({ service_type: null }), HUMAN), { type: 'service', serviceType: '' });
  assert.deepEqual(findBatchChange(product({ service_type: 'human' }), PRODUCT), { type: 'service', serviceType: 'human' });
  assert.deepEqual(findBatchChange(product({ service_type: '' }), PRODUCT), { type: 'service', serviceType: '' });
  assert.deepEqual(findBatchChange(human({ batch_industry_type: 'Healthcare', industry_type_status: 'supported' }), HUMAN),
    { type: 'industry', from: 'IT', to: 'Healthcare' });
  assert.deepEqual(findBatchChange(human({ industry_type_status: 'unsupported', batch_industry_type: null, industry_type_message: 'Update it.' }), HUMAN),
    { type: 'industry', from: 'IT', message: 'Update it.' });
});

test('a failed industry lookup is not a change', () => {
  assert.deepEqual(findBatchChange(human({ industry_type_status: null, batch_industry_type: null }), HUMAN), { type: 'unavailable' });
});

test('each change is explained', () => {
  assert.match(describeBatchChange({ type: 'account' }), /different account/);
  assert.match(describeBatchChange({ type: 'service', serviceType: 'product' }), /Product Verification/);
  assert.match(describeBatchChange({ type: 'service', serviceType: '' }), /no longer has a saved service type/);
  assert.equal(describeBatchChange({ type: 'industry', from: 'IT', to: 'Logistics' }), 'Your industry changed from IT to Logistics.');
  assert.equal(describeBatchChange({ type: 'industry', from: 'IT', message: 'Update it.' }), 'Update it.');
});

test('verify passes, throws a change, or asks for a retry', async () => {
  await verifyBatch(async () => ({ data: human() }), HUMAN);
  await assert.rejects(verifyBatch(async () => ({ data: human({ id: 'u2' }) }), HUMAN), BatchChangedError);
  await assert.rejects(verifyBatch(async () => { throw new Error('Network Error'); }, HUMAN), BatchCheckError);
  await assert.rejects(verifyBatch(async () => ({}), HUMAN), BatchCheckError);
  await assert.rejects(verifyBatch(async () => ({ data: human({ industry_type_status: null, batch_industry_type: null }) }), HUMAN), BatchCheckError);
});

test('a guarded request is checked first and is not sent when the check fails', async () => {
  const log = [];
  const api = { create: async (name) => { log.push(`create ${name}`); return 'made'; }, read: () => 'read' };
  const passing = guardRequests(api, ['create'], async () => { log.push('check'); });
  assert.equal(await passing.create('a'), 'made');
  assert.equal(await passing.create('b'), 'made');
  assert.deepEqual(log, ['check', 'create a', 'check', 'create b']);
  assert.equal(passing.read, api.read);
  log.length = 0;
  const failing = guardRequests(api, ['create'], async () => { throw new BatchCheckError(); });
  await assert.rejects(failing.create('c'), BatchCheckError);
  assert.deepEqual(log, []);
});
