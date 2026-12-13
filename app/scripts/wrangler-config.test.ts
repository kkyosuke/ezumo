import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import {
  applyD1RemoteOverrides,
  classifyWorkerModuleContentType,
  isCloudflareAssetControlFile,
  loadValidatedWranglerYaml,
  renderWranglerJsonc,
  shouldIncludeBundleFile,
  validateWranglerConfig,
} from "./wrangler-config";

describe("wrangler-config", () => {
  test("loads and validates app/wrangler.yaml", () => {
    const config = loadValidatedWranglerYaml(resolve(import.meta.dir, "../wrangler.yaml"));
    expect(config.name).toBe("paper-sumo-app");
    expect(config.main).toBe(".open-next/worker.js");
    expect(config.compatibility_flags).toContain("nodejs_compat");
    expect(config.d1_databases?.[0]?.binding).toBe("DB");
    expect(config.d1_databases?.[0]?.migrations_dir).toBe("drizzle");
  });

  test("rejects secret keys in vars and SPA not_found_handling", () => {
    expect(() =>
      validateWranglerConfig({
        name: "paper-sumo-app",
        main: ".open-next/worker.js",
        compatibility_date: "2026-12-01",
        compatibility_flags: ["nodejs_compat"],
        assets: { directory: ".open-next/assets", binding: "ASSETS" },
        vars: { API_SECRET: "nope" },
      }),
    ).toThrow(/forbidden/i);

    expect(() =>
      validateWranglerConfig({
        name: "paper-sumo-app",
        main: ".open-next/worker.js",
        compatibility_date: "2026-12-01",
        compatibility_flags: ["nodejs_compat"],
        assets: {
          directory: ".open-next/assets",
          binding: "ASSETS",
          not_found_handling: "single-page-application",
        },
      }),
    ).toThrow(/forbidden/i);
  });

  test("applies valid D1 overrides and rejects malformed UUID", () => {
    const base = loadValidatedWranglerYaml(resolve(import.meta.dir, "../wrangler.yaml"));
    const uuid = "12345678-1234-4234-8234-1234567890ab";
    const updated = applyD1RemoteOverrides(base, {
      databaseId: uuid,
      databaseName: "paper-sumo-dev",
    });
    expect(updated.d1_databases?.[0]?.database_id).toBe(uuid);
    expect(updated.d1_databases?.[0]?.database_name).toBe("paper-sumo-dev");

    expect(() => applyD1RemoteOverrides(base, { databaseId: "not-a-uuid" })).toThrow(/UUID/);
  });

  test("renders JSONC header and classifies module files", () => {
    const base = loadValidatedWranglerYaml(resolve(import.meta.dir, "../wrangler.yaml"));
    const jsonc = renderWranglerJsonc(base);
    expect(jsonc).toContain("GENERATED FILE");
    expect(shouldIncludeBundleFile("worker.js")).toBe(true);
    expect(shouldIncludeBundleFile("worker.js.map")).toBe(false);
    expect(isCloudflareAssetControlFile("_headers")).toBe(true);
    expect(classifyWorkerModuleContentType("_headers")).toBe("text/plain");
    expect(classifyWorkerModuleContentType("worker.js")).toBe("application/javascript+module");
    expect(classifyWorkerModuleContentType("foo.wasm")).toBe("application/wasm");
  });
});
