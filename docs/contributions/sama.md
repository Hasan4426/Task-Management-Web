# Contributions – Sama (GitHub: Elsamasemo)

> Draft. Check every line before submitting; the brief says you will be asked about each point.

**Area:** Batch B part 2, board **members & invitations** (backend + frontend). Toqa owns Batch B part 1, **boards**.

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

## Frontend
- **Share dialog** (`client/src/features/boards/ShareDialog.jsx`), redesigned to look like Trello:
  - tabs for members and pending invitations
  - a role button opening a popover with a confirm step, instead of browser `confirm()`
  - email checked before sending, with the error shown under the field
  - Escape closes the popover first, then the dialog
- **Dashboard invitations list** (`client/src/features/boards/InvitationsList.jsx`): accept/decline invitations, restyled like Trello.

## Documentation
- API docs for the members & invitations endpoints: `docs/api/invitations-members.openapi.yaml` (OpenAPI / Swagger)
- Schema diagram for members & invitations: `docs/schema/invitations-members.md`

## Tools
- AI assistance was used for parts of the code and documentation. The code was then studied, tested and explained by me.
