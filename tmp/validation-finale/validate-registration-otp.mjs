import assert from 'node:assert/strict';
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

process.env.NODE_ENV = 'production';
const { prisma, disconnectPrisma } = await import('../../dist/lib/prisma.js');
const base = 'http://127.0.0.1:3002/api/v1';
const suffix = randomBytes(5).toString('hex');
const email = `test-registration-${suffix}@example.test`;
const username = `testreg_${suffix}`;
const password = `HeritiaTest!${randomBytes(10).toString('hex')}9`;
let registrationId;
let userId;

async function post(path, body) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: body instanceof FormData ? {} : { 'Content-Type': 'application/json' },
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
  const json = await response.json();
  return { status: response.status, ...json };
}

async function authorized(path, method, token, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, ...(await response.json()) };
}

try {
  const form = new FormData();
  form.append('registration', new Blob([JSON.stringify({
    firstName: 'Test', lastName: 'Inscription', username, email,
    birthDate: '2000-01-01', sex: 'prefer-not-to-say', country: 'RDC',
    profileType: 'independent', password,
  })], { type: 'application/json' }), 'registration.json');
  const started = await post('/player-auth/registrations', form);
  assert.equal(started.status, 201, 'registration start');
  registrationId = started.data.registrationId;
  assert.ok(registrationId);
  assert.ok(new Date(started.data.expiresAt).getTime() > Date.now() + 8 * 60_000);
  const lines = readFileSync('tmp/validation-finale/local-mailbox.jsonl', 'utf8').trim().split(/\r?\n/);
  const message = JSON.parse(lines.at(-1));
  assert.equal(message.to, email);
  const code = message.text.match(/\b\d{6}\b/)?.[0];
  assert.ok(code);
  assert.equal((await post(`/player-auth/registrations/${registrationId}/verify`, { code: 'bad' })).status, 400);
  const verified = await post(`/player-auth/registrations/${registrationId}/verify`, { code });
  assert.equal(verified.status, 200, 'registration verify');
  userId = verified.data.user.id;
  assert.equal(verified.data.user.emailVerified, true);
  assert.ok(verified.data.accessToken && verified.data.refreshToken);
  assert.equal((await post(`/player-auth/registrations/${registrationId}/verify`, { code })).status, 400);
  const secondLogin = await post('/player-auth/login', { email, password });
  assert.equal(secondLogin.status, 200);
  const profile = await authorized('/players/me/profile', 'GET', secondLogin.data.accessToken);
  assert.equal(profile.status, 200);
  const changedProfile = await authorized('/players/me/profile', 'PATCH', secondLogin.data.accessToken, { bio: 'Profil temporaire de validation' });
  assert.equal(changedProfile.status, 200);
  assert.equal(changedProfile.data.bio, 'Profil temporaire de validation');
  const photoForm = new FormData();
  photoForm.append('photo', new Blob([readFileSync('tmp/validation-finale/treasure-kongo-test.png')], { type: 'image/png' }), 'photo.png');
  const photoResponse = await fetch(`${base}/players/me/photo`, { method: 'POST', headers: { Authorization: `Bearer ${secondLogin.data.accessToken}` }, body: photoForm });
  const photo = await photoResponse.json();
  assert.equal(photoResponse.status, 200);
  assert.match(photo.data.photoUrl, /^\/media\/player-photos\//);
  assert.equal((await fetch(`http://127.0.0.1:3002${photo.data.photoUrl}`)).status, 200);
  assert.equal((await authorized('/players/me/photo', 'DELETE', secondLogin.data.accessToken)).status, 200);
  assert.equal((await fetch(`http://127.0.0.1:3002${photo.data.photoUrl}`)).status, 404);
  const preferences = await authorized('/players/me/preferences', 'GET', secondLogin.data.accessToken);
  assert.equal(preferences.status, 200);
  const changedPreferences = await authorized('/players/me/preferences', 'PATCH', secondLogin.data.accessToken, { reduceMotion: !preferences.data.reduceMotion });
  assert.equal(changedPreferences.status, 200);
  assert.equal(changedPreferences.data.reduceMotion, !preferences.data.reduceMotion);
  const expeditionsResponse = await fetch(`${base}/content/expeditions`);
  const expeditions = (await expeditionsResponse.json()).data.items;
  assert.ok(expeditions.length);
  const favorite = await authorized('/players/me/favorites', 'POST', secondLogin.data.accessToken, { resourceKind: 'expedition', resourceId: expeditions[0].id });
  assert.equal(favorite.status, 201);
  const favorites = await authorized('/players/me/favorites', 'GET', secondLogin.data.accessToken);
  assert.ok(favorites.data.items.some((item) => item.id === favorite.data.id && item.available));
  assert.equal((await authorized(`/players/me/favorites/${favorite.data.id}`, 'DELETE', secondLogin.data.accessToken)).status, 200);
  assert.equal((await authorized('/players/me/favorites', 'GET', secondLogin.data.accessToken)).data.items.length, 0);
  const sessions = await authorized('/players/me/sessions', 'GET', secondLogin.data.accessToken);
  assert.equal(sessions.status, 200);
  assert.equal(sessions.data.items.filter((session) => session.isCurrent).length, 1);
  const firstSession = sessions.data.items.find((session) => !session.isCurrent);
  assert.ok(firstSession);
  assert.equal((await authorized(`/players/me/sessions/${firstSession.id}`, 'DELETE', secondLogin.data.accessToken)).status, 200);
  assert.equal((await authorized('/players/me/sessions', 'GET', verified.data.accessToken)).status, 401);
  assert.equal((await authorized('/players/me/sessions', 'DELETE', secondLogin.data.accessToken)).status, 200);
  assert.equal((await authorized('/players/me/sessions', 'GET', secondLogin.data.accessToken)).status, 401);
  console.log('PASS: registration/OTP, profile/photo/media, preferences, favorites, login, session listing/revocation');
} finally {
  if (userId) await prisma.user.delete({ where: { id: userId } });
  if (registrationId) await prisma.playerRegistration.deleteMany({ where: { id: registrationId } });
  await disconnectPrisma();
}
