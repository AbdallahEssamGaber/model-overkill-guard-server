import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { evaluatePrompt, JevError } from '../services/jev.js';

export const jevRouter = Router();

const EFFORTS = ['low', 'medium', 'high', 'extra', 'max'];
const isMessage = (m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.text === 'string';

function validate({ promptText, currentModel, currentEffort, currentThinking, previousMessages, messageCount }) {
  if (typeof promptText !== 'string' || !promptText.trim()) return 'promptText must be a non-empty string.';
  if (currentModel !== undefined && typeof currentModel !== 'string') return 'currentModel must be a string.';
  if (currentEffort !== undefined && !EFFORTS.includes(currentEffort)) return `currentEffort must be one of ${EFFORTS.join(', ')}.`;
  if (currentThinking !== undefined && typeof currentThinking !== 'boolean') return 'currentThinking must be a boolean.';
  if (previousMessages !== undefined && !(Array.isArray(previousMessages) && previousMessages.every(isMessage))) {
    return 'previousMessages must be an array of { role: "user" | "assistant", text: string }.';
  }
  if (messageCount !== undefined && !(Number.isInteger(messageCount) && messageCount >= 0)) return 'messageCount must be a non-negative integer.';
}

jevRouter.post('/evaluate', requireAuth, async (req, res) => {
  const body = req.body ?? {};
  const message = validate(body);
  if (message) return res.status(400).json({ error: 'invalid_prompt', message });
  try {
    res.json(await evaluatePrompt(body));
  } catch (err) {
    if (!(err instanceof JevError)) throw err;
    res.status(err.status).json({ error: err.code, message: err.message });
  }
});
