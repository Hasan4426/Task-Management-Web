# Backend

Node.js 26, Express, Socket.IO and MongoDB. Provides authentication, profiles, boards, membership, lists, workflow, cards, comments, AI assistance and Agile reports.

## Source layout

```text
src/
  features/
    auth/
      auth.routes.js  Registration, login, logout and current-user routes
      auth.user.js    Public user serialization and database projection
      google-identity.js Google ID token verification and single-use challenges
      password.js     Salted password hashing and verification
      profile-photo.js Profile photo size, type and dimension validation
    ai/
      comment-summary.routes.js  On-demand card comment summary endpoint and input budgeting
      groq.provider.js           Groq OpenAI-compatible chat completions adapter
      summary.prompt.js          Fixed system prompt and JSON comment serialization
      summary.quota.js           In-memory per-user rate limit and in-flight lock
    boards/           Board, member and invitation routes
    cards/            Card, label, assignee and comment routes
    lists/            List creation, ordering, limits and deletion
    statuses/         System and custom statuses
    chat/             Buddy board assistant routes
    agile/            Sprint planning, history and reporting
  models/             Mongoose domain models
  rag/                Card embeddings, indexing, retrieval and prompts
  middleware/
    auth.js           Current-user authentication middleware
    boardAccess.js    Board membership and ownership checks
  app.js              Express/session assembly and feature mounting hook
  config.js           Environment validation and shared session settings
  database.js         Shared MongoDB client and indexes
  errors.js           Shared API errors and redacted logging
  index.js            HTTP startup and graceful shutdown
  routes.js           Mounts the board-scoped feature routers
test/
  auth.test.js        Authentication and profile integration tests
  boards.test.js      Board, membership and invitation integration tests
  ...                 Lists, realtime, summaries, Agile and feature tests
scripts/
  setup-env.js        Private local environment generation
```

Feature modules share the database connection and application. Add new feature
routers through the mounting hook below; avoid separate servers or user models per feature.

## Start locally

From this repository's root:

```bash
cd server
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run setup:env
npm run dev
```

The install command skips optional GPU runtime downloads; the CPU runtime is included.

`setup:env` creates a private `.env` with a random session secret. It never overwrites an existing file. `.env` is ignored by Git. Run these commands on your own machine.

Start a local MongoDB service or configure an accessible development MongoDB URI.
Sprint planning requires MongoDB transactions, supported by Atlas or a local
replica set. A standalone MongoDB server supports ordinary board work.

The server listens at `http://127.0.0.1:3000`. A frontend at `http://localhost:5173` should call `http://localhost:3000` consistently and include credentials. Check readiness at `/api/health`. Use `npm start` to run without automatic restart; Ctrl+C closes the server and MongoDB connection.

## Authentication API

| Method | Endpoint | Input | Success |
|---|---|---|---|
| POST | `/api/auth/register` | JSON: `name`, `email`, `password` | 201 `{user}` and session cookie |
| POST | `/api/auth/login` | JSON: `email`, `password` | 200 `{user}` and session cookie |
| POST | `/api/auth/google/challenge` | JSON: `mode` is `signin` or `link` | 200 `{nonce}` |
| POST | `/api/auth/google` | JSON: `credential` | 200 `{user}` and session cookie |
| GET | `/api/auth/me` | None | 200 `{user}` or 401 when signed out |
| PATCH | `/api/auth/me` | JSON object with `name` only | 200 `{user}` with the saved name or 401 when signed out |
| PATCH | `/api/auth/me/photo` | JSON: `photo` with a JPEG data URL or `null` to remove | 200 `{user}` |
| PATCH | `/api/auth/me/password` | JSON: `currentPassword`, `newPassword` | 204 with a renewed session cookie |
| POST | `/api/auth/me/google` | JSON: `credential`, `currentPassword` | 200 `{user}` with Google linked |
| POST | `/api/auth/logout` | None | 204, invalidates current session |
| GET | `/api/health` | None | 200 `{"status":"ok"}` or 503 |

Public users contain `id`, `name`, `email` and ISO `createdAt`. Authentication responses that return the signed-in user also include `photo` as a JPEG data URL when set. Errors use
`{error:{code,message,fields?}}`, where optional `fields` maps field names to error strings.
Names are trimmed and must contain 1–80 well-formed Unicode code points. Registration trims and lowercases email addresses and requires them to be unique.
Passwords must contain 8–128 Unicode code points and are never trimmed. Unexpected fields are rejected.

### Google sign-in

Set `GOOGLE_CLIENT_ID` to the same web OAuth client ID configured on the frontend. With no client ID, the Google routes return 404 `GOOGLE_SIGN_IN_DISABLED`.

Obtain a challenge through `POST /api/auth/google/challenge` and pass its nonce to Google Identity Services when requesting an ID token. Use the same app session to submit the credential. Challenges expire in ten minutes and can be consumed only once. The `link` mode requires an existing authenticated app session.

Google sign-in uses Google's stable account identifier. If the Google email matches an existing app account, sign in with that account's password and link Google from Profile settings. Linking requires the current password, preserves the account's email and boards, and associates one Google account. New Google-only users need a Gmail or Google Workspace address.

Auth responses include `googleLinked: true` for linked users and `hasPassword: false` for users who sign in only with Google.

### Profile and session operations

`PATCH /api/auth/me` updates the display name for the account identified by the session. Email is read-only. Subsequent `GET /api/auth/me` requests return the saved name. An invalid name returns 400 `VALIDATION_ERROR` with a `fields.name` message.

`PATCH /api/auth/me/photo` accepts a JPEG up to 256 KiB and 512 pixels per side. The web client reduces and converts the selected image before uploading it. Send `null` to delete the stored photo. After removal, responses omit `photo`.

`PATCH /api/auth/me/password` checks the current password and requires a different password that follows the registration rules. A successful change replaces the current cookie and invalidates all earlier sessions. An incorrect current password returns 400 `INVALID_CURRENT_PASSWORD` with `fields.currentPassword`. A simultaneous change can return 409 `PASSWORD_ALREADY_CHANGED`. If the password was saved but the replacement session could not be established, 401 `PASSWORD_CHANGED_LOGIN_REQUIRED` directs the user to sign in with the new password.

Browser requests must use `credentials: 'include'`; mutations must include
`X-Requested-With: XMLHttpRequest`. Registration, login and profile updates also require `Content-Type: application/json`.
The general body limit is 8 KiB. The photo route has a separate limit for its base64-encoded image; Buddy chat accepts up to 80 KiB of JSON. Session cookies are HttpOnly; do not store tokens in browser storage.
Sessions last up to seven days from authentication, and logout affects only the current session.

Per IP, each 15-minute window allows 5 registration attempts, 10 login attempts, 10 password-change attempts, and 20 photo-update attempts.
Handle 429 using `Retry-After`. A 401 from `/me` means signed out; network/500 errors require retry.
A registration 503 with `ACCOUNT_CREATED_LOGIN_REQUIRED` means the account exists but its session
could not be saved; use login after recovery. Duplicate emails return 409 `EMAIL_IN_USE`.

## Boards and invitations

The signed-in user's boards are available at `/api/boards`. Board members can
view and edit board details. The owner can delete the board, manage invitations
and remove other members. Non-owner members can leave a board.

Owners invite by email address under `/api/boards/:boardId/invitations`. Invitees
view and respond to invitations under `/api/invitations`. The recipient's signed-in
email identifies which invitations they can act on.

Further contracts are in the [boards API](../docs/api/boards.openapi.yaml),
[membership API](../docs/api/invitations-members.openapi.yaml),
[work management API](../docs/api/work-management.md), and [Agile documentation](../docs/agile.md).

## AI comment summaries

| Method | Endpoint | Input | Success |
|---|---|---|---|
| POST | `/api/boards/:boardId/cards/:cardId/comment-summary` | None (reads saved comments from MongoDB) | 200 `{summary, truncated}` |

Requires an authenticated board member (`X-Requested-With: XMLHttpRequest` and session cookie). Any request body is ignored; the server loads up to the 50 newest comments (within 12,000 Unicode characters) in chronological order for that card only.

- **Empty thread:** returns 200 `{"summary": null, "truncated": false}` without calling the AI provider or consuming quota.
- **Long thread:** keeps the newest comments within budget, sends them oldest-first, and returns `"truncated": true`.
- **Disabled / missing key:** when both `AI_SUMMARY_API_KEY` and `GROQ_API_KEY` are blank, a nonempty-thread request returns 503 `AI_SUMMARY_UNAVAILABLE`; all other board, card, and comment features remain unaffected.
- **Access errors:** unauthenticated requests return 401 `UNAUTHENTICATED`; outsiders, removed members, cross-board cards, or malformed IDs return 404 (`BOARD_NOT_FOUND` or `CARD_NOT_FOUND`).
- **Limits & failures:** defaults to 5 provider-backed requests per user per 15 minutes and one in-flight generation per user (429 `RATE_LIMITED` or `SUMMARY_IN_PROGRESS` with `Retry-After`). Provider timeouts return 504 `AI_SUMMARY_TIMEOUT`; upstream overload returns 503 `AI_SUMMARY_BUSY`; other upstream/empty-output failures return 502 `AI_SUMMARY_FAILED`.
- **Outbound data:** only comment author display names, ISO timestamps, and comment text are sent to Groq (`https://api.groq.com/openai/v1/chat/completions`). Emails, session data, internal IDs, and other cards/boards are never sent.

## Buddy board assistant

The board assistant accepts questions and limited conversational history at
`POST /api/boards/:boardId/chat`. See the [Buddy API contract](../docs/api/work-management.md#buddy-board-assistant).

Buddy uses the local Xenova/all-MiniLM-L6-v2 embedding model with pinned 8-bit weights
and Transformers.js CPU inference to rank card
chunks, obtains current board details from MongoDB, and sends relevant context
to the configured Groq model. The embedding model loads lazily and may need to
download on first use. On a small instance, monitor memory and startup latency
during initial indexing and chat.

Card creation and editing trigger background indexing. Existing embeddings from the
previous runtime remain comparable because the model and vector dimensions are retained.
A deliberate reindex refreshes all vectors with the current tokenizer. To index existing cards,
run `npm run index:cards` from this directory against your selected development
or test database. The indexer writes card chunks to MongoDB and removes orphaned
chunks. Use the configured production database only for deliberate maintenance.

## Configuration

Environment variables override `.env` values. The example file contains development defaults and an empty secret; run `setup:env` instead of deploying the example unchanged.

| Variable | Development default / meaning |
|---|---|
| `NODE_ENV` | `development`; also accepts `test` or `production` |
| `HOST` | `127.0.0.1`; change explicitly if a container needs a different bind address |
| `PORT` | `3000`, integer 1–65535 |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017`; required explicitly in production |
| `MONGODB_DB` | `webdev_auth`; required explicitly in production |
| `SESSION_SECRET` | Required, at least 32 bytes; production requires a random 32-byte secret encoded as 64 hex characters |
| `ALLOWED_ORIGINS` | `http://localhost:5173` locally; defaults to `RENDER_EXTERNAL_URL` on Render in production; otherwise set exact HTTPS origins explicitly in production |
| `SESSION_COOKIE_SECURE` | `false` locally; defaults to and must be `true` in production |
| `SESSION_COOKIE_SAME_SITE` | `lax`; accepts `strict` or `none`; `none` requires Secure |
| `TRUST_PROXY` | `false`, `1` for Render's single proxy hop, or a comma-separated list of exact trusted proxy IP addresses |
| `SERVE_CLIENT` | `false`; set `true` to serve the compiled React frontend |
| `GOOGLE_CLIENT_ID` | Optional Google OAuth web client ID. Enables Google sign-in and profile linking. |
| `AI_SUMMARY_PROVIDER` | `groq` (default). |
| `GROQ_API_KEY` | Optional server-side Groq API key used by both Buddy and summaries. Never prefix with `VITE_`. |
| `AI_SUMMARY_API_KEY` | Optional override for summaries and fallback for Buddy. If both keys are empty, AI features are disabled without affecting startup. |
| `AI_SUMMARY_MODEL` | `openai/gpt-oss-20b` (default); any valid Groq chat model identifier. |
| `AI_SUMMARY_TIMEOUT_MS` | `15000` (default), integer 1000–60000 ms. |
| `AI_SUMMARY_MAX_OUTPUT_TOKENS` | `400` (default), integer 50–2000 tokens. |
| `AI_SUMMARY_RATE_LIMIT` | `5` (default), integer 1–1000 provider-backed requests per user per window. |
| `AI_SUMMARY_RATE_WINDOW_MINUTES` | `15` (default), integer 1–1440 minutes. |
| `AI_CHAT_MODEL` | Defaults to the configured summary model. |
| `AI_CHAT_TIMEOUT_MS` | 60000 (default), integer 1000–120000 ms. |
| `AI_CHAT_MAX_OUTPUT_TOKENS` | 800 (default), integer 50–4000 tokens. |
| `AI_CHAT_RATE_LIMIT` | 20 (default), integer 1–1000 requests per user per window. |
| `AI_CHAT_RATE_WINDOW_MINUTES` | 15 (default), integer 1–1440 minutes. |

Keep the signing secret stable across restarts so existing sessions continue working. Changing it invalidates existing cookies. Configuration validates the format, but cannot prove randomness. Keep secrets outside Git and never paste them into chat.

## Run tests

```bash
npm test
npm audit --audit-level=low
```

The suites use separate randomly named test databases and drop them afterward. They require real MongoDB and loopback networking. To use another **dedicated test deployment**, set `TEST_MONGODB_URI`:

```bash
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
```

Do not point tests at production. Tests cover authentication, profile persistence, board access, invitations,
list/card operations, realtime, AI route contracts, and API protections. Use a
replica set to exercise the sprint transaction test; it skips on standalone MongoDB.

## Add a protected feature route

Register feature routes through `registerRoutes` so they are mounted before the final 404/error handlers:

```js
import { createApp } from './src/app.js';

const app = createApp({
  config,
  database,
  registerRoutes(app) {
    app.get('/api/example', app.locals.requireAuth, (req, res) => {
      // req.user = { id, name, email, createdAt }
      res.json({ userId: req.user.id });
    });
  },
});
```

`app.locals.requireAuth` includes session loading and current-user verification. The lower-level `requireAuth` export from `src/middleware/auth.js` assumes a session has already been loaded; use the composed helper for feature routes. `database` comes from `connectDatabase(config)` and `config` from `loadConfig(env)`.

For JSON mutations, add an appropriately bounded `express.json()` parser to the feature router. Global `/api` middleware already enforces the allowed Origin, required mutation header, production HTTPS checks, CORS and no-store caching. Authenticate and enforce the feature's ownership/membership rules before accessing private resources. Never trust an arbitrary user ID in a request body.

## Deployment boundaries

The supported initial topology is one Node process. Rate-limit counters are in memory and reset on restart; use a shared store before multiple workers/replicas. Sessions persist in MongoDB.

The entrypoint listens over HTTP behind an HTTPS reverse proxy. Configure
`TRUST_PROXY` with the proxy IP addresses or use `1` for Render's single-proxy
setup. The proxy must overwrite forwarding headers and restrict direct access
around it. Set `SERVE_CLIENT=true` to serve the compiled React frontend from the
same origin. See the [deployment instructions](../README.md#deployment) for Atlas
and the Render configuration.

Email verification, password recovery and two-factor authentication are outside this version's scope.
