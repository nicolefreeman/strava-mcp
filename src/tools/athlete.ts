import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { stravaClient } from "../strava-client.js";
import { logger } from "../logger.js";
import {
  metresToMiles,
  metresToFeet,
  formatDuration,
  kgToLbs,
} from "../utils.js";
import { StravaAthlete, StravaAthleteStats, StravaTotals } from "../types.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatAthlete(a: StravaAthlete): string {
  const lines: string[] = [
    `Name: ${a.firstname} ${a.lastname}`,
    `Location: ${[a.city, a.state, a.country].filter(Boolean).join(", ")}`,
    `Sex: ${a.sex || "N/A"}`,
    `Weight: ${a.weight ? `${kgToLbs(a.weight)} lbs` : "N/A"}`,
    `FTP: ${a.ftp != null ? `${a.ftp} W` : "N/A"}`,
    `Account type: ${a.summit ? "Summit" : a.premium ? "Premium" : "Free"}`,
    `Followers: ${a.follower_count}  Friends: ${a.friend_count}`,
    `Member since: ${new Date(a.created_at).toLocaleDateString()}`,
  ];
  return lines.join("\n");
}

function formatTotals(label: string, t: StravaTotals, swim = false): string {
  const dist = swim
    ? `${(metresToMiles(t.distance) * 1760).toFixed(0)} yards`
    : `${metresToMiles(t.distance).toFixed(1)} mi`;
  const elev = `${metresToFeet(t.elevation_gain).toLocaleString()} ft`;
  return (
    `  ${label}: ${t.count} activities, ${dist}, ` +
    `${formatDuration(t.moving_time)} moving, ${elev} gain`
  );
}

function formatStats(stats: StravaAthleteStats): string {
  const sections: string[] = [
    "=== Recent (last 4 weeks) ===",
    formatTotals("Rides", stats.recent_ride_totals),
    formatTotals("Runs ", stats.recent_run_totals),
    formatTotals("Swims", stats.recent_swim_totals, true),
    "",
    "=== Year to date ===",
    formatTotals("Rides", stats.ytd_ride_totals),
    formatTotals("Runs ", stats.ytd_run_totals),
    formatTotals("Swims", stats.ytd_swim_totals, true),
    "",
    "=== All time ===",
    formatTotals("Rides", stats.all_ride_totals),
    formatTotals("Runs ", stats.all_run_totals),
    formatTotals("Swims", stats.all_swim_totals, true),
  ];
  return sections.join("\n");
}

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

export function registerAthleteTools(server: McpServer): void {
  // ------------------------------------------------------------------
  // get_athlete
  // ------------------------------------------------------------------
  server.registerTool(
    "get_athlete",
    {
      description:
        "Get the authenticated athlete's profile (name, location, weight, FTP, membership type, follower/friend counts).",
    },
    async () => {
      try {
        const athlete = await stravaClient.getAthlete();
        logger.info("get_athlete called", { id: athlete.id });
        return { content: [{ type: "text", text: formatAthlete(athlete) }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("get_athlete failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );

  // ------------------------------------------------------------------
  // get_athlete_stats
  // ------------------------------------------------------------------
  server.registerTool(
    "get_athlete_stats",
    {
      description:
        "Get activity totals (count, distance, time, elevation) for rides, runs, and swims — broken down by recent, year-to-date, and all-time.",
    },
    async () => {
      try {
        const athlete = await stravaClient.getAthlete();
        const stats = await stravaClient.getAthleteStats(athlete.id);
        logger.info("get_athlete_stats called", { athleteId: athlete.id });
        return { content: [{ type: "text", text: formatStats(stats) }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("get_athlete_stats failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );

  // ------------------------------------------------------------------
  // get_athlete_zones
  // ------------------------------------------------------------------
  server.registerTool(
    "get_athlete_zones",
    {
      description:
        "Get the athlete's heart rate and power training zones as configured in their Strava account.",
    },
    async () => {
      try {
        const zones = await stravaClient.getAthleteZones();
        return {
          content: [{ type: "text", text: JSON.stringify(zones, null, 2) }],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("get_athlete_zones failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );
}
