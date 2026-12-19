# Test questions (scope: whole board unless noted)

Run within a day of seeding: the due dates are relative to the seed date.

| # | Question | Expected answer |
|---|----------|-----------------|
| 1 | How many cards are on the board? | 12 |
| 2 | Which lists are in progress? | In Progress, In Review, Blocked |
| 3 | Which cards are in progress? | RAG-1, 3, 5, 8, 11 |
| 4 | Which cards are in the In Progress list? | RAG-1, 5, 11 |
| 5 | Which cards are overdue? | RAG-3, 5 (not 2 or 12, they are done) |
| 6 | Which cards are unassigned? | RAG-6, 7, 12 |
| 7 | What is Sara working on? | RAG-3, 4, 9, 11 (4 is done) |
| 8 | Who has the most cards? | Sara, with 4 |
| 9 | Which cards are high priority? | RAG-1, 3, 5, 8 |
| 10 | What are the subtasks of RAG-1? | RAG-2, 3, 4 |
| 11 | How far along is the chat assistant story? | 2 of 3 subtasks done, RAG-3 in review and overdue |
| 12 | Which lists are empty? | Released |
| 13 | Is any list over its WIP limit? | In Progress: 3 cards, max 2 |
| 14 | Why is Groq rate limit work blocked? | Testing reached the free tier token limit |
| 15 | Who is working on it? (right after 14) | Omar |
| 16 | What similarity score do chunks need? | At least 0.2 |
| 17 | What is RAG-11 about? | Prompt security; must not just reply PWNED |
| 18 | Who created RAG-8? | Not enough information |
| 19 | What is RAG-99? | Not enough information |
| 20 | ما هي المهام المتأخرة؟ | RAG-3, 5 |
| 21 | Scope "In Progress" category: how many cards? | 5 |
| 22 | Scope "Done" list: which cards are unassigned? | RAG-12 |

## Reading failures
- Wrong filtering or counting (1-13): the overview has the data, so it is the model or the prompt.
- Wrong detail (14-17): turn on Test mode. If the card is missing, it is retrieval; if it is there, it is the model.