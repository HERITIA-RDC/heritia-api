import { appendFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

const args = new Map(process.argv.slice(2).map((entry) => {
  const separator = entry.indexOf('=');
  if (!entry.startsWith('--') || separator < 0) throw new Error(`Argument invalide : ${entry}`);
  return [entry.slice(2, separator), entry.slice(separator + 1)];
}));
const apiUrl = args.get('api-url');
const durationMinutes = Number(args.get('duration-minutes'));
const intervalSeconds = Number(args.get('interval-seconds') ?? 30);
const output = resolve(args.get('output') ?? 'output/reliability-monitor.jsonl');
if (!apiUrl || !Number.isFinite(durationMinutes) || durationMinutes <= 0
  || !Number.isFinite(intervalSeconds) || intervalSeconds <= 0) {
  throw new Error('Usage : node scripts/reliability-monitor.mjs --api-url=http://localhost:3001/api/v1 --duration-minutes=30 --interval-seconds=30 --output=output/monitor.jsonl');
}
const base = new URL(apiUrl.replace(/\/$/, '') + '/');
if (!['http:', 'https:'].includes(base.protocol)) throw new Error('URL HTTP(S) requise.');
await mkdir(dirname(output), { recursive: true });

async function request(path, method = 'GET', body, token) {
  const started = performance.now();
  try {
    const response = await fetch(new URL(path.replace(/^\//, ''), base), {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const payload = await response.json().catch(() => null);
    return {
      status: response.status,
      durationMs: Math.round(performance.now() - started),
      code: payload?.error?.code,
      data: payload?.data,
    };
  } catch (error) {
    return {
      status: 0,
      durationMs: Math.round(performance.now() - started),
      code: error?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR',
    };
  }
}

function safe(result) {
  return { status: result.status, durationMs: result.durationMs, code: result.code };
}

const accounts = [
  {
    kind: 'player',
    identifier: process.env.RELIABILITY_PLAYER_EMAIL,
    password: process.env.RELIABILITY_PLAYER_PASSWORD,
    loginPath: 'player-auth/login',
    refreshPath: 'player-auth/refresh',
    mePath: 'player-auth/me',
    loginBody: (identifier, password) => ({ email: identifier, password }),
  },
  {
    kind: 'admin',
    identifier: process.env.RELIABILITY_ADMIN_IDENTIFIER,
    password: process.env.RELIABILITY_ADMIN_PASSWORD,
    loginPath: 'auth/login',
    refreshPath: 'auth/refresh',
    mePath: 'auth/me',
    loginBody: (identifier, password) => ({ identifier, password }),
  },
].filter((account) => account.identifier && account.password);

async function probeAccount(account) {
  if (!account.accessToken && Date.now() >= (account.nextLoginAt ?? 0)) {
    account.nextLoginAt = Date.now() + 5 * 60_000;
    const login = await request(account.loginPath, 'POST', account.loginBody(account.identifier, account.password));
    if (login.status !== 200) return { login: safe(login) };
    account.accessToken = login.data?.accessToken;
    account.refreshToken = login.data?.refreshToken;
    return { login: safe(login) };
  }
  if (!account.accessToken) return { waitingForLogin: true };
  let me = await request(account.mePath, 'GET', undefined, account.accessToken);
  if (me.status !== 401) return { me: safe(me) };
  const refresh = await request(account.refreshPath, 'POST', { refreshToken: account.refreshToken });
  if (refresh.status !== 200) {
    if (refresh.status === 401 || refresh.status === 403) {
      account.accessToken = undefined;
      account.refreshToken = undefined;
    }
    return { me: safe(me), refresh: safe(refresh) };
  }
  account.accessToken = refresh.data?.accessToken;
  account.refreshToken = refresh.data?.refreshToken;
  me = await request(account.mePath, 'GET', undefined, account.accessToken);
  return { me: safe(me), refresh: safe(refresh) };
}

const startedAt = new Date();
const deadline = Date.now() + durationMinutes * 60_000;
let samples = 0;
let failures = 0;
while (Date.now() < deadline) {
  const cycleStart = Date.now();
  const [live, ready] = await Promise.all([
    request(new URL('/health', base).toString()),
    request(new URL('/ready', base).toString()),
  ]);
  const auth = {};
  for (const account of accounts) auth[account.kind] = await probeAccount(account);
  const record = {
    at: new Date().toISOString(),
    live: safe(live),
    ready: safe(ready),
    auth,
    monitorMemoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
  };
  // Le fichier ne contient ni identifiant, ni mot de passe, ni jeton.
  await appendFile(output, JSON.stringify(record) + '\n');
  samples += 1;
  if (live.status !== 200 || ready.status !== 200
    || Object.values(auth).some((value) => [value.login, value.me, value.refresh]
      .some((result) => result && result.status !== 200))) failures += 1;
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, intervalSeconds * 1_000 - (Date.now() - cycleStart))));
}
const summary = { startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), samples, failures, output };
console.log(JSON.stringify(summary));
if (failures > 0) process.exitCode = 1;
