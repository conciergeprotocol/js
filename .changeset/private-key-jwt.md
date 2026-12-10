---
"@conciergeprotocol/server": minor
---

Accept `private_key_jwt` at the token and revocation endpoints when the visiting agent's client metadata publishes a `jwks` or `jwks_uri`. Public clients still authenticate with `none`, and the metadata lists both methods.
