# Contributions – Hasan (Hasan4426)

**Areas** — authentication frontend, Agile estimation and sprint reporting.

## Authentication frontend

- Set up the React/Vite client, package configuration and credentialed request
  helper.
- Implemented the initial registration and login forms, authentication context,
  session restoration and root app integration.
- Added the initial frontend authentication tests and setup documentation.

## Agile planning and reporting

- Added the story-point estimate field to the card model and API and the Estimate
  control in the card details panel.
- Implemented sprint planning and lifecycle endpoints, including owner-only
  planning actions and atomic sprint snapshot reconciliation for card and list
  changes on transaction-capable MongoDB.
- Implemented the Reports interface, burndown calculations and velocity for closed
  sprints, and retry-safe sprint creation.
- Added the Agile integration and metrics tests and [Agile documentation](../agile.md).

## Commit evidence

The original work is recorded in commits `4203bdc`, `94badc6`, `3441295`,
`114bf3e` and `f5d879b`. Later profile/authentication changes, board/card integration
and subsequent fixes involved other teammates.

Representative code includes
[`AuthForm.jsx`](../../client/src/features/auth/AuthForm.jsx),
[`Planning.jsx`](../../client/src/features/agile/Planning.jsx),
[`Reports.jsx`](../../client/src/features/agile/Reports.jsx),
[`Estimate.jsx`](../../client/src/features/agile/Estimate.jsx),
[`history.js`](../../server/src/features/agile/history.js) and
[`agile.test.js`](../../server/test/agile.test.js).
