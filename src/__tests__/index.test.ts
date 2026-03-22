/**
 * Tests for src/index.ts — the MCP server entry point.
 *
 * index.ts calls main() immediately at module load, so each test isolates the
 * module with fresh mocks and captures mock references for assertion.
 */

describe("index (entry point)", () => {
  let exitSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.resetModules();
    exitSpy = jest.spyOn(process, "exit").mockImplementation((() => {
      /* no-op */
    }) as never);
  });

  afterEach(() => {
    exitSpy.mockRestore();
  });

  /**
   * Load index.ts inside an isolated module registry, give it all the mocks
   * it needs, and return the captured spy references for assertions.
   */
  async function loadIndex(overrides: {
    initializeFn?: () => void;
    connectFn?: () => Promise<void>;
  } = {}) {
    const initializeFn = overrides.initializeFn ?? jest.fn();
    const connectFn = overrides.connectFn ?? jest.fn().mockResolvedValue(undefined);

    const mockLoggerError = jest.fn();
    const mockLoggerInfo = jest.fn();
    const mockRegisterAthlete = jest.fn();
    const mockRegisterActivities = jest.fn();
    const mockRegisterAnalysis = jest.fn();

    // All doMocks must be set before the isolated require
    jest.doMock("dotenv/config", () => ({}));
    jest.doMock("../logger", () => ({
      logger: {
        debug: jest.fn(),
        info: mockLoggerInfo,
        warn: jest.fn(),
        error: mockLoggerError,
      },
    }));
    jest.doMock("../token-manager", () => ({
      tokenManager: { initialize: initializeFn },
    }));
    jest.doMock("@modelcontextprotocol/sdk/server/mcp.js", () => ({
      McpServer: jest.fn().mockImplementation(() => ({
        registerTool: jest.fn(),
        connect: connectFn,
      })),
    }));
    jest.doMock("@modelcontextprotocol/sdk/server/stdio.js", () => ({
      StdioServerTransport: jest.fn(),
    }));
    jest.doMock("../tools/athlete", () => ({ registerAthleteTools: mockRegisterAthlete }));
    jest.doMock("../tools/activities", () => ({
      registerActivitiesTools: mockRegisterActivities,
    }));
    jest.doMock("../tools/analysis", () => ({ registerAnalysisTools: mockRegisterAnalysis }));

    jest.isolateModules(() => {
      require("../index");
    });

    // Flush microtasks so async main() chain resolves / rejects
    await Promise.resolve();
    await Promise.resolve();

    return {
      initializeFn,
      connectFn,
      mockLoggerError,
      mockLoggerInfo,
      mockRegisterAthlete,
      mockRegisterActivities,
      mockRegisterAnalysis,
    };
  }

  it("calls tokenManager.initialize() on startup", async () => {
    const { initializeFn } = await loadIndex();
    expect(initializeFn).toHaveBeenCalledTimes(1);
  });

  it("registers all three tool groups", async () => {
    const { mockRegisterAthlete, mockRegisterActivities, mockRegisterAnalysis } =
      await loadIndex();
    expect(mockRegisterAthlete).toHaveBeenCalledTimes(1);
    expect(mockRegisterActivities).toHaveBeenCalledTimes(1);
    expect(mockRegisterAnalysis).toHaveBeenCalledTimes(1);
  });

  it("connects the MCP server via stdio transport", async () => {
    const { connectFn } = await loadIndex();
    expect(connectFn).toHaveBeenCalledTimes(1);
  });

  it("logs info after server connects", async () => {
    const { mockLoggerInfo } = await loadIndex();
    expect(mockLoggerInfo).toHaveBeenCalledWith(expect.stringContaining("strava-mcp"));
  });

  it("logs fatal error and calls process.exit(1) when initialize() throws an Error", async () => {
    const { mockLoggerError } = await loadIndex({
      initializeFn: jest.fn().mockImplementation(() => {
        throw new Error("init failed");
      }),
    });

    expect(mockLoggerError).toHaveBeenCalledWith(
      expect.stringContaining("Fatal error"),
      "init failed",
    );
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("converts non-Error thrown values to string in the fatal error message", async () => {
    const { mockLoggerError } = await loadIndex({
      initializeFn: jest.fn().mockImplementation(() => {
        // eslint-disable-next-line @typescript-eslint/no-throw-literal
        throw "string error";
      }),
    });

    expect(mockLoggerError).toHaveBeenCalledWith(
      expect.stringContaining("Fatal error"),
      "string error",
    );
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});
