describe("logger", () => {
  let writeSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.resetModules();
    delete process.env.DEBUG;
    writeSpy = jest.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    writeSpy.mockRestore();
  });

  describe("with DEBUG not set (debugEnabled = false)", () => {
    it("debug() does not write to stderr", () => {
      const { logger } = require("../logger");
      logger.debug("should be silent");
      expect(writeSpy).not.toHaveBeenCalled();
    });

    it("info() writes [INFO ...] to stderr", () => {
      const { logger } = require("../logger");
      logger.info("hello");
      expect(writeSpy).toHaveBeenCalledTimes(1);
      const output = writeSpy.mock.calls[0][0] as string;
      expect(output).toMatch(/^\[INFO\s+/);
      expect(output).toContain("hello");
    });

    it("info() appends serialised extra args", () => {
      const { logger } = require("../logger");
      logger.info("msg", { key: "val" }, 42);
      const output = writeSpy.mock.calls[0][0] as string;
      expect(output).toContain('"key"');
      expect(output).toContain('"val"');
      expect(output).toContain("42");
    });

    it("info() does not append extra text when no args given", () => {
      const { logger } = require("../logger");
      logger.info("just a message");
      const output = writeSpy.mock.calls[0][0] as string;
      expect(output).toMatch(/just a message\n$/);
    });

    it("warn() writes [WARN ...] to stderr without extra args", () => {
      const { logger } = require("../logger");
      logger.warn("careful");
      const output = writeSpy.mock.calls[0][0] as string;
      expect(output).toMatch(/^\[WARN\s+/);
      expect(output).toContain("careful");
    });

    it("warn() appends serialised extra args", () => {
      const { logger } = require("../logger");
      logger.warn("warn msg", { reason: "test" });
      const output = writeSpy.mock.calls[0][0] as string;
      expect(output).toContain("reason");
    });

    it("error() writes [ERROR ...] to stderr without extra args", () => {
      const { logger } = require("../logger");
      logger.error("boom");
      const output = writeSpy.mock.calls[0][0] as string;
      expect(output).toMatch(/^\[ERROR\s+/);
      expect(output).toContain("boom");
    });

    it("error() appends serialised extra args", () => {
      const { logger } = require("../logger");
      logger.error("error msg", new Error("oops"), 99);
      const output = writeSpy.mock.calls[0][0] as string;
      expect(output).toContain("99");
    });
  });

  describe("with DEBUG=true (debugEnabled = true)", () => {
    beforeEach(() => {
      process.env.DEBUG = "true";
    });

    it("debug() writes [DEBUG ...] to stderr with no extra args", () => {
      const { logger } = require("../logger");
      logger.debug("verbose info");
      expect(writeSpy).toHaveBeenCalledTimes(1);
      const output = writeSpy.mock.calls[0][0] as string;
      expect(output).toMatch(/^\[DEBUG\s+/);
      expect(output).toContain("verbose info");
      // No extra JSON appended
      expect(output).toMatch(/verbose info\n$/);
    });

    it("debug() appends extra args when provided", () => {
      const { logger } = require("../logger");
      logger.debug("msg", { count: 5 });
      const output = writeSpy.mock.calls[0][0] as string;
      expect(output).toContain("count");
    });
  });
});
