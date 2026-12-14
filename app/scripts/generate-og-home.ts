import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderHomeOgPng } from "../src/server/ogImage";

const outputPath = resolve(import.meta.dir, "../public/og-home.png");
const png = renderHomeOgPng();
writeFileSync(outputPath, png);
console.log(`Generated ${outputPath} (${png.byteLength} bytes)`);
