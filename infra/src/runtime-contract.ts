import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { parse as parseYaml } from "yaml";

type SharedHtmlHandling =
  "auto-trailing-slash" | "force-trailing-slash" | "drop-trailing-slash" | "none";

type SharedNotFoundHandling = "none" | "404-page";

type SharedD1LocationHint = "wnam" | "enam" | "weur" | "eeur" | "apac" | "oc";

interface SharedRuntimeContract {
  readonly defaultWorkerName: string;
  readonly compatibilityDate: string;
  readonly compatibilityFlags: readonly string[];
  readonly assetsBinding: string;
  readonly assetsDirectoryRelative: string;
  readonly assetsHtmlHandling?: SharedHtmlHandling;
  readonly assetsNotFoundHandling?: SharedNotFoundHandling;
  readonly assetsRunWorkerFirst?: boolean | readonly string[];
  readonly d1BindingName?: string;
  readonly d1MigrationsDir?: string;
  readonly hasSelfReferenceService: boolean;
  readonly observabilityEnabled: boolean;
}

interface BundleModuleSpec {
  readonly name: string;
  readonly contentFile: string;
  readonly contentType: string;
}

interface ResolvedBundleArtifact {
  readonly mainModule: string;
  readonly assetsDirectory: string;
  readonly uploadAssetsDirectory?: string;
  readonly modules: readonly BundleModuleSpec[];
}

export type DeploymentEnvironment = "dev" | "prd";

export const DEFAULT_RATE_LIMIT_REQUESTS_PER_10S = 80;
const MIN_RATE_LIMIT_REQUESTS_PER_10S = 10;
const MAX_RATE_LIMIT_REQUESTS_PER_10S = 10000;
const DEFAULT_OBSERVABILITY_SAMPLE_RATE = 1;
const MIN_WORKER_CPU_LIMIT_MS = 10;
const MAX_WORKER_CPU_LIMIT_MS = 30000;
const MIN_WORKER_SUBREQUESTS_LIMIT = 1;
const MAX_WORKER_SUBREQUESTS_LIMIT = 10000;
const MIN_BILLING_BUDGET_ALERT_USD = 1;
const MAX_BILLING_BUDGET_ALERT_USD = 100000;
const MIN_RUNTIME_SECRET_LENGTH = 32;
export const DEFAULT_ACCESS_SESSION_DURATION = "24h";
const MIN_ACCESS_SESSION_MINUTES = 1;
const MAX_ACCESS_SESSION_MINUTES = 720 * 60;
const DEFAULT_D1_PRIMARY_LOCATION_HINT: SharedD1LocationHint = "apac";

interface StackDeploymentConfig {
  readonly environment: DeploymentEnvironment;
  readonly accountId: string;
  readonly workerName: string;
  readonly d1DatabaseName: string;
  readonly d1PrimaryLocationHint: SharedD1LocationHint;
  readonly deployWorker: boolean;
  readonly enableWorkersDevSubdomain: boolean;
  readonly pinnedVersionId?: string;
  readonly customDomain?: string;
  readonly zoneId?: string;
  readonly zoneName?: string;
  readonly siteUrl?: string;
  readonly observabilityHeadSamplingRate: number;
  readonly workerCpuLimitMs?: number;
  readonly workerSubrequestsLimit?: number;
  readonly manageZoneSecurity: boolean;
  readonly rateLimitRequestsPer10s: number;
  readonly enableEdgeCache: boolean;
  readonly enableWebAnalytics: boolean;
  readonly billingBudgetAlertUsd?: number;
  readonly billingAlertEmails: readonly string[];
  readonly gameActionSecret?: string;
  readonly betterAuthSecret?: string;
  readonly googleClientId?: string;
  readonly googleClientSecret?: string;
  readonly enableAccessProtection: boolean;
  readonly accessAllowedEmails: readonly string[];
  readonly accessSessionDuration: string;
  readonly accessAuthDomain?: string;
  readonly enableAccessOtpIdp: boolean;
}

interface RawPulumiConfigValues {
  readonly environment?: string;
  readonly accountId?: string;
  readonly workerName?: string;
  readonly d1DatabaseName?: string;
  readonly d1PrimaryLocationHint?: string;
  readonly deployWorker?: boolean;
  readonly enableWorkersDevSubdomain?: boolean;
  readonly pinnedVersionId?: string;
  readonly customDomain?: string;
  readonly zoneId?: string;
  readonly zoneName?: string;
  readonly siteUrl?: string;
  readonly observabilityHeadSamplingRate?: number;
  readonly workerCpuLimitMs?: number;
  readonly workerSubrequestsLimit?: number;
  readonly manageZoneSecurity?: boolean;
  readonly rateLimitRequestsPer10s?: number;
  readonly enableEdgeCache?: boolean;
  readonly enableWebAnalytics?: boolean;
  readonly billingBudgetAlertUsd?: number;
  readonly enableAccessProtection?: boolean;
  readonly accessSessionDuration?: string;
  readonly accessAuthDomain?: string;
  readonly enableAccessOtpIdp?: boolean;
}

interface DeploymentEnvOverrides {
  readonly CLOUDFLARE_ACCOUNT_ID?: string;
  readonly CLOUDFLARE_D1_DATABASE_NAME?: string;
  readonly CLOUDFLARE_D1_LOCATION_HINT?: string;
  readonly NEXT_PUBLIC_SITE_URL?: string;
  readonly CLOUDFLARE_CUSTOM_DOMAIN?: string;
  readonly CLOUDFLARE_ZONE_ID?: string;
  readonly CLOUDFLARE_ZONE_NAME?: string;
  readonly PULUMI_DEPLOY_WORKER?: string;
  readonly PULUMI_ENABLE_WORKERS_DEV_SUBDOMAIN?: string;
  readonly PULUMI_PINNED_VERSION_ID?: string;
  readonly CLOUDFLARE_OBSERVABILITY_SAMPLE_RATE?: string;
  readonly CLOUDFLARE_WORKER_CPU_LIMIT_MS?: string;
  readonly CLOUDFLARE_WORKER_SUBREQUESTS_LIMIT?: string;
  readonly PULUMI_MANAGE_ZONE_SECURITY?: string;
  readonly CLOUDFLARE_RATE_LIMIT_REQUESTS_PER_10S?: string;
  readonly PULUMI_ENABLE_EDGE_CACHE?: string;
  readonly PULUMI_ENABLE_WEB_ANALYTICS?: string;
  readonly CLOUDFLARE_BILLING_BUDGET_USD?: string;
  readonly CLOUDFLARE_BILLING_ALERT_EMAILS?: string;
  readonly GAME_ACTION_SECRET?: string;
  readonly BETTER_AUTH_SECRET?: string;
  readonly GOOGLE_CLIENT_ID?: string;
  readonly GOOGLE_CLIENT_SECRET?: string;
  readonly PULUMI_ENABLE_ACCESS_PROTECTION?: string;
  readonly CLOUDFLARE_ACCESS_ALLOWED_EMAILS?: string;
  readonly CLOUDFLARE_ACCESS_SESSION_DURATION?: string;
  readonly CLOUDFLARE_ACCESS_AUTH_DOMAIN?: string;
  readonly PULUMI_ENABLE_ACCESS_OTP_IDP?: string;
}

interface CloudflareRateLimitRuleSpec {
  readonly ref: string;
  readonly description: string;
  readonly expression: string;
  readonly action: "block";
  readonly enabled: true;
  readonly ratelimit: {
    readonly characteristics: readonly ["cf.colo.id", "ip.src"];
    readonly period: 10;
    readonly requestsPerPeriod: number;
    readonly mitigationTimeout: 10;
  };
}

interface CloudflareEdgeCacheRuleSpec {
  readonly ref: string;
  readonly description: string;
  readonly expression: string;
  readonly action: "set_cache_settings";
  readonly enabled: true;
  readonly actionParameters:
    | {
        readonly cache: true;
        readonly edgeTtl: { readonly mode: "respect_origin" };
        readonly browserTtl: { readonly mode: "respect_origin" };
      }
    | {
        readonly cache: false;
      };
}

const COMPATIBILITY_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const WORKER_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
const D1_BINDING_NAME_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/;
const D1_DATABASE_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,62}$/;
const UUID_LIKE_VERSION_PATTERN = /^[a-f0-9-]{8,64}$/i;
const CUSTOM_DOMAIN_HOSTNAME_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i;
const EMAIL_LOCAL_PART_PATTERN = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const ACCESS_SESSION_DURATION_PATTERN = /^(?:(\d+)h)?(?:(\d+)m)?$/;
const CLOUDFLARE_ACCESS_AUTH_DOMAIN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/i;
const WINDOWS_DRIVE_PATTERN = /^[a-zA-Z]:/;

const ALLOWED_HTML_HANDLING = new Set<SharedHtmlHandling>([
  "auto-trailing-slash",
  "force-trailing-slash",
  "drop-trailing-slash",
  "none",
]);

const ALLOWED_NOT_FOUND_HANDLING = new Set<SharedNotFoundHandling>(["none", "404-page"]);

const ALLOWED_D1_LOCATION_HINTS = new Set<SharedD1LocationHint>([
  "wnam",
  "enam",
  "weur",
  "eeur",
  "apac",
  "oc",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Resolves `app/` from either `infra/` (source/test execution) or `infra/dist/` (Pulumi compiled output).
 */
export function resolveRepoAppDir(entryDir: string): string {
  const normalized = resolve(entryDir);
  if (basename(normalized) === "dist") {
    return resolve(normalized, "../../app");
  }
  return resolve(normalized, "../app");
}

/**
 * Resolves a manifest-provided relative path strictly inside `baseDir`,
 * rejecting absolute paths, drive prefixes, backslashes, and parent traversal.
 */
export function resolveSafeRelativePath(
  baseDir: string,
  candidatePath: string,
  fieldName: string,
): string {
  const trimmed = candidatePath.trim();
  if (!trimmed) {
    throw new Error(`${fieldName} must be a non-empty relative path`);
  }
  if (
    isAbsolute(trimmed) ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("\\") ||
    trimmed.includes("\\") ||
    WINDOWS_DRIVE_PATTERN.test(trimmed)
  ) {
    throw new Error(`${fieldName} must be a relative path within app/ (got "${candidatePath}")`);
  }

  const resolvedBase = resolve(baseDir);
  const resolvedTarget = resolve(resolvedBase, trimmed);
  const rel = relative(resolvedBase, resolvedTarget);

  if (
    !rel ||
    rel === "." ||
    rel === ".." ||
    rel.startsWith(`..${sep}`) ||
    rel.startsWith("../") ||
    isAbsolute(rel)
  ) {
    throw new Error(`${fieldName} escapes app/ directory via path traversal ("${candidatePath}")`);
  }

  return resolvedTarget;
}

export function parseSharedRuntimeContract(yamlSource: string): SharedRuntimeContract {
  const parsed: unknown = parseYaml(yamlSource);
  if (!isRecord(parsed)) {
    throw new Error("app/wrangler.yaml must parse to an object");
  }

  const defaultWorkerName = typeof parsed.name === "string" ? parsed.name.trim() : "";
  if (!WORKER_NAME_PATTERN.test(defaultWorkerName)) {
    throw new Error(`Invalid worker name in app/wrangler.yaml: "${defaultWorkerName}"`);
  }

  const compatibilityDate =
    typeof parsed.compatibility_date === "string" ? parsed.compatibility_date.trim() : "";
  if (!COMPATIBILITY_DATE_PATTERN.test(compatibilityDate)) {
    throw new Error(`Invalid compatibility_date in app/wrangler.yaml: "${compatibilityDate}"`);
  }

  if (!Array.isArray(parsed.compatibility_flags)) {
    throw new Error("compatibility_flags must be an array in app/wrangler.yaml");
  }
  const compatibilityFlags = parsed.compatibility_flags.map((flag, i) => {
    if (typeof flag !== "string" || flag.trim().length === 0) {
      throw new Error(`compatibility_flags[${i}] must be a non-empty string`);
    }
    return flag.trim();
  });
  if (!compatibilityFlags.includes("nodejs_compat")) {
    throw new Error('app/wrangler.yaml must include "nodejs_compat" in compatibility_flags');
  }

  if (!isRecord(parsed.assets)) {
    throw new Error("assets section is required in app/wrangler.yaml");
  }
  const assetsDirectoryRelative =
    typeof parsed.assets.directory === "string" ? parsed.assets.directory.trim() : "";
  const assetsBinding =
    typeof parsed.assets.binding === "string" ? parsed.assets.binding.trim() : "";
  if (!assetsDirectoryRelative || !assetsBinding) {
    throw new Error("assets.directory and assets.binding are required in app/wrangler.yaml");
  }

  let assetsHtmlHandling: SharedHtmlHandling | undefined;
  if (parsed.assets.html_handling !== undefined) {
    if (typeof parsed.assets.html_handling !== "string") {
      throw new Error("assets.html_handling must be a string in app/wrangler.yaml");
    }
    const normalized = parsed.assets.html_handling.trim() as SharedHtmlHandling;
    if (!ALLOWED_HTML_HANDLING.has(normalized)) {
      throw new Error(
        `Unsupported assets.html_handling "${parsed.assets.html_handling}" in app/wrangler.yaml`,
      );
    }
    assetsHtmlHandling = normalized;
  }

  let assetsNotFoundHandling: SharedNotFoundHandling | undefined;
  if (parsed.assets.not_found_handling !== undefined) {
    if (typeof parsed.assets.not_found_handling !== "string") {
      throw new Error("assets.not_found_handling must be a string in app/wrangler.yaml");
    }
    const normalized = parsed.assets.not_found_handling.trim();
    if (normalized === "single-page-application") {
      throw new Error("SPA fallback not_found_handling is forbidden for Next.js App Router");
    }
    if (!ALLOWED_NOT_FOUND_HANDLING.has(normalized as SharedNotFoundHandling)) {
      throw new Error(
        `Unsupported assets.not_found_handling "${parsed.assets.not_found_handling}" in app/wrangler.yaml`,
      );
    }
    assetsNotFoundHandling = normalized as SharedNotFoundHandling;
  }

  let assetsRunWorkerFirst: boolean | readonly string[] | undefined;
  if (parsed.assets.run_worker_first !== undefined) {
    if (typeof parsed.assets.run_worker_first === "boolean") {
      assetsRunWorkerFirst = parsed.assets.run_worker_first;
    } else if (Array.isArray(parsed.assets.run_worker_first)) {
      if (parsed.assets.run_worker_first.length === 0) {
        throw new Error("assets.run_worker_first array must not be empty in app/wrangler.yaml");
      }
      assetsRunWorkerFirst = parsed.assets.run_worker_first.map((rule, i) => {
        if (typeof rule !== "string" || rule.trim().length === 0) {
          throw new Error(`assets.run_worker_first[${i}] must be a non-empty string`);
        }
        return rule.trim();
      });
    } else {
      throw new Error("assets.run_worker_first must be a boolean or string array");
    }
  }

  let d1BindingName: string | undefined;
  let d1MigrationsDir: string | undefined;
  if (parsed.d1_databases !== undefined) {
    if (!Array.isArray(parsed.d1_databases)) {
      throw new Error("d1_databases must be an array in app/wrangler.yaml");
    }
    if (parsed.d1_databases.length > 1) {
      throw new Error(
        "Multiple d1_databases entries are not yet supported by infra/index.ts (expected at most 1 primary D1 binding)",
      );
    }
    const primary = parsed.d1_databases[0];
    if (primary !== undefined) {
      if (!isRecord(primary)) {
        throw new Error("d1_databases[0] must be an object in app/wrangler.yaml");
      }
      const rawBinding = typeof primary.binding === "string" ? primary.binding.trim() : "";
      if (!D1_BINDING_NAME_PATTERN.test(rawBinding)) {
        throw new Error(`Invalid D1 binding name in app/wrangler.yaml: "${rawBinding}"`);
      }
      d1BindingName = rawBinding;

      if (primary.migrations_dir !== undefined) {
        if (
          typeof primary.migrations_dir !== "string" ||
          primary.migrations_dir.trim().length === 0
        ) {
          throw new Error("d1_databases[0].migrations_dir must be a non-empty string");
        }
        const normalizedMigrationsDir = primary.migrations_dir.trim();
        if (
          normalizedMigrationsDir.startsWith("/") ||
          normalizedMigrationsDir.includes("\\") ||
          normalizedMigrationsDir.split("/").some((segment) => segment === "..")
        ) {
          throw new Error(
            `d1_databases[0].migrations_dir must stay within app/ (got "${normalizedMigrationsDir}")`,
          );
        }
        d1MigrationsDir = normalizedMigrationsDir;
      }
    }
  }

  let hasSelfReferenceService = false;
  if (Array.isArray(parsed.services)) {
    hasSelfReferenceService = parsed.services.some(
      (svc) => isRecord(svc) && svc.binding === "WORKER_SELF_REFERENCE",
    );
  }

  const observabilityEnabled =
    isRecord(parsed.observability) && typeof parsed.observability.enabled === "boolean"
      ? parsed.observability.enabled
      : false;

  return {
    defaultWorkerName,
    compatibilityDate,
    compatibilityFlags,
    assetsBinding,
    assetsDirectoryRelative,
    ...(assetsHtmlHandling ? { assetsHtmlHandling } : {}),
    ...(assetsNotFoundHandling ? { assetsNotFoundHandling } : {}),
    ...(assetsRunWorkerFirst !== undefined ? { assetsRunWorkerFirst } : {}),
    ...(d1BindingName ? { d1BindingName } : {}),
    ...(d1MigrationsDir ? { d1MigrationsDir } : {}),
    hasSelfReferenceService,
    observabilityEnabled,
  };
}

export function parseBundleManifest(jsonSource: string, appDir: string): ResolvedBundleArtifact {
  const parsed: unknown = JSON.parse(jsonSource);
  if (!isRecord(parsed)) {
    throw new Error("bundle-manifest.json must be an object");
  }

  const mainModule = typeof parsed.mainModule === "string" ? parsed.mainModule.trim() : "";
  const assetsDirRel =
    typeof parsed.assetsDirectory === "string" ? parsed.assetsDirectory.trim() : "";
  if (!mainModule || !assetsDirRel) {
    throw new Error("bundle-manifest.json requires mainModule and assetsDirectory");
  }

  const assetsDirectory = resolveSafeRelativePath(
    appDir,
    assetsDirRel,
    "bundle-manifest.json assetsDirectory",
  );

  let uploadAssetsDirectory: string | undefined;
  if (parsed.uploadAssetsDirectory !== undefined) {
    if (typeof parsed.uploadAssetsDirectory !== "string" || !parsed.uploadAssetsDirectory.trim()) {
      throw new Error("bundle-manifest.json uploadAssetsDirectory must be a non-empty string");
    }
    uploadAssetsDirectory = resolveSafeRelativePath(
      appDir,
      parsed.uploadAssetsDirectory,
      "bundle-manifest.json uploadAssetsDirectory",
    );
  }

  if (!Array.isArray(parsed.modules) || parsed.modules.length === 0) {
    throw new Error("bundle-manifest.json must contain a non-empty modules array");
  }

  const modules: BundleModuleSpec[] = parsed.modules.map((entry, idx) => {
    if (!isRecord(entry)) {
      throw new Error(`bundle-manifest.json modules[${idx}] must be an object`);
    }
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    const relativePath = typeof entry.relativePath === "string" ? entry.relativePath.trim() : "";
    const contentType = typeof entry.contentType === "string" ? entry.contentType.trim() : "";
    if (!name || !relativePath || !contentType) {
      throw new Error(`bundle-manifest.json modules[${idx}] is missing required fields`);
    }
    return {
      name,
      contentFile: resolveSafeRelativePath(
        appDir,
        relativePath,
        `bundle-manifest.json modules[${idx}].relativePath`,
      ),
      contentType,
    };
  });

  if (!modules.some((m) => m.name === mainModule)) {
    throw new Error(`mainModule "${mainModule}" not found in bundle-manifest.json modules`);
  }

  return {
    mainModule,
    assetsDirectory,
    ...(uploadAssetsDirectory ? { uploadAssetsDirectory } : {}),
    modules,
  };
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeStackName(stackName: string): string {
  const trimmed = stackName.trim();
  if (!trimmed) {
    return "";
  }
  const segments = trimmed.split("/");
  return segments[segments.length - 1]?.trim() ?? "";
}

export function assertStackMatchesEnvironment(
  stackName: string,
  environment: DeploymentEnvironment,
): void {
  const normalizedStack = normalizeStackName(stackName);
  if (normalizedStack !== environment) {
    throw new Error(
      `Pulumi stack "${stackName}" does not match configured environment "${environment}"`,
    );
  }
}

export function parseOptionalBooleanEnv(
  value: string | undefined,
  envName: string,
): boolean | undefined {
  const normalized = nonEmpty(value);
  if (normalized === undefined) {
    return undefined;
  }
  if (normalized === "true") {
    return true;
  }
  if (normalized === "false") {
    return false;
  }
  throw new Error(`Invalid boolean value for ${envName}: "${value}" (expected "true" or "false")`);
}

export function parseOptionalPositiveIntEnv(
  value: string | undefined,
  envName: string,
): number | undefined {
  const normalized = nonEmpty(value);
  if (normalized === undefined) {
    return undefined;
  }
  if (!/^\d+$/.test(normalized)) {
    throw new Error(`Invalid integer value for ${envName}: "${value}"`);
  }
  const parsed = Number.parseInt(normalized, 10);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Integer value out of range for ${envName}: "${value}"`);
  }
  return parsed;
}

export function parseOptionalSampleRateEnv(
  value: string | undefined,
  envName: string,
): number | undefined {
  const normalized = nonEmpty(value);
  if (normalized === undefined) {
    return undefined;
  }
  if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(normalized)) {
    throw new Error(`Invalid sample rate for ${envName}: "${value}" (expected number in [0, 1])`);
  }
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    throw new Error(
      `Sample rate out of range for ${envName}: "${value}" (expected number in [0, 1])`,
    );
  }
  return parsed;
}

export function parseCsvList(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function isValidEmailAddress(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 254 || /\s/.test(trimmed)) {
    return false;
  }
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0 || atIndex !== trimmed.lastIndexOf("@")) {
    return false;
  }
  const localPart = trimmed.slice(0, atIndex);
  const domainPart = trimmed.slice(atIndex + 1);
  if (
    localPart.length > 64 ||
    localPart.startsWith(".") ||
    localPart.endsWith(".") ||
    localPart.includes("..") ||
    !EMAIL_LOCAL_PART_PATTERN.test(localPart)
  ) {
    return false;
  }
  return CUSTOM_DOMAIN_HOSTNAME_PATTERN.test(domainPart);
}

export function isValidAccessSessionDuration(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed) {
    return false;
  }
  const match = ACCESS_SESSION_DURATION_PATTERN.exec(trimmed);
  if (!match) {
    return false;
  }
  const [, rawHours, rawMinutes] = match;
  if (!rawHours && !rawMinutes) {
    return false;
  }
  if (
    (rawHours && rawHours.length > 1 && rawHours.startsWith("0")) ||
    (rawMinutes && rawMinutes.length > 1 && rawMinutes.startsWith("0"))
  ) {
    return false;
  }
  const hours = rawHours ? Number.parseInt(rawHours, 10) : 0;
  const minutes = rawMinutes ? Number.parseInt(rawMinutes, 10) : 0;
  if (!Number.isSafeInteger(hours) || !Number.isSafeInteger(minutes)) {
    return false;
  }
  if ((rawHours && hours === 0) || (rawMinutes && minutes === 0)) {
    return false;
  }
  if (rawHours && rawMinutes && minutes >= 60) {
    return false;
  }
  const totalMinutes = hours * 60 + minutes;
  return totalMinutes >= MIN_ACCESS_SESSION_MINUTES && totalMinutes <= MAX_ACCESS_SESSION_MINUTES;
}

export function isValidCloudflareAccessAuthDomain(candidate: string): boolean {
  return CLOUDFLARE_ACCESS_AUTH_DOMAIN_PATTERN.test(candidate.trim());
}

function dedupePreserveOrder(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

function isHostnameWithinZone(hostname: string, zoneName: string): boolean {
  const lowerHost = hostname.toLowerCase();
  const lowerZone = zoneName.toLowerCase();
  return lowerHost === lowerZone || lowerHost.endsWith(`.${lowerZone}`);
}

interface StackDeploymentConfigInput {
  readonly environment: DeploymentEnvironment;
  readonly accountId: string;
  readonly workerName: string;
  readonly d1DatabaseName?: string;
  readonly d1PrimaryLocationHint?: string;
  readonly deployWorker: boolean;
  readonly enableWorkersDevSubdomain: boolean;
  readonly pinnedVersionId?: string;
  readonly customDomain?: string;
  readonly zoneId?: string;
  readonly zoneName?: string;
  readonly siteUrl?: string;
  readonly observabilityHeadSamplingRate?: number;
  readonly workerCpuLimitMs?: number;
  readonly workerSubrequestsLimit?: number;
  readonly manageZoneSecurity?: boolean;
  readonly rateLimitRequestsPer10s?: number;
  readonly enableEdgeCache?: boolean;
  readonly enableWebAnalytics?: boolean;
  readonly billingBudgetAlertUsd?: number;
  readonly billingAlertEmails?: readonly string[];
  readonly gameActionSecret?: string;
  readonly betterAuthSecret?: string;
  readonly googleClientId?: string;
  readonly googleClientSecret?: string;
  readonly enableAccessProtection?: boolean;
  readonly accessAllowedEmails?: readonly string[];
  readonly accessSessionDuration?: string;
  readonly accessAuthDomain?: string;
  readonly enableAccessOtpIdp?: boolean;
}

function validateIntegerInRange(
  value: number,
  min: number,
  max: number,
  fieldName: string,
  rawForError?: unknown,
): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    const suffix = rawForError !== undefined ? ` (got "${rawForError}")` : "";
    throw new Error(`${fieldName} must be an integer between ${min} and ${max}${suffix}`);
  }
}

function validateEmailList(rawEmails: readonly string[] | undefined, label: string): string[] {
  return dedupePreserveOrder(
    (rawEmails ?? []).map((entry, idx) => {
      const normalized = entry.trim().toLowerCase();
      if (!isValidEmailAddress(normalized)) {
        throw new Error(`Invalid ${label} at index ${idx} (expected valid email address)`);
      }
      return normalized;
    }),
  );
}

function validateRuntimeSecret(params: {
  readonly rawValue: string | undefined;
  readonly envName: string;
  readonly requiredForPrd: boolean;
  readonly prdPurpose: string;
}): string | undefined {
  let validated: string | undefined;
  if (params.rawValue !== undefined && params.rawValue.length > 0) {
    if (/\s/.test(params.rawValue) || params.rawValue.length < MIN_RUNTIME_SECRET_LENGTH) {
      throw new Error(
        `${params.envName} must be at least ${MIN_RUNTIME_SECRET_LENGTH} non-whitespace characters`,
      );
    }
    validated = params.rawValue;
  }
  if (params.requiredForPrd && !validated) {
    throw new Error(
      `prd Worker deployments require ${params.envName} (at least ${MIN_RUNTIME_SECRET_LENGTH} non-whitespace characters) for ${params.prdPurpose}`,
    );
  }
  return validated;
}

export function validateStackDeploymentConfig(
  config: StackDeploymentConfigInput,
): StackDeploymentConfig {
  if (config.environment !== "dev" && config.environment !== "prd") {
    throw new Error('environment must be "dev" or "prd"');
  }
  const accountId = config.accountId.trim();
  if (!accountId) {
    throw new Error(
      "cloudflareAccountId is required (set paper-sumo-infra:cloudflareAccountId or CLOUDFLARE_ACCOUNT_ID)",
    );
  }
  const workerName = config.workerName.trim();
  if (!WORKER_NAME_PATTERN.test(workerName)) {
    throw new Error(`Invalid workerName: "${config.workerName}"`);
  }

  const d1DatabaseName = config.d1DatabaseName?.trim() || `${workerName}-db`;
  if (!D1_DATABASE_NAME_PATTERN.test(d1DatabaseName)) {
    throw new Error(`Invalid d1DatabaseName: "${config.d1DatabaseName}"`);
  }

  const rawLocationHint =
    config.d1PrimaryLocationHint?.trim().toLowerCase() || DEFAULT_D1_PRIMARY_LOCATION_HINT;
  if (!ALLOWED_D1_LOCATION_HINTS.has(rawLocationHint as SharedD1LocationHint)) {
    throw new Error(
      `Invalid d1PrimaryLocationHint: "${config.d1PrimaryLocationHint}" (expected one of wnam, enam, weur, eeur, apac, oc)`,
    );
  }
  const d1PrimaryLocationHint = rawLocationHint as SharedD1LocationHint;

  const normalizedPinned = config.pinnedVersionId?.trim() || undefined;
  if (normalizedPinned && !UUID_LIKE_VERSION_PATTERN.test(normalizedPinned)) {
    throw new Error(`Invalid pinnedVersionId format: "${config.pinnedVersionId}"`);
  }
  if (!config.deployWorker && normalizedPinned) {
    throw new Error(
      "pinnedVersionId cannot be set when deployWorker is false (would delete active WorkersDeployment/WorkersCustomDomain)",
    );
  }

  const customDomain = config.customDomain?.trim().toLowerCase() || undefined;
  const zoneId = config.zoneId?.trim() || undefined;
  const zoneName = config.zoneName?.trim().toLowerCase() || undefined;
  if (zoneName && !CUSTOM_DOMAIN_HOSTNAME_PATTERN.test(zoneName)) {
    throw new Error(`Invalid zoneName hostname: "${config.zoneName}"`);
  }
  if (customDomain) {
    if (!CUSTOM_DOMAIN_HOSTNAME_PATTERN.test(customDomain)) {
      throw new Error(
        `Invalid customDomain hostname: "${config.customDomain}" (expected bare DNS hostname without scheme, port, or path)`,
      );
    }
    if (!zoneId && !zoneName) {
      throw new Error("customDomain requires either zoneId or zoneName");
    }
    if (zoneName && !isHostnameWithinZone(customDomain, zoneName)) {
      throw new Error(`customDomain "${customDomain}" must be within zoneName "${zoneName}"`);
    }
  }

  const siteUrl = config.siteUrl?.trim() || undefined;
  if (siteUrl) {
    const parsedUrl = new URL(siteUrl);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      throw new Error("siteUrl must use http or https protocol");
    }
    if (parsedUrl.username || parsedUrl.password) {
      throw new Error("siteUrl must not contain credentials");
    }
    if (customDomain) {
      if (
        parsedUrl.protocol !== "https:" ||
        parsedUrl.hostname.toLowerCase() !== customDomain ||
        parsedUrl.port !== "" ||
        parsedUrl.pathname !== "/" ||
        parsedUrl.search !== "" ||
        parsedUrl.hash !== ""
      ) {
        throw new Error(`siteUrl "${siteUrl}" must strictly match "https://${customDomain}"`);
      }
    }
  }

  const observabilityHeadSamplingRate =
    config.observabilityHeadSamplingRate ?? DEFAULT_OBSERVABILITY_SAMPLE_RATE;
  if (
    typeof observabilityHeadSamplingRate !== "number" ||
    !Number.isFinite(observabilityHeadSamplingRate) ||
    observabilityHeadSamplingRate < 0 ||
    observabilityHeadSamplingRate > 1
  ) {
    throw new Error(
      `observabilityHeadSamplingRate must be a finite number between 0 and 1 (got "${config.observabilityHeadSamplingRate}")`,
    );
  }

  const workerCpuLimitMs = config.workerCpuLimitMs;
  if (workerCpuLimitMs !== undefined) {
    validateIntegerInRange(
      workerCpuLimitMs,
      MIN_WORKER_CPU_LIMIT_MS,
      MAX_WORKER_CPU_LIMIT_MS,
      "workerCpuLimitMs",
      config.workerCpuLimitMs,
    );
  }

  const workerSubrequestsLimit = config.workerSubrequestsLimit;
  if (workerSubrequestsLimit !== undefined) {
    validateIntegerInRange(
      workerSubrequestsLimit,
      MIN_WORKER_SUBREQUESTS_LIMIT,
      MAX_WORKER_SUBREQUESTS_LIMIT,
      "workerSubrequestsLimit",
      config.workerSubrequestsLimit,
    );
  }

  const manageZoneSecurity = config.manageZoneSecurity ?? false;
  const enableEdgeCache = config.enableEdgeCache ?? false;
  const enableWebAnalytics = config.enableWebAnalytics ?? false;

  if (manageZoneSecurity && config.environment !== "prd") {
    throw new Error(
      'manageZoneSecurity can only be enabled on the "prd" stack to prevent Zone Ruleset collisions on shared zones',
    );
  }
  if (enableEdgeCache && config.environment !== "prd") {
    throw new Error(
      'enableEdgeCache can only be enabled on the "prd" stack to prevent Zone Cache Ruleset and TieredCache collisions on shared zones',
    );
  }
  if (enableWebAnalytics && config.environment !== "prd") {
    throw new Error(
      'enableWebAnalytics can only be enabled on the "prd" stack to prevent duplicate zone Web Analytics sites',
    );
  }
  if ((manageZoneSecurity || enableEdgeCache || enableWebAnalytics) && !zoneId && !zoneName) {
    throw new Error(
      "manageZoneSecurity, enableEdgeCache, and enableWebAnalytics require either zoneId or zoneName",
    );
  }
  if (enableEdgeCache && !customDomain) {
    throw new Error("enableEdgeCache requires customDomain to be configured");
  }

  const rateLimitRequestsPer10s =
    config.rateLimitRequestsPer10s ?? DEFAULT_RATE_LIMIT_REQUESTS_PER_10S;
  validateIntegerInRange(
    rateLimitRequestsPer10s,
    MIN_RATE_LIMIT_REQUESTS_PER_10S,
    MAX_RATE_LIMIT_REQUESTS_PER_10S,
    "rateLimitRequestsPer10s",
    config.rateLimitRequestsPer10s,
  );

  const billingBudgetAlertUsd = config.billingBudgetAlertUsd;
  if (billingBudgetAlertUsd !== undefined) {
    validateIntegerInRange(
      billingBudgetAlertUsd,
      MIN_BILLING_BUDGET_ALERT_USD,
      MAX_BILLING_BUDGET_ALERT_USD,
      "billingBudgetAlertUsd",
      config.billingBudgetAlertUsd,
    );
  }

  const billingAlertEmails = validateEmailList(
    config.billingAlertEmails,
    "Cloudflare billing alert email",
  );

  if (billingBudgetAlertUsd !== undefined || billingAlertEmails.length > 0) {
    if (config.environment !== "prd") {
      throw new Error(
        'Billing budget alerts can only be enabled on the "prd" stack to prevent duplicate account-wide alerts',
      );
    }
    if (billingBudgetAlertUsd === undefined || billingAlertEmails.length === 0) {
      throw new Error(
        "CLOUDFLARE_BILLING_BUDGET_USD and CLOUDFLARE_BILLING_ALERT_EMAILS must both be configured together when enabling billing budget alerts",
      );
    }
  }

  const requiresPrdUploadSecret =
    config.environment === "prd" && config.deployWorker && !normalizedPinned;
  const gameActionSecret = validateRuntimeSecret({
    rawValue: config.gameActionSecret,
    envName: "GAME_ACTION_SECRET",
    requiredForPrd: requiresPrdUploadSecret,
    prdPurpose: "multi-isolate Server Action token verification",
  });
  const betterAuthSecret = validateRuntimeSecret({
    rawValue: config.betterAuthSecret,
    envName: "BETTER_AUTH_SECRET",
    requiredForPrd: requiresPrdUploadSecret,
    prdPurpose: "Better Auth session signing",
  });

  const rawGoogleClientId = config.googleClientId;
  const rawGoogleClientSecret = config.googleClientSecret;
  const hasGoogleClientId = rawGoogleClientId !== undefined && rawGoogleClientId.length > 0;
  const hasGoogleClientSecret =
    rawGoogleClientSecret !== undefined && rawGoogleClientSecret.length > 0;
  let googleClientId: string | undefined;
  let googleClientSecret: string | undefined;
  if (hasGoogleClientId || hasGoogleClientSecret) {
    if (!hasGoogleClientId || !hasGoogleClientSecret) {
      throw new Error(
        "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be configured together when enabling Google account linking",
      );
    }
    if (/\s/.test(rawGoogleClientId) || /\s/.test(rawGoogleClientSecret)) {
      throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must not contain whitespace");
    }
    googleClientId = rawGoogleClientId;
    googleClientSecret = rawGoogleClientSecret;
  }

  const enableAccessProtection = config.enableAccessProtection ?? false;
  const enableAccessOtpIdp = config.enableAccessOtpIdp ?? false;
  const accessSessionDuration =
    config.accessSessionDuration?.trim() || DEFAULT_ACCESS_SESSION_DURATION;
  if (!isValidAccessSessionDuration(accessSessionDuration)) {
    throw new Error(
      `Invalid accessSessionDuration: "${config.accessSessionDuration}" (expected duration between 1m and 720h, e.g. "24h" or "2h30m")`,
    );
  }

  const accessAuthDomain = config.accessAuthDomain?.trim().toLowerCase() || undefined;
  if (accessAuthDomain && !isValidCloudflareAccessAuthDomain(accessAuthDomain)) {
    throw new Error(
      `Invalid accessAuthDomain: "${config.accessAuthDomain}" (expected "<team-name>.cloudflareaccess.com")`,
    );
  }

  const accessAllowedEmails = validateEmailList(
    config.accessAllowedEmails,
    "Cloudflare Access allowed email",
  );

  if (enableAccessProtection && config.environment !== "dev") {
    throw new Error(
      'enableAccessProtection can only be enabled on the "dev" stack so public "prd" paper-sumo remains accessible without login',
    );
  }
  if ((accessAuthDomain || enableAccessOtpIdp) && !enableAccessProtection) {
    throw new Error("accessAuthDomain and enableAccessOtpIdp require enableAccessProtection=true");
  }
  if (enableAccessProtection && !customDomain) {
    throw new Error("enableAccessProtection requires customDomain to be configured");
  }
  if (enableAccessProtection && config.enableWorkersDevSubdomain) {
    throw new Error(
      "enableWorkersDevSubdomain must be false when enableAccessProtection is true to prevent bypassing Cloudflare Access via *.workers.dev",
    );
  }
  if (enableAccessProtection && accessAllowedEmails.length === 0) {
    throw new Error(
      "enableAccessProtection requires at least one allowed email in CLOUDFLARE_ACCESS_ALLOWED_EMAILS",
    );
  }

  return {
    environment: config.environment,
    accountId,
    workerName,
    d1DatabaseName,
    d1PrimaryLocationHint,
    deployWorker: config.deployWorker,
    enableWorkersDevSubdomain: config.enableWorkersDevSubdomain,
    ...(normalizedPinned ? { pinnedVersionId: normalizedPinned } : {}),
    ...(customDomain ? { customDomain } : {}),
    ...(zoneId ? { zoneId } : {}),
    ...(zoneName ? { zoneName } : {}),
    ...(siteUrl ? { siteUrl } : {}),
    observabilityHeadSamplingRate,
    ...(workerCpuLimitMs !== undefined ? { workerCpuLimitMs } : {}),
    ...(workerSubrequestsLimit !== undefined ? { workerSubrequestsLimit } : {}),
    manageZoneSecurity,
    rateLimitRequestsPer10s,
    enableEdgeCache,
    enableWebAnalytics,
    ...(billingBudgetAlertUsd !== undefined ? { billingBudgetAlertUsd } : {}),
    billingAlertEmails,
    ...(gameActionSecret ? { gameActionSecret } : {}),
    ...(betterAuthSecret ? { betterAuthSecret } : {}),
    ...(googleClientId ? { googleClientId } : {}),
    ...(googleClientSecret ? { googleClientSecret } : {}),
    enableAccessProtection,
    accessAllowedEmails,
    accessSessionDuration,
    ...(accessAuthDomain ? { accessAuthDomain } : {}),
    enableAccessOtpIdp,
  };
}

export function resolveStackDeploymentInputs(params: {
  readonly stackName: string;
  readonly defaultWorkerName: string;
  readonly config: RawPulumiConfigValues;
  readonly env?: DeploymentEnvOverrides;
}): StackDeploymentConfig {
  const env = params.env ?? {};
  const rawEnvironment =
    nonEmpty(params.config.environment) ?? normalizeStackName(params.stackName);
  if (rawEnvironment !== "dev" && rawEnvironment !== "prd") {
    throw new Error(`environment must be "dev" or "prd" (got "${rawEnvironment}")`);
  }
  assertStackMatchesEnvironment(params.stackName, rawEnvironment);

  const deployWorker =
    parseOptionalBooleanEnv(env.PULUMI_DEPLOY_WORKER, "PULUMI_DEPLOY_WORKER") ??
    params.config.deployWorker ??
    false;
  const enableWorkersDevSubdomain =
    parseOptionalBooleanEnv(
      env.PULUMI_ENABLE_WORKERS_DEV_SUBDOMAIN,
      "PULUMI_ENABLE_WORKERS_DEV_SUBDOMAIN",
    ) ??
    params.config.enableWorkersDevSubdomain ??
    true;
  const observabilityHeadSamplingRate =
    parseOptionalSampleRateEnv(
      env.CLOUDFLARE_OBSERVABILITY_SAMPLE_RATE,
      "CLOUDFLARE_OBSERVABILITY_SAMPLE_RATE",
    ) ??
    params.config.observabilityHeadSamplingRate ??
    DEFAULT_OBSERVABILITY_SAMPLE_RATE;
  const workerCpuLimitMs =
    parseOptionalPositiveIntEnv(
      env.CLOUDFLARE_WORKER_CPU_LIMIT_MS,
      "CLOUDFLARE_WORKER_CPU_LIMIT_MS",
    ) ?? params.config.workerCpuLimitMs;
  const workerSubrequestsLimit =
    parseOptionalPositiveIntEnv(
      env.CLOUDFLARE_WORKER_SUBREQUESTS_LIMIT,
      "CLOUDFLARE_WORKER_SUBREQUESTS_LIMIT",
    ) ?? params.config.workerSubrequestsLimit;
  const manageZoneSecurity =
    parseOptionalBooleanEnv(env.PULUMI_MANAGE_ZONE_SECURITY, "PULUMI_MANAGE_ZONE_SECURITY") ??
    params.config.manageZoneSecurity ??
    false;
  const enableEdgeCache =
    parseOptionalBooleanEnv(env.PULUMI_ENABLE_EDGE_CACHE, "PULUMI_ENABLE_EDGE_CACHE") ??
    params.config.enableEdgeCache ??
    false;
  const enableWebAnalytics =
    parseOptionalBooleanEnv(env.PULUMI_ENABLE_WEB_ANALYTICS, "PULUMI_ENABLE_WEB_ANALYTICS") ??
    params.config.enableWebAnalytics ??
    false;
  const billingBudgetAlertUsd =
    parseOptionalPositiveIntEnv(
      env.CLOUDFLARE_BILLING_BUDGET_USD,
      "CLOUDFLARE_BILLING_BUDGET_USD",
    ) ?? params.config.billingBudgetAlertUsd;
  const enableAccessProtection =
    parseOptionalBooleanEnv(
      env.PULUMI_ENABLE_ACCESS_PROTECTION,
      "PULUMI_ENABLE_ACCESS_PROTECTION",
    ) ??
    params.config.enableAccessProtection ??
    false;
  const enableAccessOtpIdp =
    parseOptionalBooleanEnv(env.PULUMI_ENABLE_ACCESS_OTP_IDP, "PULUMI_ENABLE_ACCESS_OTP_IDP") ??
    params.config.enableAccessOtpIdp ??
    false;
  const rateLimitRequestsPer10s =
    parseOptionalPositiveIntEnv(
      env.CLOUDFLARE_RATE_LIMIT_REQUESTS_PER_10S,
      "CLOUDFLARE_RATE_LIMIT_REQUESTS_PER_10S",
    ) ??
    params.config.rateLimitRequestsPer10s ??
    DEFAULT_RATE_LIMIT_REQUESTS_PER_10S;

  const billingAlertEmails = parseCsvList(env.CLOUDFLARE_BILLING_ALERT_EMAILS);
  const accessAllowedEmails = parseCsvList(env.CLOUDFLARE_ACCESS_ALLOWED_EMAILS);

  return validateStackDeploymentConfig({
    environment: rawEnvironment,
    accountId: nonEmpty(params.config.accountId) ?? nonEmpty(env.CLOUDFLARE_ACCOUNT_ID) ?? "",
    workerName:
      nonEmpty(params.config.workerName) ?? `${params.defaultWorkerName}-${rawEnvironment}`,
    d1DatabaseName:
      nonEmpty(env.CLOUDFLARE_D1_DATABASE_NAME) ?? nonEmpty(params.config.d1DatabaseName),
    d1PrimaryLocationHint:
      nonEmpty(env.CLOUDFLARE_D1_LOCATION_HINT) ?? nonEmpty(params.config.d1PrimaryLocationHint),
    deployWorker,
    enableWorkersDevSubdomain,
    pinnedVersionId:
      nonEmpty(env.PULUMI_PINNED_VERSION_ID) ?? nonEmpty(params.config.pinnedVersionId),
    customDomain: nonEmpty(params.config.customDomain) ?? nonEmpty(env.CLOUDFLARE_CUSTOM_DOMAIN),
    zoneId: nonEmpty(params.config.zoneId) ?? nonEmpty(env.CLOUDFLARE_ZONE_ID),
    zoneName: nonEmpty(params.config.zoneName) ?? nonEmpty(env.CLOUDFLARE_ZONE_NAME),
    siteUrl: nonEmpty(params.config.siteUrl) ?? nonEmpty(env.NEXT_PUBLIC_SITE_URL),
    observabilityHeadSamplingRate,
    ...(workerCpuLimitMs !== undefined ? { workerCpuLimitMs } : {}),
    ...(workerSubrequestsLimit !== undefined ? { workerSubrequestsLimit } : {}),
    manageZoneSecurity,
    rateLimitRequestsPer10s,
    enableEdgeCache,
    enableWebAnalytics,
    ...(billingBudgetAlertUsd !== undefined ? { billingBudgetAlertUsd } : {}),
    billingAlertEmails,
    ...(env.GAME_ACTION_SECRET !== undefined && env.GAME_ACTION_SECRET.length > 0
      ? { gameActionSecret: env.GAME_ACTION_SECRET }
      : {}),
    ...(env.BETTER_AUTH_SECRET !== undefined && env.BETTER_AUTH_SECRET.length > 0
      ? { betterAuthSecret: env.BETTER_AUTH_SECRET }
      : {}),
    ...(env.GOOGLE_CLIENT_ID !== undefined && env.GOOGLE_CLIENT_ID.length > 0
      ? { googleClientId: env.GOOGLE_CLIENT_ID }
      : {}),
    ...(env.GOOGLE_CLIENT_SECRET !== undefined && env.GOOGLE_CLIENT_SECRET.length > 0
      ? { googleClientSecret: env.GOOGLE_CLIENT_SECRET }
      : {}),
    enableAccessProtection,
    accessAllowedEmails,
    accessSessionDuration:
      nonEmpty(env.CLOUDFLARE_ACCESS_SESSION_DURATION) ??
      nonEmpty(params.config.accessSessionDuration),
    accessAuthDomain:
      nonEmpty(env.CLOUDFLARE_ACCESS_AUTH_DOMAIN) ?? nonEmpty(params.config.accessAuthDomain),
    enableAccessOtpIdp,
  });
}

type StaticAssetPathSpec =
  | { readonly kind: "prefix"; readonly prefix: string }
  | { readonly kind: "exact"; readonly path: string };

/**
 * Single source of truth for static asset paths shared between Zone Rate Limit exclusions
 * and Zone Edge Cache Rules (mirrors `app/public/_headers`, `/icon.svg`, `/og-home.png`, and `/manifest.webmanifest`).
 */
const STATIC_ASSET_PATH_SPECS: readonly StaticAssetPathSpec[] = [
  { kind: "prefix", prefix: "/_next/static/" },
  { kind: "exact", path: "/icon.svg" },
  { kind: "exact", path: "/manifest.webmanifest" },
  { kind: "exact", path: "/og-home.png" },
];

function formatStaticAssetWirefilterClause(spec: StaticAssetPathSpec, negated: boolean): string {
  switch (spec.kind) {
    case "prefix":
      return `${negated ? "not " : ""}starts_with(http.request.uri.path, "${spec.prefix}")`;
    case "exact":
      return `http.request.uri.path ${negated ? "ne" : "eq"} "${spec.path}"`;
  }
}

/**
 * Builds a single Zone Free-plan compatible Cloudflare Rate Limiting rule (phase: `http_ratelimit`).
 * On Cloudflare Free zones, expressions may only use `http.request.uri.path` and `cf.client.bot`,
 * period and mitigationTimeout are fixed at 10 seconds, and `cf.colo.id` is required alongside `ip.src`.
 * Dynamic `/og/*` remains protected by rate limiting because it reads D1 on cache misses.
 */
export function buildFreePlanRateLimitRule(requestsPer10s: number): CloudflareRateLimitRuleSpec {
  validateIntegerInRange(
    requestsPer10s,
    MIN_RATE_LIMIT_REQUESTS_PER_10S,
    MAX_RATE_LIMIT_REQUESTS_PER_10S,
    "rateLimitRequestsPer10s",
  );
  const excludeStaticClauses = STATIC_ASSET_PATH_SPECS.map((spec) =>
    formatStaticAssetWirefilterClause(spec, true),
  ).join(" and ");
  return {
    ref: "paper_sumo_rate_limit",
    description: "Rate limit non-static requests per IP (10s window, excludes verified bots)",
    expression: `(starts_with(http.request.uri.path, "/") and ${excludeStaticClauses} and not cf.client.bot)`,
    action: "block",
    enabled: true,
    ratelimit: {
      characteristics: ["cf.colo.id", "ip.src"],
      period: 10,
      requestsPerPeriod: requestsPer10s,
      mitigationTimeout: 10,
    },
  };
}

/**
 * Builds Zone Free-plan compatible Edge Cache Rules (phase: `http_request_cache_settings`, 2 rules <= 10 cap)
 * strictly scoped to the public `prd` hostname so Access-protected `dev` and sibling subdomains stay unaffected.
 * Static assets and public `/og/*` images follow origin TTLs, while dynamic SSR pages (`/`, `/yokozuna`,
 * `/banzuke`, `/draw`, `/battle/*`, `/my-beya`, `/c/*`) and `/api/*` bypass cache so per-request signed
 * `pageToken` and session-dependent state are never cached at the edge.
 */
export function buildEdgeCacheRules(hostname: string): CloudflareEdgeCacheRuleSpec[] {
  const normalizedHost = hostname.trim().toLowerCase();
  if (!CUSTOM_DOMAIN_HOSTNAME_PATTERN.test(normalizedHost)) {
    throw new Error(`Invalid edge cache hostname: "${hostname}"`);
  }
  const matchStaticClauses = [
    ...STATIC_ASSET_PATH_SPECS.map((spec) => formatStaticAssetWirefilterClause(spec, false)),
    'starts_with(http.request.uri.path, "/og/")',
  ].join(" or ");
  return [
    {
      ref: "paper_sumo_cache_static_assets",
      description:
        "Cache immutable Next.js static bundles, app icon, PWA manifest, and public OGP images respecting origin Cache-Control TTLs",
      expression: `(http.host eq "${normalizedHost}" and (${matchStaticClauses}))`,
      action: "set_cache_settings",
      enabled: true,
      actionParameters: {
        cache: true,
        edgeTtl: { mode: "respect_origin" },
        browserTtl: { mode: "respect_origin" },
      },
    },
    {
      ref: "paper_sumo_bypass_dynamic_routes",
      description:
        "Never cache dynamic SSR sumo pages (per-request signed pageToken / live D1 / session state) or API endpoints at the edge",
      expression: `(http.host eq "${normalizedHost}" and (http.request.uri.path eq "/" or http.request.uri.path eq "/yokozuna" or http.request.uri.path eq "/banzuke" or http.request.uri.path eq "/draw" or starts_with(http.request.uri.path, "/battle/") or http.request.uri.path eq "/my-beya" or starts_with(http.request.uri.path, "/c/") or starts_with(http.request.uri.path, "/api/")))`,
      action: "set_cache_settings",
      enabled: true,
      actionParameters: {
        cache: false,
      },
    },
  ];
}
