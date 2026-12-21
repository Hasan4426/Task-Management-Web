# Database design

The application uses MongoDB collections, with Mongoose models for domain records
and a native MongoDB connection for session storage, index setup and selected
queries. The diagram shows logical references between documents. MongoDB does not
enforce relational foreign keys. The server validates references and membership.

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : authenticates
    USERS o|--o{ GOOGLE_CHALLENGES : links
    USERS ||--o{ BOARDS : owns
    USERS ||--o{ BOARD_MEMBERS : joins
    BOARDS ||--|{ BOARD_MEMBERS : contains
    BOARDS ||--o{ BOARD_INVITATIONS : invites
    USERS ||--o{ BOARD_INVITATIONS : sends
    BOARDS ||--o{ ACTIVITIES : records
    USERS ||--o{ ACTIVITIES : performs
    USERS o|--o{ STATUSES : creates
    BOARDS ||--o{ LISTS : organizes
    STATUSES o|--o{ LISTS : categorizes
    BOARDS ||--o{ CARDS : contains
    LISTS ||--o{ CARDS : holds
    STATUSES o|--o{ CARDS : categorizes
    CARDS o|--o{ CARDS : parent
    USERS }o--o{ CARDS : assigned
    BOARDS ||--o{ LABELS : defines
    LABELS }o--o{ CARDS : tags
    CARDS ||--o{ COMMENTS : receives
    USERS ||--o{ COMMENTS : writes
    BOARDS ||--o{ CHUNKS : scopes
    CARDS ||--o{ CHUNKS : indexes
    BOARDS ||--o{ SPRINTS : plans

    USERS {
        ObjectId _id PK
        string name
        string email UK
        string passwordHash
        string googleSubject
        int passwordVersion
        string photo
        date createdAt
    }
    SESSIONS {
        string _id PK
        string session
        date expires
    }
    GOOGLE_CHALLENGES {
        string _id PK
        string session
        string mode
        string userId
        int passwordVersion
        date expiresAt
    }
    BOARDS {
        ObjectId _id PK
        ObjectId ownerId FK
        string title
        string background
        boolean workflowEnabled
        array workflowTransitions
        number agileRevision
        number cardCounter
        string key
        date archivedAt
        date createdAt
        date updatedAt
    }
    BOARD_MEMBERS {
        ObjectId _id PK
        ObjectId boardId FK
        ObjectId userId FK
        string role
        boolean starred
        date joinedAt
    }
    BOARD_INVITATIONS {
        ObjectId _id PK
        ObjectId boardId FK
        string email
        ObjectId invitedBy FK
        string status
        date createdAt
        date expiresAt
        date respondedAt
    }
    ACTIVITIES {
        ObjectId _id PK
        ObjectId boardId FK
        ObjectId actorId FK
        string action
        object details
        date createdAt
    }
    STATUSES {
        ObjectId _id PK
        string key
        string name
        string normalizedName
        string category
        string scope
        ObjectId userId FK
        date createdAt
        date updatedAt
    }
    LISTS {
        ObjectId _id PK
        ObjectId boardId FK
        ObjectId statusId FK
        string title
        number position
        number minLimit
        number maxLimit
        date createdAt
        date updatedAt
    }
    CARDS {
        ObjectId _id PK
        ObjectId boardId FK
        ObjectId listId FK
        ObjectId statusId FK
        ObjectId parentId FK
        string key
        string title
        string description
        string type
        string priority
        date dueDate
        array assigneeId
        array labelIds
        number storyPoints
        number rank
        date listEnteredAt
        date createdAt
        date updatedAt
    }
    LABELS {
        ObjectId _id PK
        ObjectId boardId FK
        string name
        string color
        date createdAt
        date updatedAt
    }
    COMMENTS {
        ObjectId _id PK
        ObjectId boardId FK
        ObjectId cardId FK
        ObjectId authorId FK
        string text
        date createdAt
        date updatedAt
    }
    CHUNKS {
        ObjectId _id PK
        ObjectId boardId FK
        ObjectId cardId FK
        string kind
        ObjectId sourceId
        string text
        array embedding
        date createdAt
        date updatedAt
    }
    SPRINTS {
        ObjectId _id PK
        ObjectId boardId FK
        string requestId
        string name
        string plannedStart
        string plannedEnd
        string state
        number startIndex
        date startedAt
        date completedAt
        array items
        array baseline
        array events
    }
```

Diagram names map to actual collections `users`, `sessions`,
`googleSignInChallenges`, `boards`, `boardMembers`, `boardInvitations`,
`activities`, `statuses`, `lists`, `cards`, `labels`, `comments`, `chunks`
and `sprints`. Session user IDs are stored in the serialized session document.
Google challenge user IDs exist only in link mode. Invitations identify their
recipient by normalized email, including recipients who have yet to register.
The nullable list/status references account for legacy data.

## Indexes and integrity

| Collection | Indexes and application invariants |
| --- | --- |
| users | Unique email and unique partial Google subject index when enabled. Password hashes and session values are private. |
| sessions | TTL index on expires. |
| googleSignInChallenges | TTL on expiresAt when Google sign-in is enabled. Each nonce is bound to session and purpose, consumed once. |
| boardMembers | Unique boardId + userId, and userId + joinedAt for loading a person's boards. |
| boardInvitations | Partial unique boardId + email for pending invitations, plus email + status + createdAt for recipient queries. |
| activities | boardId + descending _id for board history pagination. |
| lists | boardId + position for ordered board queries. The server enforces one list per status on a board. |
| comments | cardId index. The server checks card and board scope and derives authorId from the session. |
| chunks | boardId + cardId and unique cardId + kind + sourceId. Retrieval filters both board and card IDs. |
| sprints | boardId index and partial unique boardId for active sprints. Relevant card/list writes reconcile open sprint history inside a board transaction. |

## Modeling choices

- Board ownership/membership is the authorization boundary. Each domain record
  carries a board reference so queries can enforce that boundary.
- Custom statuses belong to a user, with statuses used by the board made visible
  to all its members. Built-in statuses have system scope. Category values use
  `todo`, `inprogress` and `done`.
- Lists have an ordering position, and cards have a numerical rank for same-column
  and cross-column reorder. Status follows the card's destination list. Workflow
  transitions are stored on the board as arrays of source status IDs and a
  destination status ID.
- `cards.assigneeId` stores an array of member user IDs. `labelIds` stores
  board-local label IDs. These are document references rather than join
  collections. Subtasks reference a parent card.
- `chunks` supports card and comment kinds, but current indexing creates card
  chunks. Each chunk stores the card's board ID, source ID, text and normalized
  embedding. Buddy combines retrieval with current board/card/list data. The
  comment summaries query saved comments separately.
- Sprint items, baselines and events are embedded snapshots. Completed sprint
  reports remain meaningful even after a live card changes or is deleted.
- Archiving retains the board's data. Owner deletion cleans up board-scoped
  collections, including lists, cards, labels, comments, activity, chunks and
  sprints. Reusable statuses are retained.

Additional details are available in the [board schema](boards.md),
[membership schema](invitations-members.md) and [Agile design](../agile.md).
