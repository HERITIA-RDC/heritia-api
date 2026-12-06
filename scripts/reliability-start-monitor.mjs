import { existsSync, openSync, readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import dotenv from 'dotenv';

const player = dotenv.parse(readFileSync('.env.validation-finale.local'));
const admin = dotenv.parse(readFileSync('.env.bootstrap'));
const outputDir = resolve('output');
mkdirSync(outputDir, { recursive: true });
const filename = process.argv[2] ?? 'reliability-24h-final.jsonl';
if (!/^reliability-[a-z0-9-]+\.jsonl$/.test(filename)) {
  throw new Error('Nom de fichier attendu : reliability-nom-du-test.jsonl');
}
const output = resolve(outputDir, filename);
if (existsSync(output)) throw new Error('Ce fichier de mesures existe déjà ; choisir un nouveau nom.');
const logBase = filename.replace(/\.jsonl$/, '');
const stdout = openSync(resolve(outputDir, `${logBase}.stdout.log`), 'a');
const stderr = openSync(resolve(outputDir, `${logBase}.stderr.log`), 'a');
const child = spawn(process.execPath, [
  'scripts/reliability-monitor.mjs',
  '--api-url=http://127.0.0.1:3001/api/v1',
  '--duration-minutes=1440',
  '--interval-seconds=30',
  `--output=${output}`,
], {
  cwd: resolve('.'),
  env: {
    ...process.env,
    RELIABILITY_PLAYER_EMAIL: process.env.RELIABILITY_PLAYER_EMAIL ?? 'gabriel-mwamba-test@example.test',
    RELIABILITY_PLAYER_PASSWORD: player.PUPIL_PASSWORD,
    RELIABILITY_ADMIN_IDENTIFIER: admin.HERITIA_SUPER_ADMIN_IDENTIFIER,
    RELIABILITY_ADMIN_PASSWORD: admin.HERITIA_SUPER_ADMIN_PASSWORD,
  },
  detached: true,
  windowsHide: true,
  stdio: ['ignore', stdout, stderr],
});
child.unref();
console.log(JSON.stringify({ pid: child.pid, output, startedAt: new Date().toISOString() }));
