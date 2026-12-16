---
"@conciergeprotocol/netlify-plugin-cap": patch
---

Skip the build when no door URL or site name is set, instead of failing it. A value that is set but not an http or https URL still fails the build.
