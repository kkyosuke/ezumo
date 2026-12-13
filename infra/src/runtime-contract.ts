import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { parse as parseYaml } from "yaml";

export type DeployEnvironment = "dev" | "prd";

export interface WranglerAssetsRuntimeConfig {
  readonly htmlHandling?: string;
  readonly notFoundHandling?: string;
  readonly runWorkerFirst?: boolean | readonly string[];
}

export interface RuntimeContract {
  readonly compatibilityDate: string;
  readonly compatibilityFlags: readonly string[];
  readonly assetsBinding: string;
  readonly assetsConfig?: WranglerAssetsRuntimeConfig;
  readonly d1Binding: string;
  readonly selfServiceBinding: string;
}

export interface BundleManifest {
  readonly mainModule: string;
  readonly assetsDirectory: string;
  readonly uploadAssetsDirectory: string;
  readonly modules: readonly {
    readonly name: string;
    readonly relativePath: string;
    readonly contentType: string;
  }[];
}

export function resolveRepoAppDir(cwd: string = process.cwd()): string {
  const candidates = [
    resolve(cwd, "..", "app"),
    resolve(cwd, "..", "..", "app"),
    resolve(cwd, "app"),
  ];
  for (const candidate of candidates) {
    if (existsSync(resolve(candidate, "wrangler.yaml"))) {
      return candidate;
    }
  }
  throw new Error(`Could not locate app/wrangler.yaml relative to working directory "${cwd}"`);
}

export function validateDeployEnvironment(rawEnv: string, stackName?: string): DeployEnvironment {
  const normalized = rawEnv.trim();
  if (normalized !== "dev" && normalized !== "prd") {
    throw new Error(`Unsupported environment "${rawEnv}": expected "dev" or "prd"`);
  }
  if (stackName && stackName !== normalized) {
    throw new Error(
      `Pulumi stack "${stackName}" does not match configured environment "${normalized}"`,
    );
  }
  return normalized;
}

export function isHostnameWithinZone(hostname: string, zoneName: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/\.$/, "");
  const z = zoneName.trim().toLowerCase().replace(/\.$/, "");
  if (!h || !z) {
    return false;
  }
  return h === z || h.endsWith(`.${z}`);
}

export function assertSiteUrlMatchesCustomDomain(siteUrl: string, customDomain: string): string {
  const expected = `https://${customDomain.trim().toLowerCase().replace(/\.$/, "")}`;
  const normalized = siteUrl.trim().replace(/\/+$/, "").toLowerCase();
  if (normalized !== expected) {
    throw new Error(`siteUrl "${siteUrl}" must strictly match "${expected}"`);
  }
  return expected;
}

function assertPathInsideDir(baseDir: string, relPath: string, label: string): string {
  if (!relPath || isAbsolute(relPath) || relPath.includes("\\")) {
    throw new Error(`${label} ("${relPath}") must be a relative POSIX path inside app/`);
  }
  const resolved = resolve(baseDir, relPath);
  const rel = relative(baseDir, resolved);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`${label} ("${relPath}") escapes app directory`);
  }
  return resolved;
}

export function loadWranglerRuntimeContract(appDir: string): RuntimeContract {
  const yamlPath = resolve(appDir, "wrangler.yaml");
  const raw = parseYaml(readFileSync(yamlPath, "utf8")) as Record<string, unknown>;
  const compatibilityDate = String(raw.compatibility_date ?? "");
  const compatibilityFlags = Array.isArray(raw.compatibility_flags)
    ? raw.compatibility_flags.map((f) => String(f))
    : [];
  const assets = (raw.assets ?? {}) as Record<string, unknown>;
  const d1List = Array.isArray(raw.d1_databases)
    ? (raw.d1_databases as Record<string, unknown>[])
    : [];
  const services = Array.isArray(raw.services) ? (raw.services as Record<string, unknown>[]) : [];

  if (!/^\d{4}-\d{2}-\d{2}$/.test(compatibilityDate)) {
    throw new Error("Invalid compatibility_date in app/wrangler.yaml");
  }
  if (!compatibilityFlags.includes("nodejs_compat")) {
    throw new Error("app/wrangler.yaml must include nodejs_compat");
  }
  const assetsBinding = String(assets.binding ?? "");
  const d1Binding = String(d1List[0]?.binding ?? "");
  const selfServiceBinding = String(services[0]?.binding ?? "");
  if (!assetsBinding || !d1Binding || !selfServiceBinding) {
    throw new Error("Missing required ASSETS, DB, or WORKER_SELF_REFERENCE binding");
  }

  const notFoundHandling =
    typeof assets.not_found_handling === "string" ? assets.not_found_handling.trim() : undefined;
  if (notFoundHandling === "single-page-application") {
    throw new Error('wrangler.yaml.assets: "single-page-application" is forbidden');
  }
  const htmlHandling =
    typeof assets.html_handling === "string" ? assets.html_handling.trim() : undefined;
  const runWorkerFirst =
    typeof assets.run_worker_first === "boolean"
      ? assets.run_worker_first
      : Array.isArray(assets.run_worker_first)
        ? assets.run_worker_first.map((x) => String(x))
        : undefined;

  const hasAssetsConfig =
    htmlHandling !== undefined || notFoundHandling !== undefined || runWorkerFirst !== undefined;

  return {
    compatibilityDate,
    compatibilityFlags,
    assetsBinding,
    ...(hasAssetsConfig
      ? {
          assetsConfig: {
            ...(htmlHandling ? { htmlHandling } : {}),
            ...(notFoundHandling ? { notFoundHandling } : {}),
            ...(runWorkerFirst !== undefined ? { runWorkerFirst } : {}),
          },
        }
      : {}),
    d1Binding,
    selfServiceBinding,
  };
}

export function loadBundleManifest(appDir: string): BundleManifest {
  const manifestPath = resolve(appDir, ".open-next", "bundle-manifest.json");
  const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as BundleManifest;
  if (
    !parsed.mainModule ||
    !parsed.uploadAssetsDirectory ||
    !Array.isArray(parsed.modules) ||
    parsed.modules.length === 0
  ) {
    throw new Error("Malformed bundle-manifest.json; run `bun run build:worker` in app/ first");
  }

  const resolvedUploadDir = assertPathInsideDir(
    appDir,
    parsed.uploadAssetsDirectory,
    "uploadAssetsDirectory",
  );
  if (!existsSync(resolvedUploadDir) || !statSync(resolvedUploadDir).isDirectory()) {
    throw new Error(`Upload assets directory does not exist: ${resolvedUploadDir}`);
  }

  for (const mod of parsed.modules) {
    const modPath = assertPathInsideDir(appDir, mod.relativePath, `module "${mod.name}"`);
    if (!existsSync(modPath) || !statSync(modPath).isFile()) {
      throw new Error(`Bundle module file does not exist: ${modPath}`);
    }
  }

  return parsed;
}
