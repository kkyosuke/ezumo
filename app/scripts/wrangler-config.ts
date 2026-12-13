import { readFileSync } from "node:fs";

type WranglerHtmlHandling =
  "auto-trailing-slash" | "force-trailing-slash" | "drop-trailing-slash" | "none";

type WranglerNotFoundHandling = "none" | "404-page";

interface WranglerAssetsConfig {
  readonly directory: string;
  readonly binding: string;
  readonly html_handling?: WranglerHtmlHandling;
  readonly not_found_handling?: WranglerNotFoundHandling;
  readonly run_worker_first?: boolean | readonly string[];
}

interface WranglerServiceBinding {
  readonly binding: string;
  readonly service: string;
}

interface WranglerD1DatabaseBinding {
  readonly binding: string;
  readonly database_name: string;
  readonly database_id: string;
  readonly migrations_dir?: string;
}

interface WranglerObservabilityConfig {
  readonly enabled: boolean;
}

export interface WranglerConfig {
  readonly $schema?: string;
  readonly name: string;
  readonly main: string;
  readonly compatibility_date: string;
  readonly compatibility_flags: readonly string[];
  readonly assets: WranglerAssetsConfig;
  readonly d1_databases?: readonly WranglerD1DatabaseBinding[];
  readonly services?: readonly WranglerServiceBinding[];
  readonly observability?: WranglerObservabilityConfig;
  readonly vars?: Readonly<Record<string, string>>;
}

const COMPATIBILITY_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const WORKER_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
const BINDING_NAME_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/;
const D1_DATABASE_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,62}$/;
const D1_DATABASE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORBIDDEN_SECRET_KEY_PATTERN =
  /(secret|token|password|api[_-]?key|private[_-]?key|credential)/i;

const ALLOWED_HTML_HANDLING = new Set<WranglerHtmlHandling>([
  "auto-trailing-slash",
  "force-trailing-slash",
  "drop-trailing-slash",
  "none",
]);

const ALLOWED_NOT_FOUND_HANDLING = new Set<WranglerNotFoundHandling>(["none", "404-page"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireNonEmptyString(obj: Record<string, unknown>, key: string, context: string): string {
  const value = obj[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${context}: "${key}" must be a non-empty string`);
  }
  return value.trim();
}

function validateOptionalAssetsFields(rawAssets: Record<string, unknown>): {
  readonly html_handling?: WranglerHtmlHandling;
  readonly not_found_handling?: WranglerNotFoundHandling;
  readonly run_worker_first?: boolean | readonly string[];
} {
  let htmlHandling: WranglerHtmlHandling | undefined;
  if (rawAssets.html_handling !== undefined) {
    if (typeof rawAssets.html_handling !== "string") {
      throw new Error('wrangler.yaml.assets: "html_handling" must be a string');
    }
    const normalized = rawAssets.html_handling.trim() as WranglerHtmlHandling;
    if (!ALLOWED_HTML_HANDLING.has(normalized)) {
      throw new Error(
        `wrangler.yaml.assets: unsupported "html_handling" value "${rawAssets.html_handling}"`,
      );
    }
    htmlHandling = normalized;
  }

  let notFoundHandling: WranglerNotFoundHandling | undefined;
  if (rawAssets.not_found_handling !== undefined) {
    if (typeof rawAssets.not_found_handling !== "string") {
      throw new Error('wrangler.yaml.assets: "not_found_handling" must be a string');
    }
    const normalized = rawAssets.not_found_handling.trim();
    if (normalized === "single-page-application") {
      throw new Error(
        'wrangler.yaml.assets: "single-page-application" fallback is forbidden for Next.js App Router',
      );
    }
    if (!ALLOWED_NOT_FOUND_HANDLING.has(normalized as WranglerNotFoundHandling)) {
      throw new Error(
        `wrangler.yaml.assets: unsupported "not_found_handling" value "${rawAssets.not_found_handling}"`,
      );
    }
    notFoundHandling = normalized as WranglerNotFoundHandling;
  }

  let runWorkerFirst: boolean | readonly string[] | undefined;
  if (rawAssets.run_worker_first !== undefined) {
    if (typeof rawAssets.run_worker_first === "boolean") {
      runWorkerFirst = rawAssets.run_worker_first;
    } else if (Array.isArray(rawAssets.run_worker_first)) {
      if (rawAssets.run_worker_first.length === 0) {
        throw new Error('wrangler.yaml.assets: "run_worker_first" array must not be empty');
      }
      runWorkerFirst = rawAssets.run_worker_first.map((rule, index) => {
        if (typeof rule !== "string" || rule.trim().length === 0) {
          throw new Error(
            `wrangler.yaml.assets: run_worker_first[${index}] must be a non-empty string`,
          );
        }
        return rule.trim();
      });
    } else {
      throw new Error(
        'wrangler.yaml.assets: "run_worker_first" must be a boolean or non-empty string array',
      );
    }
  }

  return {
    ...(htmlHandling ? { html_handling: htmlHandling } : {}),
    ...(notFoundHandling ? { not_found_handling: notFoundHandling } : {}),
    ...(runWorkerFirst !== undefined ? { run_worker_first: runWorkerFirst } : {}),
  };
}

export function validateWranglerConfig(raw: unknown): WranglerConfig {
  if (!isRecord(raw)) {
    throw new Error("wrangler.yaml root must be a YAML mapping object");
  }

  const allowedTopLevelKeys = new Set([
    "$schema",
    "name",
    "main",
    "compatibility_date",
    "compatibility_flags",
    "assets",
    "d1_databases",
    "services",
    "observability",
    "vars",
  ]);
  for (const key of Object.keys(raw)) {
    if (!allowedTopLevelKeys.has(key)) {
      throw new Error(`wrangler.yaml contains unsupported top-level key: "${key}"`);
    }
  }

  const name = requireNonEmptyString(raw, "name", "wrangler.yaml");
  if (!WORKER_NAME_PATTERN.test(name)) {
    throw new Error(`wrangler.yaml: "name" ("${name}") must be lowercase kebab-case`);
  }

  const main = requireNonEmptyString(raw, "main", "wrangler.yaml");
  const compatibilityDate = requireNonEmptyString(raw, "compatibility_date", "wrangler.yaml");
  if (!COMPATIBILITY_DATE_PATTERN.test(compatibilityDate)) {
    throw new Error(
      `wrangler.yaml: "compatibility_date" ("${compatibilityDate}") must use YYYY-MM-DD format`,
    );
  }

  const rawFlags = raw.compatibility_flags;
  if (!Array.isArray(rawFlags) || rawFlags.length === 0) {
    throw new Error('wrangler.yaml: "compatibility_flags" must be a non-empty string array');
  }
  const compatibilityFlags = rawFlags.map((flag, index) => {
    if (typeof flag !== "string" || flag.trim().length === 0) {
      throw new Error(`wrangler.yaml: compatibility_flags[${index}] must be a non-empty string`);
    }
    return flag.trim();
  });
  if (!compatibilityFlags.includes("nodejs_compat")) {
    throw new Error(
      'wrangler.yaml: "compatibility_flags" must include "nodejs_compat" for OpenNext',
    );
  }

  const rawAssets = raw.assets;
  if (!isRecord(rawAssets)) {
    throw new Error('wrangler.yaml: "assets" must be an object');
  }
  const allowedAssetKeys = new Set([
    "directory",
    "binding",
    "html_handling",
    "not_found_handling",
    "run_worker_first",
  ]);
  for (const key of Object.keys(rawAssets)) {
    if (!allowedAssetKeys.has(key)) {
      throw new Error(`wrangler.yaml.assets contains unsupported key: "${key}"`);
    }
  }

  const assetsDirectory = requireNonEmptyString(rawAssets, "directory", "wrangler.yaml.assets");
  const assetsBinding = requireNonEmptyString(rawAssets, "binding", "wrangler.yaml.assets");
  const optionalAssetsFields = validateOptionalAssetsFields(rawAssets);

  const assets: WranglerAssetsConfig = {
    directory: assetsDirectory,
    binding: assetsBinding,
    ...optionalAssetsFields,
  };

  let d1Databases: WranglerD1DatabaseBinding[] | undefined;
  if (raw.d1_databases !== undefined) {
    if (!Array.isArray(raw.d1_databases)) {
      throw new Error('wrangler.yaml: "d1_databases" must be an array');
    }
    const allowedD1Keys = new Set(["binding", "database_name", "database_id", "migrations_dir"]);
    const seenD1Bindings = new Set<string>();
    d1Databases = raw.d1_databases.map((item, index) => {
      const ctx = `wrangler.yaml.d1_databases[${index}]`;
      if (!isRecord(item)) {
        throw new Error(`${ctx} must be an object`);
      }
      for (const key of Object.keys(item)) {
        if (!allowedD1Keys.has(key)) {
          throw new Error(`${ctx} contains unsupported key: "${key}"`);
        }
      }
      const binding = requireNonEmptyString(item, "binding", ctx);
      if (!BINDING_NAME_PATTERN.test(binding)) {
        throw new Error(`${ctx}: "binding" ("${binding}") must be UPPER_SNAKE_CASE`);
      }
      if (seenD1Bindings.has(binding)) {
        throw new Error(`${ctx}: duplicate D1 binding "${binding}"`);
      }
      seenD1Bindings.add(binding);

      const databaseName = requireNonEmptyString(item, "database_name", ctx);
      if (!D1_DATABASE_NAME_PATTERN.test(databaseName)) {
        throw new Error(`${ctx}: "database_name" ("${databaseName}") is invalid`);
      }

      const databaseId = requireNonEmptyString(item, "database_id", ctx);
      if (!D1_DATABASE_ID_PATTERN.test(databaseId)) {
        throw new Error(`${ctx}: "database_id" ("${databaseId}") must be a UUID`);
      }

      let migrationsDir: string | undefined;
      if (item.migrations_dir !== undefined) {
        if (typeof item.migrations_dir !== "string" || item.migrations_dir.trim().length === 0) {
          throw new Error(`${ctx}: "migrations_dir" must be a non-empty string`);
        }
        const normalizedDir = item.migrations_dir.trim();
        if (
          normalizedDir.startsWith("/") ||
          normalizedDir.includes("\\") ||
          normalizedDir.split("/").some((segment) => segment === "..")
        ) {
          throw new Error(`${ctx}: "migrations_dir" ("${normalizedDir}") must stay within app/`);
        }
        migrationsDir = normalizedDir;
      }

      return {
        binding,
        database_name: databaseName,
        database_id: databaseId,
        ...(migrationsDir ? { migrations_dir: migrationsDir } : {}),
      };
    });
  }

  let services: WranglerServiceBinding[] | undefined;
  if (raw.services !== undefined) {
    if (!Array.isArray(raw.services)) {
      throw new Error('wrangler.yaml: "services" must be an array');
    }
    services = raw.services.map((item, index) => {
      if (!isRecord(item)) {
        throw new Error(`wrangler.yaml: services[${index}] must be an object`);
      }
      return {
        binding: requireNonEmptyString(item, "binding", `wrangler.yaml.services[${index}]`),
        service: requireNonEmptyString(item, "service", `wrangler.yaml.services[${index}]`),
      };
    });
  }

  let observability: WranglerObservabilityConfig | undefined;
  if (raw.observability !== undefined) {
    if (!isRecord(raw.observability) || typeof raw.observability.enabled !== "boolean") {
      throw new Error('wrangler.yaml: "observability.enabled" must be a boolean');
    }
    observability = { enabled: raw.observability.enabled };
  }

  let vars: Record<string, string> | undefined;
  if (raw.vars !== undefined) {
    if (!isRecord(raw.vars)) {
      throw new Error('wrangler.yaml: "vars" must be a string map');
    }
    vars = {};
    for (const [key, value] of Object.entries(raw.vars)) {
      if (FORBIDDEN_SECRET_KEY_PATTERN.test(key)) {
        throw new Error(
          `wrangler.yaml.vars: key "${key}" looks like a secret and is forbidden in wrangler.yaml`,
        );
      }
      if (typeof value !== "string") {
        throw new Error(`wrangler.yaml.vars.${key} must be a string`);
      }
      vars[key] = value;
    }
  }

  let schema: string | undefined;
  if (raw.$schema !== undefined) {
    if (typeof raw.$schema !== "string" || raw.$schema.trim().length === 0) {
      throw new Error('wrangler.yaml: "$schema" must be a non-empty string when specified');
    }
    schema = raw.$schema.trim();
  }

  return {
    ...(schema ? { $schema: schema } : {}),
    name,
    main,
    compatibility_date: compatibilityDate,
    compatibility_flags: compatibilityFlags,
    assets,
    ...(d1Databases ? { d1_databases: d1Databases } : {}),
    ...(services ? { services } : {}),
    ...(observability ? { observability } : {}),
    ...(vars ? { vars } : {}),
  };
}

interface D1RemoteOverrideInput {
  readonly binding?: string;
  readonly databaseId?: string;
  readonly databaseName?: string;
}

export function loadValidatedWranglerYaml(yamlPath: string): WranglerConfig {
  const yamlSource = readFileSync(yamlPath, "utf8");
  return validateWranglerConfig(Bun.YAML.parse(yamlSource));
}

export function applyD1RemoteOverrides(
  config: WranglerConfig,
  override: D1RemoteOverrideInput,
): WranglerConfig {
  const rawId = override.databaseId?.trim() ?? "";
  const rawName = override.databaseName?.trim() ?? "";
  if (!rawId && !rawName) {
    return config;
  }
  if (!rawId) {
    throw new Error(
      "CLOUDFLARE_D1_DATABASE_ID is required when CLOUDFLARE_D1_DATABASE_NAME is specified",
    );
  }
  if (!D1_DATABASE_ID_PATTERN.test(rawId)) {
    throw new Error(`Invalid CLOUDFLARE_D1_DATABASE_ID ("${rawId}"): expected UUID format`);
  }
  if (rawName && !D1_DATABASE_NAME_PATTERN.test(rawName)) {
    throw new Error(`Invalid CLOUDFLARE_D1_DATABASE_NAME ("${rawName}")`);
  }

  const targetBinding = (override.binding?.trim() || "DB").toUpperCase();
  const databases = config.d1_databases ?? [];
  const hasTarget = databases.some((entry) => entry.binding === targetBinding);
  if (!hasTarget) {
    throw new Error(
      `Cannot apply D1 override: binding "${targetBinding}" is not defined in app/wrangler.yaml`,
    );
  }

  return {
    ...config,
    d1_databases: databases.map((entry) =>
      entry.binding === targetBinding
        ? {
            ...entry,
            database_id: rawId,
            ...(rawName ? { database_name: rawName } : {}),
          }
        : entry,
    ),
  };
}

export function renderWranglerJsonc(config: WranglerConfig): string {
  const header = [
    "// GENERATED FILE - DO NOT EDIT MANUALLY OR COMMIT TO GIT.",
    "// Edit app/wrangler.yaml and run `bun run config:generate` in app/.",
  ].join("\n");
  return `${header}\n${JSON.stringify(config, null, 2)}\n`;
}

export function shouldIncludeBundleFile(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, "/");
  if (normalized === "README.md") {
    return false;
  }
  if (normalized.endsWith(".map")) {
    return false;
  }
  return true;
}

export const CLOUDFLARE_MODULE_CONTROL_FILES = ["_headers", "_redirects"] as const;

const CLOUDFLARE_MODULE_CONTROL_FILE_SET = new Set<string>(CLOUDFLARE_MODULE_CONTROL_FILES);
const CLOUDFLARE_ASSET_CONTROL_FILES = new Set<string>([
  ...CLOUDFLARE_MODULE_CONTROL_FILES,
  ".assetsignore",
]);

export function isCloudflareAssetControlFile(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
  return CLOUDFLARE_ASSET_CONTROL_FILES.has(normalized);
}

export function classifyWorkerModuleContentType(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  if (CLOUDFLARE_MODULE_CONTROL_FILE_SET.has(normalized)) {
    return "text/plain";
  }
  const lower = normalized.toLowerCase();
  if (lower.endsWith(".mjs") || lower.endsWith(".js")) {
    return "application/javascript+module";
  }
  if (lower.endsWith(".cjs")) {
    return "application/javascript";
  }
  if (lower.endsWith(".wasm")) {
    return "application/wasm";
  }
  if (lower.endsWith(".json")) {
    return "application/json";
  }
  if (lower.endsWith(".txt") || lower.endsWith(".html") || lower.endsWith(".css")) {
    return "text/plain";
  }
  return "application/octet-stream";
}
