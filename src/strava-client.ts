import axios, { AxiosInstance, AxiosError } from "axios";
import {
  StravaActivity,
  StravaAthlete,
  StravaAthleteStats,
  StravaGear,
  StravaLap,
  StravaSegment,
  StravaSegmentEffort,
  ActivityListOptions,
  PaginationOptions,
  StravaAuthError,
  StravaError,
  StravaNotFoundError,
  StravaRateLimitError,
} from "./types";
import { tokenManager } from "./token-manager";
import { logger } from "./logger";

const STRAVA_API_BASE = "https://www.strava.com/api/v3";
const DEFAULT_PER_PAGE = 50;
const MAX_PER_PAGE = 200;

class StravaClient {
  private http: AxiosInstance;

  constructor() {
    this.http = axios.create({ baseURL: STRAVA_API_BASE });
  }

  // ---------------------------------------------------------------------------
  // Athlete
  // ---------------------------------------------------------------------------

  async getAthlete(): Promise<StravaAthlete> {
    return this.get<StravaAthlete>("/athlete");
  }

  async getAthleteStats(athleteId: number): Promise<StravaAthleteStats> {
    return this.get<StravaAthleteStats>(`/athletes/${athleteId}/stats`);
  }

  async getAthleteZones(): Promise<unknown> {
    return this.get<unknown>("/athlete/zones");
  }

  // ---------------------------------------------------------------------------
  // Activities
  // ---------------------------------------------------------------------------

  async listActivities(options: ActivityListOptions = {}): Promise<StravaActivity[]> {
    const params: Record<string, unknown> = {};
    if (options.before !== undefined) params.before = options.before;
    if (options.after !== undefined) params.after = options.after;

    return this.paginate<StravaActivity>("/athlete/activities", params, {
      perPage: options.perPage,
      maxItems: options.maxItems,
    });
  }

  async getActivity(activityId: number): Promise<StravaActivity> {
    return this.get<StravaActivity>(`/activities/${activityId}`);
  }

  async getActivityLaps(activityId: number): Promise<StravaLap[]> {
    return this.get<StravaLap[]>(`/activities/${activityId}/laps`);
  }

  async getActivityZones(activityId: number): Promise<unknown> {
    return this.get<unknown>(`/activities/${activityId}/zones`);
  }

  async getActivityStreams(
    activityId: number,
    keys: string[],
  ): Promise<Record<string, { data: number[]; series_type: string; original_size: number; resolution: string }>> {
    return this.get(`/activities/${activityId}/streams`, {
      keys: keys.join(","),
      key_by_type: true,
    });
  }

  // ---------------------------------------------------------------------------
  // Gear
  // ---------------------------------------------------------------------------

  async getGear(gearId: string): Promise<StravaGear> {
    return this.get<StravaGear>(`/gear/${gearId}`);
  }

  // ---------------------------------------------------------------------------
  // Segments
  // ---------------------------------------------------------------------------

  async getSegment(segmentId: number): Promise<StravaSegment> {
    return this.get<StravaSegment>(`/segments/${segmentId}`);
  }

  async listStarredSegments(options: PaginationOptions = {}): Promise<StravaSegment[]> {
    return this.paginate<StravaSegment>("/segments/starred", {}, options);
  }

  async listSegmentEfforts(
    segmentId: number,
    options: PaginationOptions = {},
  ): Promise<StravaSegmentEffort[]> {
    return this.paginate<StravaSegmentEffort>(
      "/segment_efforts",
      { segment_id: segmentId },
      options,
    );
  }

  // ---------------------------------------------------------------------------
  // Low-level helpers
  // ---------------------------------------------------------------------------

  private async get<T>(path: string, params: Record<string, unknown> = {}): Promise<T> {
    const token = await tokenManager.getAccessToken();
    logger.debug(`GET ${path}`, params);

    try {
      const response = await this.http.get<T>(path, {
        params,
        headers: { Authorization: `Bearer ${token}` },
      });
      return response.data;
    } catch (err) {
      throw this.toStravaError(err);
    }
  }

  private async paginate<T>(
    path: string,
    params: Record<string, unknown>,
    options: PaginationOptions,
  ): Promise<T[]> {
    const perPage = Math.min(options.perPage ?? DEFAULT_PER_PAGE, MAX_PER_PAGE);
    const maxItems = options.maxItems ?? Infinity;
    const results: T[] = [];
    let page = 1;

    while (results.length < maxItems) {
      const token = await tokenManager.getAccessToken();
      logger.debug(`GET ${path} page=${page} per_page=${perPage}`);

      let batch: T[];
      try {
        const response = await this.http.get<T[]>(path, {
          params: { ...params, page, per_page: perPage },
          headers: { Authorization: `Bearer ${token}` },
        });
        batch = response.data;
      } catch (err) {
        throw this.toStravaError(err);
      }

      if (batch.length === 0) break;

      const remaining = maxItems - results.length;
      results.push(...batch.slice(0, remaining));

      if (batch.length < perPage) break; // last page
      page++;
    }

    return results;
  }

  private toStravaError(err: unknown): StravaError {
    if (axios.isAxiosError(err)) {
      const axiosErr = err as AxiosError<{ message?: string; errors?: unknown[] }>;
      const status = axiosErr.response?.status;
      const message =
        axiosErr.response?.data?.message ?? axiosErr.message ?? "Unknown Strava API error";

      if (status === 401) return new StravaAuthError(message);
      if (status === 404) return new StravaNotFoundError(message);
      if (status === 429) {
        const retryAfter = axiosErr.response?.headers?.["x-ratelimit-reset"]
          ? parseInt(axiosErr.response.headers["x-ratelimit-reset"] as string, 10)
          : undefined;
        return new StravaRateLimitError(message, retryAfter);
      }
      return new StravaError(message, status);
    }

    if (err instanceof StravaError) return err;
    return new StravaError(err instanceof Error ? err.message : String(err));
  }
}

// Singleton
export const stravaClient = new StravaClient();
