import { describe, expect, test } from "bun:test";
import {
  buildDrawDraftKey,
  clearDrawDraft,
  readDrawDraft,
  writeDrawDraft,
} from "./drawDraftStorage";
import { triggerSumoHaptic } from "./haptics";

describe("drawDraftStorage & haptics safe guards", () => {
  test("builds context-scoped draft keys and safely no-ops in non-browser environments", () => {
    const k1 = buildDrawDraftKey({
      mode: "streak",
      targetWeightClass: null,
      targetOpponentId: null,
    });
    const k2 = buildDrawDraftKey({
      mode: "yokozuna",
      targetWeightClass: "light",
      targetOpponentId: "npc_light_yokozuna",
    });
    expect(k1).not.toBe(k2);
    expect(k1).toContain("streak:auto:none");
    expect(k2).toContain("yokozuna:light:npc_light_yokozuna");

    // Safe no-ops when window/sessionStorage is absent
    expect(readDrawDraft(k1)).toEqual([]);
    expect(() => writeDrawDraft(k1, [])).not.toThrow();
    expect(() => clearDrawDraft(k1)).not.toThrow();
  });

  test("triggerSumoHaptic safely returns false when navigator.vibrate is unavailable", () => {
    expect(triggerSumoHaptic("tap")).toBe(false);
    expect(triggerSumoHaptic("kinboshi")).toBe(false);
  });
});
