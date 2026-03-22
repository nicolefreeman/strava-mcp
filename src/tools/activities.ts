import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v3";
import { stravaClient } from "../strava-client.js";
import { logger } from "../logger.js";
import {
  metresToMiles,
  metresToFeet,
  mpsToMilesPace,
  mpsToMph,
  formatDuration,
} from "../utils.js";
import { StravaActivity, StravaLap } from "../types.js";

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function lapSummary(lap: StravaLap, isRun: boolean): string {
  const distMi = metresToMiles(lap.distance).toFixed(2);
  const elevFt = metresToFeet(lap.total_elevation_gain).toLocaleString();
  const speedStr = isRun
    ? mpsToMilesPace(lap.average_speed)
    : `${mpsToMph(lap.average_speed)} mph`;

  const parts: string[] = [
    `Lap ${lap.lap_index}: ${lap.name}`,
    `  Distance: ${distMi} mi`,
    `  Moving time: ${formatDuration(lap.moving_time)}`,
    `  Avg pace/speed: ${speedStr}`,
    `  Elevation gain: ${elevFt} ft`,
  ];

  if (lap.average_heartrate) parts.push(`  Avg HR: ${Math.round(lap.average_heartrate)} bpm`);
  if (lap.max_heartrate) parts.push(`  Max HR: ${Math.round(lap.max_heartrate)} bpm`);
  if (lap.average_watts) parts.push(`  Avg power: ${Math.round(lap.average_watts)} W`);

  return parts.join("\n");
}

function formatZones(zones: unknown): string {
  if (!zones || typeof zones !== "object") return String(zones);

  const z = zones as Record<string, unknown>;
  const lines: string[] = [];

  if (z.heart_rate && typeof z.heart_rate === "object") {
    const hr = z.heart_rate as { custom_zones?: boolean; zones?: Array<{ min: number; max: number; time: number }> };
    lines.push("Heart Rate Zones:");
    if (hr.zones) {
      hr.zones.forEach((zone, i) => {
        const range = zone.max === -1 ? `${zone.min}+ bpm` : `${zone.min}–${zone.max} bpm`;
        lines.push(`  Zone ${i + 1} (${range}): ${formatDuration(zone.time)}`);
      });
    }
  }

  if (z.power && typeof z.power === "object") {
    const pw = z.power as { zones?: Array<{ min: number; max: number; time: number }> };
    if (lines.length) lines.push("");
    lines.push("Power Zones:");
    if (pw.zones) {
      pw.zones.forEach((zone, i) => {
        const range = zone.max === -1 ? `${zone.min}+ W` : `${zone.min}–${zone.max} W`;
        lines.push(`  Zone ${i + 1} (${range}): ${formatDuration(zone.time)}`);
      });
    }
  }

  return lines.length ? lines.join("\n") : JSON.stringify(zones, null, 2);
}

function activitySummary(a: StravaActivity): string {
  const date = new Date(a.start_date_local).toLocaleDateString("en-US", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const distMi = metresToMiles(a.distance).toFixed(2);
  const elevFt = metresToFeet(a.total_elevation_gain).toLocaleString();

  const isRun = /run/i.test(a.sport_type);
  const speedStr = isRun
    ? mpsToMilesPace(a.average_speed)
    : `${mpsToMph(a.average_speed)} mph`;

  const parts: string[] = [
    `[${a.id}] ${a.name}`,
    `  Date: ${date}`,
    `  Type: ${a.sport_type}`,
    `  Distance: ${distMi} mi`,
    `  Moving time: ${formatDuration(a.moving_time)}`,
    `  Avg pace/speed: ${speedStr}`,
    `  Elevation gain: ${elevFt} ft`,
  ];

  if (a.average_heartrate) parts.push(`  Avg HR: ${Math.round(a.average_heartrate)} bpm`);
  if (a.suffer_score != null) parts.push(`  Suffer score: ${a.suffer_score}`);
  if (a.kudos_count) parts.push(`  Kudos: ${a.kudos_count}`);

  return parts.join("\n");
}

function activityDetail(a: StravaActivity): string {
  const lines = activitySummary(a).split("\n");

  // Add extra detail fields not in the summary
  if (a.description) lines.push(`  Description: ${a.description}`);
  if (a.max_heartrate) lines.push(`  Max HR: ${Math.round(a.max_heartrate)} bpm`);
  if (a.average_cadence) lines.push(`  Avg cadence: ${Math.round(a.average_cadence)} rpm`);
  if (a.average_watts) lines.push(`  Avg power: ${Math.round(a.average_watts)} W`);
  if (a.weighted_average_watts) lines.push(`  Normalized power: ${Math.round(a.weighted_average_watts)} W`);
  if (a.kilojoules) lines.push(`  Kilojoules: ${Math.round(a.kilojoules)} kJ`);

  const maxSpeedStr = /run/i.test(a.sport_type)
    ? mpsToMilesPace(a.max_speed)
    : `${mpsToMph(a.max_speed)} mph`;
  lines.push(`  Max pace/speed: ${maxSpeedStr}`);
  lines.push(`  Elapsed time: ${formatDuration(a.elapsed_time)}`);
  lines.push(`  Commute: ${a.commute ? "Yes" : "No"}  Trainer: ${a.trainer ? "Yes" : "No"}`);

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

export function registerActivitiesTools(server: McpServer): void {
  // ------------------------------------------------------------------
  // list_activities
  // ------------------------------------------------------------------
  server.registerTool(
    "list_activities",
    {
      description:
        "List recent activities for the authenticated athlete. Optionally filter by date range and cap the number of results.",
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .default(20)
          .describe("Maximum number of activities to return (1–200, default 20)."),
        before: z
          .string()
          .optional()
          .describe("Return activities before this date (ISO 8601, e.g. '2024-12-31')."),
        after: z
          .string()
          .optional()
          .describe("Return activities after this date (ISO 8601, e.g. '2024-01-01')."),
      },
    },
    async (args) => {
      try {
        const options: { maxItems: number; before?: number; after?: number } = {
          maxItems: args.limit ?? 20,
        };

        if (args.before) {
          const ts = Math.floor(new Date(args.before).getTime() / 1000);
          if (!isNaN(ts)) options.before = ts;
        }
        if (args.after) {
          const ts = Math.floor(new Date(args.after).getTime() / 1000);
          if (!isNaN(ts)) options.after = ts;
        }

        const activities = await stravaClient.listActivities(options);
        logger.info("list_activities called", { count: activities.length });

        if (activities.length === 0) {
          return { content: [{ type: "text", text: "No activities found for the given filters." }] };
        }

        const text = activities.map(activitySummary).join("\n\n---\n\n");
        return { content: [{ type: "text", text }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("list_activities failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );

  // ------------------------------------------------------------------
  // get_activity
  // ------------------------------------------------------------------
  server.registerTool(
    "get_activity",
    {
      description:
        "Get detailed information about a specific activity by its Strava activity ID.",
      inputSchema: {
        activity_id: z
          .number()
          .int()
          .positive()
          .describe("The Strava activity ID (numeric)."),
      },
    },
    async (args) => {
      try {
        const activity = await stravaClient.getActivity(args.activity_id);
        logger.info("get_activity called", { id: args.activity_id });
        return { content: [{ type: "text", text: activityDetail(activity) }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("get_activity failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );

  // ------------------------------------------------------------------
  // get_activity_laps
  // ------------------------------------------------------------------
  server.registerTool(
    "get_activity_laps",
    {
      description:
        "Get the lap splits for a specific activity by its Strava activity ID.",
      inputSchema: {
        activity_id: z
          .number()
          .int()
          .positive()
          .describe("The Strava activity ID (numeric)."),
      },
    },
    async (args) => {
      try {
        const [activity, laps] = await Promise.all([
          stravaClient.getActivity(args.activity_id),
          stravaClient.getActivityLaps(args.activity_id),
        ]);
        logger.info("get_activity_laps called", { id: args.activity_id, laps: laps.length });

        if (laps.length === 0) {
          return { content: [{ type: "text", text: "No laps found for this activity." }] };
        }

        const isRun = /run/i.test(activity.sport_type);
        const header = `${activity.name} — ${laps.length} lap${laps.length === 1 ? "" : "s"}`;
        const text = [header, "", ...laps.map((lap) => lapSummary(lap, isRun))].join("\n\n");
        return { content: [{ type: "text", text }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("get_activity_laps failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );

  // ------------------------------------------------------------------
  // get_activity_zones
  // ------------------------------------------------------------------
  server.registerTool(
    "get_activity_zones",
    {
      description:
        "Get heart rate and power zone distributions for a specific activity. Requires a Strava Summit subscription.",
      inputSchema: {
        activity_id: z
          .number()
          .int()
          .positive()
          .describe("The Strava activity ID (numeric)."),
      },
    },
    async (args) => {
      try {
        const zones = await stravaClient.getActivityZones(args.activity_id);
        logger.info("get_activity_zones called", { id: args.activity_id });
        return { content: [{ type: "text", text: formatZones(zones) }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("get_activity_zones failed", msg);
        // Summit-gated endpoint: surface a clear explanation for non-200 responses
        return {
          content: [
            {
              type: "text",
              text: `Activity zones are a Strava Summit feature. This account does not have access, or the activity does not support zones. (${msg})`,
            },
          ],
        };
      }
    },
  );

  // ------------------------------------------------------------------
  // search_activities
  // ------------------------------------------------------------------
  server.registerTool(
    "search_activities",
    {
      description:
        "Search recent activities by name keyword and/or sport type. Fetches up to `fetch_limit` activities from Strava then filters locally.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe("Keyword to search for in activity names (case-insensitive)."),
        sport_type: z
          .string()
          .optional()
          .describe(
            "Filter by sport type, e.g. 'Run', 'Ride', 'Swim', 'Walk', 'Hike'. Case-insensitive.",
          ),
        fetch_limit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .default(100)
          .describe("How many recent activities to fetch from Strava before filtering (1–200, default 100)."),
      },
    },
    async (args) => {
      try {
        const activities = await stravaClient.listActivities({
          maxItems: args.fetch_limit ?? 100,
        });
        logger.info("search_activities called", {
          query: args.query,
          sport_type: args.sport_type,
          fetched: activities.length,
        });

        let results: StravaActivity[] = activities;

        if (args.query) {
          const q = args.query.toLowerCase();
          results = results.filter((a) => a.name.toLowerCase().includes(q));
        }

        if (args.sport_type) {
          const st = args.sport_type.toLowerCase();
          results = results.filter(
            (a) =>
              a.sport_type.toLowerCase() === st ||
              a.type.toLowerCase() === st,
          );
        }

        if (results.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: "No activities matched your search criteria.",
              },
            ],
          };
        }

        const text = results.map(activitySummary).join("\n\n---\n\n");
        return {
          content: [
            {
              type: "text",
              text: `Found ${results.length} matching activities:\n\n${text}`,
            },
          ],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("search_activities failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );
}
