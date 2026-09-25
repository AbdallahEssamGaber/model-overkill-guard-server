# model-overkill-guard-server

Express proxy between the browser extension and the TypeSafe Jev API. Users sign in with an emailed 6-digit code (Supabase Auth, `@ischooltech.com` only). The server issues its own 4-month JWT and forwards prompts to Jev. The Jev key never leaves the server.

## Install

Requires Node 20.6+.

```bash
npm install
```

## Environment variables

| Name | Purpose |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (server only) |
| `JWT_SECRET` | Secret for signing our JWTs. Generate with `openssl rand -base64 48` |
| `TYPESAFE_API_KEY` | TypeSafe Jev API key |
| `ALLOWED_EMAIL_DOMAIN` | Exact email domain allowed to sign in: `ischooltech.com` |
| `EXTENSION_ORIGIN` | Only CORS origin allowed, e.g. `chrome-extension://<extension-id>` |
| `PORT` | Optional, defaults to 3000 (Render sets it automatically) |

The server refuses to start if any of the required variables is missing.

## Supabase setup (required once)

Supabase creates, stores, expires and checks the codes itself. This server never stores an OTP. It forwards the email to `signInWithOtp` and the code to `verifyOtp`, and Supabase answers valid or invalid/expired. Codes are single-use.

In the Supabase dashboard:

1. **Authentication → Email Templates → Magic Link**: put `{{ .Token }}` in the template. The default template sends a link, not a code.
2. **Authentication → Providers → Email**:
   - **Email OTP Expiration**: how long a code stays valid, in seconds. Default is 3600 (1 hour). Set it to e.g. `300` for 5 minutes.
   - **Email OTP Length**: keep it at `6`, because `/auth/verify-otp` expects exactly 6 digits.
3. **Authentication → Rate Limits**: Supabase also enforces its own limits. By default an email can request a new code at most once every 60 seconds; this server returns that as a 429. Supabase also caps token verifications per IP, and every request comes from this server's single IP.
4. **Custom SMTP** (Project Settings → Authentication → SMTP): Supabase's built-in email sender only allows a few emails per hour and is meant for testing only. Configure your own SMTP provider before real use.

## Run locally

```bash
cp .env.example .env   # fill in values
npm run dev            # node --watch --env-file=.env
npm test               # node:test, no network needed
```

## API

| Route | Auth | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /health` | no | – | `200 OK` | – |
| `POST /auth/request-otp` | no | `{ email }` | `{ ok: true }` | 400 `invalid_email`, 403 `email_domain_not_allowed`, 429 `too_many_requests`, 502 `otp_send_failed` |
| `POST /auth/verify-otp` | no | `{ email, code }` | `{ token }` | 400 `invalid_code_format`, 401 `invalid_or_expired_code`, 403, 429 |
| `POST /jev/evaluate` | Bearer JWT | `{ promptText, currentModel?, currentEffort?, currentThinking?, previousMessages?, messageCount?, availableModels?, pinned? }` | Jev response body (`answers`, `model`, `usage`) plus `recommendation` (`model`, `effort`, `thinking`, `shouldSwitch`, `addContextLine`, `contextLine`, `reason`) and `decisionId` (always set; the row is written in the background, so it may be missing if logging failed) | 400 `invalid_prompt`, 401 `missing_token` / `invalid_token` / `token_expired`, 502 `jev_error` / `jev_unreachable`, 504 `jev_timeout` (after 3s) |
| `POST /jev/outcome` | Bearer JWT | `{ decisionId, outcome }`, outcome one of `auto_switched`, `accepted`, `declined`, `skipped_missing_model`, `not_switched` | `{ ok: true }` | 400 `invalid_outcome`, 401, 404 `decision_not_found` (missing or another user's) |

Rate limits are in memory, per email: 5 code requests per hour and 10 verify attempts per hour.

```bash
curl -X POST localhost:3000/auth/request-otp -H 'Content-Type: application/json' -d '{"email":"you@ischooltech.com"}'
curl -X POST localhost:3000/auth/verify-otp  -H 'Content-Type: application/json' -d '{"email":"you@ischooltech.com","code":"123456"}'
curl -X POST localhost:3000/jev/evaluate     -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" -d '{"promptText":"Write a haiku"}'
```

## Deploy on Render (always-on)

1. **New → Web Service**, connect this repo.
2. Runtime **Node**, Build command `npm install`, Start command `npm start`.
3. Instance type: any **paid** type (Starter or above). Free web services spin down when idle; paid ones stay on.
4. **Advanced → Health Check Path**: `/health`.
5. **Environment**: add every variable from the table above (not `PORT`).
6. Deploy. Put the Render URL into the extension, and the extension's `chrome-extension://<id>` into `EXTENSION_ORIGIN`.

Run a single instance. The rate limiter keeps its counts in memory, so with several instances each one counts separately.
