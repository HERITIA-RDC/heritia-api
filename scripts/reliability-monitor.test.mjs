import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('la sonde traverse une expiration et n écrit aucun secret dans son rapport', async () => {
  let refreshes = 0;
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    const path = req.url;
    const respond = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data }));
    };
    if (path === '/health' || path === '/ready') return respond(200, null);
    if (path?.endsWith('/login')) return respond(200, { accessToken: 'private-expired', refreshToken: 'private-refresh' });
    if (path?.endsWith('/refresh')) {
      assert.equal(JSON.parse(body).refreshToken, 'private-refresh');
      refreshes += 1;
      return respond(200, { accessToken: 'private-renewed', refreshToken: 'private-rotated' });
    }
    if (path?.endsWith('/me')) {
      if (req.headers.authorization === 'Bearer private-expired') return respond(401, null);
      assert.equal(req.headers.authorization, 'Bearer private-renewed');
      return respond(200, { id: 'test-user' });
    }
    respond(404, null);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const directory = await mkdtemp(join(tmpdir(), 'heritia-reliability-'));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const output = join(directory, 'samples.jsonl');
    const result = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [
        'scripts/reliability-monitor.mjs',
        `--api-url=http://127.0.0.1:${address.port}/api/v1`,
        '--duration-minutes=0.04',
        '--interval-seconds=0.5',
        `--output=${output}`,
      ], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          RELIABILITY_PLAYER_EMAIL: 'secret@example.test',
          RELIABILITY_PLAYER_PASSWORD: 'private-password',
        },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (part) => { stdout += part; });
      child.stderr.on('data', (part) => { stderr += part; });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stdout, stderr }));
    });
    assert.equal(result.code, 0, result.stderr);
    const report = await readFile(output, 'utf8');
    assert.ok(refreshes >= 1);
    assert.ok(report.includes('"refresh":{"status":200'));
    for (const secret of ['secret@example.test', 'private-password', 'private-expired', 'private-refresh', 'private-renewed']) {
      assert.equal(report.includes(secret), false);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
