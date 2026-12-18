# Schema: board members & invitations

Part of the database schema diagram. It covers the two collections used by
`server/src/features/boards/invitations.routes.js`, and how they connect to `users` and `boards`.
GitHub renders the diagram below automatically.

```mermaid
erDiagram
    users ||--o{ boardMembers : "is member through"
    boards ||--|{ boardMembers : "has (owner + members)"
    boards ||--o{ boardInvitations : "has"
    users ||--o{ boardInvitations : "sends (invitedBy)"
    users |o..o{ boardInvitations : "receives (matched by email)"

    users {
        ObjectId _id PK
        string name
        string email UK "trimmed, lowercased"
        string passwordHash
        Date createdAt
    }

    boards {
        ObjectId _id PK
        string title
        string background
        ObjectId ownerId FK "users._id"
        boolean workflowEnabled "workflow feature"
        array workflowTransitions "workflow feature"
        number cardCounter "next card number"
        string key "card key prefix, optional"
        Date createdAt
        Date updatedAt
    }

    boardMembers {
        ObjectId _id PK
        ObjectId boardId FK "boards._id"
        ObjectId userId FK "users._id"
        string role "owner | member"
        Date joinedAt
    }

    boardInvitations {
        ObjectId _id PK
        ObjectId boardId FK "boards._id"
        string email "invited address, may not have an account yet"
        ObjectId invitedBy FK "users._id (the owner)"
        string status "pending | accepted | declined | revoked | expired"
        Date createdAt
        Date expiresAt "createdAt + 7 days, or resend time + 7 days"
        Date respondedAt "set on accept / decline / revoke"
    }
```

The dotted line between `users` and `boardInvitations` is not a real id reference.
An invitation stores the **email**, so it can be sent before the person has an account.
The person sees it once they sign in with that email.

## Indexes (created in `server/src/database.js`)

| Collection | Index | Why |
|---|---|---|
| `boardMembers` | `{ boardId, userId }` **unique** | A user can be a member of a board only once, even if "accept" is clicked twice at the same time |
| `boardMembers` | `{ userId, joinedAt: -1 }` | Fast "my boards" list, newest first |
| `boardInvitations` | `{ boardId, email }` **unique, partial: only where `status = 'pending'`** | At most one *pending* invitation per email per board. Old accepted or declined ones don't block a new invite |
| `boardInvitations` | `{ email, status, createdAt: -1 }` | Fast "invitations sent to me" list on the dashboard |

## Invitation status lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending: owner invites
    pending --> accepted: invitee accepts (atomic)
    pending --> declined: invitee declines
    pending --> revoked: owner cancels
    pending --> pending: owner resends (expiresAt = now + 7 days)
    pending --> expired: owner re-invites after 7 days
    accepted --> [*]
    declined --> [*]
    revoked --> [*]
    expired --> [*]
```

## What happens on delete

- **A member is removed or leaves:** their `boardMembers` row is deleted, and they are pulled from `cards.assigneeIds` on that board.
- **A board is deleted:** the board is deleted first, so access is blocked immediately. Then its `boardMembers`, `boardInvitations`, lists, cards, labels and comments are deleted.
