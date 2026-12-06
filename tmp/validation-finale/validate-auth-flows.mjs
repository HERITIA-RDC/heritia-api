import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import dotenv from 'dotenv';

process.env.NODE_ENV = 'production';
const bootstrap = dotenv.parse(readFileSync('.env.bootstrap'));
const fixtures = dotenv.parse(readFileSync('.env.validation-finale.local'));
const mail = [];
const mailbox = createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  mail.push(JSON.parse(body));
  res.writeHead(204).end();
});
await new Promise((resolve) => mailbox.listen(0, '127.0.0.1', resolve));
const mailPort = mailbox.address().port;
process.env.PLAYER_EMAIL_WEBHOOK_URL = `http://127.0.0.1:${mailPort}`;
process.env.ADMIN_EMAIL_WEBHOOK_URL = `http://127.0.0.1:${mailPort}`;
process.env.ADMIN_PASSWORD_RESET_BASE_URL = 'http://localhost:5174/reset-password';

const { app } = await import('../../dist/app.js');
const { prisma, disconnectPrisma } = await import('../../dist/lib/prisma.js');
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}/api/v1`;

async function request(path, body, token) {
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json();
  return { status: response.status, data: json.data, error: json.error };
}

const schoolIdentifier = 'ecole-gardien-test.heritia.org';
const pupilEmail = 'gabriel-mwamba-test@example.test';
const schoolAccount = await prisma.adminAccessAccount.findUnique({ where: { administrativeIdentifier: schoolIdentifier } });
assert.ok(schoolAccount, 'school account missing');
const pupil = await prisma.user.findUnique({ where: { email: pupilEmail } });
assert.ok(pupil, 'pupil account missing');
const saved = new Map();
const disposableResetTokens = [];
const disposableResetIds = [];
for (const userId of [schoolAccount.userId, pupil.id]) {
  const credential = await prisma.credential.findUnique({ where: { userId_type: { userId, type: 'PASSWORD' } } });
  assert.ok(credential?.passwordHash);
  saved.set(userId, credential.passwordHash);
}

try {
  const accounts = [
    [bootstrap.HERITIA_SUPER_ADMIN_IDENTIFIER, bootstrap.HERITIA_SUPER_ADMIN_PASSWORD],
    [bootstrap.HERITIA_ADMIN_IDENTIFIER, bootstrap.HERITIA_ADMIN_PASSWORD],
    [schoolIdentifier, fixtures.SCHOOL_PASSWORD],
  ];
  for (const [identifier, password] of accounts) {
    const login = await request('/auth/login', { identifier, password });
    assert.equal(login.status, 200, `admin login: ${identifier}`);
    const me = await request('/auth/me', undefined, login.data.accessToken);
    assert.equal(me.status, 200, `admin me: ${identifier}`);
    const refresh = await request('/auth/refresh', { refreshToken: login.data.refreshToken });
    assert.equal(refresh.status, 200, `admin refresh: ${identifier}`);
    assert.equal((await request('/auth/refresh', { refreshToken: login.data.refreshToken })).status, 401);
    assert.equal((await request('/auth/logout', { refreshToken: refresh.data.refreshToken })).status, 200);
    assert.equal((await request('/auth/refresh', { refreshToken: refresh.data.refreshToken })).status, 401);
  }
  assert.equal((await request('/auth/login', { identifier: schoolIdentifier, password: 'incorrect' })).status, 401);
  const schoolSession = await request('/auth/login', { identifier: schoolIdentifier, password: fixtures.SCHOOL_PASSWORD });
  assert.equal(schoolSession.status, 200);
  const changedPassword = `HeritiaTest!${randomBytes(12).toString('hex')}9`;
  assert.equal((await request('/auth/change-password', { currentPassword: 'incorrect', newPassword: changedPassword, confirmPassword: changedPassword }, schoolSession.data.accessToken)).status, 401);
  assert.equal((await request('/auth/change-password', { currentPassword: fixtures.SCHOOL_PASSWORD, newPassword: changedPassword, confirmPassword: changedPassword }, schoolSession.data.accessToken)).status, 200);
  assert.equal((await request('/auth/me', undefined, schoolSession.data.accessToken)).status, 401);
  assert.equal((await request('/auth/login', { identifier: schoolIdentifier, password: fixtures.SCHOOL_PASSWORD })).status, 401);
  const changedSession = await request('/auth/login', { identifier: schoolIdentifier, password: changedPassword });
  assert.equal(changedSession.status, 200);
  assert.equal((await request('/auth/change-password', { currentPassword: changedPassword, newPassword: fixtures.SCHOOL_PASSWORD, confirmPassword: fixtures.SCHOOL_PASSWORD }, changedSession.data.accessToken)).status, 200);
  const pupilLogin = await request('/player-auth/login', { email: pupilEmail, password: fixtures.PUPIL_PASSWORD });
  assert.equal(pupilLogin.status, 200, 'pupil login');
  assert.equal((await request('/player-auth/me', undefined, pupilLogin.data.accessToken)).status, 200);
  const pupilRefresh = await request('/player-auth/refresh', { refreshToken: pupilLogin.data.refreshToken });
  assert.equal(pupilRefresh.status, 200);
  assert.equal((await request('/player-auth/logout', { refreshToken: pupilRefresh.data.refreshToken })).status, 200);
  assert.equal((await request('/player-auth/refresh', { refreshToken: pupilRefresh.data.refreshToken })).status, 401);
  assert.equal((await request('/player-auth/login', { email: pupilEmail, password: 'incorrect' })).status, 401);

  const unknownAdmin = await request('/auth/forgot-password', { identifier: 'unknown-account.heritia.org' });
  assert.equal(unknownAdmin.status, 200);
  assert.equal(mail.length, 0, 'unknown admin must not get mail');
  assert.equal((await request('/auth/forgot-password', { identifier: schoolIdentifier })).status, 200);
  const adminMail = mail.at(-1);
  assert.equal(adminMail.to, schoolAccount.officialEmail ?? (await prisma.user.findUnique({ where: { id: schoolAccount.userId } })).email);
  const adminToken = new URL(adminMail.text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
  assert.ok(adminToken);
  assert.equal((await request('/auth/reset-password', { token: 'invalid', newPassword: 'New-password!2026#Strong', confirmPassword: 'New-password!2026#Strong' })).status, 400);
  const newAdminPassword = `HeritiaTest!${randomBytes(12).toString('hex')}9`;
  assert.equal((await request('/auth/reset-password', { token: adminToken, newPassword: newAdminPassword, confirmPassword: newAdminPassword })).status, 200);
  assert.equal((await request('/auth/reset-password', { token: adminToken, newPassword: newAdminPassword, confirmPassword: newAdminPassword })).status, 400);
  assert.equal((await request('/auth/login', { identifier: schoolIdentifier, password: fixtures.SCHOOL_PASSWORD })).status, 401);
  assert.equal((await request('/auth/login', { identifier: schoolIdentifier, password: newAdminPassword })).status, 200);

  const unknownPlayer = await request('/player-auth/password/forgot', { email: 'unknown@example.test' });
  assert.equal(unknownPlayer.status, 200);
  assert.equal(mail.length, 1, 'unknown player must not get mail');
  const forgot = await request('/player-auth/password/forgot', { email: pupilEmail });
  assert.equal(forgot.status, 200);
  const resetId = forgot.data.resetId;
  const code = mail.at(-1).text.match(/\b\d{6}\b/)[0];
  assert.equal((await request('/player-auth/password/verify', { resetId, code: 'bad' })).status, 400);
  const verified = await request('/player-auth/password/verify', { resetId, code });
  assert.equal(verified.status, 200);
  assert.ok(verified.data.resetGrant);
  const newPupilPassword = `HeritiaTest!${randomBytes(12).toString('hex')}9`;
  const resetBody = { resetGrant: verified.data.resetGrant, newPassword: newPupilPassword, confirmPassword: newPupilPassword };
  assert.equal((await request('/player-auth/password/reset', resetBody)).status, 200);
  assert.equal((await request('/player-auth/password/reset', resetBody)).status, 400);
  assert.equal((await request('/player-auth/login', { email: pupilEmail, password: fixtures.PUPIL_PASSWORD })).status, 401);
  assert.equal((await request('/player-auth/login', { email: pupilEmail, password: newPupilPassword })).status, 200);
  const limited = await request('/player-auth/password/forgot', { email: pupilEmail });
  assert.equal(limited.status, 200);
  disposableResetIds.push(limited.data.resetId);
  const freshCode = mail.at(-1).text.match(/\b\d{6}\b/)[0];
  const wrongCode = freshCode === '000000' ? '000001' : '000000';
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await request('/player-auth/password/verify', { resetId: limited.data.resetId, code: wrongCode })).status, 400);
  }
  const exhausted = await request('/player-auth/password/verify', { resetId: limited.data.resetId, code: freshCode });
  assert.equal(exhausted.status, 400);
  assert.equal(exhausted.error?.code, 'OTP_ATTEMPTS_EXCEEDED');
  for (const [identifier, email] of [
    [bootstrap.HERITIA_SUPER_ADMIN_IDENTIFIER, bootstrap.HERITIA_SUPER_ADMIN_EMAIL],
    [bootstrap.HERITIA_ADMIN_IDENTIFIER, bootstrap.HERITIA_ADMIN_EMAIL],
  ]) {
    assert.equal((await request('/auth/forgot-password', { identifier })).status, 200);
    const message = mail.at(-1);
    assert.equal(message.to, email);
    const token = new URL(message.text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
    assert.ok(token);
    disposableResetTokens.push(createHash('sha256').update(token).digest('hex'));
  }
  console.log('PASS: 4 logins, me, refresh rotation, logout, password change/revocation, 3 admin link deliveries, admin reset, pupil OTP/reset/attempt limit, unknown-account behavior');
} finally {
  if (disposableResetIds.length) {
    await prisma.passwordReset.deleteMany({ where: { id: { in: disposableResetIds } } });
  }
  if (disposableResetTokens.length) {
    await prisma.passwordReset.deleteMany({ where: { token: { in: disposableResetTokens } } });
  }
  for (const [userId, passwordHash] of saved) {
    await prisma.credential.update({ where: { userId_type: { userId, type: 'PASSWORD' } }, data: { passwordHash } });
    await prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
  await new Promise((resolve) => server.close(resolve));
  await new Promise((resolve) => mailbox.close(resolve));
  await disconnectPrisma();
}
