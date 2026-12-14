import { describe, expect, test } from "bun:test";
import { interpolateReplayFrame } from "./battleStageCanvas";
import { encodeGif89a } from "./gifEncoder";
import type { ReplayFrame } from "./types";

describe("gifEncoder & battleStageCanvas interpolation", () => {
  test("encodes a valid multi-frame looping GIF89a binary with header, NETSCAPE2.0, and trailer", () => {
    const width = 24;
    const height = 18;
    const rgba1 = new Uint8ClampedArray(width * height * 4);
    const rgba2 = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      rgba1[i * 4] = 247;
      rgba1[i * 4 + 1] = 241;
      rgba1[i * 4 + 2] = 227;
      rgba1[i * 4 + 3] = 255;

      rgba2[i * 4] = i % 2 === 0 ? 198 : 31;
      rgba2[i * 4 + 1] = i % 2 === 0 ? 40 : 25;
      rgba2[i * 4 + 2] = i % 2 === 0 ? 40 : 22;
      rgba2[i * 4 + 3] = 255;
    }

    const bytes = encodeGif89a({
      width,
      height,
      frames: [
        { rgba: rgba1, delayCs: 10 },
        { rgba: rgba2, delayCs: 12 },
      ],
    });

    const magic = new TextDecoder().decode(bytes.slice(0, 6));
    expect(magic).toBe("GIF89a");
    expect(bytes[bytes.length - 1]).toBe(0x3b);
    const fullLatin1 = new TextDecoder("latin1").decode(bytes);
    expect(fullLatin1).toContain("NETSCAPE2.0");
    expect(bytes.length).toBeGreaterThan(120);
  });

  test("handles LZW dictionary clear-code reset on high-entropy frames without overflow", () => {
    const width = 96;
    const height = 72;
    const noisy = new Uint8ClampedArray(width * height * 4);
    let seed = 1337;
    for (let i = 0; i < width * height; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      noisy[i * 4] = seed & 0xff;
      noisy[i * 4 + 1] = (seed >>> 8) & 0xff;
      noisy[i * 4 + 2] = (seed >>> 16) & 0xff;
      noisy[i * 4 + 3] = 255;
    }

    const bytes = encodeGif89a({
      width,
      height,
      frames: [{ rgba: noisy, delayCs: 8 }],
    });
    expect(bytes[0]).toBe(0x47);
    expect(bytes[bytes.length - 1]).toBe(0x3b);
  });

  test("rejects invalid GIF dimensions or empty frames", () => {
    expect(() => encodeGif89a({ width: 0, height: 10, frames: [] })).toThrow();
    expect(() =>
      encodeGif89a({
        width: 10,
        height: 10,
        frames: [{ rgba: new Uint8ClampedArray(4), delayCs: 10 }],
      }),
    ).toThrow();
  });

  test("interpolates replay keyframes smoothly including shortest-path angle wrap-around", () => {
    const frames: ReplayFrame[] = [
      [0, 100, 200, Math.PI - 0.1, 300, 200, 0, 0, 1, 0],
      [100, 200, 180, -Math.PI + 0.1, 260, 210, 0.4, 0.08, 2, 0.8],
    ];
    const mid = interpolateReplayFrame(frames, 50);
    expect(mid.eastX).toBeCloseTo(150, 3);
    expect(mid.eastY).toBeCloseTo(190, 3);
    expect(Math.abs(mid.eastAngle)).toBeCloseTo(Math.PI, 2);
    expect(mid.westX).toBeCloseTo(280, 3);
    expect(mid.dohyoTilt).toBeCloseTo(0.04, 3);

    const before = interpolateReplayFrame(frames, -10);
    expect(before.eastX).toBe(100);
    const after = interpolateReplayFrame(frames, 999);
    expect(after.eastX).toBe(200);
    const empty = interpolateReplayFrame([], 50);
    expect(empty.tMs).toBe(0);
  });
});
