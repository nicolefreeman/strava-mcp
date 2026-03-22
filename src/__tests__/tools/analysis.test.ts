jest.mock("../../strava-client", () => ({
  stravaClient: {
    listActivities: jest.fn(),
    getActivity: jest.fn(),
    getActivityStreams: jest.fn(),
  },
}));
jest.mock("../../logger", () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { stravaClient } from "../../strava-client";
import { registerAnalysisTools } from "../../tools/analysis";
import { StravaActivity } from "../../types";

type Handler = (args?: unknown) => Promise<{ content: Array<{ type: string; text: string }> }>;

function buildServer() {
  const handlers = new Map<string, Handler>();
  return {
    registerTool(_name: string, _config: unknown, handler: Handler) {
      handlers.set(_name, handler);
    },
    call(name: string, args?: unknown) {
      return handlers.get(name)!(args);
    },
  };
}

function makeActivity(overrides: Partial<StravaActivity> = {}): StravaActivity {
  return {
    id: 1,
    name: "Run",
    distance: 8046.72,
    moving_time: 2400,
    elapsed_time: 2500,
    total_elevation_gain: 100,
    type: "Run",
    sport_type: "Run",
    start_date: "2024-03-04T10:00:00Z", // Monday
    start_date_local: "2024-03-04T10:00:00",
    timezone: "UTC",
    average_speed: 3.353,
    max_speed: 4.5,
    kudos_count: 0,
    comment_count: 0,
    achievement_count: 0,
    trainer: false,
    commute: false,
    manual: false,
    private: false,
    gear_id: null,
    description: null,
    map: { id: "m1", summary_polyline: "", resource_state: 2 },
    athlete: { id: 1, resource_state: 2 },
    ...overrides,
  };
}

describe("registerAnalysisTools", () => {
  let server: ReturnType<typeof buildServer>;

  beforeEach(() => {
    server = buildServer();
    registerAnalysisTools(server as never);
    jest.clearAllMocks();
  });

  // ------------------------------------------------------------------
  // analyze_training_load
  // ------------------------------------------------------------------
  describe("analyze_training_load", () => {
    it("returns load summary and week breakdown for run activities", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ average_heartrate: 150 }),
        makeActivity({ id: 2, start_date: "2024-03-11T10:00:00Z", average_heartrate: 160 }),
      ]);
      const res = await server.call("analyze_training_load", { days: 28 });
      const text = res.content[0].text;
      expect(text).toContain("Training Load");
      expect(text).toContain("Week-by-week breakdown:");
      expect(text).toContain("bpm"); // avg HR shown
    });

    it("uses before/after args when provided", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity()]);
      await server.call("analyze_training_load", {
        after: "2024-01-01",
        before: "2024-03-31",
        days: 28,
      });
      const opts = (stravaClient.listActivities as jest.Mock).mock.calls[0][0];
      expect(opts.after).toBeGreaterThan(0);
      expect(opts.before).toBeGreaterThan(0);
    });

    it("uses `before` alone (no `after`) with days fallback", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity()]);
      await server.call("analyze_training_load", { before: "2024-03-31", days: 14 });
      const opts = (stravaClient.listActivities as jest.Mock).mock.calls[0][0];
      expect(opts.before).toBeGreaterThan(0);
    });

    it("filters by sport_type when provided", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ sport_type: "Run" }),
        makeActivity({ id: 2, sport_type: "Ride", type: "Ride" }),
      ]);
      const res = await server.call("analyze_training_load", { days: 28, sport_type: "Run" });
      // Should succeed with filtered activities
      expect(res.content[0].text).toContain("Training Load");
    });

    it("returns 'no activities' message when empty", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([]);
      const res = await server.call("analyze_training_load", { days: 28 });
      expect(res.content[0].text).toContain("No activities found");
    });

    it("includes sport filter in no-results message", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([]);
      const res = await server.call("analyze_training_load", { days: 28, sport_type: "Swim" });
      expect(res.content[0].text).toContain("sport: Swim");
    });

    it("handles activities without HR (avgHR null)", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ average_heartrate: undefined }),
      ]);
      const res = await server.call("analyze_training_load", { days: 28 });
      expect(res.content[0].text).not.toContain("bpm");
    });

    it("shows mph for ride-dominant activities", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ sport_type: "Ride", type: "Ride" }),
        makeActivity({ id: 2, sport_type: "Ride", type: "Ride" }),
      ]);
      const res = await server.call("analyze_training_load", { days: 28 });
      expect(res.content[0].text).toContain("mph");
    });

    it("shows N/A pace when no distance/time", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ distance: 0, moving_time: 0 }),
      ]);
      const res = await server.call("analyze_training_load", { days: 28 });
      expect(res.content[0].text).toContain("N/A");
    });

    it("handles Sunday activity (weekStart edge case day=0)", async () => {
      // 2024-03-10 is a Sunday
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ start_date: "2024-03-10T10:00:00Z" }),
      ]);
      const res = await server.call("analyze_training_load", { days: 28 });
      expect(res.content[0].text).toContain("Week-by-week breakdown:");
    });

    it("uses default days=28 when days arg is undefined", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([]);
      // Pass no `days` so args.days is undefined → exercises the `?? 28` branch
      await server.call("analyze_training_load", {});
      const opts = (stravaClient.listActivities as jest.Mock).mock.calls[0][0];
      // afterTs should be ~28 days before beforeTs (nowSec)
      const nowSec = Math.floor(Date.now() / 1000);
      expect(nowSec - opts.after).toBeGreaterThanOrEqual(28 * 86400 - 5);
      expect(nowSec - opts.after).toBeLessThanOrEqual(28 * 86400 + 5);
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.listActivities as jest.Mock).mockRejectedValue(new Error("fetch failed"));
      const res = await server.call("analyze_training_load", { days: 28 });
      expect(res.content[0].text).toBe("Error: fetch failed");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.listActivities as jest.Mock).mockRejectedValue("raw fail");
      const res = await server.call("analyze_training_load", { days: 28 });
      expect(res.content[0].text).toBe("Error: raw fail");
    });

    it("week breakdown shows HR when activities have HR", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ start_date: "2024-03-04T10:00:00Z", average_heartrate: 145 }),
      ]);
      const res = await server.call("analyze_training_load", { days: 28 });
      // Week line should include bpm
      expect(res.content[0].text).toMatch(/\d+ bpm/);
    });

    it("week breakdown omits HR when no activity has HR", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ start_date: "2024-03-04T10:00:00Z", average_heartrate: undefined }),
      ]);
      const res = await server.call("analyze_training_load", { days: 28 });
      // The week breakdown line should not include bpm
      const lines = res.content[0].text.split("\n");
      const weekLines = lines.filter((l) => l.startsWith("  Wk of"));
      expect(weekLines.every((l) => !l.includes("bpm"))).toBe(true);
    });

    it("week breakdown uses mph for ride-dominant week", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ sport_type: "Ride", type: "Ride", start_date: "2024-03-04T10:00:00Z" }),
        makeActivity({ id: 2, sport_type: "Ride", type: "Ride", start_date: "2024-03-05T10:00:00Z" }),
      ]);
      const res = await server.call("analyze_training_load", { days: 28 });
      const lines = res.content[0].text.split("\n");
      const weekLine = lines.find((l) => l.startsWith("  Wk of"));
      expect(weekLine).toMatch(/mph/);
    });

    it("week breakdown shows N/A when no distance/time", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ distance: 0, moving_time: 0, start_date: "2024-03-04T10:00:00Z" }),
      ]);
      const res = await server.call("analyze_training_load", { days: 28 });
      const lines = res.content[0].text.split("\n");
      const weekLine = lines.find((l) => l.startsWith("  Wk of"));
      expect(weekLine).toContain("N/A");
    });
  });

  // ------------------------------------------------------------------
  // compare_training_blocks
  // ------------------------------------------------------------------
  describe("compare_training_blocks", () => {
    const BASE_ARGS = {
      block_a_start: "2024-01-01",
      block_a_end: "2024-01-28",
      block_b_start: "2024-02-01",
      block_b_end: "2024-02-28",
    };

    it("compares two blocks and shows deltas", async () => {
      (stravaClient.listActivities as jest.Mock)
        .mockResolvedValueOnce([makeActivity({ distance: 40000, moving_time: 14400 })]) // block A
        .mockResolvedValueOnce([makeActivity({ id: 2, distance: 48000, moving_time: 16200 })]); // block B

      const res = await server.call("compare_training_blocks", BASE_ARGS);
      const text = res.content[0].text;
      expect(text).toContain("Block A");
      expect(text).toContain("Block B");
      expect(text).toContain("Deltas (B vs A):");
      expect(text).toContain("Distance:");
      expect(text).toContain("Time:");
      expect(text).toContain("Elevation:");
    });

    it("includes HR delta when both blocks have HR data", async () => {
      (stravaClient.listActivities as jest.Mock)
        .mockResolvedValueOnce([makeActivity({ average_heartrate: 150 })])
        .mockResolvedValueOnce([makeActivity({ id: 2, average_heartrate: 155 })]);

      const res = await server.call("compare_training_blocks", BASE_ARGS);
      expect(res.content[0].text).toContain("Avg HR:");
    });

    it("omits HR delta line when one block has no HR", async () => {
      (stravaClient.listActivities as jest.Mock)
        .mockResolvedValueOnce([makeActivity({ average_heartrate: undefined })])
        .mockResolvedValueOnce([makeActivity({ id: 2, average_heartrate: 155 })]);

      const res = await server.call("compare_training_blocks", BASE_ARGS);
      // Block B's summary section will show "Avg HR: 155 bpm" — that's expected.
      // What must NOT appear is the delta line which has extra alignment spaces: "Avg HR:     "
      const deltaSection = res.content[0].text.split("Deltas (B vs A):")[1] ?? "";
      expect(deltaSection).not.toContain("Avg HR:");
    });

    it("filters by sport_type when provided", async () => {
      (stravaClient.listActivities as jest.Mock)
        .mockResolvedValueOnce([makeActivity({ sport_type: "Run" }), makeActivity({ id: 2, sport_type: "Ride", type: "Ride" })])
        .mockResolvedValueOnce([makeActivity({ id: 3, sport_type: "Run" })]);

      const res = await server.call("compare_training_blocks", { ...BASE_ARGS, sport_type: "Run" });
      expect(res.content[0].text).toContain("Block A");
    });

    it("handles pctChange when block A count is 0 and B count is 0", async () => {
      // Both blocks empty means count=0 for both → pctChange(0,0) = "±0%"
      (stravaClient.listActivities as jest.Mock)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      const res = await server.call("compare_training_blocks", BASE_ARGS);
      expect(res.content[0].text).toContain("±0%");
    });

    it("handles pctChange when block A count is 0 and B count > 0 (+∞%)", async () => {
      (stravaClient.listActivities as jest.Mock)
        .mockResolvedValueOnce([]) // block A: 0 activities
        .mockResolvedValueOnce([makeActivity()]); // block B: 1 activity

      const res = await server.call("compare_training_blocks", BASE_ARGS);
      expect(res.content[0].text).toContain("+∞%");
    });

    it("shows positive delta with + prefix", async () => {
      (stravaClient.listActivities as jest.Mock)
        .mockResolvedValueOnce([makeActivity()])
        .mockResolvedValueOnce([makeActivity({ id: 2 }), makeActivity({ id: 3 })]);

      const res = await server.call("compare_training_blocks", BASE_ARGS);
      // B has more activities than A → positive delta
      expect(res.content[0].text).toMatch(/Activities: \+1/);
    });

    it("shows negative delta without + prefix when B < A", async () => {
      // Block A: 2 large activities; Block B: 1 small activity → all deltas negative
      (stravaClient.listActivities as jest.Mock)
        .mockResolvedValueOnce([
          makeActivity({ distance: 20000, moving_time: 7200, total_elevation_gain: 500, average_heartrate: 165 }),
          makeActivity({ id: 2, distance: 20000, moving_time: 7200, total_elevation_gain: 500, average_heartrate: 165 }),
        ])
        .mockResolvedValueOnce([
          makeActivity({ id: 3, distance: 5000, moving_time: 1800, total_elevation_gain: 100, average_heartrate: 145 }),
        ]);

      const res = await server.call("compare_training_blocks", BASE_ARGS);
      const text = res.content[0].text;
      // Negative delta: no leading "+" for activities, distance, time, elevation
      expect(text).toMatch(/Activities: -1/);
      // pctChange: pct < 0 → no leading "+" in percentage (e.g., "-50.0%")
      expect(text).toMatch(/-\d+\.\d+%/);
      // Negative HR delta: hrDiff < 0 → no leading "+"
      expect(text).toMatch(/Avg HR:\s+-\d+ bpm/);
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.listActivities as jest.Mock).mockRejectedValue(new Error("block error"));
      const res = await server.call("compare_training_blocks", BASE_ARGS);
      expect(res.content[0].text).toBe("Error: block error");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.listActivities as jest.Mock).mockRejectedValue("block rejection");
      const res = await server.call("compare_training_blocks", BASE_ARGS);
      expect(res.content[0].text).toBe("Error: block rejection");
    });
  });

  // ------------------------------------------------------------------
  // get_training_timeseries
  // ------------------------------------------------------------------
  describe("get_training_timeseries", () => {
    const BASE_ARGS = { after: "2024-01-01", before: "2024-03-31", granularity: "week" };

    it("returns week-granularity timeseries", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ start_date: "2024-01-08T10:00:00Z", average_heartrate: 148 }),
        makeActivity({ id: 2, start_date: "2024-01-15T10:00:00Z" }),
      ]);
      const res = await server.call("get_training_timeseries", BASE_ARGS);
      const text = res.content[0].text;
      expect(text).toContain("timeseries");
      expect(text).toContain("by week");
      expect(text).toContain("Totals:");
    });

    it("returns day-granularity timeseries", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ start_date: "2024-01-08T10:00:00Z" }),
      ]);
      const res = await server.call("get_training_timeseries", { ...BASE_ARGS, granularity: "day" });
      expect(res.content[0].text).toContain("by day");
    });

    it("includes HR in bucket when activities have HR", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ average_heartrate: 152 }),
      ]);
      const res = await server.call("get_training_timeseries", BASE_ARGS);
      expect(res.content[0].text).toContain("bpm");
    });

    it("omits HR in bucket when no HR data", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ average_heartrate: undefined }),
      ]);
      const res = await server.call("get_training_timeseries", BASE_ARGS);
      // bucket line should not have bpm
      const lines = res.content[0].text.split("\n");
      const bucketLines = lines.filter((l) => /^\d{4}-\d{2}-\d{2}:/.test(l));
      expect(bucketLines.every((l) => !l.includes("bpm"))).toBe(true);
    });

    it("shows mph for ride-dominant bucket", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ sport_type: "Ride", type: "Ride" }),
        makeActivity({ id: 2, sport_type: "Ride", type: "Ride" }),
      ]);
      const res = await server.call("get_training_timeseries", BASE_ARGS);
      expect(res.content[0].text).toContain("mph");
    });

    it("shows N/A pace when distance or time is zero", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ distance: 0, moving_time: 0 }),
      ]);
      const res = await server.call("get_training_timeseries", BASE_ARGS);
      expect(res.content[0].text).toContain("N/A");
    });

    it("filters by sport_type", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ sport_type: "Run" }),
        makeActivity({ id: 2, sport_type: "Ride", type: "Ride" }),
      ]);
      const res = await server.call("get_training_timeseries", { ...BASE_ARGS, sport_type: "Run" });
      expect(res.content[0].text).toContain("(Run)");
    });

    it("includes sport label when sport_type is set", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity()]);
      const res = await server.call("get_training_timeseries", { ...BASE_ARGS, sport_type: "Run" });
      expect(res.content[0].text).toContain("(Run)");
    });

    it("returns 'no activities' when empty", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([]);
      const res = await server.call("get_training_timeseries", BASE_ARGS);
      expect(res.content[0].text).toContain("No activities found");
    });

    it("includes sport in no-results message when sport_type set", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([]);
      const res = await server.call("get_training_timeseries", { ...BASE_ARGS, sport_type: "Swim" });
      expect(res.content[0].text).toContain("sport: Swim");
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.listActivities as jest.Mock).mockRejectedValue(new Error("ts error"));
      const res = await server.call("get_training_timeseries", BASE_ARGS);
      expect(res.content[0].text).toBe("Error: ts error");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.listActivities as jest.Mock).mockRejectedValue("ts rejection");
      const res = await server.call("get_training_timeseries", BASE_ARGS);
      expect(res.content[0].text).toBe("Error: ts rejection");
    });

    it("uses default granularity 'week' when undefined", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity()]);
      const res = await server.call("get_training_timeseries", { after: "2024-01-01", before: "2024-03-31" });
      expect(res.content[0].text).toContain("by week");
    });
  });

  // ------------------------------------------------------------------
  // get_activity_streams
  // ------------------------------------------------------------------
  describe("get_activity_streams", () => {
    const BASE_ARGS = { activity_id: 42, types: ["heartrate", "altitude"] };

    function makeActivity100() {
      return makeActivity({ id: 42, name: "Test Run", sport_type: "Run", start_date_local: "2024-03-04T10:00:00" });
    }

    it("returns stream summary with heartrate stats", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        heartrate: { data: [120, 140, 160], series_type: "distance", original_size: 3, resolution: "high" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      const text = res.content[0].text;
      expect(text).toContain("Heart Rate");
      expect(text).toContain("bpm");
      expect(text).toContain("Resolution: high");
    });

    it("formats altitude stream with ft", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        altitude: { data: [100, 200, 150], series_type: "distance", original_size: 3, resolution: "medium" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("ft");
    });

    it("formats distance stream in miles", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        distance: { data: [0, 1609, 3218], series_type: "distance", original_size: 3, resolution: "high" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("mi");
    });

    it("formats velocity_smooth as pace (no mph) for run", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        velocity_smooth: { data: [3.0, 3.5, 4.0], series_type: "distance", original_size: 3, resolution: "high" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("Velocity");
      expect(res.content[0].text).not.toContain("mph"); // run uses pace format
    });

    it("formats velocity_smooth as mph for ride", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(
        makeActivity({ id: 42, sport_type: "Ride", type: "Ride" }),
      );
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        velocity_smooth: { data: [5.0, 7.0, 6.0], series_type: "distance", original_size: 3, resolution: "high" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("mph");
    });

    it("formats cadence stream with rpm", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        cadence: { data: [80, 85, 90], series_type: "distance", original_size: 3, resolution: "high" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("rpm");
    });

    it("formats watts stream with W", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        watts: { data: [200, 250, 230], series_type: "distance", original_size: 3, resolution: "high" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("Power");
      expect(res.content[0].text).toContain("W");
    });

    it("formats grade_smooth with %", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        grade_smooth: { data: [-2.0, 0.0, 3.5], series_type: "distance", original_size: 3, resolution: "high" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("%");
    });

    it("formats time stream with duration", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        time: { data: [0, 60, 120], series_type: "time", original_size: 3, resolution: "high" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("Time");
    });

    it("skips empty streams", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        heartrate: { data: [], series_type: "distance", original_size: 0, resolution: "high" },
        altitude: { data: [100, 200], series_type: "distance", original_size: 2, resolution: "high" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).not.toContain("Heart Rate");
      expect(res.content[0].text).toContain("Altitude");
    });

    it("shows resolution from first stream", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        heartrate: { data: [130], series_type: "distance", original_size: 100, resolution: "low" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("Resolution: low");
      expect(res.content[0].text).toContain("Points: 100");
    });

    it("uses data.length as fallback when original_size absent", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        heartrate: { data: [130, 140, 150], series_type: "distance", resolution: "high" } as never,
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("Points: 3");
    });

    it("uses default types when types arg is undefined", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        heartrate: { data: [130], series_type: "distance", original_size: 1, resolution: "high" },
      });
      await server.call("get_activity_streams", { activity_id: 42 });
      const keys = (stravaClient.getActivityStreams as jest.Mock).mock.calls[0][1];
      expect(keys).toContain("heartrate");
      expect(keys).toContain("time");
    });

    it("shows 'unknown' resolution when stream has no resolution property", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        // No `resolution` property → `?? "unknown"` branch
        heartrate: { data: [130, 140], series_type: "distance", original_size: 2 } as never,
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("Resolution: unknown");
    });

    it("omits resolution/points note when no streams are returned", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      // Empty streams object → Object.values({})[0] is undefined → `if (sampleStream)` is false
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({});
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).not.toContain("Resolution:");
    });

    it("handles velocity_smooth min=0 without division error", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity100());
      (stravaClient.getActivityStreams as jest.Mock).mockResolvedValue({
        velocity_smooth: { data: [0, 3.0], series_type: "distance", original_size: 2, resolution: "high" },
      });
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toContain("Velocity");
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.getActivity as jest.Mock).mockRejectedValue(new Error("stream error"));
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toBe("Error: stream error");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.getActivity as jest.Mock).mockRejectedValue("stream rejection");
      const res = await server.call("get_activity_streams", BASE_ARGS);
      expect(res.content[0].text).toBe("Error: stream rejection");
    });
  });
});
