import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { tokenManager } from "./token-manager.js";
import { logger } from "./logger.js";
import { registerAthleteTools } from "./tools/athlete.js";
import { registerActivitiesTools } from "./tools/activities.js";
import { registerAnalysisTools } from "./tools/analysis.js";

async function main(): Promise<void> {
  // Initialise tokens from environment before any API calls are made.
  tokenManager.initialize();

  const server = new McpServer({
    name: "strava-mcp",
    version: "0.1.0",
  });

  // Register all tools
  registerAthleteTools(server);
  registerActivitiesTools(server);
  registerAnalysisTools(server);

  // Connect via stdio (MCP protocol)
  const transport = new StdioServerTransport();
  await server.connect(transport);

  logger.info("strava-mcp server running on stdio");
}

main().catch((err) => {
  logger.error("Fatal error starting strava-mcp", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
