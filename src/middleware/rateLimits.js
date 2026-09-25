import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { normalizeEmail } from '../services/email.js';

// ponytail: in-memory store, fine for one Render instance; use a Redis store if you scale out.
const perEmail = (limit, windowMs) =>
  rateLimit({
    windowMs,
    limit,
    keyGenerator: (req) => normalizeEmail(req.body?.email) || ipKeyGenerator(req.ip),
    handler: (req, res) =>
      res.status(429).json({ error: 'too_many_requests', message: 'Too many attempts, try again later.' }),
  });

export const requestOtpLimiter = perEmail(5, 60 * 60 * 1000);
// Caps code guessing per email.
export const verifyOtpLimiter = perEmail(10, 60 * 60 * 1000);
