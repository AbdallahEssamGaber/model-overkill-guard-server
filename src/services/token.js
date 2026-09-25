import jwt from 'jsonwebtoken';
import { config } from '../config.js';

const TOKEN_TTL = '120d'; // ~4 months

export const signToken = (email) =>
  jwt.sign({ email }, config.jwtSecret, { algorithm: 'HS256', expiresIn: TOKEN_TTL });

// Throws TokenExpiredError / JsonWebTokenError on failure.
export const verifyToken = (token) => jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
