---
"@conciergeprotocol/server": patch
---

`act` can return `{ working: true }` when the outcome is not known yet, and `finishApproval(id, outcome)` ends that confirmation later, for example from a payment webhook. A finished outcome can carry `reference`, such as an order number.
