import test from 'node:test';
import assert from 'node:assert/strict';
import {
  batchIndustryFromProfile, batchIndustryResolution, changedIndustry, industryAfterServiceChange,
  industryProfileFields, isBatchIndustryReady, isSameBatchIndustry, profileIndustryEntity,
  profileIndustryNote, resolveBatchIndustry,
} from './industry.js';

// Response shapes of GET /auth/me.
const profile = (industry_type, industry_type_status, batch_industry_type = null, industry_type_message = null, service_type = 'human') => (
  { service_type, industry_type, industry_type_status, batch_industry_type, industry_type_message }
);
const COMBINED = "Your saved industry 'Logistics & Transportation' is no longer available. Choose Logistics or Transportation. Please update your industry in Profile.";

test('the list follows the service type; without one there is no list', () => {
  assert.equal(profileIndustryEntity('product'), 'organization');
  assert.equal(profileIndustryEntity('human'), 'human');
  for (const type of ['', null, undefined, 'other']) assert.equal(profileIndustryEntity(type), null);
});

test('changing the service type drops an unsaved choice and keeps the saved value', () => {
  assert.equal(industryAfterServiceChange({ from: 'product', to: 'human', selected: 'Manufacturing', saved: 'Education' }), 'Education');
  assert.equal(industryAfterServiceChange({ from: 'human', to: 'product', selected: 'IT' }), '');
  assert.equal(industryAfterServiceChange({ from: '', to: 'human', selected: '', saved: 'Education' }), 'Education');
  assert.equal(industryAfterServiceChange({ from: 'product', to: 'product', selected: 'Technology' }), 'Technology');
});

test('an unchanged or empty industry is not sent with an update', () => {
  assert.equal(changedIndustry('Education', 'Education'), undefined);
  assert.equal(changedIndustry('', 'Education'), undefined);
  assert.equal(changedIndustry(' IT ', 'Education'), 'IT');
  assert.equal(changedIndustry('IT', null), 'IT');
});

test('the three new profile fields are kept', () => {
  assert.deepEqual(industryProfileFields(profile('Technology', 'mapped', 'IT')), {
    industryType: 'Technology', batchIndustryType: 'IT', industryTypeStatus: 'mapped', industryTypeMessage: null,
  });
  assert.deepEqual(industryProfileFields({ industry_type: 'IT' }), {
    industryType: 'IT', batchIndustryType: null, industryTypeStatus: null, industryTypeMessage: null,
  });
});

test('supported and mapped use batch_industry_type exactly as the backend returns it', () => {
  assert.deepEqual(batchIndustryFromProfile(profile('Technology', 'mapped', 'IT')),
    { status: 'ok', industries: [{ id: 'it', name: 'IT' }], profileName: 'Technology' });
  assert.deepEqual(batchIndustryFromProfile(profile('Real Estate', 'supported', 'Real Estate')).industries, [{ id: 'real_estate', name: 'Real Estate' }]);
});

test('a Product organization is not applicable, whatever its industry', () => {
  assert.equal(batchIndustryFromProfile(profile('Technology', 'not_applicable', null, null, 'product')).status, 'not_applicable');
  // the saved service type alone is enough, and so is the status alone
  assert.equal(batchIndustryFromProfile(profile('Technology', 'mapped', 'IT', null, 'product')).status, 'not_applicable');
  assert.equal(batchIndustryFromProfile(profile('Technology', 'not_applicable')).status, 'not_applicable');
});

test('without a service type a Human batch is never assumed', () => {
  const message = 'Select a service type in Profile.';
  assert.deepEqual(batchIndustryFromProfile(profile('IT', 'service_type_unset', null, message, null)),
    { status: 'service_type_unset', message, profileName: 'IT' });
  // even if an older backend calls it supported, or the lookup failed
  assert.equal(batchIndustryFromProfile(profile('IT', 'supported', 'IT', null, null)).status, 'service_type_unset');
  assert.equal(batchIndustryFromProfile(profile('IT', null, null, null, '')).status, 'service_type_unset');
});

test('the frontend maps nothing itself: without batch_industry_type, Technology is not usable', () => {
  assert.equal(batchIndustryFromProfile({ service_type: 'human', industry_type: 'Technology' }).status, 'config');
  assert.equal(batchIndustryFromProfile({ service_type: 'human', industry_type: 'IT' }).status, 'config');
});

test('unsupported and unset carry the backend message', () => {
  assert.deepEqual(batchIndustryFromProfile(profile('Logistics & Transportation', 'unsupported', null, COMBINED)),
    { status: 'unsupported', message: COMBINED, profileName: 'Logistics & Transportation' });
  assert.equal(batchIndustryFromProfile(profile(null, 'unset', null, 'Set your industry in Profile before creating a Human batch.')).status, 'unset');
});

test('three null fields for a Human organization are a lookup failure', () => {
  assert.deepEqual(batchIndustryFromProfile(profile('IT', null)), { status: 'config', profileName: 'IT' });
  assert.equal(batchIndustryFromProfile(profile('IT', 'supported', '  ')).status, 'config');
  assert.equal(batchIndustryFromProfile(profile('IT', 'something_new', 'IT')).status, 'config');
});

test('each resolution reads the profile again and returns its industry fields and service type', async () => {
  let current = profile('Technology', 'mapped', 'IT');
  let reads = 0;
  const api = { readProfile: async () => { reads += 1; return { data: current }; } };
  assert.equal((await resolveBatchIndustry(api)).industries[0].name, 'IT');
  current = profile('Healthcare', 'supported', 'Healthcare');
  const second = await resolveBatchIndustry(api);
  assert.equal(second.industries[0].name, 'Healthcare');
  assert.equal(second.profile.batchIndustryType, 'Healthcare');
  assert.equal(second.profile.serviceType, 'human');
  assert.equal(reads, 2);
});

test('a failed or unusable response throws', async () => {
  await assert.rejects(resolveBatchIndustry({ readProfile: async () => { throw new Error('Network Error'); } }), /Network Error/);
  await assert.rejects(resolveBatchIndustry({ readProfile: async () => ({}) }), /profile/);
});

test('the Profile note comes from the backend status', () => {
  const user = (fields) => ({ serviceType: fields.service_type, ...industryProfileFields(fields) });
  assert.deepEqual(profileIndustryNote(user(profile('Logistics & Transportation', 'unsupported', null, COMBINED))), { tone: 'warning', text: COMBINED });
  assert.equal(profileIndustryNote(user(profile(null, 'unset'))).tone, 'warning');
  assert.deepEqual(profileIndustryNote(user(profile('Technology', 'mapped', 'IT'))), { tone: 'info', text: 'Human batches use “IT”.' });
  assert.equal(profileIndustryNote(user(profile('IT', 'supported', 'IT'))), null);
  assert.equal(profileIndustryNote(user(profile('IT', null))), null); // lookup failed: nothing to change
  assert.equal(profileIndustryNote(user(profile('Manufacturing', 'not_applicable', null, 'x', 'product'))), null);
  assert.deepEqual(profileIndustryNote(user(profile('IT', 'service_type_unset', null, 'Choose one.', null))), { tone: 'warning', text: 'Choose one.' });
  assert.match(profileIndustryNote(user(profile('IT', null, null, null, null))).text, /service type/);
});

test('the wizard is ready only for the same user and batch industry', () => {
  const user = { id: 'u1', industryType: 'Technology', batchIndustryType: 'IT' };
  const base = { user, resolution: batchIndustryResolution('u1', 'IT'), selectedIndustry: [{ id: 'it', name: 'IT', ownerId: 'u1' }], batchEntityType: 'human' };
  assert.equal(isBatchIndustryReady(base), true);
  // saved name normalised from Technology to IT: the batch industry is unchanged
  assert.equal(isBatchIndustryReady({ ...base, user: { ...user, industryType: 'IT' } }), true);
  assert.equal(isBatchIndustryReady({ ...base, resolution: null }), false); // after a reload
  assert.equal(isBatchIndustryReady({ ...base, user: { ...user, batchIndustryType: 'Healthcare' } }), false);
  assert.equal(isBatchIndustryReady({ ...base, user: { ...user, batchIndustryType: null } }), false);
  assert.equal(isBatchIndustryReady({ ...base, user: { ...user, id: 'u2' } }), false);
  assert.equal(isBatchIndustryReady({ ...base, selectedIndustry: null }), false);
  assert.equal(isBatchIndustryReady({ ...base, selectedIndustry: [{ id: 'it', name: 'IT' }] }), false); // old stored value
  assert.equal(isBatchIndustryReady({ ...base, batchEntityType: 'product' }), false);
});

test('a selection counts as the same only for the same industries and owner', () => {
  const it = { id: 'it', ownerId: 'u1' };
  assert.equal(isSameBatchIndustry([it], [{ ...it }]), true);
  assert.equal(isSameBatchIndustry([it], [{ id: 'healthcare', ownerId: 'u1' }]), false);
  assert.equal(isSameBatchIndustry([it], [{ id: 'it', ownerId: 'u2' }]), false);
  assert.equal(isSameBatchIndustry([{ id: 'it' }], [it]), false);
  assert.equal(isSameBatchIndustry(null, [it]), false);
});
