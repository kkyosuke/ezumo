import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  applyD1RemoteOverrides,
  loadValidatedWranglerYaml,
  renderWranglerJsonc,
} from "./wrangler-config";

const appDir = resolve(import.meta.dir, "..");
const yamlPath = resolve(appDir, "wrangler.yaml");
const jsoncPath = resolve(appDir, "wrangler.jsonc");

function main(): void {
  const validated = loadValidatedWranglerYaml(yamlPath);
  const resolved = applyD1RemoteOverrides(validated, {
    binding: process.env.CLOUDFLARE_D1_BINDING || process.env.D1_BINDING,
    databaseId: process.env.CLOUDFLARE_D1_DATABASE_ID,
    databaseName: process.env.CLOUDFLARE_D1_DATABASE_NAME,
  });
  const output = renderWranglerJsonc(resolved);
  writeFileSync(jsoncPath, output, "utf8");
  console.log(`Generated ${jsoncPath} from ${yamlPath}`);
}

main();
