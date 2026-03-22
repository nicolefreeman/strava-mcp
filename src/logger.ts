// Debug logger — writes exclusively to stderr so stdout remains clean for the
// MCP protocol stream. Enable by setting DEBUG=true in your environment.

const debugEnabled = process.env.DEBUG === "true";

function timestamp(): string {
  return new Date().toISOString();
}

export const logger = {
  debug(message: string, ...args: unknown[]): void {
    if (!debugEnabled) return;
    const extra = args.length ? " " + JSON.stringify(args, null, 0) : "";
    process.stderr.write(`[DEBUG ${timestamp()}] ${message}${extra}\n`);
  },

  info(message: string, ...args: unknown[]): void {
    const extra = args.length ? " " + JSON.stringify(args, null, 0) : "";
    process.stderr.write(`[INFO  ${timestamp()}] ${message}${extra}\n`);
  },

  warn(message: string, ...args: unknown[]): void {
    const extra = args.length ? " " + JSON.stringify(args, null, 0) : "";
    process.stderr.write(`[WARN  ${timestamp()}] ${message}${extra}\n`);
  },

  error(message: string, ...args: unknown[]): void {
    const extra = args.length ? " " + JSON.stringify(args, null, 0) : "";
    process.stderr.write(`[ERROR ${timestamp()}] ${message}${extra}\n`);
  },
};
