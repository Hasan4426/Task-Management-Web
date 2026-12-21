# Frontend

React/Vite frontend for accounts, shared boards, lists, workflow, cards, labels,
comments, search, live updates, Buddy, and Agile reporting using the Express and
MongoDB backend.

## Run locally

Use Node.js 26 or newer. Start MongoDB and the backend using
[the backend README](../server/README.md), then:

```bash
cd client
npm ci
npm run dev
```

Open `http://localhost:5173`. The API defaults to `http://localhost:3000`.
The dev server requires port 5173 rather than silently choosing another origin.
To override the API address, copy `.env.example` to `.env` and change
`VITE_API_BASE_URL` (empty means a same-origin API, such as the deployed Express
server or a configured local reverse proxy).
The backend's `ALLOWED_ORIGINS` must include the frontend's exact origin.
Use `localhost` consistently for local frontend and API URLs.

```bash
npm test
npm run build
npm run preview
```

Tests exercise the React UI with controlled API responses. They do not replace
the backend's real MongoDB integration tests or browser integration checks.

## Behavior

- Registration sends only name, email and password. Confirmation stays local.
- Login and registration use the real `/api/auth` endpoints and display server errors.
- With Google enabled, users can sign in with Google. Existing password users can link
  Google from **Profile settings** after confirming their current app password.
- `/me` restores the user, with explicit loading and retry states. Only a 401 clears
  the session; connection/server failures do not claim the user logged out.
- Open **Account → Profile settings** to edit your display name and preview, save, or remove
  your profile photo. Email is read-only. Refreshing restores the saved name and photo.
- **Change password** requires the current password and a new password of 8–128 Unicode
  code points. A successful change keeps the current browser signed in and expires other sessions.
- Logout handles the empty 204 response. Failed logout preserves the account and offers
  retry. Success unmounts the private screen and clears user state.
- Forms prevent concurrent submissions and honor `Retry-After`, separately for login
  and registration. An account-created/session-failed response moves to login.
- Passwords are sent unchanged, counted as Unicode code points, and never persisted.
  Session cookies belong to the backend; no token storage is used.
- Labels, error summaries, field descriptions and native controls support keyboard use.

## Shared integration points

`src/api/client.js` supplies credentialed requests and the mutation header. Future
protected features should use `apiRequest`; protected API 401s clear authentication.
Login's invalid-credential response is handled locally through `authRequest`.

`src/features/auth/AuthContext.jsx` owns session state. Keep private feature state
inside the authenticated subtree, or clear future external caches on sign-out.
The app rechecks the session on browser page restoration. Login and registration
requests are never automatically retried.

## Enable Sign in with Google

1. Create a **Web application** OAuth client and configure your app branding and audience.
   Follow Google's [web setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
2. Add `http://localhost` and `http://localhost:5173` as authorized JavaScript origins for
   development. Add the exact HTTPS frontend origin for deployment. Leave the redirect
   URI field blank for this JavaScript popup flow.
3. Set the same web client ID as `VITE_GOOGLE_CLIENT_ID` in `client/.env` and `GOOGLE_CLIENT_ID`
   in `server/.env`. Restart both development servers. Rebuild the client for deployments.

The web client ID is public. The popup asks Google to confirm the user's identity.

For an existing account, sign in with the app password, then link Google in Profile settings
to keep your boards. To verify the link, sign out and sign back in with the linked Google account.

## Manual integration checks

With the real backend running, register and log out, then log in again. Open Profile
settings, save a new display name and photo, and refresh to verify both persisted.
Remove the photo and verify that initials return. Change the password and verify that
the old password and sessions in other browsers no longer work.
Try a duplicate email and incorrect password, then exhaust the login limit.
Stop the backend to check retry behavior. Verify logout followed by Back/refresh
does not reveal the account. Confirm browser storage contains no passwords or tokens.
Create a board, invite a different registered account and verify that accepting the
invitation grants access to the board.

## Historical initial authentication verification

Verified with Node.js 26.13.1: all 10 frontend tests and the production build passed.
The 14 existing backend integration tests passed against an isolated MongoDB 8.2.6.
Headless Chrome exercised the real backend for registration, HttpOnly cookies,
refresh restoration, logout, duplicate emails, incorrect/correct passwords,
invalidated sessions, backend outage/recovery and login rate limiting. No browser
JavaScript errors were observed. Temporary test accounts and databases were removed
with the isolated test instance; these checks do not provision a development database.
