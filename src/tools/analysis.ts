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
import { StravaActivity } from "../types.js";

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function isoToTimestamp(iso: string): number {
  return Math.floor(new Date(iso).getTime() / 1000);
}

/** Parse a date string into a start-of-day UTC timestamp (seconds). */
function dateToStartTs(iso: string): number {
  const d = new Date(iso);
  d.setUTCHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

/** Parse a date string into an end-of-day UTC timestamp (seconds). */
function dateToEndTs(iso: string): number {
  const d = new Date(iso);
  d.setUTCHours(23, 59, 59, 999);
  return Math.floor(d.getTime() / 1000);
}

function filterBySport(activities: StravaActivity[], sportType?: string): StravaActivity[] {
  if (!sportType) return activities;
  const st = sportType.toLowerCase();
  return activities.filter(
    (a) => a.sport_type.toLowerCase() === st || a.type.toLowerCase() === st,
  );
}

interface BlockMetrics {
  count: number;
  totalDistanceMi: number;
  totalMovingSec: number;
  totalElevFt: number;
  avgPaceOrSpeed: string;
  avgHR: number | null;
  days: number;
  activities: StravaActivity[];
}

function computeBlockMetrics(activities: StravaActivity[], days: number): BlockMetrics {
  const count = activities.length;
  const totalDistanceM = activities.reduce((s, a) => s + a.distance, 0);
  const totalMovingSec = activities.reduce((s, a) => s + a.moving_time, 0);
  const totalElevM = activities.reduce((s, a) => s + a.total_elevation_gain, 0);

  const hrActivities = activities.filter((a) => a.average_heartrate != null);
  const avgHR =
    hrActivities.length > 0
      ? hrActivities.reduce((s, a) => s + (a.average_heartrate ?? 0), 0) / hrActivities.length
      : null;

  const totalDistanceMi = metresToMiles(totalDistanceM);
  const totalElevFt = metresToFeet(totalElevM);

  // Determine dominant sport type for pace/speed display
  const runCount = activities.filter((a) => /run/i.test(a.sport_type)).length;
  const isRunDominant = runCount > activities.length / 2;

  let avgPaceOrSpeed = "N/A";
  if (totalMovingSec > 0 && totalDistanceM > 0) {
    const avgSpeedMs = totalDistanceM / totalMovingSec;
    avgPaceOrSpeed = isRunDominant
      ? mpsToMilesPace(avgSpeedMs)
      : `${mpsToMph(avgSpeedMs)} mph`;
  }

  return {
    count,
    totalDistanceMi,
    totalMovingSec,
    totalElevFt,
    avgPaceOrSpeed,
    avgHR,
    days,
    activities,
  };
}

function renderBlockMetrics(label: string, m: BlockMetrics): string {
  const weeksApprox = m.days / 7;
  const miPerWeek = weeksApprox > 0 ? (m.totalDistanceMi / weeksApprox).toFixed(1) : "N/A";
  const lines: string[] = [
    `${label}:`,
    `  Activities: ${m.count}`,
    `  Total distance: ${m.totalDistanceMi.toFixed(1)} mi (${miPerWeek} mi/wk avg)`,
    `  Total time: ${formatDuration(m.totalMovingSec)}`,
    `  Total elevation: ${m.totalElevFt.toLocaleString()} ft`,
    `  Avg pace/speed: ${m.avgPaceOrSpeed}`,
  ];
  if (m.avgHR !== null) lines.push(`  Avg HR: ${Math.round(m.avgHR)} bpm`);
  return lines.join("\n");
}

/** Return the Monday (UTC) of the week containing the given timestamp. */
function weekStart(ts: number): number {
  const d = new Date(ts * 1000);
  const day = d.getUTCDay(); // 0=Sun, 1=Mon...
  const diff = (day === 0 ? -6 : 1 - day);
  d.setUTCDate(d.getUTCDate() + diff);
  d.setUTCHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

/** Return the start of the calendar day (UTC) for a timestamp. */
function dayStart(ts: number): number {
  const d = new Date(ts * 1000);
  d.setUTCHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

function formatDateLabel(ts: number): string {
  return new Date(ts * 1000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

export function registerAnalysisTools(server: McpServer): void {
  // ------------------------------------------------------------------
  // analyze_training_load
  // ------------------------------------------------------------------
  server.registerTool(
    "analyze_training_load",
    {
      description:
        "Analyze training load over a recent period. Returns totals and a week-by-week breakdown of volume, time, elevation, and average pace/HR.",
      inputSchema: {
        days: z
          .number()
          .int()
          .min(1)
          .max(365)
          .default(28)
          .describe("How many days back to analyze (1–365, default 28)."),
        sport_type: z
          .string()
          .optional()
          .describe("Filter to a single sport type, e.g. 'Run', 'Ride'. Omit for all sports."),
        after: z
          .string()
          .optional()
          .describe(
            "Analyze activities after this date (ISO 8601, e.g. '2024-01-01'). Overrides `days` when provided alongside `before`.",
          ),
        before: z
          .string()
          .optional()
          .describe("Analyze activities before this date (ISO 8601, e.g. '2024-03-31')."),
      },
    },
    async (args) => {
      try {
        const nowSec = Math.floor(Date.now() / 1000);
        let afterTs: number;
        let beforeTs: number = nowSec;
        let periodDays: number = args.days ?? 28;

        if (args.before) beforeTs = dateToEndTs(args.before);
        if (args.after) {
          afterTs = dateToStartTs(args.after);
          periodDays = Math.round((beforeTs - afterTs) / 86400);
        } else {
          afterTs = beforeTs - periodDays * 86400;
        }

        const all = await stravaClient.listActivities({
          after: afterTs,
          before: beforeTs,
          maxItems: 200,
        });

        const activities = filterBySport(all, args.sport_type);
        logger.info("analyze_training_load called", {
          fetched: all.length,
          filtered: activities.length,
          periodDays,
        });

        if (activities.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: `No activities found for the ${periodDays}-day window${args.sport_type ? ` (sport: ${args.sport_type})` : ""}.`,
              },
            ],
          };
        }

        const metrics = computeBlockMetrics(activities, periodDays);
        const header = renderBlockMetrics(
          `Training Load — ${formatDateLabel(afterTs)} → ${formatDateLabel(beforeTs)}`,
          metrics,
        );

        // Week-by-week breakdown
        const weekMap = new Map<number, StravaActivity[]>();
        for (const a of activities) {
          const ts = isoToTimestamp(a.start_date);
          const wk = weekStart(ts);
          if (!weekMap.has(wk)) weekMap.set(wk, []);
          weekMap.get(wk)!.push(a);
        }

        const weekKeys = [...weekMap.keys()].sort((a, b) => a - b);
        const weekLines: string[] = ["", "Week-by-week breakdown:"];
        for (const wk of weekKeys) {
          const wActs = weekMap.get(wk)!;
          const wDistMi = metresToMiles(wActs.reduce((s, a) => s + a.distance, 0));
          const wTimeSec = wActs.reduce((s, a) => s + a.moving_time, 0);
          const wElevFt = metresToFeet(wActs.reduce((s, a) => s + a.total_elevation_gain, 0));

          const hrActs = wActs.filter((a) => a.average_heartrate != null);
          const wAvgHR =
            hrActs.length > 0
              ? Math.round(hrActs.reduce((s, a) => s + (a.average_heartrate ?? 0), 0) / hrActs.length)
              : null;

          const isRunDom = wActs.filter((a) => /run/i.test(a.sport_type)).length > wActs.length / 2;
          const wTotalDistM = wActs.reduce((s, a) => s + a.distance, 0);
          let wPace = "N/A";
          if (wTimeSec > 0 && wTotalDistM > 0) {
            const spd = wTotalDistM / wTimeSec;
            wPace = isRunDom ? mpsToMilesPace(spd) : `${mpsToMph(spd)} mph`;
          }

          let weekLine =
            `  Wk of ${formatDateLabel(wk)}: ${wActs.length} act · ` +
            `${wDistMi.toFixed(1)} mi · ${formatDuration(wTimeSec)} · ` +
            `${wElevFt.toLocaleString()} ft · ${wPace}`;
          if (wAvgHR !== null) weekLine += ` · ${wAvgHR} bpm`;
          weekLines.push(weekLine);
        }

        const text = [header, ...weekLines].join("\n");
        return { content: [{ type: "text", text }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("analyze_training_load failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );

  // ------------------------------------------------------------------
  // compare_training_blocks
  // ------------------------------------------------------------------
  server.registerTool(
    "compare_training_blocks",
    {
      description:
        "Compare two training blocks side-by-side. Returns totals and deltas for volume, time, elevation, and pace across both periods.",
      inputSchema: {
        block_a_start: z
          .string()
          .describe("Start date of block A (ISO 8601, e.g. '2024-01-01')."),
        block_a_end: z
          .string()
          .describe("End date of block A (ISO 8601, e.g. '2024-01-28')."),
        block_b_start: z
          .string()
          .describe("Start date of block B (ISO 8601, e.g. '2024-02-01')."),
        block_b_end: z
          .string()
          .describe("End date of block B (ISO 8601, e.g. '2024-02-28')."),
        sport_type: z
          .string()
          .optional()
          .describe("Filter to a single sport type, e.g. 'Run', 'Ride'. Omit for all sports."),
      },
    },
    async (args) => {
      try {
        const aAfter = dateToStartTs(args.block_a_start);
        const aBefore = dateToEndTs(args.block_a_end);
        const bAfter = dateToStartTs(args.block_b_start);
        const bBefore = dateToEndTs(args.block_b_end);

        const aDays = Math.round((aBefore - aAfter) / 86400) + 1;
        const bDays = Math.round((bBefore - bAfter) / 86400) + 1;

        const [allA, allB] = await Promise.all([
          stravaClient.listActivities({ after: aAfter, before: aBefore, maxItems: 200 }),
          stravaClient.listActivities({ after: bAfter, before: bBefore, maxItems: 200 }),
        ]);

        const activitiesA = filterBySport(allA, args.sport_type);
        const activitiesB = filterBySport(allB, args.sport_type);

        logger.info("compare_training_blocks called", {
          blockA: activitiesA.length,
          blockB: activitiesB.length,
        });

        const mA = computeBlockMetrics(activitiesA, aDays);
        const mB = computeBlockMetrics(activitiesB, bDays);

        const labelA = `Block A (${args.block_a_start} → ${args.block_a_end})`;
        const labelB = `Block B (${args.block_b_start} → ${args.block_b_end})`;

        const blockAText = renderBlockMetrics(labelA, mA);
        const blockBText = renderBlockMetrics(labelB, mB);

        // Delta summary
        function pctChange(a: number, b: number): string {
          if (a === 0) return b === 0 ? "±0%" : "+∞%";
          const pct = ((b - a) / a) * 100;
          return (pct >= 0 ? "+" : "") + pct.toFixed(1) + "%";
        }

        const deltaLines: string[] = [
          "",
          "Deltas (B vs A):",
          `  Activities: ${mB.count - mA.count >= 0 ? "+" : ""}${mB.count - mA.count} (${pctChange(mA.count, mB.count)})`,
          `  Distance:   ${(mB.totalDistanceMi - mA.totalDistanceMi >= 0 ? "+" : "")}${(mB.totalDistanceMi - mA.totalDistanceMi).toFixed(1)} mi (${pctChange(mA.totalDistanceMi, mB.totalDistanceMi)})`,
          `  Time:       ${mB.totalMovingSec >= mA.totalMovingSec ? "+" : ""}${formatDuration(Math.abs(mB.totalMovingSec - mA.totalMovingSec))} (${pctChange(mA.totalMovingSec, mB.totalMovingSec)})`,
          `  Elevation:  ${(mB.totalElevFt - mA.totalElevFt >= 0 ? "+" : "")}${Math.round(mB.totalElevFt - mA.totalElevFt).toLocaleString()} ft (${pctChange(mA.totalElevFt, mB.totalElevFt)})`,
        ];

        if (mA.avgHR !== null && mB.avgHR !== null) {
          const hrDiff = Math.round(mB.avgHR - mA.avgHR);
          deltaLines.push(
            `  Avg HR:     ${hrDiff >= 0 ? "+" : ""}${hrDiff} bpm (${pctChange(mA.avgHR, mB.avgHR)})`,
          );
        }

        const text = [blockAText, "", blockBText, ...deltaLines].join("\n");
        return { content: [{ type: "text", text }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("compare_training_blocks failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );

  // ------------------------------------------------------------------
  // get_training_timeseries
  // ------------------------------------------------------------------
  server.registerTool(
    "get_training_timeseries",
    {
      description:
        "Return a time-series of training volume bucketed by week or day. Useful for charting trends in mileage, time, elevation, and average HR over a date range.",
      inputSchema: {
        after: z
          .string()
          .describe("Start of the date range (ISO 8601, e.g. '2024-01-01')."),
        before: z
          .string()
          .describe("End of the date range (ISO 8601, e.g. '2024-06-30')."),
        granularity: z
          .enum(["week", "day"])
          .default("week")
          .describe("Bucket size: 'week' (default) or 'day'."),
        sport_type: z
          .string()
          .optional()
          .describe("Filter to a single sport type, e.g. 'Run', 'Ride'. Omit for all sports."),
      },
    },
    async (args) => {
      try {
        const afterTs = dateToStartTs(args.after);
        const beforeTs = dateToEndTs(args.before);
        const granularity = args.granularity ?? "week";

        const all = await stravaClient.listActivities({
          after: afterTs,
          before: beforeTs,
          maxItems: 200,
        });

        const activities = filterBySport(all, args.sport_type);
        logger.info("get_training_timeseries called", {
          fetched: all.length,
          filtered: activities.length,
          granularity,
        });

        if (activities.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: `No activities found between ${args.after} and ${args.before}${args.sport_type ? ` (sport: ${args.sport_type})` : ""}.`,
              },
            ],
          };
        }

        // Bucket activities
        const bucketFn = granularity === "week" ? weekStart : dayStart;
        const bucketMap = new Map<number, StravaActivity[]>();

        for (const a of activities) {
          const ts = isoToTimestamp(a.start_date);
          const bucket = bucketFn(ts);
          if (!bucketMap.has(bucket)) bucketMap.set(bucket, []);
          bucketMap.get(bucket)!.push(a);
        }

        const bucketKeys = [...bucketMap.keys()].sort((a, b) => a - b);

        const sportLabel = args.sport_type ? ` (${args.sport_type})` : "";
        const header =
          `Training timeseries${sportLabel} — ${args.after} → ${args.before} by ${granularity}:`;
        const lines: string[] = [header, ""];

        let totalDistMi = 0;
        let totalSec = 0;

        for (const bk of bucketKeys) {
          const acts = bucketMap.get(bk)!;
          const distM = acts.reduce((s, a) => s + a.distance, 0);
          const distMi = metresToMiles(distM);
          const timeSec = acts.reduce((s, a) => s + a.moving_time, 0);
          const elevFt = metresToFeet(acts.reduce((s, a) => s + a.total_elevation_gain, 0));

          const hrActs = acts.filter((a) => a.average_heartrate != null);
          const avgHR =
            hrActs.length > 0
              ? Math.round(hrActs.reduce((s, a) => s + (a.average_heartrate ?? 0), 0) / hrActs.length)
              : null;

          const isRunDom = acts.filter((a) => /run/i.test(a.sport_type)).length > acts.length / 2;
          let paceStr = "N/A";
          if (timeSec > 0 && distM > 0) {
            const spd = distM / timeSec;
            paceStr = isRunDom ? mpsToMilesPace(spd) : `${mpsToMph(spd)} mph`;
          }

          let line =
            `${formatDateLabel(bk)}: ${acts.length} act · ` +
            `${distMi.toFixed(1)} mi · ${formatDuration(timeSec)} · ` +
            `${elevFt.toLocaleString()} ft elev · ${paceStr}`;
          if (avgHR !== null) line += ` · ${avgHR} bpm`;

          lines.push(line);
          totalDistMi += distMi;
          totalSec += timeSec;
        }

        lines.push(
          "",
          `Totals: ${activities.length} activities · ${totalDistMi.toFixed(1)} mi · ${formatDuration(totalSec)}`,
        );

        return { content: [{ type: "text", text: lines.join("\n") }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("get_training_timeseries failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );

  // ------------------------------------------------------------------
  // get_activity_streams  (advanced — raw sensor data)
  // ------------------------------------------------------------------
  server.registerTool(
    "get_activity_streams",
    {
      description:
        "Fetch raw data streams for a specific activity (heart rate, altitude, pace, power, cadence, etc.). " +
        "Returns per-data-point arrays plus summary statistics. Useful for in-depth analysis of a single effort.",
      inputSchema: {
        activity_id: z
          .number()
          .int()
          .positive()
          .describe("The Strava activity ID (numeric)."),
        types: z
          .array(
            z.enum([
              "time",
              "distance",
              "heartrate",
              "altitude",
              "velocity_smooth",
              "cadence",
              "watts",
              "grade_smooth",
              "moving",
              "latlng",
            ]),
          )
          .default(["time", "distance", "heartrate", "altitude", "velocity_smooth"])
          .describe(
            "Which streams to fetch. Defaults to time, distance, heartrate, altitude, velocity_smooth.",
          ),
      },
    },
    async (args) => {
      try {
        const types = args.types ?? ["time", "distance", "heartrate", "altitude", "velocity_smooth"];

        const [activity, streams] = await Promise.all([
          stravaClient.getActivity(args.activity_id),
          stravaClient.getActivityStreams(args.activity_id, types),
        ]);

        logger.info("get_activity_streams called", {
          id: args.activity_id,
          keys: Object.keys(streams),
        });

        const isRun = /run/i.test(activity.sport_type);

        const lines: string[] = [
          `Streams for: ${activity.name} [${activity.id}]`,
          `Sport: ${activity.sport_type}  |  Date: ${new Date(activity.start_date_local).toLocaleDateString()}`,
          "",
        ];

        for (const key of Object.keys(streams)) {
          const stream = streams[key];
          if (!stream || !Array.isArray(stream.data) || stream.data.length === 0) continue;

          const data = stream.data as number[];
          const n = data.length;

          // Summary stats
          const min = Math.min(...data);
          const max = Math.max(...data);
          const avg = data.reduce((s, v) => s + v, 0) / n;

          let label = key;
          let minStr = min.toFixed(1);
          let maxStr = max.toFixed(1);
          let avgStr = avg.toFixed(1);

          switch (key) {
            case "heartrate":
              label = "Heart Rate";
              minStr = `${Math.round(min)} bpm`;
              maxStr = `${Math.round(max)} bpm`;
              avgStr = `${Math.round(avg)} bpm`;
              break;
            case "altitude":
              label = "Altitude";
              minStr = `${metresToFeet(min).toLocaleString()} ft`;
              maxStr = `${metresToFeet(max).toLocaleString()} ft`;
              avgStr = `${metresToFeet(avg).toLocaleString()} ft`;
              break;
            case "distance":
              label = "Distance";
              minStr = `${metresToMiles(min).toFixed(2)} mi`;
              maxStr = `${metresToMiles(max).toFixed(2)} mi`;
              avgStr = `${metresToMiles(avg).toFixed(2)} mi`;
              break;
            case "velocity_smooth":
              label = "Velocity";
              minStr = isRun ? mpsToMilesPace(min || 0.001) : `${mpsToMph(min).toFixed(1)} mph`;
              maxStr = isRun ? mpsToMilesPace(max) : `${mpsToMph(max).toFixed(1)} mph`;
              avgStr = isRun ? mpsToMilesPace(avg) : `${mpsToMph(avg).toFixed(1)} mph`;
              break;
            case "cadence":
              label = "Cadence";
              minStr = `${Math.round(min)} rpm`;
              maxStr = `${Math.round(max)} rpm`;
              avgStr = `${Math.round(avg)} rpm`;
              break;
            case "watts":
              label = "Power";
              minStr = `${Math.round(min)} W`;
              maxStr = `${Math.round(max)} W`;
              avgStr = `${Math.round(avg)} W`;
              break;
            case "grade_smooth":
              label = "Grade";
              minStr = `${min.toFixed(1)}%`;
              maxStr = `${max.toFixed(1)}%`;
              avgStr = `${avg.toFixed(1)}%`;
              break;
            case "time":
              label = "Time";
              minStr = formatDuration(min);
              maxStr = formatDuration(max);
              avgStr = formatDuration(avg);
              break;
          }

          lines.push(
            `${label} (${n} data points):`,
            `  Min: ${minStr}  |  Max: ${maxStr}  |  Avg: ${avgStr}`,
          );
        }

        // Add a note about raw data size
        const sampleStream = Object.values(streams)[0];
        if (sampleStream) {
          lines.push(
            "",
            `Resolution: ${sampleStream.resolution ?? "unknown"}  |  Points: ${sampleStream.original_size ?? sampleStream.data.length}`,
          );
        }

        return { content: [{ type: "text", text: lines.join("\n") }] };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("get_activity_streams failed", msg);
        return { content: [{ type: "text", text: `Error: ${msg}` }] };
      }
    },
  );
}
