# Contributions – Sama (GitHub: Elsamasemo)

**Area:** Batch B part 2, board **members & invitations** (backend + frontend). Toqa owns Batch B part 1, **boards**.
Also built **board and card search** and **real-time board updates**.

## Backend
- **Invitations and members API** (`server/src/features/boards/invitations.routes.js`, 8 endpoints)
  - invite by email
  - list and cancel invitations (owner only)
  - list my invitations, accept, decline
  - list members, remove a member, leave a board
- **Invitation indexes** in `server/src/database.js`
  - partial unique index: one pending invite per email per board
  - lookup index for "my invitations"
- **Concurrency handling**
  - atomic accept with `findOneAndUpdate`
  - duplicate-key (11000) handling for double invites and double membership
- **Fix:** renamed `models/BoardinvItation.js` → `BoardInvitation.js`. The import didn't match, so the server crashed on Linux (CI and deployment).
- **Fix:** declining now also checks that the invitation hasn't expired, matching accept.
- **Board and card search** (`GET /api/boards/search?q=` in `boards.routes.js`)
  - searches only boards I am a member of and the cards on them, so the access rule still holds
  - case-insensitive, special characters matched literally, at most 20 boards and 20 cards
  - each card result says which board and list it is in
- **Real-time updates with Socket.IO** (`server/src/realtime.js`)
  - socket signs in with the same session cookie and allowed origins as the REST API
  - only board members can join a board's room
  - events: board renamed / changed, members joined or left, member removed (kicked out live), board deleted, invitations changed
  - removing a member also sends each card they were taken off as `card:updated`, so open boards drop their badge without a reload
- **Resend invitation** (`POST /api/boards/:boardId/invitations/:invitationId/resend`): owner gives a pending invitation 7 more days.
- **Fix:** card `timestamps` was passed as an ignored third `Schema` argument, so creating or listing cards returned 500.
- **Tests:** `server/test/realtime.test.js` (board and card search, socket sign-in, membership check, live events, resend, removed members unassigned from cards, including the live card update).
- **Frontend tests:** `client/src/features/boards/sharing.test.jsx` (Share dialog: bulk invite, typos, resend, cancel, leave, Escape; invitations list: accept, decline, errors; search: filter, keyboard, no results, card results).

## Frontend
- **Share dialog** (`client/src/features/boards/ShareDialog.jsx`), redesigned to look like Trello:
  - tabs for members and pending invitations
  - a role button opening a popover with a confirm step, instead of browser `confirm()`
  - email checked before sending, with the error shown under the field
  - Escape closes the popover first, then the dialog
  - invite **several emails at once** (separated by commas); each one succeeds or fails on its own, and failed ones stay in the field
  - **Resend** button on pending invitations
- **Dashboard invitations list** (`client/src/features/boards/InvitationsList.jsx`): accept/decline invitations, restyled like Trello.
- **Header search box** (`client/src/features/boards/BoardSearch.jsx`): boards and cards while typing, arrow keys + Enter to open.
  - card results show the board and list; choosing one opens its board
  - filter results: **All** / **Shared with me**
- **Live updates** (`client/src/api/realtime.js`, `useRealtime` hook)
  - board page: new title/background, member avatars, "board deleted" and "you were removed" messages appear without refreshing
  - dashboard: new or cancelled invitations appear/disappear live
  - data reloads after a lost connection comes back

## Documentation
- API docs for the members, invitations and search endpoints, plus the real-time events table: `docs/api/invitations-members.openapi.yaml` (OpenAPI / Swagger)
- Schema diagram for members & invitations: `docs/schema/invitations-members.md`
