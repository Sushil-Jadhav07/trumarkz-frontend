import test from 'node:test';
import assert from 'node:assert/strict';
import { isProductionUrl, leadsToProduction, stagingEnvProblems } from './stagingEnv.js';

const LIVE_API = 'https://trumarkz-api-54038467488.asia-south1.run.app';
const STAGING = {
  VITE_API_BASE_URL: 'https://trumarkz-api-staging-54038467488.asia-south1.run.app',
  VITE_VERIFICATION_API_URL: 'https://trumarkz-api-staging-54038467488.asia-south1.run.app',
  VITE_AUTH_API_URL: 'https://trumarkz-api-staging-54038467488.asia-south1.run.app',
  VITE_FRONTEND_URL: 'http://localhost:5173',
};

test('the live site and both address forms of the live API are production', () => {
  for (const url of [LIVE_API, `${LIVE_API}/auth/me`, 'https://trumarkz-api-ab12cd34ef-el.a.run.app', 'https://trumarkz.asynk.in/login', 'https://www.trumarkz.com']) {
    assert.equal(isProductionUrl(url), true, url);
  }
  for (const url of [STAGING.VITE_API_BASE_URL, 'https://trumarkz-api-staging-ab12cd34ef-el.a.run.app', 'https://staging.trumarkz.asynk.in', 'http://localhost:5173', '']) {
    assert.equal(isProductionUrl(url), false, url);
  }
});

test('a complete staging configuration has no problems', () => {
  assert.deepEqual(stagingEnvProblems(STAGING), []);
});

test('missing, partial or production addresses are refused', () => {
  assert.equal(stagingEnvProblems({}).length, 4);
  assert.deepEqual(stagingEnvProblems({ ...STAGING, VITE_VERIFICATION_API_URL: LIVE_API }),
    ['VITE_VERIFICATION_API_URL points to production (trumarkz-api-54038467488.asia-south1.run.app)']);
  assert.deepEqual(stagingEnvProblems({ ...STAGING, VITE_FRONTEND_URL: 'https://trumarkz.asynk.in' }),
    ['VITE_FRONTEND_URL points to production (trumarkz.asynk.in)']);
  assert.deepEqual(stagingEnvProblems({ ...STAGING, VITE_API_BASE_URL: '/api' }), ['VITE_API_BASE_URL is not a full http(s) address']);
});

test('a sign-in address that returns to production is caught', () => {
  const google = 'https://accounts.google.com/o/oauth2/auth?client_id=x&redirect_uri=';
  assert.equal(leadsToProduction(`${google}${encodeURIComponent(`${LIVE_API}/auth/google/callback`)}`), true);
  assert.equal(leadsToProduction(`${google}${encodeURIComponent('https://trumarkz.asynk.in/auth/callback')}`), true);
  assert.equal(leadsToProduction(`${google}${encodeURIComponent(`${STAGING.VITE_API_BASE_URL}/auth/google/callback`)}`), false);
  assert.equal(leadsToProduction('not a url'), false);
});
