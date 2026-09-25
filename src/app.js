import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { authRouter } from './routes/auth.js';
import { jevRouter } from './routes/jev.js';

export const app = express();

app.set('trust proxy', 1); // Render sits behind one proxy; needed for correct req.ip
app.use(cors({ origin: config.extensionOrigin }));
app.use(express.json({ limit: '100kb' }));

app.get('/health', (req, res) => res.sendStatus(200));
app.use('/auth', authRouter);
app.use('/jev', jevRouter);

app.use((req, res) => res.status(404).json({ error: 'not_found' }));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
  console.error(err);
  res.status(500).json({ error: 'internal_error' });
});
