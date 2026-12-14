import { beforeAll, describe, expect, test } from "bun:test";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const infraDir = resolve(import.meta.dir, "..");
const appDir = resolve(infraDir, "../app");
const distEntry = resolve(infraDir, "dist/index.js");

interface RecordedMockResource {
  readonly type: string;
  readonly name: string;
  readonly inputs: Record<string, unknown>;
}

interface RecordedResourceOpts {
  readonly protect: boolean;
  readonly deleteBeforeReplace?: boolean;
  readonly retainOnDelete?: boolean;
  readonly replaceOnChanges?: readonly string[];
  readonly dependsOnCount?: number;
  readonly additionalSecretOutputs?: readonly string[];
}

const TEST_GAME_ACTION_SECRET = "0123456789abcdef0123456789abcdef";
const TEST_BETTER_AUTH_SECRET = "fedcba9876543210fedcba9876543210";

interface MockRunResult {
  readonly exitCode: number;
  readonly resources: readonly RecordedMockResource[];
  readonly optsByType: Readonly<Record<string, RecordedResourceOpts>>;
  readonly accessPolicyEmailsAreSecrets: boolean;
  readonly billingAlertEmailsAreSecrets: boolean;
  readonly gameActionSecretIsSecret: boolean;
  readonly betterAuthSecretIsSecret: boolean;
  readonly googleSecretsAreSecrets: boolean;
  readonly stackOutputJson: string;
  readonly stderr: string;
}

function runNodePulumiMock(options: {
  readonly stack: string;
  readonly pulumiConfig: Record<string, string>;
  readonly env?: Record<string, string>;
  readonly entryPath?: string;
  readonly cwd?: string;
  readonly mockZoneId?: string;
}): MockRunResult {
  const targetEntry = options.entryPath ?? distEntry;
  const targetCwd = options.cwd ?? infraDir;
  const mockZoneId = options.mockZoneId ?? "zone-mock-kyosuke-dev";

  const script = `
const pulumi = require("@pulumi/pulumi");
const recorded = [];
const optsByType = {};
let accessPolicyEmailCandidates = [];
let billingAlertEmailCandidates = [];
let gameActionSecretCandidate = undefined;
let betterAuthSecretCandidate = undefined;
let googleSecretCandidates = [];
pulumi.runtime.setMocks({
  newResource(args) {
    if (args.type !== "pulumi:pulumi:Stack") {
      recorded.push({ type: args.type, name: args.name, inputs: args.inputs });
    }
    return {
      id: args.name + "-mock-id",
      state: {
        ...args.inputs,
        name: args.inputs.name ?? args.name,
        id: args.name + "-mock-id",
        ...(args.type === "cloudflare:index/zeroTrustAccessApplication:ZeroTrustAccessApplication"
          ? { aud: args.name + "-mock-aud" }
          : {}),
        ...(args.type === "random:index/randomBytes:RandomBytes"
          ? { hex: "a".repeat((args.inputs.length ?? 32) * 2), base64: "mock-random-bytes-base64" }
          : {}),
      },
    };
  },
  call(args) {
    if (args.token === "cloudflare:index/getZone:getZone") {
      return {
        id: ${JSON.stringify(mockZoneId)},
        zoneId: ${JSON.stringify(mockZoneId)},
        name: args.inputs && args.inputs.filter && args.inputs.filter.name ? args.inputs.filter.name : "kyosuke.dev",
      };
    }
    return args.inputs;
  },
}, "paper-sumo-infra", ${JSON.stringify(options.stack)}, false);

pulumi.runtime.runInPulumiStack(() => {
  pulumi.runtime.registerStackTransformation((args) => {
    const rawDependsOn = args.opts && args.opts.dependsOn;
    const dependsOnCount = Array.isArray(rawDependsOn)
      ? rawDependsOn.length
      : rawDependsOn
        ? 1
        : 0;
    optsByType[args.type] = {
      protect: Boolean(args.opts && args.opts.protect),
      ...(args.opts && typeof args.opts.deleteBeforeReplace === "boolean"
        ? { deleteBeforeReplace: args.opts.deleteBeforeReplace }
        : {}),
      ...(args.opts && typeof args.opts.retainOnDelete === "boolean"
        ? { retainOnDelete: args.opts.retainOnDelete }
        : {}),
      ...(args.opts && Array.isArray(args.opts.replaceOnChanges)
        ? { replaceOnChanges: args.opts.replaceOnChanges }
        : {}),
      ...(args.opts && Array.isArray(args.opts.additionalSecretOutputs)
        ? { additionalSecretOutputs: args.opts.additionalSecretOutputs }
        : {}),
      dependsOnCount,
    };
    if (
      args.type === "cloudflare:index/zeroTrustAccessPolicy:ZeroTrustAccessPolicy" &&
      Array.isArray(args.props && args.props.includes) &&
      args.props.includes.length > 0
    ) {
      accessPolicyEmailCandidates = args.props.includes.map(
        (entry) => entry && entry.email && entry.email.email,
      );
    }
    if (
      args.type === "cloudflare:index/notificationPolicy:NotificationPolicy" &&
      args.props &&
      args.props.mechanisms &&
      Array.isArray(args.props.mechanisms.emails) &&
      args.props.mechanisms.emails.length > 0
    ) {
      billingAlertEmailCandidates = args.props.mechanisms.emails.map(
        (entry) => entry && entry.id,
      );
    }
    if (
      args.type === "cloudflare:index/workerVersion:WorkerVersion" &&
      Array.isArray(args.props && args.props.bindings)
    ) {
      const actionBinding = args.props.bindings.find(
        (b) => b && b.name === "GAME_ACTION_SECRET" && b.type === "secret_text",
      );
      if (actionBinding) gameActionSecretCandidate = actionBinding.text;
      const authBinding = args.props.bindings.find(
        (b) => b && b.name === "BETTER_AUTH_SECRET" && b.type === "secret_text",
      );
      if (authBinding) betterAuthSecretCandidate = authBinding.text;
      googleSecretCandidates = args.props.bindings
        .filter((b) => b && (b.name === "GOOGLE_CLIENT_ID" || b.name === "GOOGLE_CLIENT_SECRET") && b.type === "secret_text")
        .map((b) => b.text);
    }
    return { props: args.props, opts: args.opts };
  });
  const mod = require(${JSON.stringify(targetEntry)});
  return Object.fromEntries(Object.entries(mod).filter(([, value]) => value !== undefined));
}).then(async (outputs) => {
  const accessPolicyEmailsAreSecrets =
    accessPolicyEmailCandidates.length > 0 &&
    (await Promise.all(accessPolicyEmailCandidates.map((val) => pulumi.isSecret(val)))).every(Boolean);
  const billingAlertEmailsAreSecrets =
    billingAlertEmailCandidates.length > 0 &&
    (await Promise.all(billingAlertEmailCandidates.map((val) => pulumi.isSecret(val)))).every(Boolean);
  const gameActionSecretIsSecret =
    gameActionSecretCandidate !== undefined && (await pulumi.isSecret(gameActionSecretCandidate));
  const betterAuthSecretIsSecret =
    betterAuthSecretCandidate !== undefined && (await pulumi.isSecret(betterAuthSecretCandidate));
  const googleSecretsAreSecrets =
    googleSecretCandidates.length === 2 &&
    (await Promise.all(googleSecretCandidates.map((val) => pulumi.isSecret(val)))).every(Boolean);

  return new Promise((resolveDone) => {
    pulumi.output(outputs).apply((resolved) => {
      process.stdout.write(
        JSON.stringify({
          recorded,
          optsByType,
          accessPolicyEmailsAreSecrets,
          billingAlertEmailsAreSecrets,
          gameActionSecretIsSecret,
          betterAuthSecretIsSecret,
          googleSecretsAreSecrets,
          stackOutputJson: JSON.stringify(resolved ?? {}),
        }),
      );
      resolveDone();
    });
  });
}).catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});
`;

  const proc = Bun.spawnSync(["node", "-e", script], {
    cwd: targetCwd,
    env: {
      ...process.env,
      ...options.env,
      PULUMI_CONFIG: JSON.stringify(options.pulumiConfig),
    },
  });

  const stdout = proc.stdout.toString().trim();
  const stderr = proc.stderr.toString().trim();
  if (proc.exitCode === 0 && stdout) {
    const parsed = JSON.parse(stdout) as {
      readonly recorded: readonly RecordedMockResource[];
      readonly optsByType: Readonly<Record<string, RecordedResourceOpts>>;
      readonly accessPolicyEmailsAreSecrets: boolean;
      readonly billingAlertEmailsAreSecrets: boolean;
      readonly gameActionSecretIsSecret: boolean;
      readonly betterAuthSecretIsSecret: boolean;
      readonly googleSecretsAreSecrets: boolean;
      readonly stackOutputJson: string;
    };
    return {
      exitCode: proc.exitCode,
      resources: parsed.recorded,
      optsByType: parsed.optsByType,
      accessPolicyEmailsAreSecrets: parsed.accessPolicyEmailsAreSecrets,
      billingAlertEmailsAreSecrets: parsed.billingAlertEmailsAreSecrets,
      gameActionSecretIsSecret: parsed.gameActionSecretIsSecret,
      betterAuthSecretIsSecret: parsed.betterAuthSecretIsSecret,
      googleSecretsAreSecrets: parsed.googleSecretsAreSecrets,
      stackOutputJson: parsed.stackOutputJson,
      stderr,
    };
  }

  return {
    exitCode: proc.exitCode,
    resources: [],
    optsByType: {},
    accessPolicyEmailsAreSecrets: false,
    billingAlertEmailsAreSecrets: false,
    gameActionSecretIsSecret: false,
    betterAuthSecretIsSecret: false,
    googleSecretsAreSecrets: false,
    stackOutputJson: "",
    stderr,
  };
}

function createTempDeployFixtureWorkspace(): {
  readonly rootDir: string;
  readonly entryPath: string;
  readonly cwd: string;
} {
  const rootDir = mkdtempSync(resolve(tmpdir(), "paper-sumo-infra-fixture-"));
  const fixtureAppDir = resolve(rootDir, "app");
  const fixtureInfraDir = resolve(rootDir, "infra");
  const fixtureDistDir = resolve(fixtureInfraDir, "dist");
  const fixtureBundleDir = resolve(fixtureAppDir, ".open-next/bundle");
  const fixtureAssetsDir = resolve(fixtureAppDir, ".open-next/assets");
  const fixtureUploadAssetsDir = resolve(fixtureAppDir, ".open-next/assets-upload");

  mkdirSync(fixtureDistDir, { recursive: true });
  mkdirSync(fixtureBundleDir, { recursive: true });
  mkdirSync(fixtureAssetsDir, { recursive: true });
  mkdirSync(fixtureUploadAssetsDir, { recursive: true });

  copyFileSync(resolve(appDir, "wrangler.yaml"), resolve(fixtureAppDir, "wrangler.yaml"));
  copyFileSync(distEntry, resolve(fixtureDistDir, "index.js"));
  symlinkSync(resolve(infraDir, "node_modules"), resolve(fixtureInfraDir, "node_modules"), "dir");

  writeFileSync(
    resolve(fixtureBundleDir, "worker.js"),
    'export default { fetch() { return new Response("ok"); } };\n',
    "utf8",
  );
  writeFileSync(
    resolve(fixtureBundleDir, "_headers"),
    "/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable\n",
    "utf8",
  );
  writeFileSync(resolve(fixtureAssetsDir, "index.html"), "<!doctype html><title>ok</title>\n");
  writeFileSync(
    resolve(fixtureAssetsDir, "_headers"),
    "/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable\n",
    "utf8",
  );
  writeFileSync(
    resolve(fixtureUploadAssetsDir, "index.html"),
    "<!doctype html><title>ok</title>\n",
  );
  writeFileSync(
    resolve(fixtureAppDir, ".open-next/bundle-manifest.json"),
    `${JSON.stringify(
      {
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
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  return {
    rootDir,
    entryPath: resolve(fixtureDistDir, "index.js"),
    cwd: fixtureInfraDir,
  };
}

function countByType(resources: readonly RecordedMockResource[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of resources) {
    counts[r.type] = (counts[r.type] ?? 0) + 1;
  }
  return counts;
}

describe("Pulumi compiled Node.js entrypoint (dist/index.js)", () => {
  beforeAll(() => {
    const buildProc = Bun.spawnSync([process.execPath, "run", "build"], {
      cwd: infraDir,
    });
    expect(buildProc.exitCode).toBe(0);
    expect(existsSync(distEntry)).toBe(true);
    const compiledEntry = readFileSync(distEntry, "utf8");
    expect(compiledEntry).not.toContain(infraDir);
  });

  test("executes dev bootstrap and prd fast rollback under Node.js", () => {
    const devBootstrap = runNodePulumiMock({
      stack: "dev",
      pulumiConfig: {
        "paper-sumo-infra:environment": "dev",
        "paper-sumo-infra:deployWorker": "true",
        "paper-sumo-infra:workerName": "paper-sumo-dev",
        "paper-sumo-infra:enableWorkersDevSubdomain": "false",
      },
      env: {
        CLOUDFLARE_ACCOUNT_ID: "acc-dev-123",
        PULUMI_DEPLOY_WORKER: "false",
      },
    });
    expect(devBootstrap.exitCode).toBe(0);
    const devCounts = countByType(devBootstrap.resources);
    expect(devCounts["cloudflare:index/worker:Worker"]).toBe(1);
    expect(devCounts["cloudflare:index/d1Database:D1Database"]).toBe(1);
    expect(devCounts["random:index/randomBytes:RandomBytes"]).toBe(2);
    expect(devCounts["cloudflare:index/workerVersion:WorkerVersion"]).toBeUndefined();
    expect(devBootstrap.optsByType["cloudflare:index/worker:Worker"]?.protect).toBe(false);
    expect(devBootstrap.optsByType["cloudflare:index/d1Database:D1Database"]?.protect).toBe(false);
    const devOutputs = JSON.parse(devBootstrap.stackOutputJson) as Record<string, unknown>;
    expect(devOutputs.d1DatabaseName).toBe("paper-sumo-dev-db");
    expect(devOutputs.d1DatabaseId).toBe("paper-sumo-d1-db-mock-id");

    const prdRollback = runNodePulumiMock({
      stack: "prd",
      pulumiConfig: {
        "paper-sumo-infra:environment": "prd",
        "paper-sumo-infra:deployWorker": "true",
        "paper-sumo-infra:workerName": "paper-sumo-prd",
        "paper-sumo-infra:enableWorkersDevSubdomain": "false",
        "paper-sumo-infra:customDomain": "ezumo.kyosuke.dev",
        "paper-sumo-infra:zoneName": "kyosuke.dev",
        "paper-sumo-infra:siteUrl": "https://ezumo.kyosuke.dev",
        "paper-sumo-infra:observabilityHeadSamplingRate": "0.1",
      },
      env: {
        CLOUDFLARE_ACCOUNT_ID: "acc-prd-456",
        PULUMI_PINNED_VERSION_ID: "11111111-1111-4111-8111-111111111111",
      },
    });
    expect(prdRollback.exitCode).toBe(0);
    const prdCounts = countByType(prdRollback.resources);
    expect(prdCounts["cloudflare:index/worker:Worker"]).toBe(1);
    expect(prdCounts["cloudflare:index/d1Database:D1Database"]).toBe(1);
    expect(prdCounts["cloudflare:index/workerVersion:WorkerVersion"]).toBeUndefined();
    expect(prdCounts["cloudflare:index/workersDeployment:WorkersDeployment"]).toBe(1);
    expect(prdCounts["cloudflare:index/workersCustomDomain:WorkersCustomDomain"]).toBe(1);
    expect(prdRollback.optsByType["cloudflare:index/worker:Worker"]?.protect).toBe(true);
    expect(prdRollback.optsByType["cloudflare:index/d1Database:D1Database"]?.protect).toBe(true);
    const prdOutputs = JSON.parse(prdRollback.stackOutputJson) as Record<string, unknown>;
    expect(prdOutputs.activeWorkerVersionId).toBe("11111111-1111-4111-8111-111111111111");
    expect(prdOutputs.d1DatabaseName).toBe("paper-sumo-prd-db");
  });

  test("fails fast on stack mismatch, missing Access emails, dev zone security, and missing prd secrets", () => {
    const stackMismatch = runNodePulumiMock({
      stack: "prd",
      pulumiConfig: {
        "paper-sumo-infra:environment": "dev",
        "paper-sumo-infra:cloudflareAccountId": "acc-1",
      },
    });
    expect(stackMismatch.exitCode).not.toBe(0);
    expect(stackMismatch.stderr).toContain("does not match");

    const missingAccessEmails = runNodePulumiMock({
      stack: "dev",
      pulumiConfig: {
        "paper-sumo-infra:environment": "dev",
        "paper-sumo-infra:deployWorker": "false",
        "paper-sumo-infra:enableWorkersDevSubdomain": "false",
        "paper-sumo-infra:customDomain": "dev.ezumo.kyosuke.dev",
        "paper-sumo-infra:zoneName": "kyosuke.dev",
        "paper-sumo-infra:enableAccessProtection": "true",
      },
      env: { CLOUDFLARE_ACCOUNT_ID: "acc-1" },
    });
    expect(missingAccessEmails.exitCode).not.toBe(0);
    expect(missingAccessEmails.stderr).toContain("CLOUDFLARE_ACCESS_ALLOWED_EMAILS");

    const missingPrdSecrets = runNodePulumiMock({
      stack: "prd",
      pulumiConfig: {
        "paper-sumo-infra:environment": "prd",
        "paper-sumo-infra:deployWorker": "true",
        "paper-sumo-infra:enableWorkersDevSubdomain": "false",
        "paper-sumo-infra:customDomain": "ezumo.kyosuke.dev",
        "paper-sumo-infra:zoneName": "kyosuke.dev",
      },
      env: { CLOUDFLARE_ACCOUNT_ID: "acc-1" },
    });
    expect(missingPrdSecrets.exitCode).not.toBe(0);
    expect(missingPrdSecrets.stderr).toContain("GAME_ACTION_SECRET");
  });

  test("deploys dev Worker with Cloudflare Access, secret-wrapped emails, RandomBytes/explicit secrets, and staged assets", () => {
    const fixture = createTempDeployFixtureWorkspace();
    try {
      const devDeploy = runNodePulumiMock({
        stack: "dev",
        entryPath: fixture.entryPath,
        cwd: fixture.cwd,
        pulumiConfig: {
          "paper-sumo-infra:environment": "dev",
          "paper-sumo-infra:deployWorker": "true",
          "paper-sumo-infra:workerName": "paper-sumo-dev",
          "paper-sumo-infra:enableWorkersDevSubdomain": "false",
          "paper-sumo-infra:customDomain": "dev.ezumo.kyosuke.dev",
          "paper-sumo-infra:zoneName": "kyosuke.dev",
          "paper-sumo-infra:siteUrl": "https://dev.ezumo.kyosuke.dev",
          "paper-sumo-infra:enableAccessProtection": "true",
          "paper-sumo-infra:accessSessionDuration": "24h",
        },
        env: {
          CLOUDFLARE_ACCOUNT_ID: "acc-dev-123",
          CLOUDFLARE_ACCESS_ALLOWED_EMAILS: "Dev@Example.com",
          CLOUDFLARE_ACCESS_AUTH_DOMAIN: "paper-sumo.cloudflareaccess.com",
          PULUMI_ENABLE_ACCESS_OTP_IDP: "true",
        },
      });
      expect(devDeploy.exitCode).toBe(0);
      expect(devDeploy.accessPolicyEmailsAreSecrets).toBe(true);
      expect(devDeploy.gameActionSecretIsSecret).toBe(true);
      expect(devDeploy.betterAuthSecretIsSecret).toBe(true);

      const counts = countByType(devDeploy.resources);
      expect(counts["random:index/randomBytes:RandomBytes"]).toBe(2);
      expect(counts["cloudflare:index/zeroTrustOrganization:ZeroTrustOrganization"]).toBe(1);
      expect(
        counts["cloudflare:index/zeroTrustAccessIdentityProvider:ZeroTrustAccessIdentityProvider"],
      ).toBe(1);
      expect(counts["cloudflare:index/zeroTrustAccessPolicy:ZeroTrustAccessPolicy"]).toBe(1);
      expect(counts["cloudflare:index/zeroTrustAccessApplication:ZeroTrustAccessApplication"]).toBe(
        1,
      );
      expect(counts["cloudflare:index/workerVersion:WorkerVersion"]).toBe(1);
      expect(counts["cloudflare:index/workersCustomDomain:WorkersCustomDomain"]).toBe(1);

      expect(
        devDeploy.optsByType["cloudflare:index/zeroTrustAccessPolicy:ZeroTrustAccessPolicy"]
          ?.additionalSecretOutputs,
      ).toContain("includes");
      expect(
        devDeploy.optsByType[
          "cloudflare:index/zeroTrustAccessApplication:ZeroTrustAccessApplication"
        ]?.replaceOnChanges,
      ).toEqual(["domain"]);
      expect(
        devDeploy.optsByType[
          "cloudflare:index/zeroTrustAccessApplication:ZeroTrustAccessApplication"
        ]?.deleteBeforeReplace,
      ).toBe(false);
      expect(
        devDeploy.optsByType["cloudflare:index/workerVersion:WorkerVersion"]?.deleteBeforeReplace,
      ).toBe(false);
      expect(
        devDeploy.optsByType["cloudflare:index/workerVersion:WorkerVersion"]?.retainOnDelete,
      ).toBe(true);
      expect(
        devDeploy.optsByType["cloudflare:index/workersCustomDomain:WorkersCustomDomain"]
          ?.deleteBeforeReplace,
      ).toBe(true);
      expect(
        devDeploy.optsByType["cloudflare:index/workersCustomDomain:WorkersCustomDomain"]
          ?.dependsOnCount,
      ).toBe(2);
      expect(devDeploy.stackOutputJson).not.toContain("dev@example.com");

      // Explicit secrets skip RandomBytes creation
      const devExplicitSecrets = runNodePulumiMock({
        stack: "dev",
        entryPath: fixture.entryPath,
        cwd: fixture.cwd,
        pulumiConfig: {
          "paper-sumo-infra:environment": "dev",
          "paper-sumo-infra:deployWorker": "true",
          "paper-sumo-infra:workerName": "paper-sumo-dev",
          "paper-sumo-infra:enableWorkersDevSubdomain": "false",
          "paper-sumo-infra:customDomain": "dev.ezumo.kyosuke.dev",
          "paper-sumo-infra:zoneName": "kyosuke.dev",
          "paper-sumo-infra:siteUrl": "https://dev.ezumo.kyosuke.dev",
          "paper-sumo-infra:enableAccessProtection": "true",
        },
        env: {
          CLOUDFLARE_ACCOUNT_ID: "acc-dev-123",
          CLOUDFLARE_ACCESS_ALLOWED_EMAILS: "dev@example.com",
          GAME_ACTION_SECRET: TEST_GAME_ACTION_SECRET,
          BETTER_AUTH_SECRET: TEST_BETTER_AUTH_SECRET,
        },
      });
      expect(devExplicitSecrets.exitCode).toBe(0);
      expect(
        countByType(devExplicitSecrets.resources)["random:index/randomBytes:RandomBytes"],
      ).toBeUndefined();

      // Duplicated _headers inside assets-upload must fail closed
      writeFileSync(
        resolve(fixture.rootDir, "app/.open-next/assets-upload/_headers"),
        "duplicate",
        "utf8",
      );
      const dupHeaders = runNodePulumiMock({
        stack: "dev",
        entryPath: fixture.entryPath,
        cwd: fixture.cwd,
        pulumiConfig: {
          "paper-sumo-infra:environment": "dev",
          "paper-sumo-infra:deployWorker": "true",
          "paper-sumo-infra:workerName": "paper-sumo-dev",
          "paper-sumo-infra:enableWorkersDevSubdomain": "false",
          "paper-sumo-infra:customDomain": "dev.ezumo.kyosuke.dev",
          "paper-sumo-infra:zoneName": "kyosuke.dev",
          "paper-sumo-infra:enableAccessProtection": "true",
        },
        env: {
          CLOUDFLARE_ACCOUNT_ID: "acc-dev-123",
          CLOUDFLARE_ACCESS_ALLOWED_EMAILS: "dev@example.com",
        },
      });
      expect(dupHeaders.exitCode).not.toBe(0);
      expect(dupHeaders.stderr).toContain("must not contain _headers");
    } finally {
      rmSync(fixture.rootDir, { recursive: true, force: true });
    }
  });

  test("deploys default prd safely without shared-zone collisions and supports opt-in Zone/Billing/Paid/Google controls", () => {
    const fixture = createTempDeployFixtureWorkspace();
    try {
      // Default prd on shared kyosuke.dev: NO zone rulesets, NO TieredCache, NO WebAnalyticsSite
      const defaultPrd = runNodePulumiMock({
        stack: "prd",
        entryPath: fixture.entryPath,
        cwd: fixture.cwd,
        pulumiConfig: {
          "paper-sumo-infra:environment": "prd",
          "paper-sumo-infra:deployWorker": "true",
          "paper-sumo-infra:workerName": "paper-sumo-prd",
          "paper-sumo-infra:enableWorkersDevSubdomain": "false",
          "paper-sumo-infra:customDomain": "ezumo.kyosuke.dev",
          "paper-sumo-infra:zoneName": "kyosuke.dev",
          "paper-sumo-infra:siteUrl": "https://ezumo.kyosuke.dev",
          "paper-sumo-infra:observabilityHeadSamplingRate": "0.1",
          "paper-sumo-infra:manageZoneSecurity": "false",
          "paper-sumo-infra:enableEdgeCache": "false",
          "paper-sumo-infra:enableWebAnalytics": "false",
          "paper-sumo-infra:enableAccessProtection": "false",
        },
        env: {
          CLOUDFLARE_ACCOUNT_ID: "acc-prd-456",
          GAME_ACTION_SECRET: TEST_GAME_ACTION_SECRET,
          BETTER_AUTH_SECRET: TEST_BETTER_AUTH_SECRET,
          GOOGLE_CLIENT_ID: "google-client-id.apps.googleusercontent.com",
          GOOGLE_CLIENT_SECRET: "google-client-secret-value",
        },
      });
      expect(defaultPrd.exitCode).toBe(0);
      expect(defaultPrd.gameActionSecretIsSecret).toBe(true);
      expect(defaultPrd.betterAuthSecretIsSecret).toBe(true);
      expect(defaultPrd.googleSecretsAreSecrets).toBe(true);

      const defaultCounts = countByType(defaultPrd.resources);
      expect(defaultCounts["cloudflare:index/worker:Worker"]).toBe(1);
      expect(defaultCounts["cloudflare:index/d1Database:D1Database"]).toBe(1);
      expect(defaultCounts["cloudflare:index/workerVersion:WorkerVersion"]).toBe(1);
      expect(defaultCounts["cloudflare:index/workersDeployment:WorkersDeployment"]).toBe(1);
      expect(defaultCounts["cloudflare:index/workersCustomDomain:WorkersCustomDomain"]).toBe(1);
      expect(defaultCounts["cloudflare:index/ruleset:Ruleset"]).toBeUndefined();
      expect(defaultCounts["cloudflare:index/tieredCache:TieredCache"]).toBeUndefined();
      expect(defaultCounts["cloudflare:index/webAnalyticsSite:WebAnalyticsSite"]).toBeUndefined();
      expect(
        defaultCounts["cloudflare:index/notificationPolicy:NotificationPolicy"],
      ).toBeUndefined();
      expect(defaultCounts["random:index/randomBytes:RandomBytes"]).toBeUndefined();

      // Opt-in dedicated-zone prd: enables Rate Limit, Smart Tiered Cache, Edge Cache Rules, Web Analytics, Billing Alert, Paid limits
      const optInPrd = runNodePulumiMock({
        stack: "prd",
        entryPath: fixture.entryPath,
        cwd: fixture.cwd,
        pulumiConfig: {
          "paper-sumo-infra:environment": "prd",
          "paper-sumo-infra:deployWorker": "true",
          "paper-sumo-infra:workerName": "paper-sumo-prd",
          "paper-sumo-infra:enableWorkersDevSubdomain": "false",
          "paper-sumo-infra:customDomain": "ezumo.kyosuke.dev",
          "paper-sumo-infra:zoneName": "kyosuke.dev",
          "paper-sumo-infra:siteUrl": "https://ezumo.kyosuke.dev",
          "paper-sumo-infra:observabilityHeadSamplingRate": "0.1",
        },
        env: {
          CLOUDFLARE_ACCOUNT_ID: "acc-prd-456",
          GAME_ACTION_SECRET: TEST_GAME_ACTION_SECRET,
          BETTER_AUTH_SECRET: TEST_BETTER_AUTH_SECRET,
          PULUMI_MANAGE_ZONE_SECURITY: "true",
          CLOUDFLARE_RATE_LIMIT_REQUESTS_PER_10S: "60",
          PULUMI_ENABLE_EDGE_CACHE: "true",
          PULUMI_ENABLE_WEB_ANALYTICS: "true",
          CLOUDFLARE_BILLING_BUDGET_USD: "10",
          CLOUDFLARE_BILLING_ALERT_EMAILS: "billing@example.com",
          CLOUDFLARE_WORKER_CPU_LIMIT_MS: "50",
          CLOUDFLARE_WORKER_SUBREQUESTS_LIMIT: "50",
        },
      });
      expect(optInPrd.exitCode).toBe(0);
      expect(optInPrd.billingAlertEmailsAreSecrets).toBe(true);
      const optInCounts = countByType(optInPrd.resources);
      expect(optInCounts["cloudflare:index/ruleset:Ruleset"]).toBe(2);
      expect(optInCounts["cloudflare:index/tieredCache:TieredCache"]).toBe(1);
      expect(optInCounts["cloudflare:index/webAnalyticsSite:WebAnalyticsSite"]).toBe(1);
      expect(optInCounts["cloudflare:index/notificationPolicy:NotificationPolicy"]).toBe(1);
      expect(
        optInPrd.optsByType["cloudflare:index/notificationPolicy:NotificationPolicy"]
          ?.additionalSecretOutputs,
      ).toContain("mechanisms");

      const versionResource = optInPrd.resources.find(
        (r) => r.type === "cloudflare:index/workerVersion:WorkerVersion",
      );
      expect(versionResource?.inputs.limits).toEqual({ cpuMs: 50, subrequests: 50 });
      expect(optInPrd.stackOutputJson).not.toContain("billing@example.com");
    } finally {
      rmSync(fixture.rootDir, { recursive: true, force: true });
    }
  });
});
