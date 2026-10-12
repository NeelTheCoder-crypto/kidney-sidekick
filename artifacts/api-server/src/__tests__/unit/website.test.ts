import { afterAll, describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { serveWebsite } from "../../lib/website";

const directory = mkdtempSync(path.join(tmpdir(), "website-routing-"));
writeFileSync(path.join(directory, "index.html"), "<html>Kidney Sidekick website</html>");
mkdirSync(path.join(directory, "assets/.pnpm/fonts"), { recursive: true });
writeFileSync(path.join(directory, "assets/.pnpm/fonts/test.ttf"), "font fixture");
writeFileSync(path.join(directory, ".private"), "not public");
const app = express();
app.get("/api/healthz", (_req, res) => res.json({ status: "ok" }));
serveWebsite(app, directory);
afterAll(() => rmSync(directory, { recursive: true, force: true }));

describe("published website routing", () => {
  it("opens the website at root and on refreshed browser routes", async () => {
    for (const route of ["/", "/meals", "/login"]) {
      const response = await request(app).get(route).set("Accept", "text/html");
      expect(response.status).toBe(200);
      expect(response.text).toContain("Kidney Sidekick website");
      expect(response.headers["cache-control"]).toBe("no-store");
    }
  });
  it("serves exported pnpm font assets", async () => {
    expect((await request(app).get("/assets/.pnpm/fonts/test.ttf")).status).toBe(200);
  });
  it("keeps API responses separate from the website fallback", async () => {
    expect((await request(app).get("/api/healthz")).body).toEqual({ status: "ok" });
    expect((await request(app).get("/api/missing")).status).toBe(404);
    expect((await request(app).post("/meals")).status).toBe(404);
  });
  it("does not substitute HTML for missing assets or serve hidden root files", async () => {
    for (const route of ["/_expo/missing.js", "/assets/missing.ttf", "/.private"]) {
      expect((await request(app).get(route)).status).toBe(404);
    }
  });
});
