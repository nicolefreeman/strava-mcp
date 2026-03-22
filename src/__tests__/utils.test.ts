import {
  metresToMiles,
  metresToFeet,
  mpsToMilesPace,
  mpsToKmPace,
  formatDuration,
  mpsToMph,
  kgToLbs,
} from "../utils";

describe("metresToMiles", () => {
  it("converts 1609.344m to 1 mile", () => {
    expect(metresToMiles(1609.344)).toBe(1);
  });

  it("converts 0m to 0", () => {
    expect(metresToMiles(0)).toBe(0);
  });

  it("rounds to 2 decimal places", () => {
    expect(metresToMiles(1000)).toBe(0.62);
  });

  it("converts 5000m correctly", () => {
    expect(metresToMiles(5000)).toBe(3.11);
  });
});

describe("metresToFeet", () => {
  it("converts 0m to 0ft", () => {
    expect(metresToFeet(0)).toBe(0);
  });

  it("converts 1m to 3ft (rounded)", () => {
    expect(metresToFeet(1)).toBe(3);
  });

  it("converts 100m to 328ft", () => {
    expect(metresToFeet(100)).toBe(328);
  });

  it("converts 1000m to 3281ft", () => {
    expect(metresToFeet(1000)).toBe(3281);
  });
});

describe("mpsToMilesPace", () => {
  it("returns '0:00 /mile' for zero speed", () => {
    expect(mpsToMilesPace(0)).toBe("0:00 /mile");
  });

  it("returns '0:00 /mile' for negative speed", () => {
    expect(mpsToMilesPace(-5)).toBe("0:00 /mile");
  });

  it("computes pace for 2.0 m/s (≈13:25)", () => {
    // 1609.344 / 2.0 = 804.672 s/mi → 13 min 25 sec
    // Note: only the zero-speed case appends " /mile"; non-zero returns bare "M:SS"
    expect(mpsToMilesPace(2.0)).toBe("13:25");
  });

  it("computes pace for typical marathon pace ~2.98 m/s (≈9:00)", () => {
    const speedMs = 1609.344 / 540;
    expect(mpsToMilesPace(speedMs)).toBe("9:00");
  });

  it("handles rounding where seconds roll over to 60 → next minute", () => {
    // secondsPerMile = 239.5 → floor(239.5/60)=3, round(239.5%60)=round(59.5)=60 → "4:00"
    const speedMs = 1609.344 / 239.5;
    expect(mpsToMilesPace(speedMs)).toBe("4:00");
  });

  it("pads seconds with leading zero", () => {
    // secondsPerMile = 600 (10:00/mile) → m=10, s=0 → "10:00"
    const speedMs = 1609.344 / 600;
    expect(mpsToMilesPace(speedMs)).toBe("10:00");
  });
});

describe("mpsToKmPace", () => {
  it("returns '0:00 /km' for zero speed", () => {
    expect(mpsToKmPace(0)).toBe("0:00 /km");
  });

  it("returns '0:00 /km' for negative speed", () => {
    expect(mpsToKmPace(-1)).toBe("0:00 /km");
  });

  it("computes pace for 3.0 m/s (5:33)", () => {
    // 1000 / 3.0 = 333.33 s/km → 5 min 33 sec
    // Note: only the zero-speed case appends " /km"; non-zero returns bare "M:SS"
    expect(mpsToKmPace(3.0)).toBe("5:33");
  });

  it("handles seconds rollover to 60 for km pace", () => {
    // secondsPerKm = 59.5 → m=0, round(59.5)=60 → "1:00"
    const speedMs = 1000 / 59.5;
    expect(mpsToKmPace(speedMs)).toBe("1:00");
  });
});

describe("formatDuration", () => {
  it("formats 0 seconds as '0:00'", () => {
    expect(formatDuration(0)).toBe("0:00");
  });

  it("formats 90 seconds as '1:30'", () => {
    expect(formatDuration(90)).toBe("1:30");
  });

  it("formats 65 seconds as '1:05' (pads single-digit seconds)", () => {
    expect(formatDuration(65)).toBe("1:05");
  });

  it("formats 3600 seconds as '1:00:00'", () => {
    expect(formatDuration(3600)).toBe("1:00:00");
  });

  it("formats 3661 seconds as '1:01:01'", () => {
    expect(formatDuration(3661)).toBe("1:01:01");
  });

  it("formats 3605 seconds as '1:00:05'", () => {
    expect(formatDuration(3605)).toBe("1:00:05");
  });

  it("pads minutes with leading zero inside hours", () => {
    expect(formatDuration(3660)).toBe("1:01:00");
  });
});

describe("mpsToMph", () => {
  it("converts 0 m/s to 0 mph", () => {
    expect(mpsToMph(0)).toBe(0);
  });

  it("converts 1.0 m/s to 2.2 mph", () => {
    expect(mpsToMph(1.0)).toBe(2.2);
  });

  it("converts 10.0 m/s to 22.4 mph", () => {
    expect(mpsToMph(10.0)).toBe(22.4);
  });
});

describe("kgToLbs", () => {
  it("converts 0 kg to 0 lbs", () => {
    expect(kgToLbs(0)).toBe(0);
  });

  it("converts 1 kg to 2.2 lbs", () => {
    expect(kgToLbs(1)).toBe(2.2);
  });

  it("converts 70 kg to 154.3 lbs", () => {
    expect(kgToLbs(70)).toBe(154.3);
  });
});
