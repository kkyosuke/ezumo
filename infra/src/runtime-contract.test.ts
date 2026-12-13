import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  assertSiteUrlMatchesCustomDomain,
  isHostnameWithinZone,
  loadBundleManifest,
  loadWranglerRuntimeContract,
  resolveRepoAppDir,
  validateDeployEnvironment,
} from "./runtime-contract";

describe("infra runtime-contract", () => {
  test("resolves app/ directory from infra/ and infra/dist/ without __dirname baking", () => {
    const infraDir = resolve(import.meta.dir, "..");
    const appDir = resolveRepoAppDir(infraDir);
    expect(appDir).toBe(resolve(infraDir, "..", "app"));
    expect(resolveRepoAppDir(resolve(infraDir, "dist"))).toBe(appDir);
  });

  test("reads and validates app/wrangler.yaml bindings", () => {
    const appDir = resolve(import.meta.dir, "../../app");
    const contract = loadWranglerRuntimeContract(appDir);
    expect(contract.compatibilityFlags).toContain("nodejs_compat");
    expect(contract.assetsBinding).toBe("ASSETS");
    expect(contract.d1Binding).toBe("DB");
    expect(contract.selfServiceBinding).toBe("WORKER_SELF_REFERENCE");
  });

  test("enforces strict dev/prd environment validation and stack match", () => {
    expect(validateDeployEnvironment("dev", "dev")).toBe("dev");
    expect(validateDeployEnvironment("prd", "prd")).toBe("prd");
    expect(() => validateDeployEnvironment("prod", "prod")).toThrow(/Unsupported environment/);
    expect(() => validateDeployEnvironment("dev", "prd")).toThrow(/does not match/);
  });

  test("verifies zone containment and siteUrl/customDomain exact match", () => {
    expect(isHostnameWithinZone("paper-sumo.kyosuke.dev", "kyosuke.dev")).toBe(true);
    expect(isHostnameWithinZone("dev.paper-sumo.kyosuke.dev", "kyosuke.dev")).toBe(true);
    expect(isHostnameWithinZone("evil-kyosuke.dev", "kyosuke.dev")).toBe(false);

    expect(
      assertSiteUrlMatchesCustomDomain("https://paper-sumo.kyosuke.dev", "paper-sumo.kyosuke.dev"),
    ).toBe("https://paper-sumo.kyosuke.dev");
    expect(() =>
      assertSiteUrlMatchesCustomDomain("https://other.kyosuke.dev", "paper-sumo.kyosuke.dev"),
    ).toThrow(/must strictly match/);
  });

  test("rejects SPA fallback in wrangler.yaml and path traversal in bundle-manifest.json", () => {
    const tmp = mkdtempSync(join(tmpdir(), "paper-sumo-contract-"));
    try {
      writeFileSync(
        join(tmp, "wrangler.yaml"),
        [
          "name: test-app",
          "main: .open-next/worker.js",
          'compatibility_date: "2026-12-01"',
          "compatibility_flags: [nodejs_compat]",
          "assets:",
          "  directory: .open-next/assets",
          "  binding: ASSETS",
          "  not_found_handling: single-page-application",
          "d1_databases:",
          "  - binding: DB",
          "    database_name: test-db",
          "    database_id: 00000000-0000-0000-0000-000000000000",
          "services:",
          "  - binding: WORKER_SELF_REFERENCE",
          "    service: test-app",
        ].join("\n"),
      );
      expect(() => loadWranglerRuntimeContract(tmp)).toThrow(/single-page-application/);

      mkdirSync(join(tmp, ".open-next", "assets-upload"), { recursive: true });
      writeFileSync(
        join(tmp, ".open-next", "bundle-manifest.json"),
        JSON.stringify({
          mainModule: "worker.js",
          assetsDirectory: ".open-next/assets",
          uploadAssetsDirectory: "../escape",
          modules: [
            {
              name: "worker.js",
              relativePath: ".open-next/bundle/worker.js",
              contentType: "application/javascript+module",
            },
          ],
        }),
      );
      expect(() => loadBundleManifest(tmp)).toThrow(/escapes app directory/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
