// ---------------------------------------------------------------------------
// Strava API response types
// ---------------------------------------------------------------------------

export interface StravaAthlete {
  id: number;
  firstname: string;
  lastname: string;
  profile: string; // URL
  city: string;
  state: string;
  country: string;
  sex: string;
  premium: boolean;
  summit: boolean;
  created_at: string;
  updated_at: string;
  follower_count: number;
  friend_count: number;
  measurement_preference: "feet" | "meters";
  ftp: number | null;
  weight: number; // kg
}

export interface StravaActivity {
  id: number;
  name: string;
  distance: number; // metres
  moving_time: number; // seconds
  elapsed_time: number; // seconds
  total_elevation_gain: number; // metres
  type: string;
  sport_type: string;
  start_date: string; // ISO 8601 UTC
  start_date_local: string; // ISO 8601 local
  timezone: string;
  average_speed: number; // m/s
  max_speed: number; // m/s
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  average_watts?: number;
  weighted_average_watts?: number;
  max_watts?: number;
  kilojoules?: number;
  suffer_score?: number | null;
  map: {
    id: string;
    summary_polyline: string;
    resource_state: number;
  };
  athlete: { id: number; resource_state: number };
  kudos_count: number;
  comment_count: number;
  achievement_count: number;
  trainer: boolean;
  commute: boolean;
  manual: boolean;
  private: boolean;
  gear_id: string | null;
  description: string | null;
}

export interface StravaLap {
  id: number;
  activity: { id: number };
  athlete: { id: number };
  name: string;
  elapsed_time: number; // seconds
  moving_time: number; // seconds
  start_date: string;
  start_date_local: string;
  distance: number; // metres
  average_speed: number; // m/s
  max_speed: number; // m/s
  total_elevation_gain: number; // metres
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  average_watts?: number;
  lap_index: number;
  split: number;
}

export interface StravaSegment {
  id: number;
  name: string;
  activity_type: string;
  distance: number; // metres
  average_grade: number;
  maximum_grade: number;
  elevation_high: number; // metres
  elevation_low: number; // metres
  start_latlng: [number, number];
  end_latlng: [number, number];
  climb_category: number;
  city: string;
  state: string;
  country: string;
  private: boolean;
  starred: boolean;
  athlete_count: number;
  effort_count: number;
  star_count: number;
}

export interface StravaSegmentEffort {
  id: number;
  name: string;
  activity: { id: number };
  athlete: { id: number };
  elapsed_time: number; // seconds
  moving_time: number; // seconds
  start_date: string;
  start_date_local: string;
  distance: number; // metres
  average_speed: number; // m/s
  max_speed: number; // m/s
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  average_watts?: number;
  kom_rank: number | null;
  pr_rank: number | null;
  segment: StravaSegment;
}

export interface StravaGear {
  id: string;
  name: string;
  brand_name?: string;
  model_name?: string;
  description?: string;
  distance: number; // metres
  primary: boolean;
  athlete_id: number;
}

export interface StravaAthleteStats {
  recent_ride_totals: StravaTotals;
  recent_run_totals: StravaTotals;
  recent_swim_totals: StravaTotals;
  ytd_ride_totals: StravaTotals;
  ytd_run_totals: StravaTotals;
  ytd_swim_totals: StravaTotals;
  all_ride_totals: StravaTotals;
  all_run_totals: StravaTotals;
  all_swim_totals: StravaTotals;
}

export interface StravaTotals {
  count: number;
  distance: number; // metres
  moving_time: number; // seconds
  elapsed_time: number; // seconds
  elevation_gain: number; // metres
  achievement_count?: number;
}

// ---------------------------------------------------------------------------
// OAuth token types
// ---------------------------------------------------------------------------

export interface OAuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Unix timestamp (seconds)
}

export interface TokenRefreshResponse {
  token_type: string;
  expires_at: number;
  expires_in: number;
  refresh_token: string;
  access_token: string;
  athlete?: StravaAthlete;
}

// ---------------------------------------------------------------------------
// Client pagination options
// ---------------------------------------------------------------------------

export interface PaginationOptions {
  perPage?: number;
  maxItems?: number;
}

export interface ActivityListOptions extends PaginationOptions {
  before?: number; // Unix timestamp
  after?: number;  // Unix timestamp
}

// ---------------------------------------------------------------------------
// Error classes
// ---------------------------------------------------------------------------

export class StravaError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = "StravaError";
  }
}

export class StravaAuthError extends StravaError {
  constructor(message: string) {
    super(message, 401);
    this.name = "StravaAuthError";
  }
}

export class StravaRateLimitError extends StravaError {
  constructor(
    message: string,
    public readonly retryAfter?: number,
  ) {
    super(message, 429);
    this.name = "StravaRateLimitError";
  }
}

export class StravaNotFoundError extends StravaError {
  constructor(message: string) {
    super(message, 404);
    this.name = "StravaNotFoundError";
  }
}
