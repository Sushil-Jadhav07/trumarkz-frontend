// Organization industry rules.
// - Profile / onboarding / SuperAdmin: the list depends on the service type (profileIndustryEntity).
// - Human batches: the backend resolves the saved industry and returns it as `batch_industry_type`.
//   The frontend never maps or guesses one.
import { INDUSTRY_ENTITY, industrySlug } from './industryTypes.js';

// Product organizations record a business industry from the organization list; Human organizations
// use a Human verification industry. Without a service type there is no list: nothing is assumed, and
// the user chooses the service type first.
export const profileIndustryEntity = (serviceType) => {
  if (serviceType === 'product') return INDUSTRY_ENTITY.ORGANIZATION;
  if (serviceType === 'human') return INDUSTRY_ENTITY.HUMAN;
  return null;
};

// The two lists differ, so moving between them drops an unsaved choice. The saved value is kept.
export const industryAfterServiceChange = ({ from, to, selected, saved = '' }) => (
  profileIndustryEntity(from) === profileIndustryEntity(to) ? selected : saved
);

// The industry to send with an update: only a new choice. A saved value is left as it is.
export const changedIndustry = (selected, saved) => {
  const value = String(selected ?? '').trim();
  return value && value !== String(saved ?? '').trim() ? value : undefined;
};

// The industry fields of GET / PATCH /auth/me, as kept on the signed-in user.
export const industryProfileFields = (data = {}) => ({
  industryType: data.industry_type,
  batchIndustryType: data.batch_industry_type ?? null,
  industryTypeStatus: data.industry_type_status ?? null,
  industryTypeMessage: data.industry_type_message ?? null,
});

// What a Human batch may use, from a /auth/me response. The backend's industry_type_status decides; the
// saved service type is checked too, so a Human batch is never started by assumption.
// -> { status: 'ok', industries, profileName }
//    { status: 'not_applicable', profileName }  a Product organization: the Product flow applies
//    { status: 'service_type_unset', message, profileName }  choose a service type in Profile
//    { status: 'unset' | 'unsupported', message, profileName }  update the industry in Profile
//    { status: 'config', profileName }  the backend could not look the industry up: retry
export const batchIndustryFromProfile = (profile = {}) => {
  const status = profile.industry_type_status ?? null;
  const serviceType = profile.service_type;
  const profileName = profile.industry_type || '';
  const message = profile.industry_type_message || '';
  if (serviceType === 'product' || status === 'not_applicable') return { status: 'not_applicable', profileName };
  if (serviceType !== 'human' || status === 'service_type_unset') return { status: 'service_type_unset', message, profileName };
  if (status === 'unset' || status === 'unsupported') return { status, message, profileName };
  const name = String(profile.batch_industry_type ?? '').trim();
  if (!name || (status !== 'supported' && status !== 'mapped')) return { status: 'config', profileName };
  return { status: 'ok', industries: [{ id: industrySlug(name), name }], profileName };
};

// Reads the profile fresh. A failed or unusable response throws, so it is never mistaken for an
// unsupported industry.
export const resolveBatchIndustry = async ({ readProfile }) => {
  const response = await readProfile();
  if (!response?.data || typeof response.data !== 'object') throw new Error('Your profile could not be read. Please try again.');
  const profile = { ...industryProfileFields(response.data), serviceType: response.data.service_type || '' };
  return { ...batchIndustryFromProfile(response.data), profile };
};

// The line under the saved Profile industry. Product organizations get none: not applicable to them.
// -> { tone: 'warning' | 'info', text } | null
export const profileIndustryNote = ({ serviceType, industryType, batchIndustryType, industryTypeStatus, industryTypeMessage }) => {
  if (serviceType === 'product' || industryTypeStatus === 'not_applicable') return null;
  if (!profileIndustryEntity(serviceType) || industryTypeStatus === 'service_type_unset') {
    return { tone: 'warning', text: industryTypeMessage || 'Select a service type before choosing a new industry.' };
  }
  if (industryTypeStatus === 'unsupported' || industryTypeStatus === 'unset') {
    return { tone: 'warning', text: industryTypeMessage || 'Please update your industry before creating a Human batch.' };
  }
  if (batchIndustryType && industryType && batchIndustryType !== industryType) {
    return { tone: 'info', text: `Human batches use “${batchIndustryType}”.` };
  }
  return null;
};

export const batchIndustryResolution = (userId, batchIndustryType) => ({ userId, batchIndustryType });

// True when two wizard selections are the same industries picked for the same user.
export const isSameBatchIndustry = (current, next) => Array.isArray(current) && current.length === next.length
  && next.every((industry, index) => current[index]?.id === industry.id && current[index]?.ownerId === industry.ownerId);

// Whether the wizard's industry still matches the signed-in user's batch industry.
export const isBatchIndustryReady = ({ resolution, user, selectedIndustry, batchEntityType }) => (
  !!user && !!resolution
  && resolution.userId === user.id
  && resolution.batchIndustryType === user.batchIndustryType
  && batchEntityType === 'human'
  && Array.isArray(selectedIndustry) && selectedIndustry.length > 0
  && selectedIndustry.every((industry) => industry?.ownerId === user.id)
);
