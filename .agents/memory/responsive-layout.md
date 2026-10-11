---
name: Full-screen device layout
description: The user's requirement that the app fill its available screen on every device
---
The user says: "the app should fit the full screen on any device it opens on."

**Why:** The user found the computer layout awkward and expects automatic adjustment across phones and computers.

**How to apply:** Do not restore a fixed-width outer app frame on desktop. Keep the app shell full-viewport while using responsive layouts within individual screens, and retain safe-area handling on native devices.

Full-screen does not mean stretching meal pictures across the computer screen. The user specifically objects to excessively wide meal images and wants the calendar usable after meals are generated.

**Why:** The user reported these problems after the outer app frame was expanded.

**How to apply:** Use responsive internal card layouts and proportionate pictures, and verify day selection with a populated plan—not only an empty screen.
