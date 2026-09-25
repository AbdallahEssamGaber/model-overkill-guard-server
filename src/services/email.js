import { config } from '../config.js';

export const normalizeEmail = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

export const isValidEmail = (email) => /^[^@\s]+@[^@\s]+$/.test(normalizeEmail(email));

// Exact domain match: sub.ischooltech.com and ischooltech.com.evil are both rejected.
export function isAllowedEmail(email) {
  const parts = normalizeEmail(email).split('@');
  return parts.length === 2 && parts[0] !== '' && parts[1] === config.allowedEmailDomain;
}
