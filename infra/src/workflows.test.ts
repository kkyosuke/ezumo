import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";

const repoRoot = resolve(import.meta.dir, "../..");
const workflowsDir = resolve(repoRoot, ".github/workflows");
const actionsDir = resolve(repoRoot, ".github/actions");
const TEST_ACTION_SECRET = "0123456789abcdef0123456789abcdef";
const TEST_AUTH_SECRET = "fedcba9876543210fedcba9876543210";

interface ActionStep {
  readonly id?: string;
  readonly name?: string;
  readonly uses?: string;
  readonly if?: string;
  readonly shell?: string;
  readonly "working-directory"?: string;
  readonly with?: Record<string, unknown>;
  readonly env?: Record<string, unknown>;
  readonly run?: string;
}

interface WorkflowJob {
  readonly name?: string;
  readonly uses?: string;
  readonly needs?: string | readonly string[];
  readonly environment?: string;
  readonly steps?: readonly ActionStep[];
  readonly with?: Record<string, unknown>;
}

interface ParsedWorkflow {
  readonly name?: string;
  readonly on?: Record<string, unknown>;
  readonly permissions?: Record<string, unknown>;
  readonly concurrency?: { readonly group?: string; readonly "cancel-in-progress"?: boolean };
  readonly jobs?: Record<string, WorkflowJob>;
}

interface ParsedCompositeAction {
  readonly name?: string;
  readonly inputs?: Record<string, unknown>;
  readonly outputs?: Record<string, unknown>;
  readonly runs?: {
    readonly using?: string;
    readonly steps?: readonly ActionStep[];
  };
}

function loadWorkflow(fileName: string): { raw: string; parsed: ParsedWorkflow } {
  const raw = readFileSync(resolve(workflowsDir, fileName), "utf8");
  return { raw, parsed: parseYaml(raw) as ParsedWorkflow };
}

function loadCompositeAction(actionName: string): { raw: string; parsed: ParsedCompositeAction } {
  const raw = readFileSync(resolve(actionsDir, actionName, "action.yml"), "utf8");
  return { raw, parsed: parseYaml(raw) as ParsedCompositeAction };
}

function runBashScript(
  script: string,
  env: Record<string, string>,
  cwd: string = repoRoot,
): { exitCode: number; stdout: string; stderr: string } {
  const proc = Bun.spawnSync(["bash", "-c", script], {
    cwd,
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: process.env.HOME ?? tmpdir(),
      ...env,
    },
  });
  return {
    exitCode: proc.exitCode,
    stdout: proc.stdout.toString(),
    stderr: proc.stderr.toString(),
  };
}

describe("GitHub Actions workflow and composite action contracts for dev and prd", () => {
  test("ci.yml stays secret-free and environment-free for PR safety and enforces bun audit and local D1 migrations", () => {
    const { raw, parsed } = loadWorkflow("ci.yml");
    expect(raw).not.toContain("secrets.");
    expect(parsed.jobs?.app?.environment).toBeUndefined();
    expect(parsed.jobs?.infra?.environment).toBeUndefined();
    expect(raw).toContain("bun audit");
    expect(raw).toContain("bun run test:unit");
    expect(raw).toContain("bun run test:scenario");
    expect(raw).toContain("bun run test:mutation");
    expect(raw).toContain("bun run build:worker");
    expect(raw).toContain("bun run db:migrate:local");
    expect(raw).toContain("bun run test:e2e");
  });

  test("deploy-dev.yml triggers on push to main (plus dispatch), uses environment: dev, and isolates secrets from build steps", () => {
    const { parsed } = loadWorkflow("deploy-dev.yml");
    expect(parsed.on?.push).toBeDefined();
    expect(parsed.on?.workflow_dispatch).toBeDefined();
    expect(parsed.concurrency?.group).toBe("deploy-dev");
    expect(parsed.concurrency?.["cancel-in-progress"]).toBe(false);

    const deployJob = parsed.jobs?.deploy;
    expect(deployJob?.environment).toBe("dev");
    expect(deployJob?.needs).toContain("verify");

    const buildStep = deployJob?.steps?.find(
      (s) => s.uses === "./.github/actions/build-deploy-artifacts",
    );
    expect(buildStep).toBeDefined();
    expect(JSON.stringify(buildStep?.env ?? {})).not.toContain("secrets.");

    const validateStep = deployJob?.steps?.find(
      (s) => s.uses === "./.github/actions/validate-deploy-env",
    );
    expect(validateStep?.with?.require_access_emails).toBe("true");

    const migrateStep = deployJob?.steps?.find(
      (s) => s.uses === "./.github/actions/apply-d1-migrations",
    );
    expect(migrateStep?.with?.environment).toBe("dev");
    expect(migrateStep?.with?.d1_database_id).toContain("steps.run_pulumi.outputs.d1_database_id");
    expect(migrateStep?.with?.d1_database_name).toContain(
      "steps.run_pulumi.outputs.d1_database_name",
    );
  });

  test("deploy-prd.yml triggers ONLY on workflow_dispatch with safe preview default and environment: prd", () => {
    const { parsed } = loadWorkflow("deploy-prd.yml");
    expect(parsed.on?.push).toBeUndefined();
    expect(parsed.on?.pull_request).toBeUndefined();
    expect(parsed.on?.workflow_dispatch).toBeDefined();
    expect(parsed.concurrency?.group).toBe("deploy-prd");
    expect(parsed.concurrency?.["cancel-in-progress"]).toBe(false);

    const dispatchInputs = (
      parsed.on?.workflow_dispatch as { inputs?: Record<string, { default?: unknown }> } | undefined
    )?.inputs;
    expect(dispatchInputs?.action?.default).toBe("preview");
    expect(dispatchInputs?.create_stack_if_missing?.default).toBe(false);

    const deployJob = parsed.jobs?.deploy;
    expect(deployJob?.environment).toBe("prd");
    const buildStep = deployJob?.steps?.find(
      (s) => s.uses === "./.github/actions/build-deploy-artifacts",
    );
    expect(JSON.stringify(buildStep?.env ?? {})).not.toContain("secrets.");

    const validateStep = deployJob?.steps?.find(
      (s) => s.uses === "./.github/actions/validate-deploy-env",
    );
    expect(validateStep?.with?.require_game_action_secret).toBe("true");
    expect(validateStep?.with?.require_better_auth_secret).toBe("true");
  });

  test("all workflows and composite actions pin external actions to Node.js 24 SHAs, avoid shell expression injection, and pass bash -n", () => {
    const pinnedExternalActions = new Map<string, string>([
      ["actions/checkout", "3d3c42e5aac5ba805825da76410c181273ba90b1"],
      ["actions/setup-node", "8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce"],
      ["oven-sh/setup-bun", "0c5077e51419868618aeaa5fe8019c62421857d6"],
      ["pulumi/actions", "0ce33695f880624d4f27bd6db25e680c7df4d551"],
    ]);

    const workflowFiles = ["ci.yml", "_verify.yml", "deploy-dev.yml", "deploy-prd.yml"];
    const actionNames = [
      "validate-deploy-env",
      "build-deploy-artifacts",
      "run-pulumi",
      "apply-d1-migrations",
    ];

    const allSteps: ActionStep[] = [];
    for (const file of workflowFiles) {
      const { parsed } = loadWorkflow(file);
      for (const job of Object.values(parsed.jobs ?? {})) {
        for (const step of job.steps ?? []) {
          allSteps.push(step);
        }
      }
    }
    for (const name of actionNames) {
      const { parsed } = loadCompositeAction(name);
      for (const step of parsed.runs?.steps ?? []) {
        allSteps.push(step);
      }
    }

    for (const step of allSteps) {
      if (step.uses && !step.uses.startsWith("./")) {
        const [repo, ref] = step.uses.split("@");
        expect(pinnedExternalActions.get(repo ?? "")).toBe(ref);
      }
      if (step.run) {
        expect(step.run).not.toContain("${{");
        const syntaxCheck = Bun.spawnSync(["bash", "-n", "-c", step.run]);
        expect(syntaxCheck.exitCode).toBe(0);
      }
    }
  });

  test("build-deploy-artifacts resolves NEXT_PUBLIC_SITE_URL from paper-sumo-infra:siteUrl in Pulumi.<env>.yaml", () => {
    const { parsed } = loadCompositeAction("build-deploy-artifacts");
    const buildStep = parsed.runs?.steps?.find((s) => s.name?.includes("Build OpenNext Worker"));
    expect(buildStep?.run).toContain("paper-sumo-infra:siteUrl");
    expect(buildStep?.run).not.toContain("games-infra:siteUrl");

    const match = buildStep?.run?.match(/bun -e '([\s\S]*?)'/);
    expect(match?.[1]).toBeDefined();

    for (const [envName, expectedUrl] of [
      ["dev", "https://dev.paper-sumo.kyosuke.dev"],
      ["prd", "https://paper-sumo.kyosuke.dev"],
    ] as const) {
      const proc = Bun.spawnSync([process.execPath, "-e", match![1]!], {
        cwd: resolve(repoRoot, "app"),
        env: {
          ...process.env,
          TARGET_ENV: envName,
          FALLBACK_SITE_URL: "https://fallback.example.com",
        },
      });
      expect(proc.exitCode).toBe(0);
      expect(proc.stdout.toString()).toBe(expectedUrl);
    }
  });

  test("validate-deploy-env script enforces secrets, DIY backend schemes, Access emails, and paired credentials", () => {
    const { parsed } = loadCompositeAction("validate-deploy-env");
    const script = parsed.runs?.steps?.[0]?.run ?? "";
    expect(script.length).toBeGreaterThan(0);

    const validBase: Record<string, string> = {
      TARGET_ENV: "prd",
      DEPLOY_WORKER: "true",
      PINNED_VERSION_ID: "",
      REQUIRE_ACCESS_EMAILS: "false",
      REQUIRE_GAME_ACTION_SECRET: "true",
      REQUIRE_BETTER_AUTH_SECRET: "true",
      CLOUDFLARE_API_TOKEN: "cf-token",
      CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
      PULUMI_BACKEND_URL:
        "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/paper-sumo-state-prd",
      PULUMI_CONFIG_PASSPHRASE: "strong-passphrase",
      AWS_ACCESS_KEY_ID: "r2-key",
      AWS_SECRET_ACCESS_KEY: "r2-secret",
      GAME_ACTION_SECRET: TEST_ACTION_SECRET,
      BETTER_AUTH_SECRET: TEST_AUTH_SECRET,
    };

    expect(runBashScript(script, validBase).exitCode).toBe(0);

    // Reject file: backend
    const fileBackend = runBashScript(script, {
      ...validBase,
      PULUMI_BACKEND_URL: "file:///tmp/state",
    });
    expect(fileBackend.exitCode).not.toBe(0);

    // Reject missing prd BETTER_AUTH_SECRET
    const missingAuth = runBashScript(script, {
      ...validBase,
      BETTER_AUTH_SECRET: "",
    });
    expect(missingAuth.exitCode).not.toBe(0);
    expect(missingAuth.stdout).toContain("BETTER_AUTH_SECRET");

    // Reject half-configured Google OAuth
    const halfGoogle = runBashScript(script, {
      ...validBase,
      GOOGLE_CLIENT_ID: "google-id-only",
    });
    expect(halfGoogle.exitCode).not.toBe(0);
    expect(halfGoogle.stdout).toContain("GOOGLE_CLIENT_SECRET");

    // Reject missing dev Access emails
    const missingDevEmails = runBashScript(script, {
      ...validBase,
      TARGET_ENV: "dev",
      REQUIRE_ACCESS_EMAILS: "true",
      REQUIRE_GAME_ACTION_SECRET: "false",
      REQUIRE_BETTER_AUTH_SECRET: "false",
    });
    expect(missingDevEmails.exitCode).not.toBe(0);
    expect(missingDevEmails.stdout).toContain("CLOUDFLARE_ACCESS_ALLOWED_EMAILS");

    // Reject deploy_worker=false + pinned_version_id
    const badRollback = runBashScript(script, {
      ...validBase,
      DEPLOY_WORKER: "false",
      PINNED_VERSION_ID: "11111111-1111-4111-8111-111111111111",
    });
    expect(badRollback.exitCode).not.toBe(0);
  });

  test("run-pulumi normalizes R2 HTTPS backend with masking, retries only code 100114, and exports D1 outputs", () => {
    const { parsed } = loadCompositeAction("run-pulumi");
    const script = parsed.runs?.steps?.[0]?.run ?? "";
    expect(script.length).toBeGreaterThan(0);

    const tmp = mkdtempSync(resolve(tmpdir(), "paper-sumo-run-pulumi-"));
    try {
      const binDir = resolve(tmp, "bin");
      mkdirSync(binDir, { recursive: true });
      const stateCounter = resolve(tmp, "attempts.txt");
      const outputFile = resolve(tmp, "github_output.txt");
      const capturedBackend = resolve(tmp, "backend.txt");

      const mockPulumi = resolve(binDir, "pulumi");
      writeFileSync(
        mockPulumi,
        `#!/usr/bin/env bash
set -euo pipefail
echo "$PULUMI_BACKEND_URL" > ${JSON.stringify(capturedBackend)}
if [ "$1" = "stack" ] && [ "$2" = "select" ]; then
  exit 0
fi
if [ "$1" = "stack" ] && [ "$2" = "output" ]; then
  if [ "$3" = "d1DatabaseId" ]; then
    echo "11111111-2222-4333-8444-555555555555"
    exit 0
  fi
  if [ "$3" = "d1DatabaseName" ]; then
    echo "paper-sumo-dev-db"
    exit 0
  fi
fi
if [ "$1" = "up" ]; then
  count=0
  if [ -f ${JSON.stringify(stateCounter)} ]; then
    count="$(cat ${JSON.stringify(stateCounter)})"
  fi
  count=$((count + 1))
  echo "$count" > ${JSON.stringify(stateCounter)}
  if [ "$count" -eq 1 ]; then
    echo 'GET "https://api.cloudflare.com/client/v4/accounts/abc/workers/domains/def": 404 Not Found {"code": 100114}' >&2
    exit 1
  fi
  exit 0
fi
exit 0
`,
        "utf8",
      );
      chmodSync(mockPulumi, 0o755);

      const res = runBashScript(
        script,
        {
          PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
          TARGET_ENV: "dev",
          TARGET_ACTION: "up",
          CREATE_STACK_IF_MISSING: "true",
          PULUMI_RETRY_DELAY_SECONDS: "0",
          GITHUB_ACTIONS: "true",
          GITHUB_OUTPUT: outputFile,
          PULUMI_BACKEND_URL:
            "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/paper-sumo-state-dev/sub",
        },
        resolve(repoRoot, "infra"),
      );

      expect(res.exitCode).toBe(0);
      expect(readFileSync(stateCounter, "utf8").trim()).toBe("2");
      expect(readFileSync(capturedBackend, "utf8").trim()).toBe(
        "s3://paper-sumo-state-dev/sub?endpoint=https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com&region=auto&s3ForcePathStyle=true",
      );
      expect(res.stdout).toContain("::add-mask::");
      const ghOut = readFileSync(outputFile, "utf8");
      expect(ghOut).toContain("d1_database_id=11111111-2222-4333-8444-555555555555");
      expect(ghOut).toContain("d1_database_name=paper-sumo-dev-db");

      // Non-100114 error must NOT retry
      const nonRetryCounter = resolve(tmp, "non-retry-attempts.txt");
      writeFileSync(
        mockPulumi,
        `#!/usr/bin/env bash
set -euo pipefail
if [ "$1" = "stack" ] && [ "$2" = "select" ]; then exit 0; fi
if [ "$1" = "up" ]; then
  count=0
  if [ -f ${JSON.stringify(nonRetryCounter)} ]; then count="$(cat ${JSON.stringify(nonRetryCounter)})"; fi
  echo $((count + 1)) > ${JSON.stringify(nonRetryCounter)}
  echo 'HTTP 403 Forbidden {"code": 10000}' >&2
  exit 1
fi
exit 0
`,
        "utf8",
      );
      chmodSync(mockPulumi, 0o755);

      const nonRetryRes = runBashScript(
        script,
        {
          PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
          TARGET_ENV: "dev",
          TARGET_ACTION: "up",
          CREATE_STACK_IF_MISSING: "true",
          PULUMI_RETRY_DELAY_SECONDS: "0",
          PULUMI_BACKEND_URL: "s3://paper-sumo-state-dev",
        },
        resolve(repoRoot, "infra"),
      );
      expect(nonRetryRes.exitCode).not.toBe(0);
      expect(readFileSync(nonRetryCounter, "utf8").trim()).toBe("1");

      // Unsupported HTTPS backend URL must be rejected before invoking pulumi
      const badHttps = runBashScript(
        script,
        {
          PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
          TARGET_ENV: "dev",
          TARGET_ACTION: "preview",
          CREATE_STACK_IF_MISSING: "false",
          PULUMI_BACKEND_URL: "https://evil.example.com/bucket",
        },
        resolve(repoRoot, "infra"),
      );
      expect(badHttps.exitCode).not.toBe(0);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("workflow Bun and Pulumi versions strictly match app/package.json and infra/package.json", () => {
    const appPkg = JSON.parse(readFileSync(resolve(repoRoot, "app/package.json"), "utf8")) as {
      packageManager?: string;
    };
    const infraPkg = JSON.parse(readFileSync(resolve(repoRoot, "infra/package.json"), "utf8")) as {
      packageManager?: string;
      dependencies?: Record<string, string>;
    };
    const expectedBunVersion = (appPkg.packageManager ?? "").replace(/^bun@/, "");
    const expectedPulumiVersion = infraPkg.dependencies?.["@pulumi/pulumi"] ?? "";
    expect(expectedBunVersion).toBe("1.4.5");
    expect(infraPkg.packageManager).toBe(`bun@${expectedBunVersion}`);
    expect(expectedPulumiVersion).toBe("3.280.0");

    for (const file of ["ci.yml", "_verify.yml"]) {
      const { raw } = loadWorkflow(file);
      expect(raw).toContain(`bun-version: "${expectedBunVersion}"`);
    }
    expect(loadCompositeAction("build-deploy-artifacts").raw).toContain(
      `bun-version: "${expectedBunVersion}"`,
    );
    for (const file of ["deploy-dev.yml", "deploy-prd.yml"]) {
      const { raw } = loadWorkflow(file);
      expect(raw).toContain(`pulumi-version: "${expectedPulumiVersion}"`);
    }
  });

  test("_verify.yml parameter guard rejects non-main refs and conflicting rollback flags", () => {
    const { parsed } = loadWorkflow("_verify.yml");
    const guardScript = parsed.jobs?.verify?.steps?.[0]?.run ?? "";

    expect(
      runBashScript(guardScript, {
        TARGET_ENV: "dev",
        TARGET_ACTION: "up",
        DEPLOY_WORKER: "true",
        PINNED_VERSION_ID: "",
        GITHUB_REF: "refs/heads/main",
      }).exitCode,
    ).toBe(0);

    expect(
      runBashScript(guardScript, {
        TARGET_ENV: "dev",
        TARGET_ACTION: "up",
        DEPLOY_WORKER: "true",
        PINNED_VERSION_ID: "",
        GITHUB_REF: "refs/heads/feature",
      }).exitCode,
    ).not.toBe(0);

    expect(
      runBashScript(guardScript, {
        TARGET_ENV: "prd",
        TARGET_ACTION: "up",
        DEPLOY_WORKER: "false",
        PINNED_VERSION_ID: "11111111-1111-4111-8111-111111111111",
        GITHUB_REF: "refs/heads/main",
      }).exitCode,
    ).not.toBe(0);
  });

  test("apply-d1-migrations validates UUID/name/binding and cleans up wrangler.jsonc on exit", () => {
    const { parsed } = loadCompositeAction("apply-d1-migrations");
    const script = parsed.runs?.steps?.[0]?.run ?? "";

    // Invalid UUID fails before invoking wrangler
    const badUuid = runBashScript(
      script,
      {
        TARGET_ENV: "dev",
        CLOUDFLARE_D1_DATABASE_ID: "not-a-uuid",
        CLOUDFLARE_D1_DATABASE_NAME: "paper-sumo-dev-db",
        CLOUDFLARE_D1_BINDING: "DB",
        D1_BINDING: "DB",
      },
      resolve(repoRoot, "app"),
    );
    expect(badUuid.exitCode).not.toBe(0);

    // Valid inputs run config:generate + wrangler --remote and clean up wrangler.jsonc
    const tmp = mkdtempSync(resolve(tmpdir(), "paper-sumo-d1-mig-"));
    try {
      const fakeAppDir = resolve(tmp, "app");
      mkdirSync(resolve(fakeAppDir, "node_modules/.bin"), { recursive: true });
      const binDir = resolve(tmp, "bin");
      mkdirSync(binDir, { recursive: true });
      const wranglerArgsFile = resolve(tmp, "wrangler-args.txt");

      writeFileSync(
        resolve(binDir, "bun"),
        `#!/usr/bin/env bash
touch ./wrangler.jsonc
`,
        "utf8",
      );
      chmodSync(resolve(binDir, "bun"), 0o755);

      writeFileSync(
        resolve(fakeAppDir, "node_modules/.bin/wrangler"),
        `#!/usr/bin/env bash
echo "$@" > ${JSON.stringify(wranglerArgsFile)}
test -f ./wrangler.jsonc
`,
        "utf8",
      );
      chmodSync(resolve(fakeAppDir, "node_modules/.bin/wrangler"), 0o755);

      const res = runBashScript(
        script,
        {
          PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
          TARGET_ENV: "dev",
          CLOUDFLARE_D1_DATABASE_ID: "11111111-2222-4333-8444-555555555555",
          CLOUDFLARE_D1_DATABASE_NAME: "paper-sumo-dev-db",
          CLOUDFLARE_D1_BINDING: "DB",
          D1_BINDING: "DB",
        },
        fakeAppDir,
      );
      expect(res.exitCode).toBe(0);
      expect(readFileSync(wranglerArgsFile, "utf8").trim()).toBe("d1 migrations apply DB --remote");
      expect(existsSync(resolve(fakeAppDir, "wrangler.jsonc"))).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
