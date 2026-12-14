import { beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as pulumi from "@pulumi/pulumi";

process.env.PAPER_SUMO_INFRA_TEST = "1";

interface RecordedResource {
  readonly type: string;
  readonly name: string;
  readonly inputs: Record<string, unknown>;
}

function createFakeAppFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "paper-sumo-pulumi-app-"));
  mkdirSync(join(dir, ".open-next", "assets-upload"), { recursive: true });
  mkdirSync(join(dir, ".open-next", "bundle"), { recursive: true });
  writeFileSync(
    join(dir, "wrangler.yaml"),
    [
      "name: paper-sumo-app",
      "main: .open-next/worker.js",
      'compatibility_date: "2026-12-01"',
      "compatibility_flags:",
      "  - nodejs_compat",
      "assets:",
      "  directory: .open-next/assets",
      "  binding: ASSETS",
      "d1_databases:",
      "  - binding: DB",
      "    database_name: paper-sumo-local",
      "    database_id: 00000000-0000-0000-0000-000000000000",
      "services:",
      "  - binding: WORKER_SELF_REFERENCE",
      "    service: paper-sumo-app",
    ].join("\n"),
  );
  writeFileSync(join(dir, ".open-next", "bundle", "worker.js"), "export default {};");
  writeFileSync(
    join(dir, ".open-next", "bundle-manifest.json"),
    JSON.stringify({
      mainModule: "worker.js",
      assetsDirectory: ".open-next/assets",
      uploadAssetsDirectory: ".open-next/assets-upload",
      modules: [
        {
          name: "worker.js",
          relativePath: ".open-next/bundle/worker.js",
          contentType: "application/javascript+module",
        },
      ],
    }),
  );
  return dir;
}

describe("Pulumi program mock execution", () => {
  let createPaperSumoInfra: typeof import("../index").createPaperSumoInfra;

  beforeAll(async () => {
    const mod = await import("../index");
    createPaperSumoInfra = mod.createPaperSumoInfra;
  });

  test("dev stack creates D1, lazy RandomBytes when unset, Worker, WorkerVersion, Deployment, and CustomDomain", async () => {
    const recorded: RecordedResource[] = [];
    const appDir = createFakeAppFixture();
    try {
      pulumi.runtime.setAllConfig({
        "paper-sumo-infra:environment": "dev",
        "paper-sumo-infra:deployWorker": "true",
        "paper-sumo-infra:workerName": "paper-sumo-dev",
        "paper-sumo-infra:customDomain": "dev.paper-sumo.kyosuke.dev",
        "paper-sumo-infra:zoneName": "kyosuke.dev",
        "paper-sumo-infra:siteUrl": "https://dev.paper-sumo.kyosuke.dev",
        "paper-sumo-infra:d1DatabaseName": "paper-sumo-dev",
        "paper-sumo-infra:accountId": "acct-123",
        "paper-sumo-infra:zoneId": "zone-456",
      });
      pulumi.runtime.setMocks(
        {
          newResource(args) {
            recorded.push({
              type: args.type,
              name: args.name,
              inputs: args.inputs as Record<string, unknown>,
            });
            return {
              id: `${args.name}-id`,
              state: {
                ...args.inputs,
                hex: "f".repeat(64),
              },
            };
          },
          call(args) {
            return args.inputs;
          },
        },
        "paper-sumo-infra",
        "dev",
        false,
      );

      const outputs = createPaperSumoInfra({ appDir });
      const [workerNameOut, domainIdOut] = await Promise.all([
        new Promise<string>((resolveOut) => outputs.workerResourceName.apply((v) => resolveOut(v))),
        new Promise<string>((resolveOut) =>
          outputs.customDomainResource!.id.apply((v) => resolveOut(v)),
        ),
      ]);
      expect(workerNameOut).toBe("paper-sumo-dev");
      expect(domainIdOut).toContain("paper-sumo-dev-domain");

      const types = recorded.map((r) => r.type);
      expect(types).toContain("cloudflare:index/d1Database:D1Database");
      expect(types).toContain("random:index/randomBytes:RandomBytes");
      expect(types).toContain("cloudflare:index/worker:Worker");
      expect(types).toContain("cloudflare:index/workerVersion:WorkerVersion");
      expect(types).toContain("cloudflare:index/workersDeployment:WorkersDeployment");
      expect(types).toContain("cloudflare:index/workersCustomDomain:WorkersCustomDomain");

      const domain = recorded.find(
        (r) => r.type === "cloudflare:index/workersCustomDomain:WorkersCustomDomain",
      );
      expect(domain?.inputs.enabled).toBe(true);
      expect(domain?.inputs.zoneName).toBe("kyosuke.dev");
    } finally {
      rmSync(appDir, { recursive: true, force: true });
    }
  });

  test("dev stack skips RandomBytes creation when secrets are explicitly configured", async () => {
    const recorded: RecordedResource[] = [];
    const appDir = createFakeAppFixture();
    try {
      pulumi.runtime.setAllConfig({
        "paper-sumo-infra:environment": "dev",
        "paper-sumo-infra:deployWorker": "false",
        "paper-sumo-infra:workerName": "paper-sumo-dev",
        "paper-sumo-infra:customDomain": "dev.paper-sumo.kyosuke.dev",
        "paper-sumo-infra:zoneName": "kyosuke.dev",
        "paper-sumo-infra:siteUrl": "https://dev.paper-sumo.kyosuke.dev",
        "paper-sumo-infra:d1DatabaseName": "paper-sumo-dev",
        "paper-sumo-infra:accountId": "acct-123",
        "paper-sumo-infra:zoneId": "zone-456",
        "paper-sumo-infra:gameActionSecret": "a".repeat(32),
        "paper-sumo-infra:betterAuthSecret": "b".repeat(32),
      });
      pulumi.runtime.setMocks(
        {
          newResource(args) {
            recorded.push({
              type: args.type,
              name: args.name,
              inputs: args.inputs as Record<string, unknown>,
            });
            return { id: `${args.name}-id`, state: args.inputs };
          },
          call(args) {
            return args.inputs;
          },
        },
        "paper-sumo-infra",
        "dev",
        false,
      );

      createPaperSumoInfra({ appDir });
      await new Promise((r) => setTimeout(r, 20));
      const randomCount = recorded.filter(
        (r) => r.type === "random:index/randomBytes:RandomBytes",
      ).length;
      expect(randomCount).toBe(0);
    } finally {
      rmSync(appDir, { recursive: true, force: true });
    }
  });

  test("prd stack rejects missing explicit secrets and provisions production domain cleanly when configured", async () => {
    const appDir = createFakeAppFixture();
    try {
      pulumi.runtime.setAllConfig({
        "paper-sumo-infra:environment": "prd",
        "paper-sumo-infra:deployWorker": "false",
        "paper-sumo-infra:workerName": "paper-sumo-prd",
        "paper-sumo-infra:customDomain": "paper-sumo.kyosuke.dev",
        "paper-sumo-infra:zoneName": "kyosuke.dev",
        "paper-sumo-infra:siteUrl": "https://paper-sumo.kyosuke.dev",
        "paper-sumo-infra:d1DatabaseName": "paper-sumo-prd",
        "paper-sumo-infra:accountId": "acct-123",
        "paper-sumo-infra:zoneId": "zone-456",
      });
      pulumi.runtime.setMocks(
        {
          newResource(args) {
            return { id: `${args.name}-id`, state: args.inputs };
          },
          call(args) {
            return args.inputs;
          },
        },
        "paper-sumo-infra",
        "prd",
        false,
      );

      expect(() => createPaperSumoInfra({ appDir })).toThrow(/gameActionSecret/i);

      const recorded: RecordedResource[] = [];
      pulumi.runtime.setAllConfig({
        "paper-sumo-infra:environment": "prd",
        "paper-sumo-infra:deployWorker": "true",
        "paper-sumo-infra:workerName": "paper-sumo-prd",
        "paper-sumo-infra:customDomain": "paper-sumo.kyosuke.dev",
        "paper-sumo-infra:zoneName": "kyosuke.dev",
        "paper-sumo-infra:siteUrl": "https://paper-sumo.kyosuke.dev",
        "paper-sumo-infra:d1DatabaseName": "paper-sumo-prd",
        "paper-sumo-infra:accountId": "acct-123",
        "paper-sumo-infra:zoneId": "zone-456",
        "paper-sumo-infra:gameActionSecret": "p".repeat(40),
        "paper-sumo-infra:betterAuthSecret": "q".repeat(40),
      });
      pulumi.runtime.setMocks(
        {
          newResource(args) {
            recorded.push({
              type: args.type,
              name: args.name,
              inputs: args.inputs as Record<string, unknown>,
            });
            return { id: `${args.name}-id`, state: args.inputs };
          },
          call(args) {
            return args.inputs;
          },
        },
        "paper-sumo-infra",
        "prd",
        false,
      );

      const outputs = createPaperSumoInfra({ appDir });
      const [workerNameOut, domainIdOut] = await Promise.all([
        new Promise<string>((resolveOut) => outputs.workerResourceName.apply((v) => resolveOut(v))),
        new Promise<string>((resolveOut) =>
          outputs.customDomainResource!.id.apply((v) => resolveOut(v)),
        ),
      ]);
      expect(workerNameOut).toBe("paper-sumo-prd");
      expect(domainIdOut).toContain("paper-sumo-prd-domain");
      expect(
        recorded.filter((r) => r.type === "random:index/randomBytes:RandomBytes"),
      ).toHaveLength(0);
      const domain = recorded.find(
        (r) => r.type === "cloudflare:index/workersCustomDomain:WorkersCustomDomain",
      );
      expect(domain?.inputs.hostname).toBe("paper-sumo.kyosuke.dev");
      expect(domain?.inputs.enabled).toBe(true);
    } finally {
      rmSync(appDir, { recursive: true, force: true });
    }
  });
});
