import { resolve } from "node:path";
import * as cloudflare from "@pulumi/cloudflare";
import * as pulumi from "@pulumi/pulumi";
import * as random from "@pulumi/random";
import {
  isHostnameWithinZone,
  loadBundleManifest,
  loadWranglerRuntimeContract,
} from "./src/runtime-contract";

const config = new pulumi.Config();
const environment = config.require("environment");
const deployWorker = config.getBoolean("deployWorker") ?? true;
const workerName = config.require("workerName");
const customDomain = config.require("customDomain");
const zoneName = config.require("zoneName");
const siteUrl = config.require("siteUrl");
const d1DatabaseName = config.require("d1DatabaseName");
const accountId = config.require("accountId");
const zoneId = config.require("zoneId");

if (!isHostnameWithinZone(customDomain, zoneName)) {
  throw new Error(`customDomain "${customDomain}" must belong to zone "${zoneName}"`);
}

const isPrd = environment === "prd";
const appDir = resolve(__dirname, "..", "..", "app");
const contract = loadWranglerRuntimeContract(appDir);

const d1 = new cloudflare.D1Database(
  `${workerName}-db`,
  {
    accountId,
    name: d1DatabaseName,
    primaryLocationHint: "apac",
  },
  { protect: isPrd },
);

const generatedActionSecret = isPrd
  ? undefined
  : new random.RandomBytes(`${workerName}-action-secret`, { length: 32 });
const generatedAuthSecret = isPrd
  ? undefined
  : new random.RandomBytes(`${workerName}-auth-secret`, { length: 32 });

const gameActionSecret =
  config.getSecret("gameActionSecret") ??
  (generatedActionSecret ? generatedActionSecret.hex : config.requireSecret("gameActionSecret"));

const betterAuthSecret =
  config.getSecret("betterAuthSecret") ??
  (generatedAuthSecret ? generatedAuthSecret.hex : config.requireSecret("betterAuthSecret"));

const worker = new cloudflare.Worker(
  `${workerName}-worker`,
  {
    accountId,
    name: workerName,
    subdomain: { enabled: false },
    observability: { enabled: true },
  },
  { protect: isPrd },
);

export const d1DatabaseId = d1.id;
export const d1Name = d1.name;
export const workerResourceName = worker.name;
export const publicSiteUrl = siteUrl;

if (deployWorker) {
  const manifest = loadBundleManifest(appDir);

  const version = new cloudflare.WorkerVersion(`${workerName}-version`, {
    accountId,
    workerId: worker.id,
    mainModule: manifest.mainModule,
    compatibilityDate: contract.compatibilityDate,
    compatibilityFlags: [...contract.compatibilityFlags],
    assets: {
      directory: resolve(appDir, manifest.uploadAssetsDirectory),
    },
    modules: manifest.modules.map((mod) => ({
      name: mod.name,
      contentFile: resolve(appDir, mod.relativePath),
      contentType: mod.contentType,
    })),
    bindings: [
      { type: "assets", name: contract.assetsBinding },
      { type: "d1", name: contract.d1Binding, id: d1.id },
      { type: "service", name: contract.selfServiceBinding, service: workerName },
      { type: "plain_text", name: "NEXT_PUBLIC_SITE_URL", text: siteUrl },
      { type: "plain_text", name: "BETTER_AUTH_URL", text: siteUrl },
      { type: "secret_text", name: "GAME_ACTION_SECRET", text: gameActionSecret },
      { type: "secret_text", name: "BETTER_AUTH_SECRET", text: betterAuthSecret },
    ],
  });

  const deployment = new cloudflare.WorkersDeployment(`${workerName}-deployment`, {
    accountId,
    scriptName: worker.name,
    strategy: "percentage",
    versions: [{ percentage: 100, versionId: version.id }],
  });

  const customDomainResource = new cloudflare.WorkersCustomDomain(
    `${workerName}-domain`,
    {
      accountId,
      zoneId,
      hostname: customDomain,
      service: worker.name,
    },
    { dependsOn: [deployment], deleteBeforeReplace: true },
  );
  void customDomainResource;
}
