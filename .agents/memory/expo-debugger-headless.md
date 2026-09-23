---
name: Expo desktop debugger on Replit
description: Why this Expo development environment should not auto-launch the standalone React Native desktop debugger.
---

When starting Expo in this NixOS/Replit environment, avoid automatically installing or launching the standalone React Native DevTools desktop shell. Use Expo's headless CLI mode for the development server; this does not disable the mobile app or web preview.

**Why:** The desktop debugger binary needs system GUI libraries, beginning with libglib-2.0.so.0, which are not available in its runtime library path. Its background install reports a scary console error even though Metro and the app run. Installing only one missing library may reveal further desktop GUI dependencies.

**How to apply:** Keep headless mode for the Expo development workflow unless a future environment supports the native desktop debugger. If debugging on a local machine with GUI support becomes a requirement, revisit this choice instead of treating it as an app runtime defect.