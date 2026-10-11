---
name: Expo Go launch links
description: Distinguish phone launch links from browser preview links when sharing the Cloudflare tunnel
---
When this user asks for the Cloudflare link to open the app in Expo, provide the Expo Go launch URI for the current tunnel, not just its HTTPS browser preview.

**Why:** The user explicitly corrected a browser-only tunnel URL that did not open Expo Go.

**How to apply:** Verify the currently running tunnel before sharing. Temporary tunnel hostnames change; never reuse an old hostname from conversation or memory.

Check the account API as well as the Expo tunnel before sharing a working app launch link.

**Why:** The Expo tunnel returned HTTP 200 while the separate API service had stopped, so the app opened but signup failed with “Failed to fetch.”

**How to apply:** Confirm both managed services are running and verify an API endpoint through the development proxy. Restore the API alone when it is stopped; restarting Expo unnecessarily changes the launch link.
