import { verifyToken } from '../services/token.js';

export function requireAuth(req, res, next) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'missing_token', message: 'Authorization: Bearer <token> required.' });
  }
  try {
    req.user = { email: verifyToken(token).email };
    next();
  } catch (err) {
    const expired = err.name === 'TokenExpiredError';
    res.status(401).json({
      error: expired ? 'token_expired' : 'invalid_token',
      message: expired ? 'Session expired, sign in again.' : 'Invalid token.',
    });
  }
}
