import { describe, expect, test } from "bun:test";
import { resolveRouteLoadingLabel } from "./navigationEvents";

describe("navigationEvents", () => {
  test("resolves route-specific Japanese loading labels for all app screens", () => {
    expect(resolveRouteLoadingLabel("/draw")).toBe("お絵描きスタジオを準備中…");
    expect(resolveRouteLoadingLabel("/yokozuna")).toBe("現横綱を呼び出し中…");
    expect(resolveRouteLoadingLabel("/banzuke")).toBe("番付・王座リレーを開いています…");
    expect(resolveRouteLoadingLabel("/my-beya")).toBe("マイ部屋を開いています…");
    expect(resolveRouteLoadingLabel("/battle/mt_abc123")).toBe("土俵へ入場中…");
    expect(resolveRouteLoadingLabel("/c/rk_abc123")).toBe("挑戦状を開いています…");
    expect(resolveRouteLoadingLabel("/")).toBe("土俵を準備中…");
    expect(resolveRouteLoadingLabel("/unknown")).toBe("土俵を準備中…");
  });
});
