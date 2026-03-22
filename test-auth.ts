// One-off script to verify Strava OAuth tokens are valid.
// Run with: npx ts-node test-auth.ts
// Output goes to stderr; nothing written to stdout.

import dotenv from "dotenv";
dotenv.config();

import { tokenManager } from "./src/token-manager";
import { stravaClient } from "./src/strava-client";
import { logger } from "./src/logger";

async function main(): Promise<void> {
  tokenManager.initialize();

  logger.info("Fetching athlete profile…");
  const athlete = await stravaClient.getAthlete();

  process.stderr.write(`\nAuthenticated as: ${athlete.firstname} ${athlete.lastname}\n`);
  process.stderr.write(`Athlete ID: ${athlete.id}\n\n`);
}

main().catch((err) => {
  process.stderr.write(`\nAuth test FAILED: ${err.message}\n`);
  process.exit(1);
});
