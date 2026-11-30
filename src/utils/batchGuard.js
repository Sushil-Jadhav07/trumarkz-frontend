// Re-checks the signed-in account right before a request that creates something on the server, so a
// batch is never submitted with a stale account, service type or industry.
import { batchIndustryFromProfile } from './industry.js';
import { industrySlug } from './industryTypes.js';

// profile: a fresh GET /auth/me. userId / flow ('human' | 'product') / industry: what the batch was
// prepared for. -> null when it still matches, otherwise
// { type: 'account' } | { type: 'service', serviceType } | { type: 'industry', from, to?, message? }
// | { type: 'unavailable' } (the backend could not look the industry up)
// A Product batch is prepared for one industry: the one the backend resolves from the saved Profile industry.
const findProductChange = (profile, industry) => {
  const status = profile.industry_type_status ?? null;
  if (status === 'unset' || status === 'unsupported') return { type: 'industry', flow: 'product', from: industry, message: profile.industry_type_message };
  const name = String(profile.batch_industry_type ?? '').trim();
  if (!name || (status !== 'supported' && status !== 'mapped')) return { type: 'unavailable' };
  return industrySlug(name) === industrySlug(industry) ? null : { type: 'industry', flow: 'product', from: industry, to: name };
};

export const findBatchChange = (profile, { userId, flow, industry }) => {
  if (profile.id !== userId) return { type: 'account' };
  const serviceType = profile.service_type || '';
  if (serviceType !== (flow === 'human' ? 'human' : 'product')) return { type: 'service', serviceType };
  if (flow !== 'human') return industry ? findProductChange(profile, industry) : null;
  const result = batchIndustryFromProfile(profile);
  if (result.status === 'config') return { type: 'unavailable' };
  if (result.status === 'not_applicable') return { type: 'service', serviceType: 'product' };
  if (result.status === 'service_type_unset') return { type: 'service', serviceType: '' };
  if (result.status !== 'ok') return { type: 'industry', from: industry, message: result.message };
  const [current] = result.industries;
  return current.id === industrySlug(industry) ? null : { type: 'industry', from: industry, to: current.name };
};

export const describeBatchChange = ({ type, flow, serviceType, from, to, message }) => {
  if (type === 'account') return 'A different account is now signed in in this browser.';
  if (type === 'service') {
    if (serviceType === 'product') return 'Your service type changed to Product Verification.';
    if (serviceType === 'human') return 'Your service type changed to Human Verification.';
    return 'Your organization no longer has a saved service type.';
  }
  if (to) return `Your industry changed from ${from} to ${to}.`;
  return message || `Your saved industry can no longer be used for ${flow === 'product' ? 'Product' : 'Human'} batches.`;
};

// The check itself could not be made: nothing was sent, and the user can retry.
export class BatchCheckError extends Error {
  constructor(cause) {
    super('Your account could not be checked, so nothing was sent.');
    this.name = 'BatchCheckError';
    this.cause = cause;
  }
}

// The account no longer matches the batch: nothing was sent.
export class BatchChangedError extends Error {
  constructor(change) {
    super(describeBatchChange(change));
    this.name = 'BatchChangedError';
    this.change = change;
  }
}

export const verifyBatch = async (readProfile, expected) => {
  let profile;
  try {
    profile = (await readProfile())?.data;
  } catch (error) {
    throw new BatchCheckError(error);
  }
  if (!profile?.id) throw new BatchCheckError();
  const change = findBatchChange(profile, expected);
  if (change?.type === 'unavailable') throw new BatchCheckError();
  if (change) throw new BatchChangedError(change);
};

// The same API object, with each listed request preceded by `verify`.
export const guardRequests = (api, methods, verify) => ({
  ...api,
  ...Object.fromEntries(methods.map((name) => [name, async (...args) => {
    await verify();
    return api[name](...args);
  }])),
});
