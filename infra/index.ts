import { resolve } from "node:path";
import * as cloudflare from "@pulumi/cloudflare";
import * as pulumi from "@pulumi/pulumi";
import * as random from "@pulumi/random";
import {
  assertSiteUrlMatchesCustomDomain,
  isHostnameWithinZone,
  loadBundleManifest,
  loadWranglerRuntimeContract,
  resolveRepoAppDir,
  validateDeployEnvironment,
} from "./src/runtime-contract";

export function createPaperSumoInfra(options?: { readonly appDir?: string }) {
  const config = new pulumi.Config("paper-sumo-infra");
  const environment = validateDeployEnvironment(config.require("environment"), pulumi.getStack());
  const deployWorker = config.getBoolean("deployWorker") ?? true;
  const workerName = config.require("workerName");
  const customDomain = config.require("customDomain");
  const zoneName = config.require("zoneName");
  const siteUrl = assertSiteUrlMatchesCustomDomain(config.require("siteUrl"), customDomain);
  const d1DatabaseName = config.require("d1DatabaseName");
  const accountId = config.require("accountId");
  const zoneId = config.require("zoneId");

  if (!isHostnameWithinZone(customDomain, zoneName)) {
    throw new Error(`customDomain "${customDomain}" must belong to zone "${zoneName}"`);
  }

  const isPrd = environment === "prd";
  const appDir = options?.appDir ?? resolveRepoAppDir(process.cwd());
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

  const explicitActionSecret = config.getSecret("gameActionSecret");
  const gameActionSecret =
    explicitActionSecret ??
    (isPrd
      ? config.requireSecret("gameActionSecret")
      : new random.RandomBytes(`${workerName}-action-secret`, { length: 32 }).hex);

  const explicitAuthSecret = config.getSecret("betterAuthSecret");
  const betterAuthSecret =
    explicitAuthSecret ??
    (isPrd
      ? config.requireSecret("betterAuthSecret")
      : new random.RandomBytes(`${workerName}-auth-secret`, { length: 32 }).hex);

  const googleClientId = config.get("googleClientId");
  const googleClientSecret = config.getSecret("googleClientSecret");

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

  let version: cloudflare.WorkerVersion | undefined;
  let deployment: cloudflare.WorkersDeployment | undefined;
  let customDomainResource: cloudflare.WorkersCustomDomain | undefined;

  if (deployWorker) {
    const manifest = loadBundleManifest(appDir);
    const bindings: cloudflare.types.input.WorkerVersionBinding[] = [
      { type: "assets", name: contract.assetsBinding },
      { type: "d1", name: contract.d1Binding, id: d1.id },
      { type: "service", name: contract.selfServiceBinding, service: workerName },
      { type: "plain_text", name: "NEXT_PUBLIC_SITE_URL", text: siteUrl },
      { type: "plain_text", name: "BETTER_AUTH_URL", text: siteUrl },
      { type: "secret_text", name: "GAME_ACTION_SECRET", text: gameActionSecret },
      { type: "secret_text", name: "BETTER_AUTH_SECRET", text: betterAuthSecret },
    ];
    if (googleClientId && googleClientSecret) {
      bindings.push(
        { type: "plain_text", name: "GOOGLE_CLIENT_ID", text: googleClientId },
        { type: "secret_text", name: "GOOGLE_CLIENT_SECRET", text: googleClientSecret },
      );
    }

    version = new cloudflare.WorkerVersion(
      `${workerName}-version`,
      {
        accountId,
        workerId: worker.id,
        mainModule: manifest.mainModule,
        compatibilityDate: contract.compatibilityDate,
        compatibilityFlags: [...contract.compatibilityFlags],
        assets: {
          directory: resolve(appDir, manifest.uploadAssetsDirectory),
          ...(contract.assetsConfig ? { config: contract.assetsConfig } : {}),
        },
        modules: manifest.modules.map((mod) => ({
          name: mod.name,
          contentFile: resolve(appDir, mod.relativePath),
          contentType: mod.contentType,
        })),
        bindings,
      },
      {
        deleteBeforeReplace: false,
        retainOnDelete: true,
        additionalSecretOutputs: ["bindings"],
      },
    );

    deployment = new cloudflare.WorkersDeployment(`${workerName}-deployment`, {
      accountId,
      scriptName: worker.name,
      strategy: "percentage",
      versions: [{ percentage: 100, versionId: version.id }],
    });

    customDomainResource = new cloudflare.WorkersCustomDomain(
      `${workerName}-domain`,
      {
        accountId,
        zoneId,
        zoneName,
        hostname: customDomain,
        service: worker.name,
        enabled: true,
      },
      { dependsOn: [deployment], deleteBeforeReplace: true },
    );
  }

  return {
    d1DatabaseId: d1.id,
    d1Name: d1.name,
    workerResourceName: worker.name,
    publicSiteUrl: siteUrl,
    version,
    deployment,
    customDomainResource,
  };
}

const isTestRunner = process.env.PAPER_SUMO_INFRA_TEST === "1";
const outputs = isTestRunner ? undefined : createPaperSumoInfra();

export const d1DatabaseId = outputs?.d1DatabaseId;
export const d1Name = outputs?.d1Name;
export const workerResourceName = outputs?.workerResourceName;
export const publicSiteUrl = outputs?.publicSiteUrl;
