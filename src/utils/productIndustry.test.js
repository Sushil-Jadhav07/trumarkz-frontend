import test from 'node:test';
import assert from 'node:assert/strict';
import { isProductIndustryReady, productIndustryFromProfile, profileIndustryNote, resolveProductIndustry, sectorFromIndustry } from './industry.js';
import { findBatchChange, describeBatchChange } from './batchGuard.js';

// Response shapes of GET /auth/me for a Product organization.
const me = (extra = {}) => ({
  id: 'p1', service_type: 'product', industry_type: 'Healthcare Products', industry_type_status: 'supported',
  batch_industry_type: 'Healthcare Products', industry_type_message: null, ...extra,
});
const LIST = [
  { name: 'Consumer Goods', warrantySupport: 'disabled' },
  { name: 'Healthcare Products', warrantySupport: 'optional' },
  { name: 'Electronics & Appliances', warrantySupport: 'required' },
];

test('the backend’s batch_industry_type is looked up in the active Product list, with its warranty_support', () => {
  const result = productIndustryFromProfile(me(), LIST);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.industry, { name: 'Healthcare Products', warrantySupport: 'optional' });
  // a lookup is not a guess: the case of the name does not matter, its words do
  assert.equal(productIndustryFromProfile(me({ batch_industry_type: 'healthcare products' }), LIST).industry.name, 'Healthcare Products');
  assert.equal(productIndustryFromProfile(me({ industry_type_status: 'mapped' }), LIST).status, 'ok');
});

test('Healthcare is never turned into Healthcare Products', () => {
  const result = productIndustryFromProfile(me({ industry_type: 'Healthcare', batch_industry_type: 'Healthcare' }), LIST);
  assert.equal(result.status, 'unsupported');
  assert.match(result.message, /Healthcare/);
  // the saved industry is never used in place of batch_industry_type
  assert.equal(productIndustryFromProfile(me({ batch_industry_type: null, industry_type_status: 'not_applicable' }), LIST).status, 'config');
  assert.equal(productIndustryFromProfile(me({ batch_industry_type: null }), LIST).status, 'config');
});

test('the backend’s own states and message are passed on', () => {
  const result = productIndustryFromProfile(me({ industry_type_status: 'unsupported', batch_industry_type: null, industry_type_message: 'Pick a Product industry.' }), LIST);
  assert.deepEqual(result, { status: 'unsupported', message: 'Pick a Product industry.', profileName: 'Healthcare Products' });
  assert.equal(productIndustryFromProfile(me({ industry_type_status: 'unset', batch_industry_type: null }), LIST).status, 'unset');
  assert.equal(productIndustryFromProfile(me({ service_type: '', industry_type_status: 'service_type_unset' }), LIST).status, 'service_type_unset');
  assert.equal(productIndustryFromProfile(me({ service_type: null }), LIST).status, 'service_type_unset');
  assert.equal(productIndustryFromProfile(me({ service_type: 'human', industry_type_status: 'supported', batch_industry_type: 'IT' }), LIST).status, 'not_applicable');
});

test('without a usable list there is nothing to resolve against: retry, not unsupported', () => {
  assert.equal(productIndustryFromProfile(me(), null).status, 'config');
});

test('resolving reads the profile fresh and the list only when there is an industry to look up', async () => {
  let listCalls = 0;
  const readList = async () => { listCalls += 1; return LIST; };
  const ok = await resolveProductIndustry({ readProfile: async () => ({ data: me() }), readList });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.profile.batchIndustryType, 'Healthcare Products');
  assert.equal(listCalls, 1);
  const unset = await resolveProductIndustry({ readProfile: async () => ({ data: me({ industry_type_status: 'unset', batch_industry_type: null }) }), readList });
  assert.equal(unset.status, 'unset');
  assert.equal(listCalls, 1);
  // a failed list is a configuration problem the user can retry
  const down = await resolveProductIndustry({ readProfile: async () => ({ data: me() }), readList: async () => { throw new Error('boom'); } });
  assert.equal(down.status, 'config');
  const empty = await resolveProductIndustry({ readProfile: async () => ({ data: me() }), readList: async () => [] });
  assert.equal(empty.status, 'config');
  // a failed profile read is an error, never "unsupported"
  await assert.rejects(resolveProductIndustry({ readProfile: async () => { throw new Error('Network Error'); }, readList }), /Network Error/);
  await assert.rejects(resolveProductIndustry({ readProfile: async () => ({}), readList }), /could not be read/);
});

test('the sector carries the industry, its warranty_support and its owner', () => {
  assert.deepEqual(sectorFromIndustry({ name: 'Healthcare Products', warrantySupport: 'optional' }, 'p1'), {
    id: 'healthcare_products', title: 'Healthcare Products', description: '', aliases: [], fallbackWarranty: 'optional',
    categoryId: '', categoryName: 'Healthcare Products', warrantySupport: 'optional', ownerId: 'p1',
  });
});

test('the wizard is ready only while it matches the signed-in user’s resolved industry', () => {
  const user = { id: 'p1', serviceType: 'product', industryType: 'Healthcare Products', batchIndustryType: 'Healthcare Products' };
  const base = {
    user, sector: sectorFromIndustry(LIST[1], 'p1'),
    resolution: { userId: 'p1', industryType: 'Healthcare Products', batchIndustryType: 'Healthcare Products' },
  };
  assert.equal(isProductIndustryReady(base), true);
  assert.equal(isProductIndustryReady({ ...base, resolution: null }), false); // after a reload
  assert.equal(isProductIndustryReady({ ...base, user: { ...user, batchIndustryType: 'Consumer Goods' } }), false);
  assert.equal(isProductIndustryReady({ ...base, user: { ...user, industryType: 'Consumer Goods' } }), false);
  assert.equal(isProductIndustryReady({ ...base, user: { ...user, id: 'p2' } }), false);
  assert.equal(isProductIndustryReady({ ...base, user: { ...user, serviceType: 'human' } }), false);
  assert.equal(isProductIndustryReady({ ...base, sector: null }), false);
  assert.equal(isProductIndustryReady({ ...base, sector: sectorFromIndustry(LIST[0], 'p1') }), false);
  assert.equal(isProductIndustryReady({ ...base, sector: sectorFromIndustry(LIST[1], 'p2') }), false);
});

test('a Product batch is re-checked against the resolved industry before it is sent', () => {
  const expected = { userId: 'p1', flow: 'product', industry: 'Healthcare Products' };
  assert.equal(findBatchChange(me(), expected), null);
  assert.equal(findBatchChange(me({ industry_type_status: 'mapped' }), expected), null);
  assert.deepEqual(findBatchChange(me({ batch_industry_type: 'Consumer Goods' }), expected),
    { type: 'industry', flow: 'product', from: 'Healthcare Products', to: 'Consumer Goods' });
  assert.deepEqual(findBatchChange(me({ industry_type_status: 'unsupported', batch_industry_type: null, industry_type_message: 'Update it.' }), expected),
    { type: 'industry', flow: 'product', from: 'Healthcare Products', message: 'Update it.' });
  assert.deepEqual(findBatchChange(me({ batch_industry_type: null, industry_type_status: 'not_applicable' }), expected), { type: 'unavailable' });
  assert.deepEqual(findBatchChange(me({ id: 'p2' }), expected), { type: 'account' });
  assert.deepEqual(findBatchChange(me({ service_type: 'human' }), expected), { type: 'service', serviceType: 'human' });
  assert.equal(describeBatchChange({ type: 'industry', flow: 'product', from: 'A', to: 'B' }), 'Your industry changed from A to B.');
  assert.match(describeBatchChange({ type: 'industry', flow: 'product', from: 'A' }), /Product batches/);
  // no industry given (older callers): only the account and service type are checked
  assert.equal(findBatchChange(me({ batch_industry_type: null }), { userId: 'p1', flow: 'product' }), null);
});

test('the Profile line for a Product organization', () => {
  const user = (extra) => ({ serviceType: 'product', industryType: 'Healthcare', batchIndustryType: null, industryTypeStatus: null, industryTypeMessage: null, ...extra });
  assert.deepEqual(profileIndustryNote(user({ industryTypeStatus: 'unsupported', industryTypeMessage: 'Pick a Product industry.' })), { tone: 'warning', text: 'Pick a Product industry.' });
  assert.equal(profileIndustryNote(user({ industryTypeStatus: 'unset' })).tone, 'warning');
  assert.equal(profileIndustryNote(user({ industryTypeStatus: 'supported', industryType: 'Healthcare Products', batchIndustryType: 'Healthcare Products' })), null);
  assert.equal(profileIndustryNote(user({ industryTypeStatus: 'not_applicable' })), null);
});
