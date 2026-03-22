jest.mock("../../strava-client", () => ({
  stravaClient: {
    getAthlete: jest.fn(),
    getAthleteStats: jest.fn(),
    listActivities: jest.fn(),
    getActivity: jest.fn(),
    getActivityLaps: jest.fn(),
    getActivityZones: jest.fn(),
  },
}));
jest.mock("../../logger", () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { stravaClient } from "../../strava-client";
import { registerActivitiesTools } from "../../tools/activities";
import { StravaActivity, StravaLap } from "../../types";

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
    id: 100,
    name: "Morning Run",
    distance: 8046.72, // 5 miles
    moving_time: 2400,
    elapsed_time: 2500,
    total_elevation_gain: 100,
    type: "Run",
    sport_type: "Run",
    start_date: "2024-03-10T07:00:00Z",
    start_date_local: "2024-03-10T07:00:00",
    timezone: "America/Los_Angeles",
    average_speed: 3.353, // ~9min/mile
    max_speed: 4.5,
    kudos_count: 5,
    comment_count: 0,
    achievement_count: 2,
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

function makeLap(overrides: Partial<StravaLap> = {}): StravaLap {
  return {
    id: 1,
    activity: { id: 100 },
    athlete: { id: 1 },
    name: "Lap 1",
    elapsed_time: 540,
    moving_time: 540,
    start_date: "2024-03-10T07:00:00Z",
    start_date_local: "2024-03-10T07:00:00",
    distance: 1609,
    average_speed: 2.98,
    max_speed: 3.5,
    total_elevation_gain: 10,
    lap_index: 1,
    split: 1,
    ...overrides,
  };
}

describe("registerActivitiesTools", () => {
  let server: ReturnType<typeof buildServer>;

  beforeEach(() => {
    server = buildServer();
    registerActivitiesTools(server as never);
    jest.clearAllMocks();
  });

  // ------------------------------------------------------------------
  // list_activities
  // ------------------------------------------------------------------
  describe("list_activities", () => {
    it("returns formatted activity summaries", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity()]);
      const res = await server.call("list_activities", { limit: 10 });
      expect(res.content[0].text).toContain("Morning Run");
      expect(res.content[0].text).toContain("Run");
    });

    it("returns 'No activities found' when empty", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([]);
      const res = await server.call("list_activities", { limit: 10 });
      expect(res.content[0].text).toContain("No activities found");
    });

    it("passes before/after as unix timestamps", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([]);
      await server.call("list_activities", {
        limit: 10,
        before: "2024-12-31",
        after: "2024-01-01",
      });
      const opts = (stravaClient.listActivities as jest.Mock).mock.calls[0][0];
      expect(opts.before).toBeGreaterThan(0);
      expect(opts.after).toBeGreaterThan(0);
    });

    it("ignores invalid date strings", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([]);
      await server.call("list_activities", { limit: 10, before: "not-a-date", after: "bad" });
      const opts = (stravaClient.listActivities as jest.Mock).mock.calls[0][0];
      expect(opts.before).toBeUndefined();
      expect(opts.after).toBeUndefined();
    });

    it("uses default limit of 20 when limit is undefined", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([]);
      await server.call("list_activities", {});
      const opts = (stravaClient.listActivities as jest.Mock).mock.calls[0][0];
      expect(opts.maxItems).toBe(20);
    });

    it("separates multiple activities with ---", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ id: 1, name: "Run A" }),
        makeActivity({ id: 2, name: "Run B" }),
      ]);
      const res = await server.call("list_activities", { limit: 10 });
      expect(res.content[0].text).toContain("---");
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.listActivities as jest.Mock).mockRejectedValue(new Error("network error"));
      const res = await server.call("list_activities", { limit: 10 });
      expect(res.content[0].text).toBe("Error: network error");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.listActivities as jest.Mock).mockRejectedValue("raw rejection");
      const res = await server.call("list_activities", { limit: 10 });
      expect(res.content[0].text).toBe("Error: raw rejection");
    });

    // activitySummary branches
    it("shows pace (no mph) for run activities", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity({ sport_type: "Run" })]);
      const res = await server.call("list_activities", { limit: 1 });
      expect(res.content[0].text).not.toContain("mph");
    });

    it("shows mph for non-run activities", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity({ sport_type: "Ride", type: "Ride" })]);
      const res = await server.call("list_activities", { limit: 1 });
      expect(res.content[0].text).toContain("mph");
    });

    it("shows average HR when present", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity({ average_heartrate: 155 })]);
      const res = await server.call("list_activities", { limit: 1 });
      expect(res.content[0].text).toContain("155 bpm");
    });

    it("shows suffer score when not null", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity({ suffer_score: 42 })]);
      const res = await server.call("list_activities", { limit: 1 });
      expect(res.content[0].text).toContain("Suffer score: 42");
    });

    it("shows kudos when > 0", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity({ kudos_count: 7 })]);
      const res = await server.call("list_activities", { limit: 1 });
      expect(res.content[0].text).toContain("Kudos: 7");
    });

    it("omits kudos when 0", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([makeActivity({ kudos_count: 0 })]);
      const res = await server.call("list_activities", { limit: 1 });
      expect(res.content[0].text).not.toContain("Kudos:");
    });
  });

  // ------------------------------------------------------------------
  // get_activity
  // ------------------------------------------------------------------
  describe("get_activity", () => {
    it("returns detailed activity info", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(
        makeActivity({
          description: "Felt great",
          max_heartrate: 175,
          average_cadence: 85,
          average_watts: 200,
          weighted_average_watts: 210,
          kilojoules: 900,
        }),
      );
      const res = await server.call("get_activity", { activity_id: 100 });
      const text = res.content[0].text;
      expect(text).toContain("Description: Felt great");
      expect(text).toContain("Max HR: 175 bpm");
      expect(text).toContain("Avg cadence: 85 rpm");
      expect(text).toContain("Avg power: 200 W");
      expect(text).toContain("Normalized power: 210 W");
      expect(text).toContain("Kilojoules: 900 kJ");
      expect(text).toContain("Commute: No");
      expect(text).toContain("Trainer: No");
    });

    it("shows max speed as pace (no mph) for run", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity({ sport_type: "Run", max_speed: 4.5 }));
      const res = await server.call("get_activity", { activity_id: 100 });
      expect(res.content[0].text).toContain("Max pace/speed:");
      expect(res.content[0].text).not.toMatch(/Max pace\/speed:.*mph/);
    });

    it("shows max speed as mph for ride", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity({ sport_type: "Ride", type: "Ride", max_speed: 10 }));
      const res = await server.call("get_activity", { activity_id: 100 });
      expect(res.content[0].text).toMatch(/Max pace\/speed:.*mph/);
    });

    it("shows commute and trainer flags", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity({ commute: true, trainer: true }));
      const res = await server.call("get_activity", { activity_id: 100 });
      expect(res.content[0].text).toContain("Commute: Yes");
      expect(res.content[0].text).toContain("Trainer: Yes");
    });

    it("omits optional fields when absent", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity());
      const res = await server.call("get_activity", { activity_id: 100 });
      const text = res.content[0].text;
      expect(text).not.toContain("Description:");
      expect(text).not.toContain("Max HR:");
      expect(text).not.toContain("Avg cadence:");
      expect(text).not.toContain("Avg power:");
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.getActivity as jest.Mock).mockRejectedValue(new Error("not found"));
      const res = await server.call("get_activity", { activity_id: 100 });
      expect(res.content[0].text).toBe("Error: not found");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.getActivity as jest.Mock).mockRejectedValue({ code: 404 });
      const res = await server.call("get_activity", { activity_id: 100 });
      expect(res.content[0].text).toContain("Error:");
    });
  });

  // ------------------------------------------------------------------
  // get_activity_laps
  // ------------------------------------------------------------------
  describe("get_activity_laps", () => {
    it("returns formatted lap data for a run (pace, no mph)", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity({ sport_type: "Run" }));
      (stravaClient.getActivityLaps as jest.Mock).mockResolvedValue([
        makeLap({ average_heartrate: 150, max_heartrate: 170, average_watts: 210 }),
      ]);
      const res = await server.call("get_activity_laps", { activity_id: 100 });
      const text = res.content[0].text;
      expect(text).toContain("Lap 1");
      expect(text).not.toContain("mph"); // run shows pace, not mph
      expect(text).toContain("150 bpm");
      expect(text).toContain("170 bpm");
      expect(text).toContain("210 W");
    });

    it("shows mph for non-run laps", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity({ sport_type: "Ride", type: "Ride" }));
      (stravaClient.getActivityLaps as jest.Mock).mockResolvedValue([makeLap()]);
      const res = await server.call("get_activity_laps", { activity_id: 100 });
      expect(res.content[0].text).toMatch(/mph/);
    });

    it("returns 'No laps found' when laps array is empty", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity());
      (stravaClient.getActivityLaps as jest.Mock).mockResolvedValue([]);
      const res = await server.call("get_activity_laps", { activity_id: 100 });
      expect(res.content[0].text).toContain("No laps found");
    });

    it("uses singular 'lap' in header for single lap", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity({ name: "Solo Run" }));
      (stravaClient.getActivityLaps as jest.Mock).mockResolvedValue([makeLap()]);
      const res = await server.call("get_activity_laps", { activity_id: 100 });
      expect(res.content[0].text).toContain("Solo Run — 1 lap");
    });

    it("uses plural 'laps' in header for multiple laps", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity({ name: "Long Run" }));
      (stravaClient.getActivityLaps as jest.Mock).mockResolvedValue([makeLap({ lap_index: 1 }), makeLap({ id: 2, lap_index: 2 })]);
      const res = await server.call("get_activity_laps", { activity_id: 100 });
      expect(res.content[0].text).toContain("Long Run — 2 laps");
    });

    it("omits HR and power from lap when absent", async () => {
      (stravaClient.getActivity as jest.Mock).mockResolvedValue(makeActivity());
      (stravaClient.getActivityLaps as jest.Mock).mockResolvedValue([makeLap()]);
      const res = await server.call("get_activity_laps", { activity_id: 100 });
      expect(res.content[0].text).not.toContain("bpm");
      expect(res.content[0].text).not.toContain("power");
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.getActivity as jest.Mock).mockRejectedValue(new Error("lap error"));
      const res = await server.call("get_activity_laps", { activity_id: 100 });
      expect(res.content[0].text).toBe("Error: lap error");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.getActivity as jest.Mock).mockRejectedValue("lap rejection");
      const res = await server.call("get_activity_laps", { activity_id: 100 });
      expect(res.content[0].text).toBe("Error: lap rejection");
    });
  });

  // ------------------------------------------------------------------
  // get_activity_zones
  // ------------------------------------------------------------------
  describe("get_activity_zones", () => {
    it("formats heart rate zones with max=-1 (unbounded)", async () => {
      (stravaClient.getActivityZones as jest.Mock).mockResolvedValue({
        heart_rate: {
          custom_zones: false,
          zones: [
            { min: 0, max: 115, time: 60 },
            { min: 115, max: -1, time: 120 },
          ],
        },
      });
      const res = await server.call("get_activity_zones", { activity_id: 100 });
      const text = res.content[0].text;
      expect(text).toContain("Heart Rate Zones:");
      expect(text).toContain("0–115 bpm");
      expect(text).toContain("115+ bpm"); // max=-1 branch
    });

    it("formats power zones with max=-1", async () => {
      (stravaClient.getActivityZones as jest.Mock).mockResolvedValue({
        power: {
          zones: [
            { min: 0, max: 150, time: 300 },
            { min: 150, max: -1, time: 600 },
          ],
        },
      });
      const res = await server.call("get_activity_zones", { activity_id: 100 });
      const text = res.content[0].text;
      expect(text).toContain("Power Zones:");
      expect(text).toContain("0–150 W");
      expect(text).toContain("150+ W");
    });

    it("adds separator between HR and power sections", async () => {
      (stravaClient.getActivityZones as jest.Mock).mockResolvedValue({
        heart_rate: { zones: [{ min: 0, max: 130, time: 60 }] },
        power: { zones: [{ min: 0, max: 100, time: 60 }] },
      });
      const res = await server.call("get_activity_zones", { activity_id: 100 });
      // Empty line between sections (separator added when lines.length > 0 before power)
      expect(res.content[0].text).toContain("Heart Rate Zones:");
      expect(res.content[0].text).toContain("Power Zones:");
    });

    it("falls back to JSON for unknown zone shape", async () => {
      (stravaClient.getActivityZones as jest.Mock).mockResolvedValue({ unknown: "data" });
      const res = await server.call("get_activity_zones", { activity_id: 100 });
      expect(res.content[0].text).toContain('"unknown"');
    });

    it("handles null zones (String(null) = 'null')", async () => {
      (stravaClient.getActivityZones as jest.Mock).mockResolvedValue(null);
      const res = await server.call("get_activity_zones", { activity_id: 100 });
      expect(res.content[0].text).toBe("null");
    });

    it("handles non-object zone value", async () => {
      (stravaClient.getActivityZones as jest.Mock).mockResolvedValue("not an object");
      const res = await server.call("get_activity_zones", { activity_id: 100 });
      expect(res.content[0].text).toBe("not an object");
    });

    it("handles heart_rate without zones property", async () => {
      (stravaClient.getActivityZones as jest.Mock).mockResolvedValue({
        heart_rate: { custom_zones: false }, // no .zones
      });
      const res = await server.call("get_activity_zones", { activity_id: 100 });
      expect(res.content[0].text).toContain("Heart Rate Zones:");
    });

    it("handles power without zones property", async () => {
      (stravaClient.getActivityZones as jest.Mock).mockResolvedValue({
        power: {},
      });
      const res = await server.call("get_activity_zones", { activity_id: 100 });
      expect(res.content[0].text).toContain("Power Zones:");
    });

    it("returns Summit-gated error message on failure (Error instance)", async () => {
      (stravaClient.getActivityZones as jest.Mock).mockRejectedValue(new Error("Forbidden"));
      const res = await server.call("get_activity_zones", { activity_id: 100 });
      expect(res.content[0].text).toContain("Summit feature");
      expect(res.content[0].text).toContain("Forbidden");
    });

    it("returns Summit-gated error message on failure (non-Error thrown value)", async () => {
      (stravaClient.getActivityZones as jest.Mock).mockRejectedValue("summit-required");
      const res = await server.call("get_activity_zones", { activity_id: 100 });
      expect(res.content[0].text).toContain("Summit feature");
      expect(res.content[0].text).toContain("summit-required");
    });
  });

  // ------------------------------------------------------------------
  // search_activities
  // ------------------------------------------------------------------
  describe("search_activities", () => {
    it("filters by query keyword case-insensitively", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ name: "Morning Run", sport_type: "Run" }),
        makeActivity({ id: 2, name: "Evening Walk", sport_type: "Walk", type: "Walk" }),
      ]);
      const res = await server.call("search_activities", { fetch_limit: 100, query: "morning" });
      expect(res.content[0].text).toContain("Morning Run");
      expect(res.content[0].text).not.toContain("Evening Walk");
    });

    it("filters by sport_type case-insensitively (sport_type match)", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ name: "Run", sport_type: "Run", type: "Run" }),
        makeActivity({ id: 2, name: "Ride", sport_type: "Ride", type: "Ride" }),
      ]);
      const res = await server.call("search_activities", { fetch_limit: 100, sport_type: "run" });
      expect(res.content[0].text).toContain("Run");
      expect(res.content[0].text).not.toContain("Ride");
    });

    it("filters by type field when sport_type field doesn't match", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ name: "Old Run", sport_type: "OtherRun", type: "run" }),
      ]);
      const res = await server.call("search_activities", { fetch_limit: 100, sport_type: "run" });
      expect(res.content[0].text).toContain("Old Run");
    });

    it("applies both query and sport_type filters", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ name: "Morning Run", sport_type: "Run", type: "Run" }),
        makeActivity({ id: 2, name: "Morning Walk", sport_type: "Walk", type: "Walk" }),
      ]);
      const res = await server.call("search_activities", { fetch_limit: 100, query: "morning", sport_type: "run" });
      expect(res.content[0].text).toContain("Morning Run");
      expect(res.content[0].text).not.toContain("Morning Walk");
    });

    it("returns 'No activities matched' when nothing matches", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ name: "Morning Run" }),
      ]);
      const res = await server.call("search_activities", { fetch_limit: 100, query: "swim" });
      expect(res.content[0].text).toContain("No activities matched");
    });

    it("uses default fetch_limit of 100 when undefined", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([]);
      await server.call("search_activities", {});
      const opts = (stravaClient.listActivities as jest.Mock).mock.calls[0][0];
      expect(opts.maxItems).toBe(100);
    });

    it("shows match count in result", async () => {
      (stravaClient.listActivities as jest.Mock).mockResolvedValue([
        makeActivity({ name: "Run 1" }),
        makeActivity({ id: 2, name: "Run 2" }),
      ]);
      const res = await server.call("search_activities", { fetch_limit: 100 });
      expect(res.content[0].text).toContain("Found 2 matching activities");
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.listActivities as jest.Mock).mockRejectedValue(new Error("search failed"));
      const res = await server.call("search_activities", { fetch_limit: 100 });
      expect(res.content[0].text).toBe("Error: search failed");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.listActivities as jest.Mock).mockRejectedValue("search rejection");
      const res = await server.call("search_activities", { fetch_limit: 100 });
      expect(res.content[0].text).toBe("Error: search rejection");
    });
  });
});
