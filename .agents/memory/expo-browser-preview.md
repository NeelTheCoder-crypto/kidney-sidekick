---
name: Expo browser checks
description: Which URL to use when browser-testing the mobile app in this Replit workspace
---

Use the direct Expo preview domain at `/` for browser checks of the mobile app, rather than `/mobile/` on the shared artifact proxy.

**Why:** The proxy path returned a blank HTML shell and `Backend Not Configured` for the Expo Router bundle, while the direct Expo preview rendered the same app correctly. A browser tester may default to the proxy path and falsely report the app as broken.

**How to apply:** Capture the app preview first, then provide its actual Expo URL to a browser tester and tell it to open `/`. Do not hardcode that temporary domain in the app.

An immediate Expo web screenshot can also appear white while the form is already visible and interactive in the browser DOM.

**Why:** Desktop navigation captures intermittently showed a white viewport, but later observations showed the same form normally, with in-viewport bounds, visible styles, and no runtime errors.

**How to apply:** Confirm actual element visibility and interaction before treating a one-off blank capture as a navigation or layout failure.