import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import {
  classifyWorkerModuleContentType,
  CLOUDFLARE_MODULE_CONTROL_FILES,
  isCloudflareAssetControlFile,
  loadValidatedWranglerYaml,
  shouldIncludeBundleFile,
} from "./wrangler-config";

const appDir = resolve(import.meta.dir, "..");
const wranglerYamlPath = resolve(appDir, "wrangler.yaml");
const openNextDir = resolve(appDir, ".open-next");
const bundleDir = resolve(openNextDir, "bundle");
const uploadAssetsDirRel = ".open-next/assets-upload";
const uploadAssetsDir = resolve(appDir, uploadAssetsDirRel);
const manifestPath = resolve(openNextDir, "bundle-manifest.json");

interface BundleModuleEntry {
  readonly name: string;
  readonly relativePath: string;
  readonly contentType: string;
}

function collectFiles(rootDir: string, currentDir: string, acc: string[]): void {
  const entries = readdirSync(currentDir).toSorted();
  for (const entry of entries) {
    const fullPath = join(currentDir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      collectFiles(rootDir, fullPath, acc);
    } else if (stats.isFile()) {
      const relPath = relative(rootDir, fullPath).split("\\").join("/");
      if (!shouldIncludeBundleFile(relPath)) {
        continue;
      }
      acc.push(relPath);
    }
  }
}

function stageUploadAssetsDirectory(
  sourceRoot: string,
  currentDir: string,
  destRoot: string,
): void {
  mkdirSync(destRoot, { recursive: true });
  const entries = readdirSync(currentDir).toSorted();
  for (const entry of entries) {
    const srcPath = join(currentDir, entry);
    const relPath = relative(sourceRoot, srcPath).split("\\").join("/");
    if (isCloudflareAssetControlFile(relPath)) {
      continue;
    }
    const stats = statSync(srcPath);
    const destPath = join(destRoot, relPath);
    if (stats.isDirectory()) {
      stageUploadAssetsDirectory(sourceRoot, srcPath, destRoot);
    } else if (stats.isFile()) {
      mkdirSync(dirname(destPath), { recursive: true });
      copyFileSync(srcPath, destPath);
    }
  }
}

function main(): void {
  const wranglerConfig = loadValidatedWranglerYaml(wranglerYamlPath);

  if (existsSync(bundleDir)) {
    rmSync(bundleDir, { recursive: true, force: true });
  }
  if (existsSync(uploadAssetsDir)) {
    rmSync(uploadAssetsDir, { recursive: true, force: true });
  }
  if (existsSync(manifestPath)) {
    rmSync(manifestPath, { force: true });
  }

  const assetsDirectoryRel = wranglerConfig.assets.directory;
  const resolvedAssetsDir = resolve(appDir, assetsDirectoryRel);
  if (!existsSync(resolvedAssetsDir) || !statSync(resolvedAssetsDir).isDirectory()) {
    throw new Error(
      `Static assets directory "${assetsDirectoryRel}" not found at ${resolvedAssetsDir}. Run opennextjs-cloudflare build first.`,
    );
  }

  const wranglerBin = resolve(appDir, "node_modules", ".bin", "wrangler");
  if (!existsSync(wranglerBin)) {
    throw new Error(`Local wrangler binary not found at ${wranglerBin}. Run bun install first.`);
  }

  const proc = Bun.spawnSync(
    [wranglerBin, "deploy", "--dry-run", "--outdir", ".open-next/bundle"],
    {
      cwd: appDir,
      stdout: "inherit",
      stderr: "inherit",
      env: {
        ...process.env,
        CLOUDFLARE_API_TOKEN: "",
        CLOUDFLARE_ACCOUNT_ID: "",
      },
    },
  );

  if (proc.exitCode !== 0) {
    throw new Error(`Local Wrangler bundle failed with exit code ${proc.exitCode}`);
  }

  const files: string[] = [];
  collectFiles(bundleDir, bundleDir, files);
  if (files.length === 0) {
    throw new Error("Local Wrangler bundle produced zero files in .open-next/bundle");
  }

  const mainModule =
    files.find((f) => f === "worker.js") ??
    files.find((f) => f.endsWith("worker.js")) ??
    files.find((f) => f.endsWith(".js") || f.endsWith(".mjs"));

  if (!mainModule) {
    throw new Error("Could not locate main JS module inside .open-next/bundle");
  }

  stageUploadAssetsDirectory(resolvedAssetsDir, resolvedAssetsDir, uploadAssetsDir);
  const openNextCacheDir = join(openNextDir, "cache");
  if (existsSync(openNextCacheDir) && statSync(openNextCacheDir).isDirectory()) {
    const stagedStaticCacheDir = join(uploadAssetsDir, "cdn-cgi", "_next_cache");
    if (!existsSync(stagedStaticCacheDir) || !statSync(stagedStaticCacheDir).isDirectory()) {
      throw new Error(
        `OpenNext cache directory exists at ${openNextDir}, but ${stagedStaticCacheDir} was not populated. Run \`opennextjs-cloudflare populateCache local\` before bundling.`,
      );
    }
  }
  for (const controlFile of CLOUDFLARE_MODULE_CONTROL_FILES) {
    const srcControl = join(resolvedAssetsDir, controlFile);
    if (existsSync(srcControl) && statSync(srcControl).isFile()) {
      copyFileSync(srcControl, join(bundleDir, controlFile));
      if (!files.includes(controlFile)) {
        files.push(controlFile);
      }
    }
  }

  const modules: BundleModuleEntry[] = files.map((filePath) => ({
    name: filePath,
    relativePath: `.open-next/bundle/${filePath}`,
    contentType: classifyWorkerModuleContentType(filePath),
  }));

  const manifest = {
    mainModule,
    assetsDirectory: assetsDirectoryRel,
    uploadAssetsDirectory: uploadAssetsDirRel,
    modules,
  };

  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(
    `Wrote local Worker bundle manifest (${modules.length} module(s), main=${mainModule}, uploadAssets=${uploadAssetsDirRel}) to ${manifestPath}`,
  );
}

main();
