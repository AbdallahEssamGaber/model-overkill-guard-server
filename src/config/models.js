// The only place model data lives.
// Prices are USD per million tokens, from Anthropic's official pricing page, verified September 2026.

// The only models we ever recommend.
export const CURRENT_MODELS = {
  'haiku-4.5': { family: 'haiku', tier: 'light', input: 1, output: 5, supportsEffort: false, thinkingToggle: true },
  'sonnet-5': { family: 'sonnet', tier: 'standard', input: 2, output: 10, supportsEffort: true, thinkingToggle: true },
  // thinkingToggle false: thinking is always on.
  'opus-5.5': { family: 'opus', tier: 'heavy', input: 4, output: 20, supportsEffort: true, thinkingToggle: false },
};

// Never recommended, only recognized so we can move users off them.
export const OLD_MODELS = {
  'sonnet-4.6': 'sonnet',
  'opus-3': 'opus',
  'opus-4.6': 'opus',
  'opus-4.7': 'opus',
  'opus-4.8': 'opus',
  'opus-5': 'opus',
};

// Depth to effort, per model. Never "extra" or "max": per Anthropic's docs, extra is for
// long agentic runs and max adds big cost for small gains.
export const EFFORT_MAP = {
  'sonnet-5': { quick: 'low', normal: 'medium', deep: 'high' },
  'opus-5.5': { quick: 'low', normal: 'medium', deep: 'high' },
  'haiku-4.5': null,
};

// --- Save usage ---
// One shared seat, so bias every decision toward lower usage. Set to false to go back to normal thresholds.
export const SAVE_USAGE_MODE = true;
// Overrides EFFORT_MAP entries while save usage mode is on.
export const SAVE_USAGE_EFFORT_MAP = {
  'sonnet-5': { deep: 'medium' },
  'opus-5.5': { deep: 'medium' },
};

const cheapest = (ids) => ids.sort((a, b) => CURRENT_MODELS[a].input + CURRENT_MODELS[a].output - (CURRENT_MODELS[b].input + CURRENT_MODELS[b].output))[0];

// allowed: optional list of model ids to pick from. Returns undefined if none fits.
export const pickModelForTier = (tier, allowed) =>
  cheapest(Object.keys(CURRENT_MODELS).filter((id) => CURRENT_MODELS[id].tier === tier && (!allowed || allowed.includes(id))));

export const currentModelForFamily = (family) => cheapest(Object.keys(CURRENT_MODELS).filter((id) => CURRENT_MODELS[id].family === family));

export const effortFor = (modelId, depth, saveUsage = SAVE_USAGE_MODE) =>
  (saveUsage && SAVE_USAGE_EFFORT_MAP[modelId]?.[depth]) || (EFFORT_MAP[modelId]?.[depth] ?? null);
