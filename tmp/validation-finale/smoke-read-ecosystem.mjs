import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import dotenv from 'dotenv';

const bootstrap = dotenv.parse(readFileSync('.env.bootstrap'));
const fixtures = dotenv.parse(readFileSync('.env.validation-finale.local'));
const base = 'http://127.0.0.1:3002/api/v1';
const report = [];

async function api(path, token) {
  const response = await fetch(`${base}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const content = response.status === 204 ? null : await response.json();
  return { status: response.status, data: content?.data, code: content?.error?.code };
}

async function login(path, credentials) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  });
  const payload = await response.json();
  assert.equal(response.status, 200, `login ${path}`);
  return payload.data;
}

async function check(role, paths, token) {
  const results = new Map();
  for (const path of paths) {
    let outcome;
    try {
      outcome = await api(path, token);
    } catch (error) {
      outcome = { status: 0, code: error.message };
    }
    report.push({ role, path, status: outcome.status, code: outcome.code ?? null });
    results.set(path, outcome);
  }
  return results;
}

const publicPaths = [
  '/content/stats', '/content/contributions', '/content/expeditions',
  '/content/weekly-treasures',
  ...['articles', 'museum', 'parks', 'explorer', 'chronology'].map((domain) => `/content/resources/${domain}`),
  '/admin-access/institutions?query=Gardien',
  '/admin-access/document-requirements/SCHOOL_ADMIN',
];
const adminPaths = [
  '/admin/users', '/admin/institutions', '/admin/activity',
  '/admin/players', '/admin/players/passport/GM0001-H',
  '/admin/player-verifications', '/admin/player-statistics',
  '/admin/communities', '/admin/notifications', '/admin/assignments', '/admin/messages',
  '/admin/verification', '/admin/moderation', '/admin/trash',
  '/admin/contributions', '/admin/expeditions', '/admin/weekly-treasures',
  ...['articles', 'museum', 'parks', 'explorer', 'chronology'].map((domain) => `/admin/${domain}`),
];
const playerPaths = [
  '/player-auth/me', '/players/me', '/players/me/profile',
  '/players/me/preferences', '/players/me/sessions', '/players/me/favorites',
  '/players/me/journey', '/players/me/quiz-attempts', '/players/me/institution',
  '/players/me/notifications', '/players/me/messages',
];

const publicResults = await check('public', publicPaths);
assert.ok(publicResults.get('/content/weekly-treasures')?.data?.items?.length >= 3, 'three treasures must be published');
assert.ok(publicResults.get('/content/expeditions')?.data?.items?.length >= 3, 'three expeditions must be published');
const admins = [
  ['superadmin', bootstrap.HERITIA_SUPER_ADMIN_IDENTIFIER, bootstrap.HERITIA_SUPER_ADMIN_PASSWORD],
  ['central-admin', bootstrap.HERITIA_ADMIN_IDENTIFIER, bootstrap.HERITIA_ADMIN_PASSWORD],
  ['school', 'ecole-gardien-test.heritia.org', fixtures.SCHOOL_PASSWORD],
];
for (const [role, identifier, password] of admins) {
  const session = await login('/auth/login', { identifier, password });
  const workspaceId = session.user.memberships?.[0]?.workspace?.id ?? 'heritia-platform';
  const settingsPath = `/admin/settings?userId=${encodeURIComponent(session.user.id)}&workspaceId=${encodeURIComponent(workspaceId)}`;
  const results = await check(role, ['/auth/me', settingsPath, ...adminPaths], session.accessToken);
  if (role === 'superadmin' || role === 'school') {
    const institutionData = results.get('/admin/institutions')?.data;
    const playerData = results.get('/admin/players')?.data;
    const institutions = Array.isArray(institutionData) ? institutionData : institutionData?.items ?? [];
    const players = playerData?.items ?? [];
    assert.ok(institutions.some((item) => item.id === 'cmx9ltm930003o0tjh8fel8dj'), `${role} school visibility`);
    assert.ok(players.some((item) => item.id === 'cmx9lwrx30000ygtj9dwh0rwy'), `${role} pupil visibility`);
  }
  await fetch(`${base}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: session.refreshToken }) });
}
const pupil = await login('/player-auth/login', { email: 'gabriel-mwamba-test@example.test', password: fixtures.PUPIL_PASSWORD });
await check('pupil', playerPaths, pupil.accessToken);
await fetch(`${base}/player-auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: pupil.refreshToken }) });
writeFileSync('tmp/validation-finale/ecosystem-read-smoke.json', `${JSON.stringify(report, null, 2)}\n`);
const expectedForbidden = new Set(['/admin/moderation', '/admin/museum', '/admin/parks', '/admin/explorer', '/admin/chronology']);
const failures = report.filter((item) => item.status !== 200 && !(item.role === 'school' && item.status === 403 && expectedForbidden.has(item.path)));
console.log(`Checked ${report.length} read routes. Unexpected status: ${failures.length}`);
for (const item of failures) console.log(`${item.role} ${item.status} ${item.path} ${item.code ?? ''}`);
assert.equal(failures.length, 0);
