---
name: Expo browser checks
description: Which URL to use when browser-testing the mobile app in this Replit workspace
---

Use the direct Expo preview domain at `/` for browser checks of the Metro mobile development preview, rather than `/mobile/` on the shared artifact proxy.

**Why:** The proxy path returned a blank HTML shell and `Backend Not Configured` for the Expo Router bundle, while the direct Expo preview rendered the same app correctly. A browser tester may default to the proxy path and falsely report the app as broken.

**How to apply:** Capture the app preview first, then provide its actual Expo URL to a browser tester and tell it to open `/`. Do not hardcode that temporary domain in the app.

For website publishing checks, use the actual production-style browser export, not the Metro preview.

**Why:** Metro rendered fonts and icons correctly while the browser export initially lost them because its generated assets included hidden pnpm directory names. The two builds also resolve API origins differently, so a passing Metro check does not establish that the published website works.

**How to apply:** Verify the website's main address, exported assets, same-origin account requests, and refreshes on browser routes. Keep Metro-only routing advice scoped to the native development preview.

An immediate Expo web screenshot can also appear white while the form is already visible and interactive in the browser DOM.

**Why:** Desktop navigation captures intermittently showed a white viewport, but later observations showed the same form normally, with in-viewport bounds, visible styles, and no runtime errors.

**How to apply:** Confirm actual element visibility and interaction before treating a one-off blank capture as a navigation or layout failure.