---
name: Expo Go launch links
description: Distinguish phone launch links from browser preview links when sharing the Cloudflare tunnel
---
When this user asks for the Cloudflare link to open the app in Expo, provide the Expo Go launch URI for the current tunnel, not just its HTTPS browser preview.

**Why:** The user explicitly corrected a browser-only tunnel URL that did not open Expo Go.

**How to apply:** Verify the currently running tunnel before sharing. Temporary tunnel hostnames change; never reuse an old hostname from conversation or memory.
