import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import dotenv from 'dotenv';

const base = 'http://127.0.0.1:3001/api/v1';
const fixture = dotenv.parse(await readFile('.env.validation-finale.local'));
const admin = dotenv.parse(await readFile('.env.bootstrap'));

async function login(path, body) {
  const response = await fetch(`${base}/${path}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json();
  if (response.status !== 200 || !payload?.data?.accessToken) {
    throw new Error(`${path} login status ${response.status}`);
  }
  return { path, accessToken: payload.data.accessToken, refreshToken: payload.data.refreshToken };
}

const sessions = [
  await login('player-auth', {
    email: 'gabriel-mwamba-test@example.test',
    password: fixture.PUPIL_PASSWORD,
  }),
  await login('auth', {
    identifier: admin.HERITIA_SUPER_ADMIN_IDENTIFIER,
    password: admin.HERITIA_SUPER_ADMIN_PASSWORD,
  }),
];

function percentile(values, fraction) {
  return values[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)];
}

try {
  for (const session of sessions) {
    const paths = session.path === 'player-auth' ? ['player-auth/me', 'players/me'] : ['auth/me'];
    for (const targetPath of paths) for (const concurrency of [1, 5, 10, 20]) {
      const results = await Promise.all(Array.from({ length: concurrency }, async () => {
        const started = performance.now();
        try {
          const response = await fetch(`${base}/${targetPath}`, {
            headers: { Authorization: `Bearer ${session.accessToken}` },
            signal: AbortSignal.timeout(15_000),
          });
          await response.arrayBuffer();
          return { status: response.status, durationMs: Math.round(performance.now() - started) };
        } catch {
          return { status: 0, durationMs: Math.round(performance.now() - started) };
        }
      }));
      const durations = results.map((item) => item.durationMs).sort((a, b) => a - b);
      const failures = results.filter((item) => item.status !== 200).length;
      console.log(JSON.stringify({
        path: targetPath,
        concurrency,
        failures,
        p50Ms: percentile(durations, 0.5),
        p95Ms: percentile(durations, 0.95),
      }));
      if (failures) process.exitCode = 1;
    }
  }
} finally {
  for (const session of sessions) {
    await fetch(`${base}/${session.path}/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
      signal: AbortSignal.timeout(15_000),
    });
  }
}
