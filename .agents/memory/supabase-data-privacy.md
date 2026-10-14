---
name: Supabase data privacy
description: Privacy constraints when restoring the existing app database into Supabase
---

Treat the copied account and health tables as private server-side data. Keep row-level security enabled without anonymous or blanket authenticated API policies unless a deliberate identity and ownership mapping is implemented.

**Why:** The app's existing accounts use its own authentication, not Supabase Auth identities. Copying PostgreSQL tables into Supabase's public schema must not accidentally make medical or account data accessible through the Supabase Data API.

**How to apply:** Preserve these protections when adding tables or policies. Server-side database access and browser Data API access are separate paths; a successful privileged database query does not prove anonymous access is safe. Restoring a backup is separate from switching the running app, and an older workspace snapshot must not silently replace newer live records during cutover.

The user's migration goal is an independent local/test copy using Supabase, while the existing Replit app keeps running unchanged.

**Why:** The user clarified their intent with a workflow that exports the database, restores it into Supabase, and clones the code locally, requesting a plan before edits.

**How to apply:** Do not switch the existing app's database as part of this copy workflow. Use only the Supabase connection in the local copy, use test credentials for external services, and audit Replit dependencies before making portability changes.
