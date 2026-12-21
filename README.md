# Task Management Web

A collaborative task management application for Web Development Fall 26. The React
client and Node.js API organize work on shared Kanban boards, with Jira-inspired
workflow and Agile reporting features.

## Implemented features

- Password registration and sign-in, persistent sessions, optional Google sign-in
  and account linking, and profile name, photo, and password updates.
- Private boards, personal stars, archive/restore, templates, activity history,
  invitations, and owner-managed membership.
- Ordered lists, built-in and custom statuses, configurable workflow transitions,
  and column limits.
- Task, story, bug and subtask cards with ranked drag-and-drop movement, assignees,
  labels, priority, due dates, descriptions, and comments.
- Global board/card search and in-board card filtering.
- Socket.IO live updates and access revocation when a member is removed.
- Groq-powered comment summaries and Buddy, a board assistant that retrieves
  relevant card details using locally generated embeddings.
- Story points, sprint planning, immutable completed sprint reports, burndown and
  velocity.
- Responsive board and account interfaces, light/dark themes, notifications,
  member sharing dialogs and board navigation.

## Project layout

```text
client/                    React + Vite frontend
  src/api/                 Credentialed HTTP and realtime clients
  src/features/            Auth, boards, lists, cards, Buddy and Agile reporting
server/                    Express API and Socket.IO server
  src/features/            Feature routers and business logic
  src/models/              Mongoose collections
  src/rag/                 Buddy indexing, embeddings, retrieval and prompts
  src/middleware/          Authentication and board authorization
  test/                    MongoDB integration and API tests
docs/                      API contracts, schemas and team contributions
.github/workflows/         Application CI
render.yaml                Render service configuration
```

## Local setup

Install Node.js 26 (the production and CI version is 26.14.0), npm and MongoDB.
A standalone local MongoDB supports ordinary board features. Use a MongoDB
replica set or Atlas to run sprint transactions and their integration tests.

Start MongoDB, then open two terminals from the repository root.

**Backend**

```bash
cd server
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run setup:env
npm run dev
```

The install command skips optional GPU runtime downloads because Buddy uses CPU inference.
The helper creates a local `.env` with a random session secret and preserves any
existing file. Edit it to select your MongoDB URI and database. The API listens
on port 3000. `http://localhost:3000/api/health` should return `{"status":"ok"}`.

**Frontend**

```bash
cd client
npm ci
npm run dev
```

Open `http://localhost:5173`. Set `VITE_API_BASE_URL` in `client/.env` only if
using another API origin, and ensure the server's `ALLOWED_ORIGINS` contains the
frontend's exact origin.

Enable Google sign-in by configuring the web OAuth client and setting the same
client ID in both apps (`GOOGLE_CLIENT_ID` on the server and
`VITE_GOOGLE_CLIENT_ID` on the client). Follow the
[frontend Google setup instructions](client/README.md#enable-sign-in-with-google).

To enable Buddy and comment summaries, set `GROQ_API_KEY` in the **server**
environment. Either Groq key variable enables both features. The summaries-specific
key takes precedence for summaries and the general key takes precedence for Buddy
if both are set. See the [server configuration](server/README.md#configuration).
The Buddy embedding model is loaded on demand and may take time to initialize
on the first request. Never place database or AI credentials in client variables
or Git. To rebuild the card embedding index for a selected development/test
database, run `npm run index:cards --prefix server` after configuring its environment.

## Verification

Run the checks from the repository root.

```bash
npm test --prefix client
npm run build --prefix client
npm test --prefix server
```

The server tests use dedicated temporary test databases, so run them only against
a development/test MongoDB deployment. Set `TEST_MONGODB_URI` to an isolated
replica set to exercise the transaction-specific sprint test. CI runs both test
suites and the frontend production build for `develop`, `main`, feature/fix
branches and pull requests targeting `develop` or `main`.

### Manual integration checks

1. Register or sign in, refresh, and verify the session and profile persist.
2. Create a board, invite another registered account and accept its invitation.
   Verify a third account cannot open the board or its private API resources.
3. Open the board in two browsers. Create, drag and reorder cards, add labels,
   change assignees, and verify the updates appear in both sessions.
4. Add comments, generate a summary and ask Buddy about the board.
5. Configure statuses and a workflow, then verify an invalid transition is rejected.
   On replica-set MongoDB, estimate a task and exercise the sprint reports.
6. Remove the member and verify the board closes in that session and subsequent
   private requests fail. Verify archive/restore and owner-only actions.

## Deployment

Render serves the compiled React app, Express API and Socket.IO from one HTTPS
origin. The [Render Blueprint](render.yaml) deploys `main` after GitHub checks pass
and uses `/api/health` for MongoDB readiness.

Create a MongoDB Atlas cluster, grant the deployment user access to the selected
database (the Blueprint uses `webdev_demo`), and allow the Render service's outbound
addresses in Atlas. Supply `MONGODB_URI` and a random session secret to Render.
Generate the latter with `openssl rand -hex 32`. Production uses secure session
cookies behind the configured reverse proxy.

For AI, configure `GROQ_API_KEY` on Render. For Google sign-in, register the deployed
HTTPS origin in Google Cloud and configure both client ID variables in Render
before building the frontend. When using a custom domain, set `ALLOWED_ORIGINS`
explicitly. The default Render origin is inferred from `RENDER_EXTERNAL_URL`.

See [Render and Atlas setup](https://render.com/docs/connect-to-mongodb-atlas).
After release, verify health, sign-in, Socket.IO and AI in the deployed app using
non-sensitive test data.

## Documentation

| Area | Document |
| --- | --- |
| Backend configuration and authentication API | [Server README](server/README.md) |
| Client setup and Google sign-in | [Client README](client/README.md) |
| Boards, activity and templates API | [Boards OpenAPI](docs/api/boards.openapi.yaml) |
| Invitations, members, search and realtime API | [Membership OpenAPI](docs/api/invitations-members.openapi.yaml) |
| Lists, statuses, cards, labels, comments and AI API | [Feature endpoints](docs/api/work-management.md) |
| Sprint planning and reports | [Agile API and design](docs/agile.md) |
| Database collections and relationships | [Unified schema](docs/schema/database.md) |
| Board and activity schema details | [Boards schema](docs/schema/boards.md) |
| Membership and invitation schema details | [Membership schema](docs/schema/invitations-members.md) |

## Team contributions

- [Ahmed Haggag](docs/contributions/ahmed.md)
- [Hasan](docs/contributions/hasan.md)
- [Sama](docs/contributions/sama.md)
- [Toqa Yehia](docs/contributions/toqa.md)
- [Hla](docs/contributions/hla.md)
- [Malak Ahmed](docs/contributions/malak.md)

Work is integrated through `develop` and a tested release is promoted to `main`.
