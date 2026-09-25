import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

Object.assign(process.env, {
  SUPABASE_URL: 'http://localhost:1',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  JWT_SECRET: 'test-jwt-secret',
  TYPESAFE_API_KEY: 'test-typesafe-key',
  ALLOWED_EMAIL_DOMAIN: 'ischooltech.com',
  EXTENSION_ORIGIN: 'chrome-extension://test',
});
const { app } = await import('../src/app.js');
const { isAllowedEmail } = await import('../src/services/email.js');
const { QUESTIONS } = await import('../src/services/jev.js');

const realFetch = globalThis.fetch;
let jevCall;
let server;
let base;

before(async () => {
  // Stub only the Jev call; requests to our own server go through.
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.typesafe.ai/')) {
      jevCall = { init, body: JSON.parse(init.body) };
      return Response.json({ model: 'jev-1.13.0', answers: { thinking: { type: 'noul', noul: 0.4 } } });
    }
    return realFetch(url, init);
  };
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});

after(() => {
  globalThis.fetch = realFetch;
  server.close();
});

const post = (path, body, token) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });

test('email domain is an exact match', () => {
  assert.equal(isAllowedEmail('x@ischooltech.com'), true);
  assert.equal(isAllowedEmail(' X@IschoolTech.com '), true);
  assert.equal(isAllowedEmail('x@sub.ischooltech.com'), false);
  assert.equal(isAllowedEmail('x@ischooltech.com.evil'), false);
  assert.equal(isAllowedEmail('x@@ischooltech.com'), false);
  assert.equal(isAllowedEmail('@ischooltech.com'), false);
});

test('health is open', async () => {
  assert.equal((await fetch(`${base}/health`)).status, 200);
});

test('auth rejects foreign domains and malformed codes before hitting Supabase', async () => {
  assert.equal((await post('/auth/request-otp', { email: 'x@gmail.com' })).status, 403);
  assert.equal((await post('/auth/request-otp', { email: 'nope' })).status, 400);
  assert.equal((await post('/auth/verify-otp', { email: 'x@ischooltech.com', code: '12ab' })).status, 400);
});

test('evaluate rejects missing, bad, forged and expired tokens', async () => {
  const body = { promptText: 'hi' };
  assert.equal((await (await post('/jev/evaluate', body)).json()).error, 'missing_token');
  assert.equal((await (await post('/jev/evaluate', body, 'garbage')).json()).error, 'invalid_token');
  const forged = jwt.sign({ email: 'x@ischooltech.com' }, 'wrong-secret');
  assert.equal((await post('/jev/evaluate', body, forged)).status, 401);
  const expired = jwt.sign({ email: 'x@ischooltech.com', exp: Math.floor(Date.now() / 1000) - 10 }, 'test-jwt-secret');
  assert.equal((await (await post('/jev/evaluate', body, expired)).json()).error, 'token_expired');
});

test('evaluate forwards to Jev and returns its body', async () => {
  const token = jwt.sign({ email: 'x@ischooltech.com' }, 'test-jwt-secret', { expiresIn: '120d' });
  assert.equal((await post('/jev/evaluate', {}, token)).status, 400);

  const res = await post('/jev/evaluate', { promptText: 'write a haiku' }, token);
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.equal(JSON.parse(text).answers.thinking.noul, 0.4);
  assert.ok(!text.includes('test-typesafe-key'));
  assert.equal(jevCall.init.headers.Authorization, 'Bearer test-typesafe-key');
  assert.deepEqual(jevCall.body, { state: 'write a haiku', model: 'jev-latest', questions: QUESTIONS });
  assert.equal(JSON.parse(text).recommendation.shouldSwitch, false);

  const withHistory = { promptText: 'and now?', previousMessages: [{ role: 'user', text: 'hi' }], currentModel: 'opus-4.8' };
  const rec = (await (await post('/jev/evaluate', withHistory, token)).json()).recommendation;
  assert.equal(rec.model, 'opus-5.5');
  assert.equal(jevCall.body.state, 'Previous messages (for context):\n[user]: hi\n\nNew message to evaluate:\nand now?');

  assert.equal((await post('/jev/evaluate', { promptText: 'x', currentEffort: 'huge' }, token)).status, 400);
  assert.equal((await post('/jev/evaluate', { promptText: 'x', previousMessages: [{ role: 'bot', text: 'x' }] }, token)).status, 400);
});
