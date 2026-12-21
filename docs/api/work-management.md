# Work management API

These JSON endpoints are mounted under `/api/boards/:boardId`. Pair this contract
with the [boards API](boards.openapi.yaml), [membership API](invitations-members.openapi.yaml),
[authentication API](../../server/README.md#authentication-api) and
[sprint API](../agile.md#planning-and-delivery).

## Shared request rules

Use an authenticated session cookie and `credentials: 'include'` in browser
requests. Supply `X-Requested-With: XMLHttpRequest` for mutations and
`Content-Type: application/json` when sending JSON. IDs in requests and responses
are hexadecimal MongoDB ObjectIds represented as strings.

The server checks membership for every board-scoped request. An archived board
permits reads but rejects mutations with 409 `BOARD_ARCHIVED`. Workflow changes
require the board owner. A comment can be deleted only by its author.

The standard error body is `{"error":{"code":"VALIDATION_ERROR","message":"...", "fields":{}}}`
where `fields` is optional. Typical responses are 400 for invalid input, 401 for
missing/expired sessions, 403 for forbidden actions, 404 for missing or private
resources, 409 for state conflicts, and 413 for excessive JSON. A caller who
isn't a member receives 404 rather than details about the private board.

## Statuses and lists

All paths in the table below are relative to the board API prefix.

| Method | Path | Input | Success |
| --- | --- | --- | --- |
| GET | `/statuses` | None | 200 `{statuses}` |
| POST | `/statuses` | `{name, category}` | 201 `{status}` |
| GET | `/lists` | None | 200 `{lists}` ordered by position |
| POST | `/lists` | `{title, statusId}` | 201 `{list}` |
| PATCH | `/lists/reorder` | `{listIds: [...]}` containing every current list ID exactly once | 200 `{lists}` |
| PATCH | `/lists/:listId` | `{title}` | 200 `{list}` |
| PATCH | `/lists/:listId/limits` | `{minLimit, maxLimit}` | 200 `{list}` |
| DELETE | `/lists/:listId?moveCardsTo=:targetListId` | Optional destination query parameter | 204 |

A status exposes `id`, `name`, `category` and `isCustom`. Categories are `todo`,
`inprogress` and `done`. The status endpoint lists built-in statuses, the signed-in
user's custom statuses, and custom statuses already assigned to lists on that
board. Other users' unrelated custom statuses are private. Creating a custom
status requires a name of 1–50 characters. A name conflict with any
visible status returns 409.

A list exposes `id`, `boardId`, `title`, `statusId`, `position`, `minLimit`,
`maxLimit`, `createdAt` and `updatedAt`. New lists require an available status,
and a status can only occupy one list on a board. Titles are trimmed to 1–100
Unicode characters and boards have at most 50 lists. Both limits are required
for the limits update. Values are non-negative integers or `null` (unbounded),
with minimum no larger than maximum when both are present.

Deleting a list with cards requires a different list on the same board as the
destination. Otherwise it returns 409 `LIST_NOT_EMPTY`. The server also updates
the moved cards' status and rejects the operation if the workflow does not allow
the transition. Deleting a list does not delete the reusable status.

Owners configure workflow using `PATCH /api/boards/:boardId/workflow` with
`{workflowEnabled, transitions}`. A transition has `id` (optional), `name`,
`fromStatusIds` (a nonempty array or `["any"]`) and `toStatusId`. Source and
destination statuses must be linked to lists in this board. When workflow is
enabled, a card cannot change statuses without a matching transition. Forbidden
transitions return 403 `WORKFLOW_TRANSITION_NOT_ALLOWED`.

## Cards and labels

| Method | Path | Input | Success |
| --- | --- | --- | --- |
| GET | `/cards` | None | 200 `{cards}` ordered by rank |
| POST | `/cards` | Required `title, listId` (optional fields below) | 201 `{card}` |
| PATCH | `/cards/:cardId` | One or more editable fields | 200 `{card}` |
| DELETE | `/cards/:cardId` | None | 200 `{message}`. Deletes the card and its subtasks |
| GET | `/cards/assignees` | None | 200 `{assignees:[{id,name}]}` |
| GET | `/cards/labels` | None | 200 `{labels:[{id,name,color}]}` |
| POST | `/cards/labels` | `{name}` | 201 `{label:{id,name,color}}` |

Cards expose `id`, `boardId`, `listId`, `statusId`, `key`, `title`,
`description`, `type`, `priority`, `dueDate`, `parentId`, `rank`,
`assigneeId`, `labelIds`, `storyPoints`, `createdAt`, `updatedAt` and
`listEnteredAt`. Despite its singular name, `assigneeId` is an array.

### Example creation and edit payloads

```json
{"title":"Write API docs","listId":"65a000000000000000000001","type":"task","priority":"medium","storyPoints":3}
```

```json
{"listId":"65a000000000000000000002","rank":1500,"assigneeId":["65a000000000000000000003"],"labelIds":["65a000000000000000000004"]}
```

- Creation optionally accepts `description`, `type`, `priority`, `dueDate`,
  `assigneeId`, `storyPoints` and `parentId` for a subtask. Card key,
  initial rank and status are assigned by the server.
- Patch supports `title`, `description`, `type`, `priority`, `dueDate`,
  `listId`, `statusId`, `rank`, `assigneeId`, `labelIds` and `storyPoints`.
  Sending a list ID moves the card into that list and sets its status. Sending
  a status alone moves it into the board's matching list. Rank must be finite.
- Types are `task`, `story`, `bug` and `subtask` on creation. A subtask requires a
  non-subtask parent on the same board. The patch type editor accepts tasks,
  stories and bugs. Priorities are `low`, `medium` or `high`.
- Supply due dates as ISO date strings, or clear with `null`. Submitted dates
  cannot be in the past. New dates are checked at UTC day granularity.
- Assignees must be current board members. Labels must belong to the board.
  Duplicate IDs are normalized away. Send an empty array to remove all
  assignees or labels. Create labels separately before assigning them on patch.
  Colors are chosen by the server.
- Only top-level tasks and stories can carry the allowed story points
  `0, 1, 2, 3, 5, 8, 13, 21` or `null`. See the [Agile contract](../agile.md).

## Comments and AI summaries

| Method | Path | Input | Success |
| --- | --- | --- | --- |
| GET | `/cards/:cardId/comments` | None | 200 `{comments}`, newest first |
| POST | `/cards/:cardId/comments` | `{text}`, 1–2000 characters after trimming | 201 `{comment}` |
| DELETE | `/cards/:cardId/comments/:commentId` | None | 200 `{message}` |
| POST | `/cards/:cardId/comment-summary` | None (uses saved comments) | 200 `{summary, truncated}` |

Comments expose `id`, `cardId`, `authorId`, `authorName`, `text` and `createdAt`.
The summary loads up to 50 newest comments with a combined text budget of 12,000
Unicode code points. It sends their display names, timestamps and text to the
configured Groq provider. Empty threads return `summary: null` without a model
call. `truncated` indicates omitted or shortened input. The default quota is
five provider-backed generations per user per 15 minutes and one active
generation per user. See [summary errors and configuration](../../server/README.md#ai-comment-summaries).

## Buddy board assistant

**POST `/chat`** returns a response based on the board in the authenticated
request. All card IDs and scope are determined on the server.

### Example request

```json
{
  "question": "What cards are in progress?",
  "history": [
    {"role":"user","text":"What work is left?"},
    {"role":"assistant","text":"There are two open tasks."}
  ]
}
```

Questions contain 1–500 characters. Optional history accepts at most six
`{role, text}` items where role is `user` or `assistant` and text is at most
2,000 characters. This endpoint accepts a bounded 80 KiB JSON body (the ordinary
JSON limit is 8 KiB).

### Example response

```json
{
  "answer":"DOC-2 is in progress.",
  "sources":[{"id":"65a000000000000000000005","key":"DOC-2","title":"API docs"}]
}
```

Buddy retrieves card embeddings within the current board and combines relevant
card text with freshly queried card/list/status information. Card creation and
editing trigger background card indexing. The current indexer creates card
chunks. The separate comment summary endpoint retrieves comments directly.
Pre-existing card data can be indexed using `npm run index:cards --prefix server`
against a configured development/test database.

The default chat quota is 20 provider-backed requests per user per 15 minutes,
with one in-flight generation per user. Empty boards return a text message and
empty sources without calling the provider. Missing provider configuration
returns 503 `AI_UNAVAILABLE`, rate and concurrency limits return 429
`RATE_LIMITED` or `AI_IN_PROGRESS` with `Retry-After`, upstream overload returns
503 `AI_BUSY`, other upstream failures return 502 `AI_FAILED`, and provider
timeouts return 504 `AI_TIMEOUT`.

## Live updates

Authenticated board room subscribers receive list, card and comment changes.
Typical events are `list:created`, `list:updated`, `list:reordered`,
`list:deleted`, `card:created`, `card:updated`, `card:deleted`,
`comment:created` and `comment:deleted`. Card creation/update carries
`{card}`. Comment creation carries `{comment}`. Creating a label broadcasts
`label:created` with `{label: {id, name, color}}`. Membership and board updates
are described in the [membership API](invitations-members.openapi.yaml).
After reconnect, the frontend refreshes board data using the REST endpoints.
