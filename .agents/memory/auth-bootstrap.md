---
name: Authentication bootstrap
description: Why initial auth restoration must finish before protected pages mount
---

Protected pages must wait until stored authentication and token access are ready. Navigation redirect effects alone are insufficient: descendant query effects can run first, and an early unauthenticated response can arrive after a valid session is restored.

**Why:** The browser publishing check found that successful account creation and login were followed by an unexpected sign-out when refreshing Meals. Early requests sent without the restored token caused unauthorized responses that erased the session.

**How to apply:** Gate initial protected-page mounting, make the current token available synchronously when a session changes, and only invalidate a session for an unauthorized response if the request used that same current session. Keep this ordering correct for asynchronous native storage as well as browser storage.
