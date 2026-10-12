---
name: Website publishing
description: The user's requirement for opening the published app in a browser
---

The published main address must open the usable browser app, not a link or launch page requiring Expo Go.

**Why:** The user said, “When I publish the app, I want to be able to see it as a website, not a link to open expo go.”

**How to apply:** Preserve direct browser access when changing publishing or routing. Expo Go remains a separate optional native preview, not the website's entry point. Verify the actual browser production build rather than assuming that a working Expo preview proves publication works.
