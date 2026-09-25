import { config } from '../config.js';
import { CURRENT_MODELS, OLD_MODELS, SAVE_USAGE_MODE, pickModelForTier, currentModelForFamily, effortFor } from '../config/models.js';

const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
export const JEV_TIMEOUT_MS = 3_000;

export const ACT_CONFIDENCE = 0.5;
export const NOUL_YES = 0.7;
export const NOUL_NO = 0.3;

// --- Save usage (see SAVE_USAGE_MODE in config/models.js) ---
export const SAVE_USAGE_HEAVY_CONFIDENCE = 0.8; // heavy below this picks the standard tier instead
export const SAVE_USAGE_NOUL_YES = 0.85; // thinking on cutoff; the off cutoff stays NOUL_NO

export const CONTEXT_LINE = 'If anything is unclear, ask me before answering.';
const MAX_PREVIOUS = 2;
const MAX_PREVIOUS_CHARS = 4000;

export const QUESTIONS = {
  model_tier: {
    type: 'choice',
    instructions: 'How capable a model this task needs',
    criteria: {
      light: 'Simple, quick tasks any small model handles',
      standard: 'Everyday work needing solid reasoning',
      heavy: 'Hard, high-stakes, or complex multi-step tasks',
    },
  },
  depth: {
    type: 'choice',
    instructions: 'How much depth and care the answer needs',
    criteria: {
      quick: 'Short or simple request, a direct answer is enough',
      normal: 'Needs some reasoning, a few steps, or a careful answer',
      deep: 'Needs careful multi-step reasoning, planning, or analysis',
    },
  },
  thinking: {
    type: 'noul',
    instructions: 'This task benefits from extended step-by-step reasoning before answering',
  },
  needs_context: {
    type: 'noul',
    instructions: 'This request is missing context it would need to get a good answer',
  },
};

export function buildState(promptText, previousMessages = []) {
  const prev = previousMessages.slice(-MAX_PREVIOUS);
  if (!prev.length) return promptText;
  const lines = prev.map((m) => `[${m.role}]: ${m.text.slice(-MAX_PREVIOUS_CHARS)}`);
  return `Previous messages (for context):\n${lines.join('\n')}\n\nNew message to evaluate:\n${promptText}`;
}

export const buildJevRequest = (promptText, previousMessages) => ({
  state: buildState(promptText, previousMessages),
  model: 'jev-latest',
  questions: QUESTIONS,
});

// Applies pinned and availableModels to a model pick. Returns [model, note]; note is set when the pick was changed.
function allowModel(model, { currentModel, pinned, availableModels }) {
  if (model === currentModel) return [model];
  if (pinned) return [currentModel, 'pinned, kept model'];
  if (!availableModels || availableModels.includes(model)) return [model];
  const fallback = pickModelForTier(CURRENT_MODELS[model].tier, availableModels);
  if (fallback) return [fallback, `${model} not available, picked ${fallback}`];
  return [currentModel, 'recommended model not available'];
}

export function recommend(answers = {}, input = {}, saveUsage = SAVE_USAGE_MODE) {
  const { currentModel, currentEffort, currentThinking, messageCount = 0 } = input;
  const tier = answers.model_tier;
  const depth = answers.depth;
  const thinkingScore = answers.thinking?.noul;
  const keepSettings = (reason) => ({ model: currentModel, effort: currentEffort ?? null, thinking: currentThinking ?? null, shouldSwitch: false, addContextLine: true, contextLine: CONTEXT_LINE, saveUsageMode: saveUsage, reason });
  const withSwitch = (rec) => ({
    ...rec,
    // null effort/thinking means "not controllable" on that model, so it never counts as a change.
    shouldSwitch:
      rec.model !== currentModel ||
      (rec.effort !== null && rec.effort !== currentEffort) ||
      (rec.thinking !== null && rec.thinking !== currentThinking),
    contextLine: CONTEXT_LINE,
    saveUsageMode: saveUsage,
  });

  // Step A: vague message.
  if (answers.needs_context?.noul >= NOUL_YES) {
    if (messageCount > 2) return keepSettings('vague message mid-chat, kept settings');
    const [model, note] = allowModel('haiku-4.5', input);
    // Effort null / thinking off only make sense on the light model, so a blocked switch keeps everything.
    if (note && model === currentModel) return keepSettings(`vague early message, ${note}`);
    return withSwitch({ model, effort: null, thinking: false, addContextLine: true, reason: `vague early message, ${note ?? 'switched to Haiku'}` });
  }

  const reasons = [];

  // Step B: model.
  let model = currentModel;
  if (tier?.confidence >= ACT_CONFIDENCE) {
    if (saveUsage && tier.choice === 'heavy' && tier.confidence < SAVE_USAGE_HEAVY_CONFIDENCE) {
      model = pickModelForTier('standard');
      reasons.push('tier heavy but not sure enough, save usage picked standard');
    } else {
      model = pickModelForTier(tier.choice);
      reasons.push(`tier ${tier.choice}`);
    }
  } else if (OLD_MODELS[currentModel]) {
    model = currentModelForFamily(OLD_MODELS[currentModel]);
    reasons.push(`moved off old ${currentModel}`);
  }
  const [allowed, note] = allowModel(model, input);
  model = allowed;
  if (note) reasons.push(note);
  const spec = CURRENT_MODELS[model];

  // Step C: effort.
  let effort = currentEffort ?? null;
  if (spec && !spec.supportsEffort) effort = null;
  else if (depth?.confidence >= ACT_CONFIDENCE) {
    effort = effortFor(model, depth.choice, saveUsage);
    reasons.push(`depth ${depth.choice}`);
  } else if (effort === 'extra' || effort === 'max') {
    effort = effortFor(model, 'normal', saveUsage);
    reasons.push(`stepped down from ${currentEffort}`);
  }

  // Step D: thinking.
  let thinking = currentThinking ?? null;
  if (spec && !spec.thinkingToggle) thinking = null;
  else if (thinkingScore >= (saveUsage ? SAVE_USAGE_NOUL_YES : NOUL_YES)) thinking = true;
  else if (thinkingScore <= NOUL_NO) thinking = false;

  return withSwitch({ model, effort, thinking, addContextLine: false, reason: reasons.join(', ') || 'kept current settings' });
}

export class JevError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function evaluatePrompt(input) {
  const jev = await callJev(input.promptText, input.previousMessages);
  return { ...jev, recommendation: recommend(jev.answers, input) };
}

async function callJev(promptText, previousMessages) {
  let res;
  try {
    res = await fetch(JEV_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.typesafeApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildJevRequest(promptText, previousMessages)),
      signal: AbortSignal.timeout(JEV_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('Jev request failed:', err.name, err.message);
    if (err.name === 'TimeoutError') throw new JevError(504, 'jev_timeout', 'Evaluation service timed out.');
    throw new JevError(502, 'jev_unreachable', 'Evaluation service unreachable.');
  }

  if (!res.ok) {
    // Upstream body is logged, never forwarded to the client.
    console.error('Jev error:', res.status, await res.text().catch(() => ''));
    throw new JevError(502, 'jev_error', `Evaluation service error (${res.status}).`);
  }
  return res.json();
}
