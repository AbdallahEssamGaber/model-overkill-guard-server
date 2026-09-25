import { Router } from 'express';
import { config } from '../config.js';
import { supabase } from '../services/supabase.js';
import { signToken } from '../services/token.js';
import { normalizeEmail, isValidEmail, isAllowedEmail } from '../services/email.js';
import { requestOtpLimiter, verifyOtpLimiter } from '../middleware/rateLimits.js';

export const authRouter = Router();

// Returns true if it already sent an error response.
function rejectEmail(res, email) {
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'invalid_email', message: 'A valid email is required.' });
    return true;
  }
  if (!isAllowedEmail(email)) {
    res.status(403).json({
      error: 'email_domain_not_allowed',
      message: `Only @${config.allowedEmailDomain} emails are allowed.`,
    });
    return true;
  }
  return false;
}

authRouter.post('/request-otp', requestOtpLimiter, async (req, res) => {
  const { email } = req.body ?? {};
  if (rejectEmail(res, email)) return;

  const { error } = await supabase.auth.signInWithOtp({
    email: normalizeEmail(email),
    options: { shouldCreateUser: true },
  });
  if (error) {
    console.error('signInWithOtp failed:', error.status, error.message);
    if (error.status === 429) {
      return res.status(429).json({ error: 'too_many_requests', message: 'Wait a minute before requesting another code.' });
    }
    return res.status(502).json({ error: 'otp_send_failed', message: 'Could not send the code.' });
  }
  res.json({ ok: true });
});

authRouter.post('/verify-otp', verifyOtpLimiter, async (req, res) => {
  const { email, code } = req.body ?? {};
  if (rejectEmail(res, email)) return;
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'invalid_code_format', message: 'Code must be 6 digits.' });
  }

  const normalized = normalizeEmail(email);
  const { error } = await supabase.auth.verifyOtp({ email: normalized, token: code, type: 'email' });
  if (error) {
    return res.status(401).json({ error: 'invalid_or_expired_code', message: 'Code is wrong or expired.' });
  }
  res.json({ token: signToken(normalized) });
});
