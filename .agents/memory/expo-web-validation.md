---
name: Expo web form feedback
description: Native alert and haptic behavior that can make browser signup silently fail
---

Critical form errors must be visible inline on web; do not rely on React Native Alert.alert alone.

**Why:** The installed React Native Web alert implementation is an empty method. Missing signup fields, missing cuisine selections, and API failures therefore appeared as an unresponsive button in a desktop browser.

**How to apply:** Keep native alerts if useful, but provide readable inline validation and server errors on all platforms. Native vibration feedback must be best-effort and must not block navigation or error reporting in a browser.
