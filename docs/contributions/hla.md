# Contributions – Hla (Hlahmed)

**Areas** — card management, card details, comments, labels and movement.

## Backend

- Implemented the initial card routes and public card contract and contributed
  changes to the Mongoose card model.
- Added card assignees, type, priority and parent relationships, with card-comment
  persistence and membership-aware assignee retrieval.
- Added board-scoped label creation, loading and assignment, and card rank
  persistence for ordering cards within a list.

## Frontend

- Integrated cards into lists with creation, editing, deletion and movement.
- Built the card details interface, card type indicators, assignee menu and
  avatars, and comment thread with posting and deleting.
- Fixed duplicate comments following realtime updates.
- Added label display and editing, rank calculation and same-column card
  reordering.
- Corrected the assignee refresh setter and restored the server startup error
  handler during integration.

## Commit evidence

The original work is recorded in `08f0988`, `44db021`, `ba2ab7b`, `37996a1`,
`4de6f9d`, `927b28f` and `d971c66`. The card components and endpoints also
incorporate later Agile and board/realtime contributions by other teammates.

Representative code includes
[`CardDetails.jsx`](../../client/src/features/cards/CardDetails.jsx),
[`CardsContext.jsx`](../../client/src/features/cards/CardsContext.jsx),
[`CardRank.js`](../../client/src/features/cards/CardRank.js),
[`CardComments.jsx`](../../client/src/features/cards/CardComments.jsx),
[`cards.routes.js`](../../server/src/features/cards/cards.routes.js) and
[`Label.js`](../../server/src/models/Label.js).
