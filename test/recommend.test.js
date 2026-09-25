import { test } from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, {
  SUPABASE_URL: 'http://localhost:1',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  JWT_SECRET: 's',
  TYPESAFE_API_KEY: 't',
  ALLOWED_EMAIL_DOMAIN: 'ischooltech.com',
  EXTENSION_ORIGIN: 'chrome-extension://test',
});
const models = await import('../src/config/models.js');
const { pickModelForTier, effortFor, CURRENT_MODELS } = models;
const { recommend, buildState, CONTEXT_LINE } = await import('../src/services/jev.js');

const choice = (c, confidence) => ({ type: 'choice', choice: c, confidence });
const noul = (n) => ({ type: 'noul', noul: n });

test('pickModelForTier picks the cheapest current model per tier, computed from the table', () => {
  assert.equal(pickModelForTier('light'), 'haiku-4.5');
  assert.equal(pickModelForTier('standard'), 'sonnet-5');
  assert.equal(pickModelForTier('heavy'), 'opus-5.5');

  CURRENT_MODELS['sonnet-5-lite'] = { family: 'sonnet', tier: 'standard', input: 1, output: 4, supportsEffort: true, thinkingToggle: true };
  CURRENT_MODELS['opus-6'] = { family: 'opus', tier: 'heavy', input: 5, output: 25, supportsEffort: true, thinkingToggle: false };
  try {
    assert.equal(pickModelForTier('standard'), 'sonnet-5-lite');
    assert.equal(pickModelForTier('heavy'), 'opus-5.5');
  } finally {
    delete CURRENT_MODELS['sonnet-5-lite'];
    delete CURRENT_MODELS['opus-6'];
  }
});

test('effortFor maps every model and depth', () => {
  for (const m of ['sonnet-5', 'opus-5.5']) {
    assert.equal(effortFor(m, 'quick', false), 'low');
    assert.equal(effortFor(m, 'normal', false), 'medium');
    assert.equal(effortFor(m, 'deep', false), 'high');
  }
  for (const d of ['quick', 'normal', 'deep']) assert.equal(effortFor('haiku-4.5', d, false), null);
});

test('vague early message switches to haiku with the context line', () => {
  const r = recommend({ needs_context: noul(0.9) }, { currentModel: 'opus-5.5', currentEffort: 'high', messageCount: 2 }, false);
  assert.equal(r.model, 'haiku-4.5');
  assert.equal(r.effort, null);
  assert.equal(r.thinking, false);
  assert.equal(r.shouldSwitch, true);
  assert.equal(r.addContextLine, true);
  assert.equal(r.contextLine, CONTEXT_LINE);
});

test('vague later message keeps everything and only adds the context line', () => {
  const current = { currentModel: 'opus-5.5', currentEffort: 'high', currentThinking: true, messageCount: 3 };
  const r = recommend({ needs_context: noul(0.9), model_tier: choice('light', 0.99) }, current, false);
  assert.equal(r.model, 'opus-5.5');
  assert.equal(r.effort, 'high');
  assert.equal(r.thinking, true);
  assert.equal(r.shouldSwitch, false);
  assert.equal(r.addContextLine, true);
});

test('confident tier picks the model for that tier', () => {
  const r = recommend({ model_tier: choice('light', 0.8) }, { currentModel: 'opus-5.5', currentEffort: 'high' }, false);
  assert.equal(r.model, 'haiku-4.5');
  assert.equal(r.effort, null);
  assert.equal(r.shouldSwitch, true);
});

test('low tier confidence keeps current model, but old models move to their family', () => {
  const low = { model_tier: choice('heavy', 0.3) };
  assert.equal(recommend(low, { currentModel: 'sonnet-5' }, false).model, 'sonnet-5');
  assert.equal(recommend(low, { currentModel: 'opus-4.7' }, false).model, 'opus-5.5');
  assert.equal(recommend(low, { currentModel: 'sonnet-4.6' }, false).model, 'sonnet-5');
});

test('extra or max effort steps down when depth confidence is low', () => {
  for (const e of ['extra', 'max']) {
    const r = recommend({ depth: choice('deep', 0.2) }, { currentModel: 'sonnet-5', currentEffort: e }, false);
    assert.equal(r.effort, 'medium');
    assert.equal(r.shouldSwitch, true);
  }
  assert.equal(recommend({ depth: choice('deep', 0.2) }, { currentModel: 'sonnet-5', currentEffort: 'low' }, false).effort, 'low');
  assert.equal(recommend({ depth: choice('deep', 0.9) }, { currentModel: 'sonnet-5', currentEffort: 'low' }, false).effort, 'high');
});

test('thinking follows the noul thresholds, and is null on opus-5.5', () => {
  assert.equal(recommend({ thinking: noul(0.9) }, { currentModel: 'opus-5.5', currentThinking: true }, false).thinking, null);
  assert.equal(recommend({ thinking: noul(0.9) }, { currentModel: 'opus-5.5', currentThinking: true }, false).shouldSwitch, false);
  assert.equal(recommend({ thinking: noul(0.9) }, { currentModel: 'sonnet-5', currentThinking: false }, false).thinking, true);
  assert.equal(recommend({ thinking: noul(0.1) }, { currentModel: 'sonnet-5', currentThinking: true }, false).thinking, false);
  assert.equal(recommend({ thinking: noul(0.5) }, { currentModel: 'sonnet-5', currentThinking: true }, false).thinking, true);
});

test('shouldSwitch is false when nothing changes', () => {
  const answers = { model_tier: choice('standard', 0.9), depth: choice('normal', 0.9), thinking: noul(0.8), needs_context: noul(0.1) };
  const r = recommend(answers, { currentModel: 'sonnet-5', currentEffort: 'medium', currentThinking: true, messageCount: 5 }, false);
  assert.equal(r.shouldSwitch, false);
  assert.equal(r.addContextLine, false);
});

test('state keeps the last 2 previous messages, each trimmed to its last 4000 chars', () => {
  assert.equal(buildState('hello'), 'hello');
  assert.equal(buildState('hello', []), 'hello');

  const long = 'a'.repeat(10) + 'b'.repeat(4000);
  const state = buildState('new one', [
    { role: 'user', text: 'dropped' },
    { role: 'assistant', text: long },
    { role: 'user', text: 'short' },
  ]);
  assert.equal(state, `Previous messages (for context):\n[assistant]: ${'b'.repeat(4000)}\n[user]: short\n\nNew message to evaluate:\nnew one`);
});

test('save usage mode is on by default and reported in the recommendation', () => {
  assert.equal(models.SAVE_USAGE_MODE, true);
  assert.equal(recommend({}, { currentModel: 'sonnet-5' }).saveUsageMode, true);
  assert.equal(recommend({}, { currentModel: 'sonnet-5' }, false).saveUsageMode, false);
  assert.equal(recommend({ needs_context: noul(0.9) }, { messageCount: 5 }).saveUsageMode, true);
  assert.equal(recommend({ needs_context: noul(0.9) }, { messageCount: 1 }, false).saveUsageMode, false);
});

test('save usage: heavy needs 0.8 confidence for opus-5.5, otherwise sonnet-5', () => {
  assert.equal(recommend({ model_tier: choice('heavy', 0.79) }, { currentModel: 'haiku-4.5' }, true).model, 'sonnet-5');
  assert.equal(recommend({ model_tier: choice('heavy', 0.8) }, { currentModel: 'haiku-4.5' }, true).model, 'opus-5.5');
  assert.equal(recommend({ model_tier: choice('heavy', 0.79) }, { currentModel: 'haiku-4.5' }, false).model, 'opus-5.5');
});

test('save usage: deep maps to medium effort', () => {
  for (const m of ['sonnet-5', 'opus-5.5']) {
    assert.equal(effortFor(m, 'quick', true), 'low');
    assert.equal(effortFor(m, 'normal', true), 'medium');
    assert.equal(effortFor(m, 'deep', true), 'medium');
  }
  assert.equal(effortFor('haiku-4.5', 'deep', true), null);
  assert.equal(recommend({ depth: choice('deep', 0.9) }, { currentModel: 'sonnet-5', currentEffort: 'low' }, true).effort, 'medium');
});

test('save usage: thinking turns on at 0.85, off cutoff stays 0.3', () => {
  const at = (n, save) => recommend({ thinking: noul(n) }, { currentModel: 'sonnet-5', currentThinking: false }, save).thinking;
  assert.equal(at(0.84, true), false);
  assert.equal(at(0.85, true), true);
  assert.equal(at(0.84, false), true);
  assert.equal(recommend({ thinking: noul(0.3) }, { currentModel: 'sonnet-5', currentThinking: true }, true).thinking, false);
  assert.equal(recommend({ thinking: noul(0.31) }, { currentModel: 'sonnet-5', currentThinking: true }, true).thinking, true);
});

test('availableModels: falls back to the cheapest available model of the same tier', () => {
  CURRENT_MODELS['opus-6'] = { family: 'opus', tier: 'heavy', input: 5, output: 25, supportsEffort: true, thinkingToggle: false };
  CURRENT_MODELS['opus-7'] = { family: 'opus', tier: 'heavy', input: 9, output: 45, supportsEffort: true, thinkingToggle: false };
  try {
    const r = recommend({ model_tier: choice('heavy', 0.9) }, { currentModel: 'sonnet-5', availableModels: ['sonnet-5', 'opus-7', 'opus-6'] }, false);
    assert.equal(r.model, 'opus-6');
    assert.equal(r.shouldSwitch, true);
  } finally {
    delete CURRENT_MODELS['opus-6'];
    delete CURRENT_MODELS['opus-7'];
  }
  // Available pick is used as is; no list means today's behavior.
  assert.equal(recommend({ model_tier: choice('heavy', 0.9) }, { currentModel: 'sonnet-5', availableModels: ['opus-5.5'] }, false).model, 'opus-5.5');
  assert.equal(recommend({ model_tier: choice('heavy', 0.9) }, { currentModel: 'sonnet-5' }, false).model, 'opus-5.5');
});

test('availableModels: keeps the current model when nothing in the tier fits', () => {
  const r = recommend({ model_tier: choice('heavy', 0.9), depth: choice('quick', 0.9) }, { currentModel: 'sonnet-5', currentEffort: 'high', availableModels: ['sonnet-5', 'haiku-4.5'] }, false);
  assert.equal(r.model, 'sonnet-5');
  assert.match(r.reason, /recommended model not available/);
  assert.equal(r.effort, 'low');

  const vague = recommend({ needs_context: noul(0.9) }, { currentModel: 'opus-5.5', currentEffort: 'high', messageCount: 1, availableModels: ['opus-5.5'] }, false);
  assert.equal(vague.model, 'opus-5.5');
  assert.equal(vague.shouldSwitch, false);
  assert.match(vague.reason, /recommended model not available/);
});

test('pinned blocks a model change but not effort or thinking', () => {
  const answers = { model_tier: choice('light', 0.9), depth: choice('quick', 0.9), thinking: noul(0.1) };
  const r = recommend(answers, { currentModel: 'sonnet-5', currentEffort: 'high', currentThinking: true, pinned: true }, false);
  assert.equal(r.model, 'sonnet-5');
  assert.equal(r.effort, 'low');
  assert.equal(r.thinking, false);
  assert.equal(r.shouldSwitch, true);
  assert.match(r.reason, /pinned/);

  assert.equal(recommend({ model_tier: choice('heavy', 0.3) }, { currentModel: 'opus-4.7', pinned: true }, false).model, 'opus-4.7');

  const vague = recommend({ needs_context: noul(0.9) }, { currentModel: 'opus-5.5', messageCount: 1, pinned: true }, false);
  assert.equal(vague.model, 'opus-5.5');
  assert.equal(vague.addContextLine, true);
  assert.match(vague.reason, /pinned/);

  // Nothing blocked, so no pinned mention.
  assert.doesNotMatch(recommend(answers, { currentModel: 'haiku-4.5', pinned: true }, false).reason, /pinned/);
});
