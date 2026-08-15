import app from "./app";
import { logger } from "./lib/logger";
import { runStartupColumnValidation } from "./lib/restaurantDb";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Non-blocking: verify the Google Sheet column headers match what the code
  // expects. Logs a clear warning if any required column is absent so the
  // problem surfaces at startup rather than silently falling through to AI.
  runStartupColumnValidation().catch(() => {
    // already logged inside runStartupColumnValidation — swallow here so an
    // unhandled-rejection never crashes the process.
  });
});
