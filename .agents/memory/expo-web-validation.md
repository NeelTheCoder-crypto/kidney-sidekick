---
name: Expo web form feedback
description: Native alert and haptic behavior that can make browser signup silently fail
---

Critical form errors must be visible inline on web; do not rely on React Native Alert.alert alone.

**Why:** The installed React Native Web alert implementation is an empty method. Missing signup fields, missing cuisine selections, and API failures therefore appeared as an unresponsive button in a desktop browser.

**How to apply:** Keep native alerts if useful, but provide readable inline validation and server errors on all platforms. Native vibration feedback must be best-effort and must not block navigation or error reporting in a browser.

Preserve structured server validation details and return multi-step forms to the rejected field's step without clearing entered values.

**Why:** Making an error visible was insufficient when the API's specific field errors were discarded in favor of “Invalid request.” A successful test signup also missed real input rejected by stricter server validation.

**How to apply:** Match client validation to server constraints and cover negative inputs as well as the happy path. Never collect or log users' passwords or medical form values to diagnose validation failures.
