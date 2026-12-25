import { describe, expect, test } from "bun:test";
import { runClientTrialDrop } from "./clientTrialPhysics";
import type { InkStroke } from "./types";

describe("clientTrialPhysics", () => {
  test("produces 90 frames and stable verdict for wide base vs higher tilt for tall needle", () => {
    const empty = runClientTrialDrop([]);
    expect(empty.frames.length).toBe(0);

    const wide: InkStroke[] = [
      {
        mat: "black",
        pts: [
          [40, 210],
          [200, 210],
          [160, 170],
          [80, 170],
          [40, 210],
        ],
      },
    ];
    const tall: InkStroke[] = [
      {
        mat: "black",
        pts: [
          [120, 40],
          [120, 210],
          [126, 40],
        ],
      },
    ];

    const wideRes = runClientTrialDrop(wide);
    const tallRes = runClientTrialDrop(tall);
    expect(wideRes.frames.length).toBe(90);
    expect(tallRes.frames.length).toBe(90);
    expect(wideRes.maxTiltDeg).toBeLessThan(tallRes.maxTiltDeg);

    // Drawn near floor (y=210) must not sink beneath floorY=222
    const finalWideDy = wideRes.frames[wideRes.frames.length - 1]?.dy ?? 999;
    expect(finalWideDy).toBeLessThanOrEqual(10);
    expect(wideRes.forwardReachPx).toBeGreaterThan(0);
    expect(wideRes.verdict.length).toBeGreaterThan(0);
    expect(empty.forwardReachPx).toBe(0);
  });
});
