import { db, pool, loggedFoodsTable } from "@workspace/db";
import { findFood } from "@workspace/food-db";
import { isNull, inArray } from "drizzle-orm";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  if (dryRun) console.log("[dry-run] No changes will be written.");

  console.log("Fetching logged_foods rows with NULL serving_label...");

  const rows = await db
    .select({
      logged_food_id: loggedFoodsTable.logged_food_id,
      food_name: loggedFoodsTable.food_name,
    })
    .from(loggedFoodsTable)
    .where(isNull(loggedFoodsTable.serving_label));

  console.log(`Found ${rows.length} row(s) with NULL serving_label.`);

  if (rows.length === 0) {
    console.log("Nothing to backfill. Exiting.");
    await pool.end();
    return;
  }

  const byLabel = new Map<string, string[]>();
  let skipped = 0;

  for (const row of rows) {
    const entry = findFood(row.food_name);
    if (!entry) {
      skipped++;
      continue;
    }
    const ids = byLabel.get(entry.serving_label) ?? [];
    ids.push(row.logged_food_id);
    byLabel.set(entry.serving_label, ids);
  }

  const matched = rows.length - skipped;
  console.log(
    `Matched: ${matched} (will update), unmatched: ${skipped} (no entry in food database — skipped).`
  );

  if (matched === 0) {
    console.log("No rows matched the food database. Exiting.");
    await pool.end();
    return;
  }

  if (!dryRun) {
    for (const [label, ids] of byLabel) {
      await db
        .update(loggedFoodsTable)
        .set({ serving_label: label })
        .where(inArray(loggedFoodsTable.logged_food_id, ids));
    }
  }

  console.log(
    `Backfill ${dryRun ? "(dry-run) would have " : ""}updated ${matched} row(s) across ${byLabel.size} distinct label(s).`
  );

  await pool.end();
}

main().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
