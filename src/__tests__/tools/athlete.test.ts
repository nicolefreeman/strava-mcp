jest.mock("../../strava-client", () => ({
  stravaClient: {
    getAthlete: jest.fn(),
    getAthleteStats: jest.fn(),
    getAthleteZones: jest.fn(),
  },
}));
jest.mock("../../logger", () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { stravaClient } from "../../strava-client";
import { registerAthleteTools } from "../../tools/athlete";
import { StravaAthlete, StravaAthleteStats } from "../../types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

function makeAthlete(overrides: Partial<StravaAthlete> = {}): StravaAthlete {
  return {
    id: 1,
    firstname: "Jane",
    lastname: "Doe",
    profile: "http://example.com/photo.jpg",
    city: "Portland",
    state: "OR",
    country: "USA",
    sex: "F",
    premium: false,
    summit: false,
    created_at: "2020-01-15T00:00:00Z",
    updated_at: "2024-01-01T00:00:00Z",
    follower_count: 10,
    friend_count: 5,
    measurement_preference: "feet",
    ftp: 250,
    weight: 65,
    ...overrides,
  };
}

function makeTotals() {
  return { count: 10, distance: 80000, moving_time: 28800, elapsed_time: 30000, elevation_gain: 500 };
}

function makeStats(): StravaAthleteStats {
  return {
    recent_ride_totals: makeTotals(),
    recent_run_totals: makeTotals(),
    recent_swim_totals: makeTotals(),
    ytd_ride_totals: makeTotals(),
    ytd_run_totals: makeTotals(),
    ytd_swim_totals: makeTotals(),
    all_ride_totals: makeTotals(),
    all_run_totals: makeTotals(),
    all_swim_totals: makeTotals(),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("registerAthleteTools", () => {
  let server: ReturnType<typeof buildServer>;

  beforeEach(() => {
    server = buildServer();
    registerAthleteTools(server as never);
    jest.clearAllMocks();
  });

  // ------------------------------------------------------------------
  // get_athlete
  // ------------------------------------------------------------------
  describe("get_athlete", () => {
    it("returns formatted athlete profile", async () => {
      (stravaClient.getAthlete as jest.Mock).mockResolvedValue(makeAthlete());
      const res = await server.call("get_athlete");
      const text = res.content[0].text;
      expect(text).toContain("Jane Doe");
      expect(text).toContain("Portland, OR, USA");
      expect(text).toContain("F");
      expect(text).toContain("143.3 lbs"); // 65kg * 2.20462 rounded to 1 dp
      expect(text).toContain("250 W");
      expect(text).toContain("Free");
      expect(text).toContain("10");
      expect(text).toContain("5");
    });

    it("shows Summit account type", async () => {
      (stravaClient.getAthlete as jest.Mock).mockResolvedValue(makeAthlete({ summit: true }));
      const res = await server.call("get_athlete");
      expect(res.content[0].text).toContain("Summit");
    });

    it("shows Premium account type when not summit", async () => {
      (stravaClient.getAthlete as jest.Mock).mockResolvedValue(makeAthlete({ premium: true, summit: false }));
      const res = await server.call("get_athlete");
      expect(res.content[0].text).toContain("Premium");
    });

    it("shows N/A for weight when zero", async () => {
      (stravaClient.getAthlete as jest.Mock).mockResolvedValue(makeAthlete({ weight: 0 }));
      const res = await server.call("get_athlete");
      expect(res.content[0].text).toContain("Weight: N/A");
    });

    it("shows N/A for FTP when null", async () => {
      (stravaClient.getAthlete as jest.Mock).mockResolvedValue(makeAthlete({ ftp: null }));
      const res = await server.call("get_athlete");
      expect(res.content[0].text).toContain("FTP: N/A");
    });

    it("shows N/A for sex when empty string", async () => {
      (stravaClient.getAthlete as jest.Mock).mockResolvedValue(makeAthlete({ sex: "" }));
      const res = await server.call("get_athlete");
      expect(res.content[0].text).toContain("Sex: N/A");
    });

    it("filters empty location parts", async () => {
      (stravaClient.getAthlete as jest.Mock).mockResolvedValue(makeAthlete({ city: "", state: "OR", country: "" }));
      const res = await server.call("get_athlete");
      expect(res.content[0].text).toContain("Location: OR");
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.getAthlete as jest.Mock).mockRejectedValue(new Error("API error"));
      const res = await server.call("get_athlete");
      expect(res.content[0].text).toBe("Error: API error");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.getAthlete as jest.Mock).mockRejectedValue("string rejection");
      const res = await server.call("get_athlete");
      expect(res.content[0].text).toBe("Error: string rejection");
    });
  });

  // ------------------------------------------------------------------
  // get_athlete_stats
  // ------------------------------------------------------------------
  describe("get_athlete_stats", () => {
    it("returns formatted stats with all sections", async () => {
      (stravaClient.getAthlete as jest.Mock).mockResolvedValue(makeAthlete());
      (stravaClient.getAthleteStats as jest.Mock).mockResolvedValue(makeStats());
      const res = await server.call("get_athlete_stats");
      const text = res.content[0].text;
      expect(text).toContain("Recent");
      expect(text).toContain("Year to date");
      expect(text).toContain("All time");
      expect(text).toContain("Rides");
      expect(text).toContain("Runs");
      expect(text).toContain("Swims");
      // Swim uses yards (80000m * 0.621371mi * 1760 = yards)
      expect(text).toContain("yards");
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.getAthlete as jest.Mock).mockRejectedValue(new Error("fetch failed"));
      const res = await server.call("get_athlete_stats");
      expect(res.content[0].text).toBe("Error: fetch failed");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.getAthlete as jest.Mock).mockRejectedValue(42);
      const res = await server.call("get_athlete_stats");
      expect(res.content[0].text).toBe("Error: 42");
    });
  });

  // ------------------------------------------------------------------
  // get_athlete_zones
  // ------------------------------------------------------------------
  describe("get_athlete_zones", () => {
    it("returns JSON-formatted zones", async () => {
      const zones = { heart_rate: { zones: [] } };
      (stravaClient.getAthleteZones as jest.Mock).mockResolvedValue(zones);
      const res = await server.call("get_athlete_zones");
      expect(res.content[0].text).toContain("heart_rate");
    });

    it("returns error text on failure (Error instance)", async () => {
      (stravaClient.getAthleteZones as jest.Mock).mockRejectedValue(new Error("no zones"));
      const res = await server.call("get_athlete_zones");
      expect(res.content[0].text).toBe("Error: no zones");
    });

    it("returns error text on failure (non-Error thrown value)", async () => {
      (stravaClient.getAthleteZones as jest.Mock).mockRejectedValue("zone error");
      const res = await server.call("get_athlete_zones");
      expect(res.content[0].text).toBe("Error: zone error");
    });
  });
});
