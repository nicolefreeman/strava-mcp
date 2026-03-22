jest.mock("../token-manager", () => ({
  tokenManager: { getAccessToken: jest.fn().mockResolvedValue("test-token") },
}));
jest.mock("../logger", () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock("axios");

import axios from "axios";
import { stravaClient } from "../strava-client";
import {
  StravaAuthError,
  StravaNotFoundError,
  StravaRateLimitError,
  StravaError,
} from "../types";

// Replace the private http instance with a mock after module load
const mockHttp = { get: jest.fn() };
(stravaClient as unknown as Record<string, unknown>).http = mockHttp;

const mockedIsAxiosError = (axios.isAxiosError as unknown) as jest.Mock;

/** Build a minimal fake AxiosError */
function axiosError(
  status: number,
  message?: string,
  headers: Record<string, string> = {},
) {
  const err = {
    isAxiosError: true,
    response: {
      status,
      data: message != null ? { message } : {},
      headers,
    },
    message: message ?? "Request failed",
  };
  return err;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedIsAxiosError.mockReturnValue(false);
});

// ---------------------------------------------------------------------------
// Athlete methods
// ---------------------------------------------------------------------------

describe("getAthlete()", () => {
  it("GETs /athlete and returns athlete data", async () => {
    const athlete = { id: 1, firstname: "Jane" };
    mockHttp.get.mockResolvedValueOnce({ data: athlete });

    const result = await stravaClient.getAthlete();
    expect(result).toEqual(athlete);
    expect(mockHttp.get).toHaveBeenCalledWith(
      "/athlete",
      expect.objectContaining({ headers: { Authorization: "Bearer test-token" } }),
    );
  });
});

describe("getAthleteStats()", () => {
  it("GETs /athletes/:id/stats", async () => {
    const stats = { recent_run_totals: { count: 5 } };
    mockHttp.get.mockResolvedValueOnce({ data: stats });

    const result = await stravaClient.getAthleteStats(123);
    expect(result).toEqual(stats);
    expect(mockHttp.get).toHaveBeenCalledWith(
      "/athletes/123/stats",
      expect.anything(),
    );
  });
});

describe("getAthleteZones()", () => {
  it("GETs /athlete/zones", async () => {
    const zones = { heart_rate: { zones: [] } };
    mockHttp.get.mockResolvedValueOnce({ data: zones });

    const result = await stravaClient.getAthleteZones();
    expect(result).toEqual(zones);
    expect(mockHttp.get).toHaveBeenCalledWith("/athlete/zones", expect.anything());
  });
});

// ---------------------------------------------------------------------------
// Activity methods
// ---------------------------------------------------------------------------

describe("getActivity()", () => {
  it("GETs /activities/:id", async () => {
    const activity = { id: 42, name: "Morning run" };
    mockHttp.get.mockResolvedValueOnce({ data: activity });

    const result = await stravaClient.getActivity(42);
    expect(result).toEqual(activity);
  });
});

describe("getActivityLaps()", () => {
  it("GETs /activities/:id/laps", async () => {
    const laps = [{ id: 1 }, { id: 2 }];
    mockHttp.get.mockResolvedValueOnce({ data: laps });

    const result = await stravaClient.getActivityLaps(42);
    expect(result).toEqual(laps);
    expect(mockHttp.get).toHaveBeenCalledWith(
      "/activities/42/laps",
      expect.anything(),
    );
  });
});

describe("getActivityZones()", () => {
  it("GETs /activities/:id/zones", async () => {
    mockHttp.get.mockResolvedValueOnce({ data: { power: {} } });
    const result = await stravaClient.getActivityZones(42);
    expect(result).toEqual({ power: {} });
  });
});

describe("getActivityStreams()", () => {
  it("GETs /activities/:id/streams with keys joined", async () => {
    const streams = { heartrate: { data: [120, 130], series_type: "distance", original_size: 2, resolution: "high" } };
    mockHttp.get.mockResolvedValueOnce({ data: streams });

    const result = await stravaClient.getActivityStreams(42, ["heartrate", "altitude"]);
    expect(result).toEqual(streams);
    expect(mockHttp.get).toHaveBeenCalledWith(
      "/activities/42/streams",
      expect.objectContaining({ params: expect.objectContaining({ keys: "heartrate,altitude" }) }),
    );
  });
});

// ---------------------------------------------------------------------------
// Gear and segments
// ---------------------------------------------------------------------------

describe("getGear()", () => {
  it("GETs /gear/:id", async () => {
    mockHttp.get.mockResolvedValueOnce({ data: { id: "g1" } });
    const result = await stravaClient.getGear("g1");
    expect(result).toEqual({ id: "g1" });
  });
});

describe("getSegment()", () => {
  it("GETs /segments/:id", async () => {
    mockHttp.get.mockResolvedValueOnce({ data: { id: 99 } });
    const result = await stravaClient.getSegment(99);
    expect(result).toEqual({ id: 99 });
  });
});

describe("listStarredSegments()", () => {
  it("paginates /segments/starred", async () => {
    mockHttp.get
      .mockResolvedValueOnce({ data: [{ id: 1 }, { id: 2 }] }) // page 1 (2 < 50 → last)
    const result = await stravaClient.listStarredSegments();
    expect(result).toHaveLength(2);
  });
});

describe("listSegmentEfforts()", () => {
  it("paginates /segment_efforts with segment_id param", async () => {
    mockHttp.get.mockResolvedValueOnce({ data: [{ id: 10 }] });
    const result = await stravaClient.listSegmentEfforts(5);
    expect(result).toHaveLength(1);
    expect(mockHttp.get).toHaveBeenCalledWith(
      "/segment_efforts",
      expect.objectContaining({ params: expect.objectContaining({ segment_id: 5 }) }),
    );
  });
});

// ---------------------------------------------------------------------------
// listActivities with pagination
// ---------------------------------------------------------------------------

describe("listActivities()", () => {
  it("passes before/after params when provided", async () => {
    mockHttp.get.mockResolvedValueOnce({ data: [] });
    await stravaClient.listActivities({ before: 1700000000, after: 1690000000 });
    expect(mockHttp.get).toHaveBeenCalledWith(
      "/athlete/activities",
      expect.objectContaining({
        params: expect.objectContaining({ before: 1700000000, after: 1690000000 }),
      }),
    );
  });

  it("omits before/after when not provided", async () => {
    mockHttp.get.mockResolvedValueOnce({ data: [] });
    await stravaClient.listActivities();
    const params = mockHttp.get.mock.calls[0][1].params;
    expect(params).not.toHaveProperty("before");
    expect(params).not.toHaveProperty("after");
  });

  it("fetches multiple pages until empty batch", async () => {
    // perPage=2, maxItems=10 → page 1: 2 items (full), page 2: 1 item (< perPage → stop)
    mockHttp.get
      .mockResolvedValueOnce({ data: [{ id: 1 }, { id: 2 }] })
      .mockResolvedValueOnce({ data: [{ id: 3 }] });

    const result = await stravaClient.listActivities({ perPage: 2, maxItems: 10 });
    expect(result).toHaveLength(3);
    expect(mockHttp.get).toHaveBeenCalledTimes(2);
  });

  it("stops when batch is empty", async () => {
    mockHttp.get.mockResolvedValueOnce({ data: [] });
    const result = await stravaClient.listActivities({ maxItems: 10 });
    expect(result).toHaveLength(0);
  });

  it("respects maxItems cap", async () => {
    const batch = [{ id: 1 }, { id: 2 }, { id: 3 }];
    mockHttp.get.mockResolvedValueOnce({ data: batch });
    const result = await stravaClient.listActivities({ perPage: 50, maxItems: 2 });
    expect(result).toHaveLength(2);
  });

  it("caps perPage at MAX_PER_PAGE (200)", async () => {
    mockHttp.get.mockResolvedValueOnce({ data: [] });
    await stravaClient.listActivities({ perPage: 999 });
    const params = mockHttp.get.mock.calls[0][1].params;
    expect(params.per_page).toBe(200);
  });

  it("stops after full pages when maxItems exactly filled", async () => {
    // maxItems=2, perPage=2 → page 1: 2 items (fills maxItems) → stop (while condition fails)
    mockHttp.get.mockResolvedValueOnce({ data: [{ id: 1 }, { id: 2 }] });
    const result = await stravaClient.listActivities({ perPage: 2, maxItems: 2 });
    expect(result).toHaveLength(2);
    expect(mockHttp.get).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Error mapping (toStravaError)
// ---------------------------------------------------------------------------

describe("error mapping", () => {
  it("maps axios 401 to StravaAuthError", async () => {
    mockedIsAxiosError.mockReturnValue(true);
    mockHttp.get.mockRejectedValueOnce(axiosError(401, "Unauthorized"));
    await expect(stravaClient.getAthlete()).rejects.toThrow(StravaAuthError);
  });

  it("maps axios 404 to StravaNotFoundError", async () => {
    mockedIsAxiosError.mockReturnValue(true);
    mockHttp.get.mockRejectedValueOnce(axiosError(404, "Not Found"));
    await expect(stravaClient.getActivity(99)).rejects.toThrow(StravaNotFoundError);
  });

  it("maps axios 429 to StravaRateLimitError", async () => {
    mockedIsAxiosError.mockReturnValue(true);
    mockHttp.get.mockRejectedValueOnce(axiosError(429, "Rate Limit"));
    await expect(stravaClient.getAthlete()).rejects.toThrow(StravaRateLimitError);
  });

  it("maps axios 429 with x-ratelimit-reset header", async () => {
    mockedIsAxiosError.mockReturnValue(true);
    mockHttp.get.mockRejectedValueOnce(
      axiosError(429, "Rate Limit", { "x-ratelimit-reset": "1700000000" }),
    );
    const err = await stravaClient.getAthlete().catch((e) => e);
    expect(err).toBeInstanceOf(StravaRateLimitError);
    expect((err as StravaRateLimitError).retryAfter).toBe(1700000000);
  });

  it("maps other axios status to StravaError", async () => {
    mockedIsAxiosError.mockReturnValue(true);
    mockHttp.get.mockRejectedValueOnce(axiosError(503, "Service Unavailable"));
    const err = await stravaClient.getAthlete().catch((e) => e);
    expect(err).toBeInstanceOf(StravaError);
    expect(err.statusCode).toBe(503);
  });

  it("uses axiosErr.message when response.data.message is absent", async () => {
    mockedIsAxiosError.mockReturnValue(true);
    const err = {
      isAxiosError: true,
      response: { status: 500, data: {}, headers: {} },
      message: "network error",
    };
    mockHttp.get.mockRejectedValueOnce(err);
    const thrown = await stravaClient.getAthlete().catch((e) => e);
    expect(thrown.message).toBe("network error");
  });

  it("uses 'Unknown Strava API error' when no message anywhere", async () => {
    mockedIsAxiosError.mockReturnValue(true);
    const err = {
      isAxiosError: true,
      response: { status: 500, data: {}, headers: {} },
      message: undefined,
    };
    mockHttp.get.mockRejectedValueOnce(err);
    const thrown = await stravaClient.getAthlete().catch((e) => e);
    expect(thrown.message).toBe("Unknown Strava API error");
  });

  it("passes through StravaError instances unchanged", async () => {
    mockedIsAxiosError.mockReturnValue(false);
    const original = new StravaAuthError("already a strava error");
    mockHttp.get.mockRejectedValueOnce(original);
    const err = await stravaClient.getAthlete().catch((e) => e);
    expect(err).toBe(original);
  });

  it("wraps generic Error instances", async () => {
    mockedIsAxiosError.mockReturnValue(false);
    mockHttp.get.mockRejectedValueOnce(new Error("generic error"));
    const err = await stravaClient.getAthlete().catch((e) => e);
    expect(err).toBeInstanceOf(StravaError);
    expect(err.message).toBe("generic error");
  });

  it("wraps non-Error thrown values", async () => {
    mockedIsAxiosError.mockReturnValue(false);
    mockHttp.get.mockRejectedValueOnce("string error");
    const err = await stravaClient.getAthlete().catch((e) => e);
    expect(err).toBeInstanceOf(StravaError);
    expect(err.message).toBe("string error");
  });

  it("maps error in paginate (listActivities)", async () => {
    mockedIsAxiosError.mockReturnValue(true);
    mockHttp.get.mockRejectedValueOnce(axiosError(401, "Unauthorized"));
    await expect(stravaClient.listActivities()).rejects.toThrow(StravaAuthError);
  });
});
