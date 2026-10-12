import express, { type Express } from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Works from both the source directory and the bundled production server. */
function findWebsiteDirectory(): string {
  let directory = path.dirname(fileURLToPath(import.meta.url));
  while (!existsSync(path.join(directory, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(directory);
    if (parent === directory) throw new Error("Cannot locate the website workspace");
    directory = parent;
  }
  return path.join(directory, "artifacts/mobile/web-dist");
}

export function serveWebsite(app: Express, directory = findWebsiteDirectory()): void {
  const index = path.join(directory, "index.html");
  if (!existsSync(index)) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Website build missing. Run the build:website command before starting.");
    }
    return;
  }

  // Expo exports pnpm font assets under a .pnpm directory. Permit hidden
  // directory names only in this generated assets tree, not the workspace.
  app.use("/assets", express.static(path.join(directory, "assets"), { dotfiles: "allow" }));
  const files = express.static(directory, { index: false });
  // Never turn a missing API endpoint into an HTML page.
  app.use((req, res, next) => {
    if (/^\/(?:api|mobile|__mockup)(?:\/|$)/.test(req.path)) return next();
    return files(req, res, next);
  });
  app.use((req, res, next) => {
    if (
      (req.method !== "GET" && req.method !== "HEAD") ||
      /^\/(?:api|mobile|__mockup|assets|_expo)(?:\/|$)/.test(req.path) ||
      req.path.split("/").some((segment) => segment.startsWith(".")) ||
      path.extname(req.path) ||
      !req.accepts("html")
    ) return next();
    // Browser routes (including refreshes on /meals) enter the same app.
    res.setHeader("Cache-Control", "no-store");
    return res.sendFile(index);
  });
}
