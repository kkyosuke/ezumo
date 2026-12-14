import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import * as cloudflare from "@pulumi/cloudflare";
import * as pulumi from "@pulumi/pulumi";
import * as random from "@pulumi/random";
import {
  buildEdgeCacheRules,
  buildFreePlanRateLimitRule,
  type DeploymentEnvironment,
  parseBundleManifest,
  parseSharedRuntimeContract,
  resolveRepoAppDir,
  resolveSafeRelativePath,
  resolveStackDeploymentInputs,
} from "./src/runtime-contract";

const config = new pulumi.Config();
// Pulumi CLI executes the Node.js runtime with `infra/` (the Pulumi.yaml directory) as cwd.
// Use process.cwd() rather than __dirname so `bun build --format cjs` does not bake a build-machine path into dist/index.js.
const appDir = resolveRepoAppDir(process.cwd());
const wranglerYamlPath = resolve(appDir, "wrangler.yaml");
const bundleManifestPath = resolve(appDir, ".open-next/bundle-manifest.json");

const runtimeContract = parseSharedRuntimeContract(readFileSync(wranglerYamlPath, "utf8"));

const stackConfig = resolveStackDeploymentInputs({
  stackName: pulumi.getStack(),
  defaultWorkerName: runtimeContract.defaultWorkerName,
  config: {
    environment: config.get("environment"),
    accountId: config.get("cloudflareAccountId") ?? config.get("accountId"),
    workerName: config.get("workerName"),
    d1DatabaseName: config.get("d1DatabaseName"),
    d1PrimaryLocationHint: config.get("d1PrimaryLocationHint"),
    deployWorker: config.getBoolean("deployWorker"),
    enableWorkersDevSubdomain: config.getBoolean("enableWorkersDevSubdomain"),
    pinnedVersionId: config.get("pinnedVersionId"),
    customDomain: config.get("customDomain"),
    zoneId: config.get("zoneId"),
    zoneName: config.get("zoneName"),
    siteUrl: config.get("siteUrl"),
    observabilityHeadSamplingRate: config.getNumber("observabilityHeadSamplingRate"),
    workerCpuLimitMs: config.getNumber("workerCpuLimitMs"),
    workerSubrequestsLimit: config.getNumber("workerSubrequestsLimit"),
    manageZoneSecurity: config.getBoolean("manageZoneSecurity"),
    rateLimitRequestsPer10s: config.getNumber("rateLimitRequestsPer10s"),
    enableEdgeCache: config.getBoolean("enableEdgeCache"),
    enableWebAnalytics: config.getBoolean("enableWebAnalytics"),
    billingBudgetAlertUsd: config.getNumber("billingBudgetAlertUsd"),
    enableAccessProtection: config.getBoolean("enableAccessProtection"),
    accessSessionDuration: config.get("accessSessionDuration"),
    accessAuthDomain: config.get("accessAuthDomain"),
    enableAccessOtpIdp: config.getBoolean("enableAccessOtpIdp"),
  },
  env: {
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_D1_DATABASE_NAME: process.env.CLOUDFLARE_D1_DATABASE_NAME,
    CLOUDFLARE_D1_LOCATION_HINT: process.env.CLOUDFLARE_D1_LOCATION_HINT,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    CLOUDFLARE_CUSTOM_DOMAIN: process.env.CLOUDFLARE_CUSTOM_DOMAIN,
    CLOUDFLARE_ZONE_ID: process.env.CLOUDFLARE_ZONE_ID,
    CLOUDFLARE_ZONE_NAME: process.env.CLOUDFLARE_ZONE_NAME,
    PULUMI_DEPLOY_WORKER: process.env.PULUMI_DEPLOY_WORKER,
    PULUMI_ENABLE_WORKERS_DEV_SUBDOMAIN: process.env.PULUMI_ENABLE_WORKERS_DEV_SUBDOMAIN,
    PULUMI_PINNED_VERSION_ID: process.env.PULUMI_PINNED_VERSION_ID,
    CLOUDFLARE_OBSERVABILITY_SAMPLE_RATE: process.env.CLOUDFLARE_OBSERVABILITY_SAMPLE_RATE,
    CLOUDFLARE_WORKER_CPU_LIMIT_MS: process.env.CLOUDFLARE_WORKER_CPU_LIMIT_MS,
    CLOUDFLARE_WORKER_SUBREQUESTS_LIMIT: process.env.CLOUDFLARE_WORKER_SUBREQUESTS_LIMIT,
    PULUMI_MANAGE_ZONE_SECURITY: process.env.PULUMI_MANAGE_ZONE_SECURITY,
    CLOUDFLARE_RATE_LIMIT_REQUESTS_PER_10S: process.env.CLOUDFLARE_RATE_LIMIT_REQUESTS_PER_10S,
    PULUMI_ENABLE_EDGE_CACHE: process.env.PULUMI_ENABLE_EDGE_CACHE,
    PULUMI_ENABLE_WEB_ANALYTICS: process.env.PULUMI_ENABLE_WEB_ANALYTICS,
    CLOUDFLARE_BILLING_BUDGET_USD: process.env.CLOUDFLARE_BILLING_BUDGET_USD,
    CLOUDFLARE_BILLING_ALERT_EMAILS: process.env.CLOUDFLARE_BILLING_ALERT_EMAILS,
    GAME_ACTION_SECRET: process.env.GAME_ACTION_SECRET,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    PULUMI_ENABLE_ACCESS_PROTECTION: process.env.PULUMI_ENABLE_ACCESS_PROTECTION,
    CLOUDFLARE_ACCESS_ALLOWED_EMAILS: process.env.CLOUDFLARE_ACCESS_ALLOWED_EMAILS,
    CLOUDFLARE_ACCESS_SESSION_DURATION: process.env.CLOUDFLARE_ACCESS_SESSION_DURATION,
    CLOUDFLARE_ACCESS_AUTH_DOMAIN: process.env.CLOUDFLARE_ACCESS_AUTH_DOMAIN,
    PULUMI_ENABLE_ACCESS_OTP_IDP: process.env.PULUMI_ENABLE_ACCESS_OTP_IDP,
  },
});

/**
 * Resolves a runtime Worker secret:
 * - prd: explicit secret is strictly required by `validateStackDeploymentConfig` (fail-closed).
 * - dev: prefers explicit value when provided; otherwise provisions a persistent 256-bit
 *   `random.RandomBytes` encrypted in Pulumi state (which natively enforces `additionalSecretOutputs`).
 * Kept outside `deployWorker` / `pinnedVersionId` branches so rollbacks never delete or rotate secrets.
 */
function resolveOrProvisionDevSecret(
  resourceName: string,
  explicitValue: string | undefined,
  environment: DeploymentEnvironment,
): pulumi.Input<string> | undefined {
  if (explicitValue) {
    return pulumi.secret(explicitValue);
  }
  if (environment === "dev") {
    const generated = new random.RandomBytes(resourceName, { length: 32 });
    return pulumi.secret(generated.hex);
  }
  return undefined;
}

const resolvedGameActionSecret = resolveOrProvisionDevSecret(
  "paper-sumo-action-secret",
  stackConfig.gameActionSecret,
  stackConfig.environment,
);

const resolvedBetterAuthSecret = resolveOrProvisionDevSecret(
  "paper-sumo-better-auth-secret",
  stackConfig.betterAuthSecret,
  stackConfig.environment,
);

// Resolve Cloudflare Zone ID once when Zone-scoped resources (Rate Limit / Edge Cache / Web Analytics) are enabled.
const resolvedZoneId: pulumi.Input<string> | undefined = stackConfig.zoneId
  ? stackConfig.zoneId
  : stackConfig.zoneName &&
      (stackConfig.manageZoneSecurity ||
        stackConfig.enableEdgeCache ||
        stackConfig.enableWebAnalytics)
    ? cloudflare
        .getZoneOutput({
          filter: {
            name: stackConfig.zoneName,
            account: { id: stackConfig.accountId },
          },
        })
        .apply((zone) => {
          const id = zone.id?.trim() || zone.zoneId?.trim();
          if (!id) {
            throw new Error(
              `Failed to resolve Cloudflare zone ID for zoneName "${stackConfig.zoneName}". Set CLOUDFLARE_ZONE_ID or grant Zone:Read permission to CLOUDFLARE_API_TOKEN.`,
            );
          }
          return id;
        })
    : undefined;

const effectiveObservabilityEnabled =
  runtimeContract.observabilityEnabled && stackConfig.observabilityHeadSamplingRate > 0;

// 1. Worker container resource (always managed by Pulumi, single source of truth)
// Protect the prd Worker container against accidental deletion/replacement.
const worker = new cloudflare.Worker(
  "paper-sumo-worker",
  {
    accountId: stackConfig.accountId,
    name: stackConfig.workerName,
    observability: {
      enabled: effectiveObservabilityEnabled,
      ...(effectiveObservabilityEnabled
        ? { headSamplingRate: stackConfig.observabilityHeadSamplingRate }
        : {}),
    },
    subdomain: {
      enabled: stackConfig.enableWorkersDevSubdomain,
    },
    tags: [`env:${stackConfig.environment}`, "managed-by:pulumi"],
  },
  {
    protect: stackConfig.environment === "prd",
  },
);

export const workerName = worker.name;
export const workerId = worker.id;
export const managedEnvironment = stackConfig.environment;
export const sharedCompatibilityDate = runtimeContract.compatibilityDate;

// 1b. Cloudflare D1 database (managed by Pulumi; migrations are applied via Wrangler in app/)
// Protect the prd D1 database against accidental deletion/replacement.
let d1Database: cloudflare.D1Database | undefined;
if (runtimeContract.d1BindingName) {
  d1Database = new cloudflare.D1Database(
    "paper-sumo-d1-db",
    {
      accountId: stackConfig.accountId,
      name: stackConfig.d1DatabaseName,
      primaryLocationHint: stackConfig.d1PrimaryLocationHint,
    },
    {
      protect: stackConfig.environment === "prd",
    },
  );
}

export const d1DatabaseId = d1Database?.id;
export const d1DatabaseName = d1Database?.name;

// 2. Cloudflare Access (Zero Trust) — dev stack private allowlist protection
// Created before WorkersCustomDomain so the custom hostname is never exposed publicly without Access.
let accessOrganization: cloudflare.ZeroTrustOrganization | undefined;
let accessOtpIdp: cloudflare.ZeroTrustAccessIdentityProvider | undefined;
let accessApplication: cloudflare.ZeroTrustAccessApplication | undefined;
let accessPolicyIdOutput: pulumi.Output<string> | undefined;
let accessApplicationIdOutput: pulumi.Output<string> | undefined;
let accessApplicationAudOutput: pulumi.Output<string> | undefined;
let accessAuthDomainOutput: pulumi.Output<string | undefined> | undefined;
let accessOtpIdpIdOutput: pulumi.Output<string> | undefined;

if (stackConfig.enableAccessProtection && stackConfig.customDomain) {
  if (stackConfig.accessAuthDomain) {
    accessOrganization = new cloudflare.ZeroTrustOrganization("paper-sumo-access-organization", {
      accountId: stackConfig.accountId,
      name: stackConfig.workerName,
      authDomain: stackConfig.accessAuthDomain,
    });
    accessAuthDomainOutput = accessOrganization.authDomain;
  }

  if (stackConfig.enableAccessOtpIdp) {
    accessOtpIdp = new cloudflare.ZeroTrustAccessIdentityProvider(
      "paper-sumo-access-otp-idp",
      {
        accountId: stackConfig.accountId,
        name: "One-time PIN",
        type: "onetimepin",
        config: {},
      },
      accessOrganization ? { dependsOn: [accessOrganization] } : undefined,
    );
    accessOtpIdpIdOutput = accessOtpIdp.id;
  }

  const accessPolicy = new cloudflare.ZeroTrustAccessPolicy(
    "paper-sumo-access-policy",
    {
      accountId: stackConfig.accountId,
      name: `${stackConfig.workerName} allowed emails`,
      decision: "allow",
      sessionDuration: stackConfig.accessSessionDuration,
      // Wrap allowed emails as Pulumi secrets and mark `includes` as a secret output so PII stays
      // encrypted in DIY state and masked in CI diffs across apply, refresh, and import.
      includes: stackConfig.accessAllowedEmails.map((email) => ({
        email: { email: pulumi.secret(email) },
      })),
    },
    {
      additionalSecretOutputs: ["includes"],
      ...(accessOrganization ? { dependsOn: [accessOrganization] } : {}),
    },
  );
  accessPolicyIdOutput = accessPolicy.id;

  accessApplication = new cloudflare.ZeroTrustAccessApplication(
    "paper-sumo-access-application",
    {
      accountId: stackConfig.accountId,
      name: stackConfig.workerName,
      type: "self_hosted",
      domain: stackConfig.customDomain,
      sessionDuration: stackConfig.accessSessionDuration,
      appLauncherVisible: false,
      httpOnlyCookieAttribute: true,
      sameSiteCookieAttribute: "lax",
      policies: [
        {
          id: accessPolicy.id,
          precedence: 1,
        },
      ],
    },
    {
      // Create the replacement Access app for the new domain BEFORE WorkersCustomDomain switches
      // and delete the old Access app only AFTER the old custom domain is removed, so neither
      // hostname is ever exposed without Access (even on mid-deploy failures).
      replaceOnChanges: ["domain"],
      deleteBeforeReplace: false,
      dependsOn: [
        accessPolicy,
        ...(accessOrganization ? [accessOrganization] : []),
        ...(accessOtpIdp ? [accessOtpIdp] : []),
      ],
    },
  );
  accessApplicationIdOutput = accessApplication.id;
  accessApplicationAudOutput = accessApplication.aud;
}

// 3. WorkerVersion + WorkersDeployment + optional WorkersCustomDomain
// - `deployWorker: false`: initial bootstrap (Worker container only, no app build required)
// - `deployWorker: true` + `pinnedVersionId`: fast rollback without rebuilding app/
// - `deployWorker: true` (normal): uploads bundled WorkerVersion and routes 100% traffic
let deployedVersionId: pulumi.Output<string> | undefined;
let deploymentId: pulumi.Output<string> | undefined;
let customDomainHostname: pulumi.Output<string> | undefined;

if (stackConfig.deployWorker) {
  let activeVersionId: pulumi.Input<string>;

  if (stackConfig.pinnedVersionId) {
    activeVersionId = stackConfig.pinnedVersionId;
  } else {
    if (!existsSync(bundleManifestPath)) {
      throw new Error(
        `Missing ${bundleManifestPath}. Run \`bun run build:worker\` in app/ before deploying with deployWorker=true.`,
      );
    }

    const bundle = parseBundleManifest(readFileSync(bundleManifestPath, "utf8"), appDir);
    const expectedAssetsDirectory = resolveSafeRelativePath(
      appDir,
      runtimeContract.assetsDirectoryRelative,
      "app/wrangler.yaml assets.directory",
    );
    if (bundle.assetsDirectory !== expectedAssetsDirectory) {
      throw new Error(
        `Bundle manifest assetsDirectory (${bundle.assetsDirectory}) does not match app/wrangler.yaml (${expectedAssetsDirectory}). Re-run \`bun run build:worker\` in app/.`,
      );
    }
    if (!existsSync(bundle.assetsDirectory) || !statSync(bundle.assetsDirectory).isDirectory()) {
      throw new Error(
        `Missing static assets directory ${bundle.assetsDirectory}. Run \`bun run build:worker\` in app/.`,
      );
    }

    const assetsUploadDirectory = bundle.uploadAssetsDirectory ?? bundle.assetsDirectory;
    if (!existsSync(assetsUploadDirectory) || !statSync(assetsUploadDirectory).isDirectory()) {
      throw new Error(
        `Missing staged upload assets directory ${assetsUploadDirectory}. Run \`bun run build:worker\` in app/.`,
      );
    }
    for (const controlFile of ["_headers", "_redirects"] as const) {
      if (
        bundle.modules.some((mod) => mod.name === controlFile) &&
        existsSync(resolve(assetsUploadDirectory, controlFile))
      ) {
        throw new Error(
          `Staged upload assets directory ${assetsUploadDirectory} must not contain ${controlFile} when ${controlFile} is uploaded as a Worker module. Re-run \`bun run build:worker\` in app/.`,
        );
      }
    }

    for (const mod of bundle.modules) {
      if (!existsSync(mod.contentFile) || !statSync(mod.contentFile).isFile()) {
        throw new Error(
          `Missing Worker module file ${mod.contentFile} referenced by bundle-manifest.json. Run \`bun run build:worker\` in app/.`,
        );
      }
    }

    const bindings: cloudflare.types.input.WorkerVersionBinding[] = [
      {
        name: runtimeContract.assetsBinding,
        type: "assets",
      },
    ];

    if (runtimeContract.d1BindingName && d1Database) {
      bindings.push({
        name: runtimeContract.d1BindingName,
        type: "d1",
        id: d1Database.id,
      });
    }

    if (runtimeContract.hasSelfReferenceService) {
      bindings.push({
        name: "WORKER_SELF_REFERENCE",
        type: "service",
        service: worker.name,
      });
    }

    if (stackConfig.siteUrl) {
      bindings.push({
        name: "NEXT_PUBLIC_SITE_URL",
        type: "plain_text",
        text: stackConfig.siteUrl,
      });
      bindings.push({
        name: "BETTER_AUTH_URL",
        type: "plain_text",
        text: stackConfig.siteUrl,
      });
    }

    if (resolvedGameActionSecret) {
      bindings.push({
        name: "GAME_ACTION_SECRET",
        type: "secret_text",
        text: resolvedGameActionSecret,
      });
    }

    if (resolvedBetterAuthSecret) {
      bindings.push({
        name: "BETTER_AUTH_SECRET",
        type: "secret_text",
        text: resolvedBetterAuthSecret,
      });
    }

    if (stackConfig.googleClientId && stackConfig.googleClientSecret) {
      bindings.push({
        name: "GOOGLE_CLIENT_ID",
        type: "secret_text",
        text: pulumi.secret(stackConfig.googleClientId),
      });
      bindings.push({
        name: "GOOGLE_CLIENT_SECRET",
        type: "secret_text",
        text: pulumi.secret(stackConfig.googleClientSecret),
      });
    }

    const assetsConfig: cloudflare.types.input.WorkerVersionAssetsConfig | undefined =
      runtimeContract.assetsHtmlHandling ||
      runtimeContract.assetsNotFoundHandling ||
      runtimeContract.assetsRunWorkerFirst !== undefined
        ? {
            ...(runtimeContract.assetsHtmlHandling
              ? { htmlHandling: runtimeContract.assetsHtmlHandling }
              : {}),
            ...(runtimeContract.assetsNotFoundHandling
              ? { notFoundHandling: runtimeContract.assetsNotFoundHandling }
              : {}),
            ...(runtimeContract.assetsRunWorkerFirst !== undefined
              ? { runWorkerFirst: runtimeContract.assetsRunWorkerFirst }
              : {}),
          }
        : undefined;

    const workerLimits: cloudflare.types.input.WorkerVersionLimits | undefined =
      stackConfig.workerCpuLimitMs !== undefined || stackConfig.workerSubrequestsLimit !== undefined
        ? {
            ...(stackConfig.workerCpuLimitMs !== undefined
              ? { cpuMs: stackConfig.workerCpuLimitMs }
              : {}),
            ...(stackConfig.workerSubrequestsLimit !== undefined
              ? { subrequests: stackConfig.workerSubrequestsLimit }
              : {}),
          }
        : undefined;

    const workerVersion = new cloudflare.WorkerVersion(
      "paper-sumo-worker-version",
      {
        accountId: stackConfig.accountId,
        workerId: worker.id,
        mainModule: bundle.mainModule,
        compatibilityDate: runtimeContract.compatibilityDate,
        compatibilityFlags: [...runtimeContract.compatibilityFlags],
        bindings,
        ...(workerLimits ? { limits: workerLimits } : {}),
        assets: {
          directory: assetsUploadDirectory,
          ...(assetsConfig ? { config: assetsConfig } : {}),
        },
        modules: bundle.modules.map((mod) => ({
          name: mod.name,
          contentFile: mod.contentFile,
          contentType: mod.contentType,
        })),
        annotations: {
          workersMessage: `Pulumi deployment (${stackConfig.environment})`,
        },
      },
      {
        // Create replacement version before switching deployment and retain previous versions in Cloudflare for rollback.
        deleteBeforeReplace: false,
        retainOnDelete: true,
        additionalSecretOutputs: ["bindings"],
      },
    );

    activeVersionId = workerVersion.id;
  }

  const deployment = new cloudflare.WorkersDeployment("paper-sumo-worker-deployment", {
    accountId: stackConfig.accountId,
    scriptName: worker.name,
    strategy: "percentage",
    versions: [
      {
        percentage: 100,
        versionId: activeVersionId,
      },
    ],
    annotations: {
      workersMessage: stackConfig.pinnedVersionId
        ? `Rollback to pinned version ${stackConfig.pinnedVersionId}`
        : `Deploy latest WorkerVersion (${stackConfig.environment})`,
    },
  });

  deployedVersionId = pulumi.output(activeVersionId);
  deploymentId = deployment.id;

  if (stackConfig.customDomain) {
    const customDomain = new cloudflare.WorkersCustomDomain(
      "paper-sumo-worker-custom-domain",
      {
        accountId: stackConfig.accountId,
        hostname: stackConfig.customDomain,
        service: worker.name,
        enabled: true,
        ...(resolvedZoneId ? { zoneId: resolvedZoneId } : {}),
        ...(stackConfig.zoneName ? { zoneName: stackConfig.zoneName } : {}),
      },
      {
        dependsOn: [deployment, ...(accessApplication ? [accessApplication] : [])],
        // Remove the previous custom domain before attaching a replacement hostname so a
        // mid-replace failure cannot leave the old hostname exposed without Cloudflare Access
        // or mismatched with NEXT_PUBLIC_SITE_URL.
        deleteBeforeReplace: true,
      },
    );
    customDomainHostname = customDomain.hostname;
  }
}

// 4. Optional Zone Rate Limiting — opt-in on prd stack (disabled by default on shared kyosuke.dev zone)
// Free-plan compatible Rate Limiting (`http_ratelimit`).
let rateLimitRulesetIdOutput: pulumi.Output<string> | undefined;

if (stackConfig.manageZoneSecurity && resolvedZoneId) {
  const rateLimitRule = buildFreePlanRateLimitRule(stackConfig.rateLimitRequestsPer10s);
  const rateLimitRuleset = new cloudflare.Ruleset("paper-sumo-zone-rate-limit", {
    zoneId: resolvedZoneId,
    name: "paper-sumo zone rate limiting",
    description: "Free-plan compatible edge rate limiting managed by Pulumi (prd stack)",
    kind: "zone",
    phase: "http_ratelimit",
    rules: [
      {
        ref: rateLimitRule.ref,
        description: rateLimitRule.description,
        expression: rateLimitRule.expression,
        action: rateLimitRule.action,
        enabled: rateLimitRule.enabled,
        ratelimit: {
          characteristics: [...rateLimitRule.ratelimit.characteristics],
          period: rateLimitRule.ratelimit.period,
          requestsPerPeriod: rateLimitRule.ratelimit.requestsPerPeriod,
          mitigationTimeout: rateLimitRule.ratelimit.mitigationTimeout,
        },
      },
    ],
  });
  rateLimitRulesetIdOutput = rateLimitRuleset.id;
}

// 5. Optional Edge Caching (Smart Tiered Cache + Zone Cache Rules) — opt-in on prd stack
// Disabled by default on shared kyosuke.dev zone to avoid colliding with existing zone rulesets.
let tieredCacheIdOutput: pulumi.Output<string> | undefined;
let edgeCacheRulesetIdOutput: pulumi.Output<string> | undefined;

if (stackConfig.enableEdgeCache && resolvedZoneId && stackConfig.customDomain) {
  const tieredCache = new cloudflare.TieredCache("paper-sumo-zone-tiered-cache", {
    zoneId: resolvedZoneId,
    value: "on",
  });
  tieredCacheIdOutput = tieredCache.id;

  const edgeCacheRules = buildEdgeCacheRules(stackConfig.customDomain);
  const edgeCacheRuleset = new cloudflare.Ruleset("paper-sumo-zone-cache-rules", {
    zoneId: resolvedZoneId,
    name: "paper-sumo zone edge cache rules",
    description:
      "Static asset edge caching and dynamic SSR sumo route bypass managed by Pulumi (prd stack)",
    kind: "zone",
    phase: "http_request_cache_settings",
    rules: edgeCacheRules.map((rule) => ({
      ref: rule.ref,
      description: rule.description,
      expression: rule.expression,
      action: rule.action,
      enabled: rule.enabled,
      actionParameters: rule.actionParameters,
    })),
  });
  edgeCacheRulesetIdOutput = edgeCacheRuleset.id;
}

// 6. Optional Cloudflare Web Analytics (cookieless RUM, auto-injected at edge on orange-clouded zone)
// Disabled by default on shared kyosuke.dev zone to avoid duplicate zone RUM sites.
let webAnalyticsSiteIdOutput: pulumi.Output<string> | undefined;

if (stackConfig.enableWebAnalytics && resolvedZoneId) {
  const webAnalyticsSite = new cloudflare.WebAnalyticsSite("paper-sumo-web-analytics", {
    accountId: stackConfig.accountId,
    zoneTag: resolvedZoneId,
    autoInstall: true,
  });
  webAnalyticsSiteIdOutput = webAnalyticsSite.id;
}

// 7. Optional Account Billing Budget Alert (Pay-as-you-go accounts) — opt-in on prd stack
// Opt-in via CLOUDFLARE_BILLING_BUDGET_USD + secret CLOUDFLARE_BILLING_ALERT_EMAILS.
let billingBudgetAlertPolicyIdOutput: pulumi.Output<string> | undefined;

if (stackConfig.billingBudgetAlertUsd !== undefined && stackConfig.billingAlertEmails.length > 0) {
  const billingBudgetAlert = new cloudflare.NotificationPolicy(
    "paper-sumo-billing-budget-alert",
    {
      accountId: stackConfig.accountId,
      name: `${stackConfig.workerName} monthly billing budget alert ($${stackConfig.billingBudgetAlertUsd} USD)`,
      description: "Account-wide monthly usage-based spend alert managed by Pulumi (prd stack)",
      alertType: "billing_budget_alert",
      enabled: true,
      filters: {
        totalSpendDollars: [String(stackConfig.billingBudgetAlertUsd)],
      },
      mechanisms: {
        emails: stackConfig.billingAlertEmails.map((email) => ({
          id: pulumi.secret(email),
        })),
      },
    },
    {
      additionalSecretOutputs: ["mechanisms"],
    },
  );
  billingBudgetAlertPolicyIdOutput = billingBudgetAlert.id;
}

export const activeWorkerVersionId = deployedVersionId;
export const workerDeploymentId = deploymentId;
export const customDomain = customDomainHostname;
export const accessPolicyId = accessPolicyIdOutput;
export const accessApplicationId = accessApplicationIdOutput;
export const accessApplicationAud = accessApplicationAudOutput;
export const accessAuthDomain = accessAuthDomainOutput;
export const accessOtpIdpId = accessOtpIdpIdOutput;
export const rateLimitRulesetId = rateLimitRulesetIdOutput;
export const tieredCacheId = tieredCacheIdOutput;
export const edgeCacheRulesetId = edgeCacheRulesetIdOutput;
export const webAnalyticsSiteId = webAnalyticsSiteIdOutput;
export const billingBudgetAlertPolicyId = billingBudgetAlertPolicyIdOutput;
