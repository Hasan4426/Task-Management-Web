# Task Management Web

Team task management project for Web Development Fall 26.

## Project structure

```text
.github/workflows/   Automated backend tests
client/
  src/
    features/       Working auth UI; boards and cards placeholders
    components/     Shared UI components (placeholder)
    api/            Shared credentialed HTTP client
  package.json
  package-lock.json
server/
  src/
    features/
      auth/         Working authentication routes and password/user helpers
      boards/       Future board feature (placeholder)
      cards/        Future card/list feature (placeholder)
    middleware/     Shared authentication middleware
    config.js
    database.js
    errors.js
    app.js
    index.js
  test/             MongoDB integration tests
  scripts/          Local environment setup
  .env.example
  package.json
  package-lock.json
```

The frontend and backend share this repository and can be deployed independently.

## Development approach

Subteams own complete features. Agree on shared database models and API contracts,
then build backend and frontend in parallel and connect each feature early.
Ahmed owns the authentication backend; Hasan owns its frontend.

## Core scope

- Accounts and profiles
- Private boards and owner-managed membership
- Lists and cards
- Card movement and reordering
- Assignments, due dates, and labels
- Comments and search
- Real-time board updates
- AI summaries of card comment threads

Optional Jira extensions include issue types, backlog and sprints, and workflow rules.

## Status

The authentication backend is implemented in `server/`. See its
[setup, API and run instructions](server/README.md).

The React authentication frontend is implemented without styling. It connects to
the backend for registration, login, session restoration and logout. See
[frontend setup and checks](client/README.md). Profile editing and the other
feature areas remain unimplemented; boards and cards folders are placeholders.

## Automated checks

`.github/workflows/backend-ci.yml` runs the client tests, production build, and backend
integration tests on Node.js 26. The backend job uses an isolated MongoDB 9.0.8
service. Checks run on pushes to `develop`, `main`, and feature/fix branches, and on
pull requests targeting `develop` or `main`.

## Deployment

Render runs one web service that serves the React build, Express API, and Socket.IO.
The [Render Blueprint](render.yaml) deploys `main` after its GitHub checks pass and
uses `/api/health` for MongoDB readiness. Test features on `develop`, keep its
database separate from the deployed database, and promote tested commits to `main`.

For the first deployment, create an Atlas Free cluster near the Render region
(Frankfurt in the Blueprint) and give the app's Atlas database user `readWrite`
on `webdev_demo`. Add the Render service's outbound IP ranges to Atlas's IP access
list. Import the Blueprint from `main` and supply `MONGODB_URI` and
`SESSION_SECRET` in Render. Generate the session secret with
`openssl rand -hex 32`. Once the service and Atlas are connected, check the health
endpoint, sign-in and session restoration, and live board updates in two browsers.
[Render and Atlas setup](https://render.com/docs/connect-to-mongodb-atlas).

The default allowed origin is the service's Render HTTPS URL. Set
`ALLOWED_ORIGINS` explicitly when adding a custom domain. To enable Google sign-in,
register the deployed HTTPS origin in Google Cloud and set the same web client ID
as `VITE_GOOGLE_CLIENT_ID` for the build and `GOOGLE_CLIENT_ID` for the server.

## Team workflow

Use short feature branches and pull requests. Decide task assignments within the team.
Create `feature/...` or `fix/...` branches from `develop`, open reviewed pull requests
back into `develop`, and promote tested milestones to `main`. Branches represent work,
not permanent per-person copies of the project.
Keep secrets and local environment files out of Git. Document actual completed contributions
for the course submission.
