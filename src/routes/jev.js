import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { evaluatePrompt, JevError } from '../services/jev.js';
import { supabase } from '../services/supabase.js';

export const jevRouter = Router();

const EFFORTS = ['low', 'medium', 'high', 'extra', 'max'];
const OUTCOMES = ['auto_switched', 'accepted', 'declined', 'skipped_missing_model', 'not_switched'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isMessage = (m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.text === 'string';

function validate({ promptText, currentModel, currentEffort, currentThinking, previousMessages, messageCount, availableModels, pinned }) {
  if (typeof promptText !== 'string' || !promptText.trim()) return 'promptText must be a non-empty string.';
  if (currentModel !== undefined && typeof currentModel !== 'string') return 'currentModel must be a string.';
  if (currentEffort !== undefined && !EFFORTS.includes(currentEffort)) return `currentEffort must be one of ${EFFORTS.join(', ')}.`;
  if (currentThinking !== undefined && typeof currentThinking !== 'boolean') return 'currentThinking must be a boolean.';
  if (previousMessages !== undefined && !(Array.isArray(previousMessages) && previousMessages.every(isMessage))) {
    return 'previousMessages must be an array of { role: "user" | "assistant", text: string }.';
  }
  if (messageCount !== undefined && !(Number.isInteger(messageCount) && messageCount >= 0)) return 'messageCount must be a non-negative integer.';
  if (availableModels !== undefined && !(Array.isArray(availableModels) && availableModels.every((m) => typeof m === 'string'))) {
    return 'availableModels must be an array of strings.';
  }
  if (pinned !== undefined && typeof pinned !== 'boolean') return 'pinned must be a boolean.';
}

// Fire and forget: never awaited by the response, errors are only logged. Never stores the prompt or previous messages.
function logDecision(id, email, body, result, latencyMs) {
  const { answers = {}, recommendation: rec } = result;
  supabase
    .from('decisions')
    .insert({
      id,
      user_email: email,
      message_count: body.messageCount,
      current_model: body.currentModel,
      current_effort: body.currentEffort,
      current_thinking: body.currentThinking,
      pinned: body.pinned === true,
      tier: answers.model_tier?.choice,
      depth: answers.depth?.choice,
      tier_confidence: answers.model_tier?.confidence,
      depth_confidence: answers.depth?.confidence,
      thinking_noul: answers.thinking?.noul,
      needs_context_noul: answers.needs_context?.noul,
      recommended_model: rec.model,
      recommended_effort: rec.effort,
      recommended_thinking: rec.thinking,
      should_switch: rec.shouldSwitch,
      add_context_line: rec.addContextLine,
      reason: rec.reason,
      save_usage_mode: rec.saveUsageMode,
      latency_ms: latencyMs,
    })
    .then(({ error }) => { if (error) throw error; })
    .catch((err) => console.error('Decision insert failed:', err.message));
}

jevRouter.post('/evaluate', requireAuth, async (req, res) => {
  const body = req.body ?? {};
  const message = validate(body);
  if (message) return res.status(400).json({ error: 'invalid_prompt', message });
  let result;
  const start = Date.now();
  try {
    result = await evaluatePrompt(body);
  } catch (err) {
    if (!(err instanceof JevError)) throw err;
    return res.status(err.status).json({ error: err.code, message: err.message });
  }
  const decisionId = crypto.randomUUID();
  logDecision(decisionId, req.user.email, body, result, Date.now() - start);
  res.json({ ...result, decisionId });
});

jevRouter.post('/outcome', requireAuth, async (req, res) => {
  const { decisionId, outcome } = req.body ?? {};
  if (typeof decisionId !== 'string' || !UUID.test(decisionId)) {
    return res.status(400).json({ error: 'invalid_outcome', message: 'decisionId must be a uuid.' });
  }
  if (!OUTCOMES.includes(outcome)) {
    return res.status(400).json({ error: 'invalid_outcome', message: `outcome must be one of ${OUTCOMES.join(', ')}.` });
  }
  const { data, error } = await supabase
    .from('decisions')
    .update({ outcome })
    .eq('id', decisionId)
    .eq('user_email', req.user.email)
    .select('id');
  if (error) throw error;
  // Same answer for "missing" and "someone else's", so ids can't be probed.
  if (!data.length) return res.status(404).json({ error: 'decision_not_found', message: 'Decision not found.' });
  res.json({ ok: true });
});
