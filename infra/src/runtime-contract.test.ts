import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { isHostnameWithinZone, loadWranglerRuntimeContract } from "./runtime-contract";

describe("infra runtime-contract", () => {
  test("reads and validates app/wrangler.yaml bindings", () => {
    const appDir = resolve(import.meta.dir, "../../app");
    const contract = loadWranglerRuntimeContract(appDir);
    expect(contract.compatibilityFlags).toContain("nodejs_compat");
    expect(contract.assetsBinding).toBe("ASSETS");
    expect(contract.d1Binding).toBe("DB");
    expect(contract.selfServiceBinding).toBe("WORKER_SELF_REFERENCE");
  });

  test("verifies zone hostname containment for dev and prd custom domains", () => {
    expect(isHostnameWithinZone("paper-sumo.kyosuke.dev", "kyosuke.dev")).toBe(true);
    expect(isHostnameWithinZone("dev.paper-sumo.kyosuke.dev", "kyosuke.dev")).toBe(true);
    expect(isHostnameWithinZone("evil-kyosuke.dev", "kyosuke.dev")).toBe(false);
  });
});
