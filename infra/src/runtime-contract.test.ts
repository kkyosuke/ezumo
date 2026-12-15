import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import {
  assertStackMatchesEnvironment,
  buildEdgeCacheRules,
  buildFreePlanRateLimitRule,
  DEFAULT_ACCESS_SESSION_DURATION,
  DEFAULT_RATE_LIMIT_REQUESTS_PER_10S,
  isValidAccessSessionDuration,
  isValidCloudflareAccessAuthDomain,
  isValidEmailAddress,
  normalizeStackName,
  parseBundleManifest,
  parseCsvList,
  parseOptionalBooleanEnv,
  parseOptionalPositiveIntEnv,
  parseOptionalSampleRateEnv,
  parseSharedRuntimeContract,
  resolveRepoAppDir,
  resolveSafeRelativePath,
  resolveStackDeploymentInputs,
  validateStackDeploymentConfig,
} from "./runtime-contract";

const TEST_GAME_ACTION_SECRET = "0123456789abcdef0123456789abcdef";
const TEST_BETTER_AUTH_SECRET = "fedcba9876543210fedcba9876543210";

describe("infra runtime contract and deployment config", () => {
  test("resolves repo app/ directory from both infra/ and infra/dist/", () => {
    expect(resolveRepoAppDir("/repo/infra")).toBe("/repo/app");
    expect(resolveRepoAppDir("/repo/infra/dist")).toBe("/repo/app");
  });

  test("parses repository app/wrangler.yaml without drift", () => {
    const wranglerYamlPath = resolve(import.meta.dir, "../../app/wrangler.yaml");
    const yamlContent = readFileSync(wranglerYamlPath, "utf8");
    const contract = parseSharedRuntimeContract(yamlContent);

    expect(contract.defaultWorkerName).toBe("paper-sumo-app");
    expect(contract.compatibilityFlags).toContain("nodejs_compat");
    expect(contract.assetsBinding).toBe("ASSETS");
    expect(contract.assetsDirectoryRelative).toBe(".open-next/assets");
    expect(contract.d1BindingName).toBe("DB");
    expect(contract.d1MigrationsDir).toBe("drizzle");
    expect(contract.hasSelfReferenceService).toBe(true);
    expect(contract.observabilityEnabled).toBe(true);
  });

  test("rejects SPA fallback, invalid optional assets fields, or missing nodejs_compat", () => {
    const spaYaml = `
name: paper-sumo-app
main: .open-next/worker.js
compatibility_date: "2026-12-01"
compatibility_flags:
  - nodejs_compat
assets:
  directory: .open-next/assets
  binding: ASSETS
  not_found_handling: " single-page-application "
`;
    expect(() => parseSharedRuntimeContract(spaYaml)).toThrow("SPA fallback");

    const badHtmlHandling = `
name: paper-sumo-app
main: .open-next/worker.js
compatibility_date: "2026-12-01"
compatibility_flags:
  - nodejs_compat
assets:
  directory: .open-next/assets
  binding: ASSETS
  html_handling: 123
`;
    expect(() => parseSharedRuntimeContract(badHtmlHandling)).toThrow("html_handling");

    const badRunWorkerFirst = `
name: paper-sumo-app
main: .open-next/worker.js
compatibility_date: "2026-12-01"
compatibility_flags:
  - nodejs_compat
assets:
  directory: .open-next/assets
  binding: ASSETS
  run_worker_first:
    - "/api/*"
    - ""
`;
    expect(() => parseSharedRuntimeContract(badRunWorkerFirst)).toThrow("non-empty string");
  });

  test("enforces path confinement inside app/ for assetsDirectory, uploadAssetsDirectory, and module relativePath", () => {
    const validManifest = JSON.stringify({
      mainModule: "worker.js",
      assetsDirectory: ".open-next/assets",
      uploadAssetsDirectory: ".open-next/assets-upload",
      modules: [
        {
          name: "worker.js",
          relativePath: ".open-next/bundle/worker.js",
          contentType: "application/javascript+module",
        },
        {
          name: "_headers",
          relativePath: ".open-next/bundle/_headers",
          contentType: "text/plain",
        },
      ],
    });
    const parsed = parseBundleManifest(validManifest, "/workspace/app");
    expect(parsed.mainModule).toBe("worker.js");
    expect(parsed.assetsDirectory).toBe("/workspace/app/.open-next/assets");
    expect(parsed.uploadAssetsDirectory).toBe("/workspace/app/.open-next/assets-upload");
    expect(parsed.modules[0]?.contentFile).toBe("/workspace/app/.open-next/bundle/worker.js");
    expect(parsed.modules[1]).toEqual({
      name: "_headers",
      contentFile: "/workspace/app/.open-next/bundle/_headers",
      contentType: "text/plain",
    });

    expect(() =>
      parseBundleManifest(
        JSON.stringify({
          mainModule: "worker.js",
          assetsDirectory: ".open-next/assets",
          uploadAssetsDirectory: "../../etc",
          modules: [
            {
              name: "worker.js",
              relativePath: ".open-next/bundle/worker.js",
              contentType: "application/javascript+module",
            },
          ],
        }),
        "/workspace/app",
      ),
    ).toThrow("path traversal");

    expect(() =>
      parseBundleManifest(
        JSON.stringify({
          mainModule: "worker.js",
          assetsDirectory: ".open-next/assets",
          modules: [
            {
              name: "worker.js",
              relativePath: "../../etc/passwd",
              contentType: "application/javascript+module",
            },
          ],
        }),
        "/workspace/app",
      ),
    ).toThrow("path traversal");

    expect(() => resolveSafeRelativePath("/workspace/app", "/etc", "assetsDirectory")).toThrow(
      "relative path",
    );
    expect(() => resolveSafeRelativePath("/workspace/app", ".", "assetsDirectory")).toThrow(
      "path traversal",
    );
  });

  test("validates dev and prd stack configs, env precedence, and security/zone/billing guards", () => {
    expect(normalizeStackName("organization/paper-sumo-infra/prd")).toBe("prd");
    expect(() => assertStackMatchesEnvironment("prd", "dev")).toThrow("does not match");

    expect(parseOptionalBooleanEnv(undefined, "FLAG")).toBeUndefined();
    expect(parseOptionalBooleanEnv("   ", "FLAG")).toBeUndefined();
    expect(parseOptionalBooleanEnv("true", "FLAG")).toBe(true);
    expect(parseOptionalBooleanEnv("false", "FLAG")).toBe(false);
    expect(() => parseOptionalBooleanEnv("yes", "FLAG")).toThrow('expected "true" or "false"');

    expect(parseOptionalPositiveIntEnv("42", "NUM")).toBe(42);
    expect(() => parseOptionalPositiveIntEnv("-1", "NUM")).toThrow("Invalid integer");
    expect(parseOptionalSampleRateEnv("0.1", "RATE")).toBe(0.1);
    expect(() => parseOptionalSampleRateEnv("1.5", "RATE")).toThrow("Invalid sample rate");
    expect(parseCsvList(" a@example.com , , b@example.com ")).toEqual([
      "a@example.com",
      "b@example.com",
    ]);

    const basePrd = {
      environment: "prd" as const,
      accountId: "0123456789abcdef",
      workerName: "paper-sumo-prd",
      deployWorker: true,
      enableWorkersDevSubdomain: false,
      customDomain: "ezumo.kyosuke.dev",
      zoneName: "kyosuke.dev",
      siteUrl: "https://ezumo.kyosuke.dev",
      observabilityHeadSamplingRate: 0.1,
      gameActionSecret: TEST_GAME_ACTION_SECRET,
      betterAuthSecret: TEST_BETTER_AUTH_SECRET,
    };

    const validPrd = validateStackDeploymentConfig({
      ...basePrd,
      manageZoneSecurity: true,
      rateLimitRequestsPer10s: 30,
      enableEdgeCache: true,
      enableWebAnalytics: true,
      workerCpuLimitMs: 50,
      workerSubrequestsLimit: 50,
    });
    expect(validPrd.manageZoneSecurity).toBe(true);
    expect(validPrd.enableEdgeCache).toBe(true);
    expect(validPrd.enableWebAnalytics).toBe(true);
    expect(validPrd.rateLimitRequestsPer10s).toBe(30);
    expect(validPrd.workerCpuLimitMs).toBe(50);
    expect(validPrd.workerSubrequestsLimit).toBe(50);

    // Zone security / edge cache / web analytics forbidden on dev
    for (const flag of ["manageZoneSecurity", "enableEdgeCache", "enableWebAnalytics"] as const) {
      expect(() =>
        validateStackDeploymentConfig({
          environment: "dev",
          accountId: "0123456789abcdef",
          workerName: "paper-sumo-dev",
          deployWorker: true,
          enableWorkersDevSubdomain: false,
          customDomain: "dev.ezumo.kyosuke.dev",
          zoneName: "kyosuke.dev",
          [flag]: true,
        }),
      ).toThrow('only be enabled on the "prd" stack');
    }

    // Precedence: config > env for accountId/customDomain/zoneName/siteUrl; env > config for operational overrides
    const resolved = resolveStackDeploymentInputs({
      stackName: "prd",
      defaultWorkerName: "paper-sumo-app",
      config: {
        environment: "prd",
        accountId: "acc-from-config",
        workerName: "paper-sumo-prd",
        deployWorker: true,
        enableWorkersDevSubdomain: false,
        customDomain: "ezumo.kyosuke.dev",
        zoneName: "kyosuke.dev",
        siteUrl: "https://ezumo.kyosuke.dev",
        observabilityHeadSamplingRate: 0.1,
        manageZoneSecurity: false,
        enableEdgeCache: false,
      },
      env: {
        CLOUDFLARE_ACCOUNT_ID: "acc-from-env",
        CLOUDFLARE_OBSERVABILITY_SAMPLE_RATE: "0.25",
        CLOUDFLARE_WORKER_CPU_LIMIT_MS: "50",
        CLOUDFLARE_WORKER_SUBREQUESTS_LIMIT: "100",
        PULUMI_MANAGE_ZONE_SECURITY: "true",
        CLOUDFLARE_RATE_LIMIT_REQUESTS_PER_10S: "45",
        PULUMI_ENABLE_EDGE_CACHE: "true",
        CLOUDFLARE_BILLING_BUDGET_USD: "15",
        CLOUDFLARE_BILLING_ALERT_EMAILS: "Ops@Example.com, ops@example.com ",
        GAME_ACTION_SECRET: TEST_GAME_ACTION_SECRET,
        BETTER_AUTH_SECRET: TEST_BETTER_AUTH_SECRET,
      },
    });
    expect(resolved.accountId).toBe("acc-from-config");
    expect(resolved.observabilityHeadSamplingRate).toBe(0.25);
    expect(resolved.workerCpuLimitMs).toBe(50);
    expect(resolved.workerSubrequestsLimit).toBe(100);
    expect(resolved.manageZoneSecurity).toBe(true);
    expect(resolved.rateLimitRequestsPer10s).toBe(45);
    expect(resolved.enableEdgeCache).toBe(true);
    expect(resolved.billingBudgetAlertUsd).toBe(15);
    expect(resolved.billingAlertEmails).toEqual(["ops@example.com"]);

    // siteUrl must strictly match https://<customDomain> (reject mismatched host, http, port, subpath, query, hash)
    for (const badSiteUrl of [
      "https://other.kyosuke.dev",
      "http://ezumo.kyosuke.dev",
      "https://ezumo.kyosuke.dev:8443",
      "https://ezumo.kyosuke.dev/subpath",
      "https://ezumo.kyosuke.dev/?foo=1",
      "https://ezumo.kyosuke.dev/#section",
    ]) {
      expect(() =>
        validateStackDeploymentConfig({
          ...basePrd,
          siteUrl: badSiteUrl,
        }),
      ).toThrow('must strictly match "https://ezumo.kyosuke.dev"');
    }

    // Conflicting deployWorker=false + pinnedVersionId fails closed
    expect(() =>
      resolveStackDeploymentInputs({
        stackName: "prd",
        defaultWorkerName: "paper-sumo-app",
        config: {
          environment: "prd",
          accountId: "acc-prd",
          deployWorker: true,
          workerName: "paper-sumo-prd",
        },
        env: {
          PULUMI_DEPLOY_WORKER: "false",
          PULUMI_PINNED_VERSION_ID: "22222222-2222-4222-8222-222222222222",
        },
      }),
    ).toThrow("pinnedVersionId cannot be set when deployWorker is false");

    // Secrets fail closed without echoing raw secret values
    for (const [field, envName] of [
      ["gameActionSecret", "GAME_ACTION_SECRET"],
      ["betterAuthSecret", "BETTER_AUTH_SECRET"],
    ] as const) {
      expect(() =>
        validateStackDeploymentConfig({
          ...basePrd,
          [field]: undefined,
        }),
      ).toThrow(`prd Worker deployments require ${envName}`);

      for (const badSecret of ["short-secret-123", "0123456789abcdef 0123456789abcdef"]) {
        try {
          validateStackDeploymentConfig({
            ...basePrd,
            [field]: badSecret,
          });
          throw new Error(`Expected invalid ${envName} to throw`);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          expect(message).toContain(`${envName} must be at least 32 non-whitespace characters`);
          expect(message).not.toContain(badSecret);
        }
      }
    }

    // Google OAuth must be paired and whitespace-free
    expect(() =>
      validateStackDeploymentConfig({
        ...basePrd,
        googleClientId: "google-id.apps.googleusercontent.com",
      }),
    ).toThrow("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be configured together");

    expect(() =>
      validateStackDeploymentConfig({
        ...basePrd,
        googleClientId: "google-id",
        googleClientSecret: "secret with space",
      }),
    ).toThrow("must not contain whitespace");

    // Billing alert requires pair and prd stack, never echoes invalid email
    expect(() =>
      validateStackDeploymentConfig({
        ...basePrd,
        billingBudgetAlertUsd: 10,
      }),
    ).toThrow("CLOUDFLARE_BILLING_BUDGET_USD and CLOUDFLARE_BILLING_ALERT_EMAILS");

    try {
      validateStackDeploymentConfig({
        ...basePrd,
        billingBudgetAlertUsd: 10,
        billingAlertEmails: ["secret-billing-pii-not-an-email"],
      });
      throw new Error("Expected invalid billing alert email to throw");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      expect(message).toContain("Invalid Cloudflare billing alert email at index 0");
      expect(message).not.toContain("secret-billing-pii-not-an-email");
    }
  });

  test("validates Cloudflare Access email, duration, authDomain, and fail-closed guards", () => {
    expect(isValidEmailAddress("dev@example.com")).toBe(true);
    expect(isValidEmailAddress("not-an-email")).toBe(false);
    expect(isValidAccessSessionDuration("24h")).toBe(true);
    expect(isValidAccessSessionDuration("2h30m")).toBe(true);
    expect(isValidAccessSessionDuration("0h")).toBe(false);
    expect(isValidAccessSessionDuration("721h")).toBe(false);
    expect(isValidCloudflareAccessAuthDomain("paper-sumo.cloudflareaccess.com")).toBe(true);
    expect(isValidCloudflareAccessAuthDomain("https://paper-sumo.cloudflareaccess.com")).toBe(
      false,
    );

    expect(() =>
      validateStackDeploymentConfig({
        environment: "prd",
        accountId: "acc-1",
        workerName: "paper-sumo-prd",
        deployWorker: false,
        enableWorkersDevSubdomain: false,
        customDomain: "ezumo.kyosuke.dev",
        zoneName: "kyosuke.dev",
        enableAccessProtection: true,
        accessAllowedEmails: ["dev@example.com"],
      }),
    ).toThrow('enableAccessProtection can only be enabled on the "dev" stack');

    expect(() =>
      validateStackDeploymentConfig({
        environment: "dev",
        accountId: "acc-1",
        workerName: "paper-sumo-dev",
        deployWorker: false,
        enableWorkersDevSubdomain: true,
        customDomain: "dev.ezumo.kyosuke.dev",
        zoneName: "kyosuke.dev",
        enableAccessProtection: true,
        accessAllowedEmails: ["dev@example.com"],
      }),
    ).toThrow("enableWorkersDevSubdomain must be false");
  });

  test("builds Free-plan Rate Limit and paper-sumo Edge Cache rules accurately", () => {
    const rl = buildFreePlanRateLimitRule(DEFAULT_RATE_LIMIT_REQUESTS_PER_10S);
    expect(rl.ref).toBe("paper_sumo_rate_limit");
    expect(rl.ratelimit.period).toBe(10);
    expect(rl.ratelimit.mitigationTimeout).toBe(10);
    expect(rl.ratelimit.requestsPerPeriod).toBe(80);
    expect(rl.expression).toContain('not starts_with(http.request.uri.path, "/_next/static/")');
    expect(rl.expression).toContain('http.request.uri.path ne "/icon.svg"');
    expect(rl.expression).toContain('http.request.uri.path ne "/manifest.webmanifest"');
    expect(rl.expression).toContain('http.request.uri.path ne "/og-home.png"');
    expect(rl.expression).not.toContain('"/og/"');
    expect(rl.expression).toContain("not cf.client.bot");

    const cacheRules = buildEdgeCacheRules("ezumo.kyosuke.dev");
    expect(cacheRules).toHaveLength(2);
    expect(cacheRules[0]?.ref).toBe("paper_sumo_cache_static_assets");
    expect(cacheRules[0]?.expression).toContain('http.host eq "ezumo.kyosuke.dev"');
    expect(cacheRules[0]?.expression).toContain("/_next/static/");
    expect(cacheRules[0]?.expression).toContain('http.request.uri.path eq "/og-home.png"');
    expect(cacheRules[0]?.expression).toContain('starts_with(http.request.uri.path, "/og/")');
    expect(cacheRules[0]?.actionParameters).toEqual({
      cache: true,
      edgeTtl: { mode: "respect_origin" },
      browserTtl: { mode: "respect_origin" },
    });

    expect(cacheRules[1]?.ref).toBe("paper_sumo_bypass_dynamic_routes");
    expect(cacheRules[1]?.expression).toContain('http.request.uri.path eq "/"');
    expect(cacheRules[1]?.expression).toContain('http.request.uri.path eq "/yokozuna"');
    expect(cacheRules[1]?.expression).toContain('http.request.uri.path eq "/banzuke"');
    expect(cacheRules[1]?.expression).toContain('http.request.uri.path eq "/draw"');
    expect(cacheRules[1]?.expression).toContain('starts_with(http.request.uri.path, "/battle/")');
    expect(cacheRules[1]?.expression).toContain('http.request.uri.path eq "/my-beya"');
    expect(cacheRules[1]?.expression).toContain('starts_with(http.request.uri.path, "/c/")');
    expect(cacheRules[1]?.expression).toContain('starts_with(http.request.uri.path, "/api/")');
    expect(cacheRules[1]?.actionParameters).toEqual({ cache: false });
  });

  test("repository Pulumi.dev.yaml and Pulumi.prd.yaml are isolated, valid, secret-free, PII-free, and safe for shared kyosuke.dev zone", () => {
    const infraDir = resolve(import.meta.dir, "..");
    expect(existsSync(resolve(infraDir, "Pulumi.staging.yaml"))).toBe(false);

    const loadStackYaml = (
      stack: "dev" | "prd",
      extraEnv?: Readonly<Record<string, string | undefined>>,
    ) => {
      const filePath = resolve(infraDir, `Pulumi.${stack}.yaml`);
      expect(existsSync(filePath)).toBe(true);
      const rawContent = readFileSync(filePath, "utf8");
      expect(rawContent).not.toContain("@");
      expect(rawContent).not.toContain("betterAuthSecret");
      const parsed = parseYaml(rawContent) as { config?: Record<string, unknown> };
      const cfg = parsed?.config ?? {};

      for (const key of Object.keys(cfg)) {
        expect(key).not.toMatch(/(token|secret|passphrase|password|access[_-]?key|email)/i);
      }

      return resolveStackDeploymentInputs({
        stackName: stack,
        defaultWorkerName: "paper-sumo-app",
        config: {
          environment:
            typeof cfg["paper-sumo-infra:environment"] === "string"
              ? cfg["paper-sumo-infra:environment"]
              : undefined,
          workerName:
            typeof cfg["paper-sumo-infra:workerName"] === "string"
              ? cfg["paper-sumo-infra:workerName"]
              : undefined,
          deployWorker:
            typeof cfg["paper-sumo-infra:deployWorker"] === "boolean"
              ? cfg["paper-sumo-infra:deployWorker"]
              : undefined,
          enableWorkersDevSubdomain:
            typeof cfg["paper-sumo-infra:enableWorkersDevSubdomain"] === "boolean"
              ? cfg["paper-sumo-infra:enableWorkersDevSubdomain"]
              : undefined,
          customDomain:
            typeof cfg["paper-sumo-infra:customDomain"] === "string"
              ? cfg["paper-sumo-infra:customDomain"]
              : undefined,
          zoneName:
            typeof cfg["paper-sumo-infra:zoneName"] === "string"
              ? cfg["paper-sumo-infra:zoneName"]
              : undefined,
          siteUrl:
            typeof cfg["paper-sumo-infra:siteUrl"] === "string"
              ? cfg["paper-sumo-infra:siteUrl"]
              : undefined,
          observabilityHeadSamplingRate:
            typeof cfg["paper-sumo-infra:observabilityHeadSamplingRate"] === "number"
              ? cfg["paper-sumo-infra:observabilityHeadSamplingRate"]
              : undefined,
          manageZoneSecurity:
            typeof cfg["paper-sumo-infra:manageZoneSecurity"] === "boolean"
              ? cfg["paper-sumo-infra:manageZoneSecurity"]
              : undefined,
          rateLimitRequestsPer10s:
            typeof cfg["paper-sumo-infra:rateLimitRequestsPer10s"] === "number"
              ? cfg["paper-sumo-infra:rateLimitRequestsPer10s"]
              : undefined,
          enableEdgeCache:
            typeof cfg["paper-sumo-infra:enableEdgeCache"] === "boolean"
              ? cfg["paper-sumo-infra:enableEdgeCache"]
              : undefined,
          enableWebAnalytics:
            typeof cfg["paper-sumo-infra:enableWebAnalytics"] === "boolean"
              ? cfg["paper-sumo-infra:enableWebAnalytics"]
              : undefined,
          enableAccessProtection:
            typeof cfg["paper-sumo-infra:enableAccessProtection"] === "boolean"
              ? cfg["paper-sumo-infra:enableAccessProtection"]
              : undefined,
          accessSessionDuration:
            typeof cfg["paper-sumo-infra:accessSessionDuration"] === "string"
              ? cfg["paper-sumo-infra:accessSessionDuration"]
              : undefined,
        },
        env: {
          CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef",
          ...extraEnv,
        },
      });
    };

    expect(() => loadStackYaml("dev")).toThrow("CLOUDFLARE_ACCESS_ALLOWED_EMAILS");
    expect(() => loadStackYaml("prd")).toThrow("GAME_ACTION_SECRET");
    expect(() => loadStackYaml("prd", { GAME_ACTION_SECRET: TEST_GAME_ACTION_SECRET })).toThrow(
      "BETTER_AUTH_SECRET",
    );

    const devConfig = loadStackYaml("dev", {
      CLOUDFLARE_ACCESS_ALLOWED_EMAILS: "dev@example.com",
    });
    const prdConfig = loadStackYaml("prd", {
      GAME_ACTION_SECRET: TEST_GAME_ACTION_SECRET,
      BETTER_AUTH_SECRET: TEST_BETTER_AUTH_SECRET,
    });

    expect(devConfig.workerName).toBe("paper-sumo-dev");
    expect(devConfig.d1DatabaseName).toBe("paper-sumo-dev-db");
    expect(devConfig.customDomain).toBe("dev.ezumo.kyosuke.dev");
    expect(devConfig.siteUrl).toBe(`https://${devConfig.customDomain}`);
    expect(devConfig.enableWorkersDevSubdomain).toBe(false);
    expect(devConfig.enableAccessProtection).toBe(true);
    expect(devConfig.accessSessionDuration).toBe(DEFAULT_ACCESS_SESSION_DURATION);
    expect(devConfig.observabilityHeadSamplingRate).toBe(1);
    expect(devConfig.manageZoneSecurity).toBe(false);
    expect(devConfig.enableEdgeCache).toBe(false);
    expect(devConfig.enableWebAnalytics).toBe(false);

    expect(prdConfig.workerName).toBe("paper-sumo-prd");
    expect(prdConfig.d1DatabaseName).toBe("paper-sumo-prd-db");
    expect(prdConfig.customDomain).toBe("ezumo.kyosuke.dev");
    expect(prdConfig.siteUrl).toBe(`https://${prdConfig.customDomain}`);
    expect(prdConfig.enableWorkersDevSubdomain).toBe(false);
    expect(prdConfig.enableAccessProtection).toBe(false);
    expect(prdConfig.observabilityHeadSamplingRate).toBe(0.1);
    // Shared kyosuke.dev zone rulesets are centrally managed by games-infra prd (opt-in via env vars for dedicated zones)
    expect(prdConfig.manageZoneSecurity).toBe(false);
    expect(prdConfig.enableEdgeCache).toBe(false);
    expect(prdConfig.enableWebAnalytics).toBe(false);
    expect(prdConfig.rateLimitRequestsPer10s).toBe(80);

    const prdDedicatedZoneOptIn = loadStackYaml("prd", {
      GAME_ACTION_SECRET: TEST_GAME_ACTION_SECRET,
      BETTER_AUTH_SECRET: TEST_BETTER_AUTH_SECRET,
      PULUMI_MANAGE_ZONE_SECURITY: "true",
      PULUMI_ENABLE_EDGE_CACHE: "true",
      PULUMI_ENABLE_WEB_ANALYTICS: "true",
    });
    expect(prdDedicatedZoneOptIn.manageZoneSecurity).toBe(true);
    expect(prdDedicatedZoneOptIn.enableEdgeCache).toBe(true);
    expect(prdDedicatedZoneOptIn.enableWebAnalytics).toBe(true);
  });

  test("validates wrangler.yaml d1_databases contract strictly and resolves D1 name/location precedence", () => {
    const baseYaml = `
name: paper-sumo-app
main: .open-next/worker.js
compatibility_date: "2026-12-01"
compatibility_flags:
  - nodejs_compat
assets:
  directory: .open-next/assets
  binding: ASSETS
`;
    expect(() =>
      parseSharedRuntimeContract(`${baseYaml}
d1_databases:
  - binding: DB
    database_name: local-a
    database_id: 00000000-0000-0000-0000-000000000000
    migrations_dir: drizzle
  - binding: DB2
    database_name: local-b
    database_id: 00000000-0000-0000-0000-000000000001
    migrations_dir: drizzle
`),
    ).toThrow("Multiple d1_databases");

    expect(() =>
      parseSharedRuntimeContract(`${baseYaml}
d1_databases:
  - binding: DB
    database_name: local-a
    database_id: 00000000-0000-0000-0000-000000000000
    migrations_dir: ../drizzle
`),
    ).toThrow("migrations_dir");

    const envOverrideD1 = resolveStackDeploymentInputs({
      stackName: "dev",
      defaultWorkerName: "paper-sumo-app",
      config: {
        environment: "dev",
        workerName: "paper-sumo-dev",
        deployWorker: false,
        d1DatabaseName: "custom-config-db",
        d1PrimaryLocationHint: "wnam",
      },
      env: {
        CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef",
        CLOUDFLARE_D1_DATABASE_NAME: "env-override-db",
        CLOUDFLARE_D1_LOCATION_HINT: "weur",
      },
    });
    expect(envOverrideD1.d1DatabaseName).toBe("env-override-db");
    expect(envOverrideD1.d1PrimaryLocationHint).toBe("weur");
  });
});
