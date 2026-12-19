# Board estimation

Hla's integration point is the Estimate component in CardDetails. Pass card and changeCard.
POST /api/boards/:boardId/cards and PATCH /api/boards/:boardId/cards/:cardId accept
storyPoints as a JSON number (0, 1, 2, 3, 5, 8, 13, 21) or null to clear.
Omit on PATCH to keep the estimate. Responses and socket card payloads always return
storyPoints, with null for legacy or unestimated work. Zero is estimated. Only top-level
tasks and stories qualify. Switching to a bug clears the estimate. Members can edit.

## Planning and delivery

Open Reports on a board. Owners create a sprint, select unfinished tasks and stories,
then start and close it. Members can inspect reports and estimate in card details.
Use Refresh to pull other people's changes. A card can be in only one open sprint.
Closing releases unfinished cards without moving anything. Reopened work can be planned
again. A card becomes complete only when its referenced status has category "done",
including custom statuses. Column titles and planned dates never trigger transitions.

The following paths are relative to /api/boards/:boardId/sprints. Use the normal session
cookie and X-Requested-With mutation header. Only GET is available to non-owner members.

| Method | Suffix | Contract |
| --- | --- | --- |
| GET | / | { sprints, cards } with eligible board inventory and all sprint snapshots |
| POST | / | { name, plannedStart, plannedEnd, requestId? } → 201 { sprint } |
| PUT / DELETE | /:sprintId/cards/:cardId | Add/remove one card, returning { sprint } |
| POST | /:sprintId/start | planned → active, returning { sprint } |
| POST | /:sprintId/close | active → completed, returning { sprint } |

Dates are inclusive YYYY-MM-DD with end >= start. Names are trimmed to 1–100 characters.
Reuse the same requestId (1–64 alphanumeric characters or hyphens) when retrying creation.
Membership uses set semantics. Repeated lifecycle transitions return 409 without another
snapshot. Invalid input returns 400, unauthenticated 401, member writes 403, hidden or
foreign resources 404, lifecycle or scope conflicts 409, using { error: { code, message } }.

## Storage and calculations

The sprints collection stores _id, boardId, name, planned dates, state, actual startedAt
and completedAt, baseline, items, events and startIndex. Each item is a snapshot of id,
key, title, eligible, points and done. The baseline is copied at actual start. Items
represent current scope until close, then final scope forever, independent of live cards.
Events have at, kind, before and after. Kinds are added, removed, re-estimated, completed,
reopened and deleted. Ineligible type changes are removals. Events before startIndex are
planning history. The index separates same-millisecond writes. Board deletion removes sprints.

Committed = sum of baseline estimates. Delivered = final estimates of Done cards still
in scope at close, including late additions. Unfinished = remaining in-scope estimates.
Null contributes no points and counts separately. The daily chart starts with unfinished
baseline points, then applies each event's after-minus-before unfinished points in order.
Days use UTC midnight, carrying forward unchanged totals through close or the current day.
Use the event list to inspect within-day changes. Velocity includes closed sprints only.

## Running and testing

Use Node 26 and a MongoDB replica set (including a single-node development replica set)
or Atlas. Set MONGODB_URI in server/.env. Standalone MongoDB supports ordinary card work
without open sprints but sprint writes fail with 503 TRANSACTIONS_REQUIRED. The database
must support transactions to avoid partial history. All relevant writers increment the
board's agileRevision inside a Mongoose transaction before reading scope. Card edits,
deletes and bulk column moves reconcile open sprint snapshots in that transaction.
A partial unique index also limits active sprints to one per board. Notifications follow commit.

Run npm test and npm run build in client. In server set TEST_MONGODB_URI to an isolated
replica set and run npm test. The agile integration test skips on standalone MongoDB,
including the existing standalone CI service. The feature targets small project boards:
history is embedded per sprint (MongoDB document size limit applies), and GET returns
the board's full sprint history. Reports refresh on opening, after planning actions
and on manual refresh. No background polling or scheduled lifecycle changes.
