// A staging build must not reach production. Used by vite.config.js for `--mode staging` and at runtime
// for addresses the API hands back.
export const STAGING_URL_KEYS = ['VITE_API_BASE_URL', 'VITE_VERIFICATION_API_URL', 'VITE_AUTH_API_URL', 'VITE_FRONTEND_URL'];

// The live website, and the two address forms of the live Cloud Run API.
const PRODUCTION_HOSTS = [
  /^(www\.)?trumarkz\.asynk\.in$/,
  /^(www\.)?trumarkz\.com$/,
  /^trumarkz-api-54038467488\.asia-south1\.run\.app$/,
  /^trumarkz-api-[a-z0-9]{10}-el\.a\.run\.app$/,
];

const hostOf = (value) => {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return '';
  }
};

export const isProductionUrl = (value) => PRODUCTION_HOSTS.some((pattern) => pattern.test(hostOf(value)));

export const stagingEnvProblems = (env = {}) => STAGING_URL_KEYS.flatMap((key) => {
  const value = String(env[key] ?? '').trim();
  if (!value) return [`${key} is not set`];
  if (!/^https?:\/\//i.test(value) || !hostOf(value)) return [`${key} is not a full http(s) address`];
  return isProductionUrl(value) ? [`${key} points to production (${hostOf(value)})`] : [];
});

// A sign-in address from the API: unsafe if it, or the address it returns to, is production.
export const leadsToProduction = (value) => {
  if (isProductionUrl(value)) return true;
  try {
    return isProductionUrl(new URL(value).searchParams.get('redirect_uri') || '');
  } catch {
    return false;
  }
};
