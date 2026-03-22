import {
  StravaError,
  StravaAuthError,
  StravaRateLimitError,
  StravaNotFoundError,
} from "../types";

describe("StravaError", () => {
  it("sets message and name", () => {
    const err = new StravaError("something went wrong");
    expect(err.message).toBe("something went wrong");
    expect(err.name).toBe("StravaError");
    expect(err instanceof Error).toBe(true);
  });

  it("sets optional statusCode", () => {
    const err = new StravaError("bad request", 400);
    expect(err.statusCode).toBe(400);
  });

  it("statusCode is undefined when not provided", () => {
    const err = new StravaError("oops");
    expect(err.statusCode).toBeUndefined();
  });
});

describe("StravaAuthError", () => {
  it("has statusCode 401 and correct name", () => {
    const err = new StravaAuthError("unauthorized");
    expect(err.name).toBe("StravaAuthError");
    expect(err.statusCode).toBe(401);
    expect(err.message).toBe("unauthorized");
  });

  it("is an instance of StravaError", () => {
    const err = new StravaAuthError("unauthorized");
    expect(err instanceof StravaError).toBe(true);
    expect(err instanceof Error).toBe(true);
  });
});

describe("StravaRateLimitError", () => {
  it("has statusCode 429 and correct name", () => {
    const err = new StravaRateLimitError("too many requests");
    expect(err.name).toBe("StravaRateLimitError");
    expect(err.statusCode).toBe(429);
    expect(err.message).toBe("too many requests");
  });

  it("sets retryAfter when provided", () => {
    const err = new StravaRateLimitError("rate limited", 1800);
    expect(err.retryAfter).toBe(1800);
  });

  it("retryAfter is undefined when not provided", () => {
    const err = new StravaRateLimitError("rate limited");
    expect(err.retryAfter).toBeUndefined();
  });

  it("is an instance of StravaError", () => {
    const err = new StravaRateLimitError("rate limited");
    expect(err instanceof StravaError).toBe(true);
  });
});

describe("StravaNotFoundError", () => {
  it("has statusCode 404 and correct name", () => {
    const err = new StravaNotFoundError("not found");
    expect(err.name).toBe("StravaNotFoundError");
    expect(err.statusCode).toBe(404);
    expect(err.message).toBe("not found");
  });

  it("is an instance of StravaError", () => {
    const err = new StravaNotFoundError("not found");
    expect(err instanceof StravaError).toBe(true);
  });
});
