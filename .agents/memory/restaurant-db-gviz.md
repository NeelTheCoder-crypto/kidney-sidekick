---
name: Restaurant DB gviz parsing
description: Google Sheets gviz endpoint returns JS-wrapped response, not pure JSON — must strip wrapper before JSON.parse.
---

The gviz endpoint (`/gviz/tq?tqx=out:json&sheet=...`) wraps its response in:
`google.visualization.Query.setResponse({...});`

Must extract with:
```ts
const match = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?\s*$/);
```

Then `JSON.parse(match[1])` to get the actual payload.

**Why:** The endpoint is designed for browser-side Google Visualization, not raw JSON consumption. Treating the response as JSON directly will always fail.

**How to apply:** Any time you fetch from the gviz endpoint for the restaurant nutrition DB (`lib/restaurantDb.ts`), use this pattern.
