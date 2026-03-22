import axios from "axios";
import { OAuthTokens, TokenRefreshResponse, StravaAuthError } from "./types";
import { logger } from "./logger";

// Refresh the token this many seconds before it actually expires, to avoid
// races where we send a request with a token that expires mid-flight.
const EXPIRY_BUFFER_SECONDS = 300;

const STRAVA_TOKEN_URL = "https://www.strava.com/oauth/token";

class TokenManager {
  private tokens: OAuthTokens | null = null;

  /**
   * Load initial tokens from environment variables.
   * Call once at server startup before making any API requests.
   */
  initialize(): void {
    const { STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_ACCESS_TOKEN, STRAVA_REFRESH_TOKEN, STRAVA_TOKEN_EXPIRES_AT } =
      process.env;

    if (!STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET) {
      throw new StravaAuthError(
        "STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET must be set in the environment",
      );
    }
    if (!STRAVA_ACCESS_TOKEN || !STRAVA_REFRESH_TOKEN) {
      throw new StravaAuthError(
        "STRAVA_ACCESS_TOKEN and STRAVA_REFRESH_TOKEN must be set in the environment",
      );
    }

    this.tokens = {
      accessToken: STRAVA_ACCESS_TOKEN,
      refreshToken: STRAVA_REFRESH_TOKEN,
      expiresAt: STRAVA_TOKEN_EXPIRES_AT ? parseInt(STRAVA_TOKEN_EXPIRES_AT, 10) : 0,
    };

    logger.info("TokenManager initialised", { expiresAt: this.tokens.expiresAt });
  }

  /** Returns a valid access token, refreshing it first if needed. */
  async getAccessToken(): Promise<string> {
    if (!this.tokens) {
      throw new StravaAuthError("TokenManager not initialised — call initialize() first");
    }

    if (this.isExpired()) {
      await this.refresh();
    }

    return this.tokens!.accessToken;
  }

  private isExpired(): boolean {
    if (!this.tokens) return true;
    const nowSeconds = Math.floor(Date.now() / 1000);
    return nowSeconds >= this.tokens.expiresAt - EXPIRY_BUFFER_SECONDS;
  }

  private async refresh(): Promise<void> {
    const { STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET } = process.env;
    if (!STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET) {
      throw new StravaAuthError("Cannot refresh token: missing client credentials");
    }
    if (!this.tokens) {
      throw new StravaAuthError("Cannot refresh token: no tokens in memory");
    }

    logger.info("Refreshing Strava access token…");

    const response = await axios.post<TokenRefreshResponse>(STRAVA_TOKEN_URL, {
      client_id: STRAVA_CLIENT_ID,
      client_secret: STRAVA_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: this.tokens.refreshToken,
    });

    const data = response.data;
    this.tokens = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: data.expires_at,
    };

    logger.info("Token refreshed", { expiresAt: this.tokens.expiresAt });
  }
}

// Singleton — the whole process shares one token manager.
export const tokenManager = new TokenManager();
