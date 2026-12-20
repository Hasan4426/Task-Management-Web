# Schema: boards and activity

```mermaid
erDiagram
    users ||--o{ boards : "owns"
    users ||--o{ boardMembers : "is member through"
    boards ||--|{ boardMembers : "has"
    boards ||--o{ activities : "records"
    users ||--o{ activities : "does"

    boards {
        ObjectId _id PK
        string title
        string background
        ObjectId ownerId FK "users._id"
        Date archivedAt "null when the board is active"
        Date createdAt
        Date updatedAt
    }

    boardMembers {
        ObjectId _id PK
        ObjectId boardId FK "boards._id"
        ObjectId userId FK "users._id"
        string role "owner | member"
        boolean starred "only stored when true"
        Date joinedAt
    }

    activities {
        ObjectId _id PK
        ObjectId boardId FK "boards._id"
        ObjectId actorId FK "users._id"
        string action "for example card.moved"
        object details "names shown in the log"
        Date createdAt
    }
```

## Indexes

- `activities { boardId: 1, _id: -1 }` loads one board's newest entries first.
- The `boardMembers` indexes are described in `invitations-members.md`.

## Design choices

- A star belongs to one person, so it is stored on `boardMembers`, not on `boards`.
- The activity log does not store invited emails or comment text.
- If saving an activity entry fails, the user's action still succeeds.
