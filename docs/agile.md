# Board estimation

Hla's integration point is the Estimate component in CardDetails. Pass card and changeCard.
POST /api/boards/:boardId/cards and PATCH /api/boards/:boardId/cards/:cardId accept
storyPoints as a JSON number (0, 1, 2, 3, 5, 8, 13, 21) or null to clear.
Omit on PATCH to keep the estimate. Responses and socket card payloads always return
storyPoints, with null for legacy or unestimated work. Zero is estimated. Only top-level
tasks and stories qualify. Switching to a bug clears the estimate. Members can edit.
