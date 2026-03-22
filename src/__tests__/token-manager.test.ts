jest.mock("axios");
jest.mock("../logger", () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import axios from "axios";
import { tokenManager } from "../token-manager";
import { StravaAuthError } from "../types";

const mockedAxiosPost = axios.post as jest.Mock;

// Reset token manager state before each test
function resetTokens(value: unknown = null) {
  (tokenManager as unknown as Record<string, unknown>).tokens = value;
}

const BASE_ENV = {
  STRAVA_CLIENT_ID: "client_id",
  STRAVA_CLIENT_SECRET: "client_secret",
  STRAVA_ACCESS_TOKEN: "access_token",
  STRAVA_REFRESH_TOKEN: "refresh_token",
  STRAVA_TOKEN_EXPIRES_AT: String(Math.floor(Date.now() / 1000) + 7200), // 2h from now
};

function setEnv(overrides: Partial<typeof BASE_ENV & { STRAVA_TOKEN_EXPIRES_AT?: string }> = {}) {
  Object.assign(process.env, BASE_ENV, overrides);
}

function clearEnv() {
  for (const key of Object.keys(BASE_ENV)) {
    delete process.env[key as keyof typeof BASE_ENV];
  }
}

beforeEach(() => {
  resetTokens(null);
  clearEnv();
  jest.clearAllMocks();
});

afterEach(() => {
  clearEnv();
});

describe("initialize()", () => {
  it("throws StravaAuthError when CLIENT_ID or CLIENT_SECRET missing", () => {
    process.env.STRAVA_CLIENT_ID = "id";
    // No CLIENT_SECRET
    expect(() => tokenManager.initialize()).toThrow(StravaAuthError);
    expect(() => tokenManager.initialize()).toThrow("STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET");
  });

  it("throws StravaAuthError when both client creds missing", () => {
    // No CLIENT_ID or CLIENT_SECRET
    expect(() => tokenManager.initialize()).toThrow(StravaAuthError);
  });

  it("throws StravaAuthError when ACCESS_TOKEN or REFRESH_TOKEN missing", () => {
    process.env.STRAVA_CLIENT_ID = "id";
    process.env.STRAVA_CLIENT_SECRET = "secret";
    // No access/refresh tokens
    expect(() => tokenManager.initialize()).toThrow(StravaAuthError);
    expect(() => tokenManager.initialize()).toThrow("STRAVA_ACCESS_TOKEN and STRAVA_REFRESH_TOKEN");
  });

  it("initializes tokens from environment variables", () => {
    setEnv();
    tokenManager.initialize();
    const tokens = (tokenManager as unknown as Record<string, unknown>).tokens as Record<string, unknown>;
    expect(tokens.accessToken).toBe("access_token");
    expect(tokens.refreshToken).toBe("refresh_token");
  });

  it("defaults expiresAt to 0 when STRAVA_TOKEN_EXPIRES_AT not set", () => {
    setEnv({ STRAVA_TOKEN_EXPIRES_AT: undefined });
    delete process.env.STRAVA_TOKEN_EXPIRES_AT;
    tokenManager.initialize();
    const tokens = (tokenManager as unknown as Record<string, unknown>).tokens as Record<string, unknown>;
    expect(tokens.expiresAt).toBe(0);
  });
});

describe("getAccessToken()", () => {
  it("throws StravaAuthError when not initialised", async () => {
    resetTokens(null);
    await expect(tokenManager.getAccessToken()).rejects.toThrow(StravaAuthError);
    await expect(tokenManager.getAccessToken()).rejects.toThrow("not initialised");
  });

  it("returns access token when not expired", async () => {
    resetTokens({
      accessToken: "valid_token",
      refreshToken: "refresh",
      expiresAt: Math.floor(Date.now() / 1000) + 7200, // 2h from now
    });
    const token = await tokenManager.getAccessToken();
    expect(token).toBe("valid_token");
  });

  it("refreshes token when expired and returns new token", async () => {
    // Set expired tokens
    resetTokens({
      accessToken: "old_token",
      refreshToken: "old_refresh",
      expiresAt: Math.floor(Date.now() / 1000) - 10, // expired
    });
    process.env.STRAVA_CLIENT_ID = "id";
    process.env.STRAVA_CLIENT_SECRET = "secret";

    mockedAxiosPost.mockResolvedValueOnce({
      data: {
        access_token: "new_token",
        refresh_token: "new_refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: "Bearer",
        expires_in: 3600,
      },
    });

    const token = await tokenManager.getAccessToken();
    expect(token).toBe("new_token");
    expect(mockedAxiosPost).toHaveBeenCalledWith(
      "https://www.strava.com/oauth/token",
      expect.objectContaining({
        grant_type: "refresh_token",
        refresh_token: "old_refresh",
      }),
    );
  });

  it("throws StravaAuthError on refresh when client credentials missing", async () => {
    resetTokens({
      accessToken: "old_token",
      refreshToken: "old_refresh",
      expiresAt: Math.floor(Date.now() / 1000) - 10, // expired
    });
    // No client id/secret set
    await expect(tokenManager.getAccessToken()).rejects.toThrow(StravaAuthError);
  });

  it("isExpired() returns true when tokens is null (defensive branch)", () => {
    resetTokens(null);
    const result = (tokenManager as unknown as Record<string, () => boolean>).isExpired();
    expect(result).toBe(true);
  });

  it("throws StravaAuthError in refresh() when tokens is null (defensive branch)", async () => {
    // Directly invoke the private refresh() method with credentials set but tokens=null.
    // This exercises the defensive `if (!this.tokens)` guard inside refresh().
    process.env.STRAVA_CLIENT_ID = "id";
    process.env.STRAVA_CLIENT_SECRET = "secret";
    resetTokens(null); // ensure tokens is null
    await expect(
      (tokenManager as unknown as Record<string, () => Promise<void>>).refresh(),
    ).rejects.toThrow(StravaAuthError);
    await expect(
      (tokenManager as unknown as Record<string, () => Promise<void>>).refresh(),
    ).rejects.toThrow("no tokens in memory");
  });

  it("considers token expired within buffer window (5 min)", async () => {
    // Token expires in 4 min — within the 5-min buffer → should refresh
    resetTokens({
      accessToken: "almost_expired",
      refreshToken: "refresh",
      expiresAt: Math.floor(Date.now() / 1000) + 240, // 4 min
    });
    process.env.STRAVA_CLIENT_ID = "id";
    process.env.STRAVA_CLIENT_SECRET = "secret";

    mockedAxiosPost.mockResolvedValueOnce({
      data: {
        access_token: "refreshed",
        refresh_token: "new_refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: "Bearer",
        expires_in: 3600,
      },
    });

    const token = await tokenManager.getAccessToken();
    expect(token).toBe("refreshed");
  });
});
