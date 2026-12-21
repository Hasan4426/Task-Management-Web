# Contributions – Toqa Yehia

**Area:** Batch B part 1, **boards** (backend and frontend). Sama owns part 2, members and invitations.

## Backend
- **Boards API** (`server/src/features/boards/boards.routes.js`): create, list in pages, open, edit and delete boards
- **Access check** (`server/src/middleware/boardAccess.js`): only members can open a board and only the owner can manage it. The other board features use the same check.
- **Starred boards:** each member has their own stars, and starred boards are listed first
- **Archive and restore:** an archived board keeps its data but cannot be changed until the owner restores it
- **Templates** (`templates.js`): Kanban, Study plan and Bug tracking create their lists with the board
- **Activity log** (`activity.js`): records board, member, list, card and comment actions, loads in pages and updates live
- **Delete cleanup:** deleting a board also removes its activity and the assistant's saved text

## Frontend
- **Dashboard:** starred boards, your boards, and archived boards with restore and delete
- **Create board:** title, background and template
- **Board page:** rename, background, star, archive, delete and the activity panel

## Tests
- `server/test/boards.test.js` and `server/test/board-features.test.js`
- `client/src/features/boards/boardFeatures.test.jsx`

## Documentation
- `docs/api/boards.openapi.yaml`
- `docs/schema/boards.md`
