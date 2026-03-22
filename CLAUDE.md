# strava-mcp

TypeScript MCP server exposing Strava API data to Claude.

## Project structure

```
src/
  types.ts          — all interfaces and error classes
  utils.ts          — unit conversion helpers (imperial: miles, min/mile, feet)
  logger.ts         — debug logger, writes to stderr only
  token-manager.ts  — memory-only OAuth token lifecycle (refresh, expiry)
  strava-client.ts  — authenticated HTTP client with pagination + error handling
  index.ts          — MCP server entry point (registered tools live here)
```

## Environment

Copy `.env.example` to `.env` and fill in your Strava OAuth credentials.

## Build & run

```bash
npm run build   # compile TypeScript → build/
npm start       # run the compiled MCP server
```

## Development conventions

- **Logging**: always use `logger.ts` — never `console.log`. All output goes to stderr so it doesn't corrupt the MCP stdout protocol stream.
- **Units**: Strava API returns metric. Display values are converted to imperial (miles, min/mile, feet) via `utils.ts`.
- **Tokens**: `token-manager.ts` holds tokens in memory only. It reads from `.env` on startup and auto-refreshes before expiry. Tokens are never written back to disk.
- **Pagination**: `strava-client.ts` handles `per_page` / `page` looping automatically; callers pass `maxItems` to cap results.
- **Error handling**: Strava API errors (rate limits, auth failures) are surfaced as typed error classes from `types.ts`.
