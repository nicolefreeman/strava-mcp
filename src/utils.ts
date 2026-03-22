// Unit conversion helpers.
// Strava API always returns metric; we display imperial (miles, min/mile, feet).

const METRES_PER_MILE = 1609.344;
const FEET_PER_METRE = 3.28084;

/** Metres → miles, rounded to 2 decimal places. */
export function metresToMiles(metres: number): number {
  return Math.round((metres / METRES_PER_MILE) * 100) / 100;
}

/** Metres → feet, rounded to nearest foot. */
export function metresToFeet(metres: number): number {
  return Math.round(metres * FEET_PER_METRE);
}

/**
 * Seconds-per-metre speed → pace string in "M:SS /mile" format.
 * `speedMs` is metres-per-second (as returned by the Strava API).
 */
export function mpsToMilesPace(speedMs: number): string {
  if (speedMs <= 0) return "0:00 /mile";
  const secondsPerMile = METRES_PER_MILE / speedMs;
  return formatPace(secondsPerMile);
}

/**
 * Seconds-per-metre speed → pace string in "M:SS /km" format.
 * Useful for swim distances and metric display.
 */
export function mpsToKmPace(speedMs: number): string {
  if (speedMs <= 0) return "0:00 /km";
  const secondsPerKm = 1000 / speedMs;
  return formatPace(secondsPerKm);
}

/** Format total seconds into "H:MM:SS" or "M:SS" (omits hours when < 1h). */
export function formatDuration(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  if (h > 0) {
    return `${h}:${pad(m)}:${pad(s)}`;
  }
  return `${m}:${pad(s)}`;
}

/** Metres-per-second → mph, rounded to 1 decimal place. */
export function mpsToMph(speedMs: number): number {
  return Math.round((speedMs * 3600) / METRES_PER_MILE * 10) / 10;
}

/** kg → lbs, rounded to 1 decimal place. */
export function kgToLbs(kg: number): number {
  return Math.round(kg * 2.20462 * 10) / 10;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function pad(n: number): string {
  return String(Math.floor(n)).padStart(2, "0");
}

function formatPace(secondsPerUnit: number): string {
  const m = Math.floor(secondsPerUnit / 60);
  const s = Math.round(secondsPerUnit % 60);
  // Handle rounding up to next minute
  if (s === 60) return `${m + 1}:00`;
  return `${m}:${pad(s)}`;
}
