import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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
  test("ci.yml and _verify.yml stay secret-free and environment-free for PR/verify safety", () => {
    const ci = loadWorkflow("ci.yml");
    expect(ci.raw).not.toContain("secrets.");
    expect(ci.parsed.permissions).toEqual({ contents: "read" });
    expect(ci.parsed.jobs?.app?.environment).toBeUndefined();
    expect(ci.parsed.jobs?.infra?.environment).toBeUndefined();
    expect(ci.raw).toContain("bun audit");
    expect(ci.raw).toContain("bun run test:unit");
    expect(ci.raw).toContain("bun run test:scenario");
    expect(ci.raw).toContain("bun run test:mutation");
    expect(ci.raw).toContain("bun run build:worker");
    expect(ci.raw).toContain("bun run db:migrate:local");
    expect(ci.raw).toContain("bun run test:e2e");

    const verify = loadWorkflow("_verify.yml");
    expect(verify.raw).not.toContain("secrets.");
    expect(verify.parsed.permissions).toEqual({ contents: "read" });
    for (const job of Object.values(verify.parsed.jobs ?? {})) {
      expect(job.environment).toBeUndefined();
    }
  });

  test("deploy-dev.yml triggers on push to main (plus dispatch), uses environment: dev, and isolates secrets across steps", () => {
    const { parsed } = loadWorkflow("deploy-dev.yml");
    expect(parsed.on?.push).toBeDefined();
    expect(parsed.on?.workflow_dispatch).toBeDefined();
    expect(parsed.permissions).toEqual({ contents: "read" });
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

    const pulumiInstallStep = deployJob?.steps?.find((s) => s.uses?.startsWith("pulumi/actions@"));
    expect(pulumiInstallStep).toBeDefined();
    expect(pulumiInstallStep?.env).toBeUndefined();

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
    const migrateEnvKeys = Object.keys(migrateStep?.env ?? {});
    for (const forbiddenKey of [
      "PULUMI_CONFIG_PASSPHRASE",
      "GAME_ACTION_SECRET",
      "BETTER_AUTH_SECRET",
      "AWS_SECRET_ACCESS_KEY",
      "GOOGLE_CLIENT_SECRET",
    ]) {
      expect(migrateEnvKeys).not.toContain(forbiddenKey);
    }
  });

  test("deploy-prd.yml triggers ONLY on workflow_dispatch with safe preview default, environment: prd, and strict secret isolation", () => {
    const { parsed } = loadWorkflow("deploy-prd.yml");
    expect(parsed.on?.push).toBeUndefined();
    expect(parsed.on?.pull_request).toBeUndefined();
    expect(parsed.on?.workflow_dispatch).toBeDefined();
    expect(parsed.permissions).toEqual({ contents: "read" });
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

    const pulumiInstallStep = deployJob?.steps?.find((s) => s.uses?.startsWith("pulumi/actions@"));
    expect(pulumiInstallStep).toBeDefined();
    expect(pulumiInstallStep?.env).toBeUndefined();

    const validateStep = deployJob?.steps?.find(
      (s) => s.uses === "./.github/actions/validate-deploy-env",
    );
    expect(validateStep?.with?.require_game_action_secret).toBe("true");
    expect(validateStep?.with?.require_better_auth_secret).toBe("true");

    const migrateStep = deployJob?.steps?.find(
      (s) => s.uses === "./.github/actions/apply-d1-migrations",
    );
    const migrateEnvKeys = Object.keys(migrateStep?.env ?? {});
    for (const forbiddenKey of [
      "PULUMI_CONFIG_PASSPHRASE",
      "GAME_ACTION_SECRET",
      "BETTER_AUTH_SECRET",
      "AWS_SECRET_ACCESS_KEY",
      "GOOGLE_CLIENT_SECRET",
    ]) {
      expect(migrateEnvKeys).not.toContain(forbiddenKey);
    }
  });

  test("scans ALL workflows and composite actions via readdirSync for SHA pinning, permissions, tool config, bash -n, and zero secret leaks", () => {
    const pinnedExternalActions = new Map<string, string>([
      ["actions/checkout", "3d3c42e5aac5ba805825da76410c181273ba90b1"],
      ["actions/setup-node", "8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce"],
      ["oven-sh/setup-bun", "0c5077e51419868618aeaa5fe8019c62421857d6"],
      ["pulumi/actions", "0ce33695f880624d4f27bd6db25e680c7df4d551"],
    ]);

    const workflowFiles = readdirSync(workflowsDir).filter(
      (name) => name.endsWith(".yml") || name.endsWith(".yaml"),
    );
    expect(new Set(workflowFiles)).toEqual(
      new Set(["_verify.yml", "ci.yml", "deploy-dev.yml", "deploy-prd.yml"]),
    );
    expect(workflowFiles).toHaveLength(4);

    const actionNames = readdirSync(actionsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(new Set(actionNames)).toEqual(
      new Set([
        "apply-d1-migrations",
        "build-deploy-artifacts",
        "run-pulumi",
        "validate-deploy-env",
      ]),
    );
    expect(actionNames).toHaveLength(4);

    const allSteps: Array<{
      readonly source: string;
      readonly isComposite: boolean;
      readonly step: ActionStep;
    }> = [];
    for (const file of workflowFiles) {
      const { raw, parsed } = loadWorkflow(file);
      expect(parsed.permissions).toEqual({ contents: "read" });
      expect(raw).not.toContain("--show-secrets");
      for (const job of Object.values(parsed.jobs ?? {})) {
        for (const step of job.steps ?? []) {
          allSteps.push({ source: file, isComposite: false, step });
        }
      }
    }
    for (const name of actionNames) {
      const { raw, parsed } = loadCompositeAction(name);
      expect(raw).not.toContain("--show-secrets");
      for (const step of parsed.runs?.steps ?? []) {
        allSteps.push({ source: name, isComposite: true, step });
      }
    }

    for (const { isComposite, step } of allSteps) {
      if (step.uses && !step.uses.startsWith("./")) {
        const [repo, ref] = step.uses.split("@");
        expect(pinnedExternalActions.get(repo ?? "")).toBe(ref);
        if (repo === "actions/setup-node") {
          expect(step.with?.["node-version"]).toBe("22");
          expect(step.with?.["package-manager-cache"]).toBe(false);
        }
      }
      if (step.run) {
        if (isComposite) {
          expect(step.shell).toBe("bash");
        }
        expect(step.run).not.toContain("${{");
        const syntaxCheck = Bun.spawnSync(["bash", "-n", "-c", step.run]);
        expect(syntaxCheck.exitCode).toBe(0);
      }
    }
  });

  test("build-deploy-artifacts outer bash wrapper resolves paper-sumo-infra:siteUrl, supports fallback, and rejects invalid TARGET_ENV", () => {
    const { parsed } = loadCompositeAction("build-deploy-artifacts");
    const buildStep = parsed.runs?.steps?.find((s) => s.name?.includes("Build OpenNext Worker"));
    const script = buildStep?.run ?? "";
    expect(script).toContain("paper-sumo-infra:siteUrl");
    expect(script).not.toContain("games-infra:siteUrl");

    // Strip the final `bun run build:worker` and print resolved NEXT_PUBLIC_SITE_URL instead to test the real outer bash wrapper.
    const wrapperOnlyScript = script.replace(
      /\bbun run build:worker\b/,
      'printf "%s" "${NEXT_PUBLIC_SITE_URL:-}"',
    );
    expect(wrapperOnlyScript).not.toContain("bun run build:worker");

    for (const [envName, expectedUrl] of [
      ["dev", "https://dev.paper-sumo.kyosuke.dev"],
      ["prd", "https://paper-sumo.kyosuke.dev"],
    ] as const) {
      const res = runBashScript(
        wrapperOnlyScript,
        {
          TARGET_ENV: envName,
          NEXT_PUBLIC_SITE_URL: "https://fallback.example.com",
        },
        resolve(repoRoot, "app"),
      );
      expect(res.exitCode).toBe(0);
      expect(res.stdout).toBe(expectedUrl);
    }

    // Invalid TARGET_ENV must fail fast
    const badEnv = runBashScript(
      wrapperOnlyScript,
      {
        TARGET_ENV: "staging",
        NEXT_PUBLIC_SITE_URL: "https://fallback.example.com",
      },
      resolve(repoRoot, "app"),
    );
    expect(badEnv.exitCode).not.toBe(0);
    expect(badEnv.stderr).toContain("Invalid TARGET_ENV");

    // Fallback to NEXT_PUBLIC_SITE_URL when Pulumi.<env>.yaml omits siteUrl
    const tmp = mkdtempSync(resolve(tmpdir(), "paper-sumo-build-artifacts-"));
    try {
      mkdirSync(resolve(tmp, "app"), { recursive: true });
      mkdirSync(resolve(tmp, "infra"), { recursive: true });
      writeFileSync(
        resolve(tmp, "infra/Pulumi.dev.yaml"),
        "config:\n  paper-sumo-infra:environment: dev\n",
        "utf8",
      );
      const fallbackRes = runBashScript(
        wrapperOnlyScript,
        {
          TARGET_ENV: "dev",
          NEXT_PUBLIC_SITE_URL: "https://fallback.paper-sumo.kyosuke.dev",
        },
        resolve(tmp, "app"),
      );
      expect(fallbackRes.exitCode).toBe(0);
      expect(fallbackRes.stdout).toBe("https://fallback.paper-sumo.kyosuke.dev");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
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

    // Reject file: backend and R2 .. traversal
    expect(
      runBashScript(script, { ...validBase, PULUMI_BACKEND_URL: "file:///tmp/state" }).exitCode,
    ).not.toBe(0);
    expect(
      runBashScript(script, {
        ...validBase,
        PULUMI_BACKEND_URL:
          "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/paper-sumo-state-prd/../escape",
      }).exitCode,
    ).not.toBe(0);

    // Reject missing prd BETTER_AUTH_SECRET & GAME_ACTION_SECRET
    const missingAuth = runBashScript(script, { ...validBase, BETTER_AUTH_SECRET: "" });
    expect(missingAuth.exitCode).not.toBe(0);
    expect(missingAuth.stdout).toContain("BETTER_AUTH_SECRET");

    const missingAction = runBashScript(script, { ...validBase, GAME_ACTION_SECRET: "" });
    expect(missingAction.exitCode).not.toBe(0);
    expect(missingAction.stdout).toContain("GAME_ACTION_SECRET");

    // Reject half-configured Google OAuth and Billing Alert
    const halfGoogle = runBashScript(script, { ...validBase, GOOGLE_CLIENT_ID: "google-id-only" });
    expect(halfGoogle.exitCode).not.toBe(0);
    expect(halfGoogle.stdout).toContain("GOOGLE_CLIENT_SECRET");

    const halfBilling = runBashScript(script, {
      ...validBase,
      CLOUDFLARE_BILLING_BUDGET_USD: "10",
    });
    expect(halfBilling.exitCode).not.toBe(0);
    expect(halfBilling.stdout).toContain("CLOUDFLARE_BILLING_ALERT_EMAILS");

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
    expect(
      runBashScript(script, {
        ...validBase,
        DEPLOY_WORKER: "false",
        PINNED_VERSION_ID: "11111111-1111-4111-8111-111111111111",
      }).exitCode,
    ).not.toBe(0);
  });

  test("run-pulumi sets fallback secrets manager, normalizes R2 URL, caps 100114 retries at 3, rejects non-100114 retries, and enforces D1 outputs", () => {
    const { parsed } = loadCompositeAction("run-pulumi");
    const step = parsed.runs?.steps?.[0];
    expect(step?.env?.PULUMI_FALLBACK_TO_STATE_SECRETS_MANAGER).toBe("true");
    expect(step?.env?.PULUMI_SKIP_UPDATE_CHECK).toBe("true");
    const script = step?.run ?? "";
    expect(script.length).toBeGreaterThan(0);

    const tmp = mkdtempSync(resolve(tmpdir(), "paper-sumo-run-pulumi-"));
    try {
      const binDir = resolve(tmp, "bin");
      mkdirSync(binDir, { recursive: true });
      const stateCounter = resolve(tmp, "attempts.txt");
      const outputFile = resolve(tmp, "github_output.txt");
      const capturedBackend = resolve(tmp, "backend.txt");
      const mockPulumi = resolve(binDir, "pulumi");

      const writeMockPulumi = (body: string) => {
        writeFileSync(mockPulumi, `#!/usr/bin/env bash\nset -euo pipefail\n${body}\n`, "utf8");
        chmodSync(mockPulumi, 0o755);
      };

      // 1. Retries GET /workers/domains/* 404 + code 100114 and succeeds on attempt 2, exporting D1 outputs
      writeMockPulumi(`
echo "$PULUMI_BACKEND_URL" > ${JSON.stringify(capturedBackend)}
if [ "$1" = "stack" ] && [ "$2" = "select" ]; then exit 0; fi
if [ "$1" = "stack" ] && [ "$2" = "output" ]; then
  if [ "$3" = "d1DatabaseId" ]; then echo "11111111-2222-4333-8444-555555555555"; exit 0; fi
  if [ "$3" = "d1DatabaseName" ]; then echo "paper-sumo-dev-db"; exit 0; fi
fi
if [ "$1" = "up" ]; then
  count=0
  [ -f ${JSON.stringify(stateCounter)} ] && count="$(cat ${JSON.stringify(stateCounter)})"
  count=$((count + 1))
  echo "$count" > ${JSON.stringify(stateCounter)}
  if [ "$count" -eq 1 ]; then
    echo 'GET "https://api.cloudflare.com/client/v4/accounts/abc/workers/domains/def": 404 Not Found {"code": 100114}' >&2
    exit 1
  fi
  exit 0
fi
exit 0
`);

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

      // 2. Persistent 100114 caps cleanly at 3 attempts
      const capCounter = resolve(tmp, "cap-attempts.txt");
      writeMockPulumi(`
if [ "$1" = "stack" ] && [ "$2" = "select" ]; then exit 0; fi
if [ "$1" = "up" ]; then
  count=0
  [ -f ${JSON.stringify(capCounter)} ] && count="$(cat ${JSON.stringify(capCounter)})"
  echo $((count + 1)) > ${JSON.stringify(capCounter)}
  echo 'GET "https://api.cloudflare.com/client/v4/accounts/abc/workers/domains/def": 404 Not Found {"code": 100114}' >&2
  exit 1
fi
exit 0
`);
      const capRes = runBashScript(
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
      expect(capRes.exitCode).not.toBe(0);
      expect(readFileSync(capCounter, "utf8").trim()).toBe("3");

      // 3. Non-matching errors (DELETE 404, code 1001140, HTTP 403, preview) must NEVER retry
      for (const [label, action, errLine] of [
        [
          "delete404",
          "up",
          'DELETE "https://api.cloudflare.com/client/v4/accounts/abc/workers/domains/def": 404 Not Found {"code": 100114}',
        ],
        [
          "code1001140",
          "up",
          'GET "https://api.cloudflare.com/client/v4/accounts/abc/workers/domains/def": 404 Not Found {"code": 1001140}',
        ],
        ["http403", "up", 'HTTP 403 Forbidden {"code": 10000}'],
        [
          "preview100114",
          "preview",
          'GET "https://api.cloudflare.com/client/v4/accounts/abc/workers/domains/def": 404 Not Found {"code": 100114}',
        ],
      ] as const) {
        const counterFile = resolve(tmp, `nonretry-${label}.txt`);
        writeMockPulumi(`
if [ "$1" = "stack" ] && [ "$2" = "select" ]; then exit 0; fi
count=0
[ -f ${JSON.stringify(counterFile)} ] && count="$(cat ${JSON.stringify(counterFile)})"
echo $((count + 1)) > ${JSON.stringify(counterFile)}
echo ${JSON.stringify(errLine)} >&2
exit 1
`);
        const nr = runBashScript(
          script,
          {
            PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
            TARGET_ENV: "dev",
            TARGET_ACTION: action,
            CREATE_STACK_IF_MISSING: "true",
            PULUMI_RETRY_DELAY_SECONDS: "0",
            PULUMI_BACKEND_URL: "s3://paper-sumo-state-dev",
          },
          resolve(repoRoot, "infra"),
        );
        expect(nr.exitCode).not.toBe(0);
        expect(readFileSync(counterFile, "utf8").trim()).toBe("1");
      }

      // 4. Empty d1DatabaseId output fails closed when GITHUB_OUTPUT is set
      writeMockPulumi(`
if [ "$1" = "stack" ] && [ "$2" = "select" ]; then exit 0; fi
if [ "$1" = "up" ]; then exit 0; fi
if [ "$1" = "stack" ] && [ "$2" = "output" ]; then echo ""; exit 0; fi
exit 0
`);
      const emptyD1Out = runBashScript(
        script,
        {
          PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
          TARGET_ENV: "dev",
          TARGET_ACTION: "up",
          CREATE_STACK_IF_MISSING: "true",
          PULUMI_RETRY_DELAY_SECONDS: "0",
          GITHUB_OUTPUT: resolve(tmp, "empty_out.txt"),
          PULUMI_BACKEND_URL: "s3://paper-sumo-state-dev",
        },
        resolve(repoRoot, "infra"),
      );
      expect(emptyD1Out.exitCode).not.toBe(0);

      // 5. Invalid PULUMI_RETRY_DELAY_SECONDS, non-R2 HTTPS, and .. path traversal rejected fail-closed
      const failClosedEnvCases: readonly Record<string, string>[] = [
        { TARGET_ACTION: "up", PULUMI_RETRY_DELAY_SECONDS: "61", PULUMI_BACKEND_URL: "s3://b" },
        { TARGET_ACTION: "up", PULUMI_RETRY_DELAY_SECONDS: "-1", PULUMI_BACKEND_URL: "s3://b" },
        {
          TARGET_ACTION: "preview",
          PULUMI_BACKEND_URL: "https://evil.example.com/bucket",
        },
        {
          TARGET_ACTION: "preview",
          PULUMI_BACKEND_URL:
            "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/paper-sumo-state-dev/../escape",
        },
      ];
      for (const extraEnv of failClosedEnvCases) {
        const failRes = runBashScript(
          script,
          {
            PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
            TARGET_ENV: "dev",
            CREATE_STACK_IF_MISSING: "false",
            ...extraEnv,
          },
          resolve(repoRoot, "infra"),
        );
        expect(failRes.exitCode).not.toBe(0);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("workflow Bun, Pulumi versions, and infra/Pulumi.yaml packagemanager strictly match package.json", () => {
    const appPkg = JSON.parse(readFileSync(resolve(repoRoot, "app/package.json"), "utf8")) as {
      packageManager?: string;
    };
    const infraPkg = JSON.parse(readFileSync(resolve(repoRoot, "infra/package.json"), "utf8")) as {
      packageManager?: string;
      dependencies?: Record<string, string>;
    };
    const pulumiYaml = parseYaml(readFileSync(resolve(repoRoot, "infra/Pulumi.yaml"), "utf8")) as {
      runtime?: { options?: { packagemanager?: string; typescript?: boolean } };
      main?: string;
    };
    expect(pulumiYaml.runtime?.options?.packagemanager).toBe("bun");
    expect(pulumiYaml.runtime?.options?.typescript).toBe(false);
    expect(pulumiYaml.main).toBe("dist/index.js");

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

  test("apply-d1-migrations never runs bun install, validates UUID/name/binding, and cleans up wrangler.jsonc on exit", () => {
    const { raw, parsed } = loadCompositeAction("apply-d1-migrations");
    expect(raw).not.toContain("bun install");
    const script = parsed.runs?.steps?.[0]?.run ?? "";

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

    const tmp = mkdtempSync(resolve(tmpdir(), "paper-sumo-d1-mig-"));
    try {
      const fakeAppDir = resolve(tmp, "app");
      mkdirSync(resolve(fakeAppDir, "node_modules/.bin"), { recursive: true });
      const binDir = resolve(tmp, "bin");
      mkdirSync(binDir, { recursive: true });
      const wranglerArgsFile = resolve(tmp, "wrangler-args.txt");

      writeFileSync(
        resolve(binDir, "bun"),
        "#!/usr/bin/env bash\ntouch ./wrangler.jsonc\n",
        "utf8",
      );
      chmodSync(resolve(binDir, "bun"), 0o755);

      writeFileSync(
        resolve(fakeAppDir, "node_modules/.bin/wrangler"),
        `#!/usr/bin/env bash\necho "$@" > ${JSON.stringify(wranglerArgsFile)}\ntest -f ./wrangler.jsonc\n`,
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
