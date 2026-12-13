import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";

export interface RuntimeContract {
  readonly compatibilityDate: string;
  readonly compatibilityFlags: readonly string[];
  readonly assetsBinding: string;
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

export function isHostnameWithinZone(hostname: string, zoneName: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/\.$/, "");
  const z = zoneName.trim().toLowerCase().replace(/\.$/, "");
  if (!h || !z) {
    return false;
  }
  return h === z || h.endsWith(`.${z}`);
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

  return {
    compatibilityDate,
    compatibilityFlags,
    assetsBinding,
    d1Binding,
    selfServiceBinding,
  };
}

export function loadBundleManifest(appDir: string): BundleManifest {
  const manifestPath = resolve(appDir, ".open-next", "bundle-manifest.json");
  const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as BundleManifest;
  if (!parsed.mainModule || !parsed.uploadAssetsDirectory || !Array.isArray(parsed.modules)) {
    throw new Error("Malformed bundle-manifest.json; run `bun run build:worker` in app/ first");
  }
  return parsed;
}
