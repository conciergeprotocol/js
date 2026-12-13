---
"@conciergeprotocol/client": patch
"@conciergeprotocol/server": patch
---

Add `result.reason` to confirmations. A server `act` can return `{ error: { message, reason: 'facts_changed' } }` when the price or details changed, and the confirmation ends as `failed` with that reason.
