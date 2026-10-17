import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { defineConfig } from "vitest/config";

const workspaceRoot = path.resolve(import.meta.dirname, "../..");

// Parsed rather than loaded, so the app's own .env never reaches test workers.
function readEnvFile(name: string): Record<string, string | undefined> {
  const file = path.join(workspaceRoot, name);
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
}

// Supabase poolers share hostnames across projects; the user name carries the project.
function databaseIdentity(url: string | undefined): string | null {
  if (!url) return null;
  const parsed = new URL(url);
  return [parsed.hostname, parsed.port || "5432", parsed.pathname, decodeURIComponent(parsed.username)].join("|");
}

const testEnvFile = readEnvFile(".env.test");
const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? testEnvFile.TEST_DATABASE_URL;
const protectedDatabases = [readEnvFile(".env").DATABASE_URL, process.env.DATABASE_URL]
  .map(databaseIdentity)
  .filter(Boolean);

if (testDatabaseUrl && protectedDatabases.includes(databaseIdentity(testDatabaseUrl))) {
  throw new Error("TEST_DATABASE_URL points at the application database; use a separate test database.");
}

// Integration tests register and delete users, so they only run against a test database.
if (!testDatabaseUrl) {
  console.warn("TEST_DATABASE_URL is not set (see .env.test); skipping integration tests.");
}

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 30_000,
    include: ["src/__tests__/**/*.test.ts"],
    exclude: testDatabaseUrl ? [] : ["src/__tests__/integration/**"],
    env: {
      NODE_ENV: "test",
      // Unit tests import modules that require a URL; any accidental query fails fast.
      DATABASE_URL: testDatabaseUrl ?? "postgres://unit-tests@127.0.0.1:9/no_database",
      SESSION_SECRET: "vitest-only-session-secret",
      // AI calls are mocked; an unreachable endpoint guarantees none reach a real provider.
      OPENAI_API_KEY: "test-key",
      OPENAI_BASE_URL: "http://127.0.0.1:9/v1",
      ...(testEnvFile.PGSSLMODE ? { PGSSLMODE: testEnvFile.PGSSLMODE } : {}),
    },
  },
});
