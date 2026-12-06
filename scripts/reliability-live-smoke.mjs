import { readFile } from 'node:fs/promises';
import dotenv from 'dotenv';

const base = new URL(process.env.RELIABILITY_API_URL ?? 'http://127.0.0.1:3001/api/v1/');
const fixture = dotenv.parse(await readFile('.env.validation-finale.local'));
const adminFixture = dotenv.parse(await readFile('.env.bootstrap'));
const value = (source, key) => source[key];

async function request(path, method = 'GET', body, token) {
  try {
    const response = await fetch(new URL(path, base), {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const payload = await response.json().catch(() => null);
    return { status: response.status, code: payload?.error?.code, data: payload?.data };
  } catch (error) {
    return { status: 0, code: error?.name ?? 'NETWORK_ERROR' };
  }
}

let failures = 0;
function report(name, result) {
  const ok = result.status === 200;
  if (!ok) failures += 1;
  console.log(JSON.stringify({ check: name, status: result.status, code: result.code, ok }));
  return ok;
}

for (const account of [
  {
    kind: 'player',
    path: 'player-auth/',
    expectedRole: 'LEARNER',
    body: { email: 'gabriel-mwamba-test@example.test', password: value(fixture, 'PUPIL_PASSWORD') },
  },
  {
    kind: 'superAdmin',
    path: 'auth/',
    expectedRole: 'ADMIN',
    body: {
      identifier: value(adminFixture, 'HERITIA_SUPER_ADMIN_IDENTIFIER'),
      password: value(adminFixture, 'HERITIA_SUPER_ADMIN_PASSWORD'),
    },
  },
  {
    kind: 'admin',
    path: 'auth/',
    expectedRole: 'HERITIA_ADMIN',
    body: {
      identifier: value(adminFixture, 'HERITIA_ADMIN_IDENTIFIER'),
      password: value(adminFixture, 'HERITIA_ADMIN_PASSWORD'),
    },
  },
  {
    kind: 'school',
    path: 'auth/',
    expectedRole: 'SCHOOL_ADMIN',
    body: {
      identifier: 'ecole-gardien-test.heritia.org',
      password: value(fixture, 'SCHOOL_PASSWORD'),
    },
  },
]) {
  if (!account.body.password) throw new Error(`Identifiants ${account.kind} absents du fichier local.`);
  const login = await request(`${account.path}login`, 'POST', account.body);
  if (!report(`${account.kind}.login`, login)) continue;
  const roleOk = login.data?.user?.roles?.includes(account.expectedRole) === true;
  if (!roleOk) failures += 1;
  console.log(JSON.stringify({ check: `${account.kind}.role`, ok: roleOk }));
  const accessToken = login.data?.accessToken;
  const refreshToken = login.data?.refreshToken;
  if (!accessToken || !refreshToken) {
    failures += 1;
    console.log(JSON.stringify({ check: `${account.kind}.tokens`, ok: false }));
    continue;
  }
  report(`${account.kind}.me`, await request(`${account.path}me`, 'GET', undefined, accessToken));
  if (account.kind === 'player') {
    report('player.profile', await request('players/me/profile', 'GET', undefined, accessToken));
  }
  const refresh = await request(`${account.path}refresh`, 'POST', { refreshToken });
  if (report(`${account.kind}.refresh`, refresh)) {
    report(`${account.kind}.refreshedMe`, await request(`${account.path}me`, 'GET', undefined, refresh.data?.accessToken));
  }
  const currentRefreshToken = refresh.status === 200 ? refresh.data?.refreshToken : refreshToken;
  report(`${account.kind}.logout`, await request(`${account.path}logout`, 'POST', { refreshToken: currentRefreshToken }));
}

if (failures) process.exitCode = 1;
