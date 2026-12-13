import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const SRC_DIR = resolve(import.meta.dir, "..");

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      collectSourceFiles(full, acc);
    } else if ((entry.endsWith(".ts") || entry.endsWith(".tsx")) && !entry.includes(".test.")) {
      acc.push(full);
    }
  }
  return acc;
}

function extractImports(content: string): string[] {
  const results: string[] = [];
  const regex = /(?:import|export)\s+[^'"]*?from\s+["']([^"']+)["']/g;
  for (const match of content.matchAll(regex)) {
    if (match[1]) {
      results.push(match[1]);
    }
  }
  return results;
}

describe("clean architecture boundaries", () => {
  const files = collectSourceFiles(SRC_DIR);

  test("src/lib/ never imports node:* or higher layers", () => {
    const libFiles = files.filter((f) => relative(SRC_DIR, f).startsWith("lib/"));
    for (const file of libFiles) {
      const content = readFileSync(file, "utf8");
      const imports = extractImports(content);
      for (const spec of imports) {
        expect(spec.startsWith("node:")).toBe(false);
        expect(spec.startsWith("@/server")).toBe(false);
        expect(spec.startsWith("@/components")).toBe(false);
        expect(spec.startsWith("@/features")).toBe(false);
        expect(spec.startsWith("@/app")).toBe(false);
      }
    }
  });

  test("src/components/ never imports features/, server/, or app/", () => {
    const compFiles = files.filter((f) => relative(SRC_DIR, f).startsWith("components/"));
    for (const file of compFiles) {
      const content = readFileSync(file, "utf8");
      const imports = extractImports(content);
      for (const spec of imports) {
        expect(spec.startsWith("@/server")).toBe(false);
        expect(spec.startsWith("@/features")).toBe(false);
        expect(spec.startsWith("@/app")).toBe(false);
      }
    }
  });

  test("use client modules never import @/server/*", () => {
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const trimmed = content.trimStart();
      if (!trimmed.startsWith('"use client"') && !trimmed.startsWith("'use client'")) {
        continue;
      }
      const imports = extractImports(content);
      for (const spec of imports) {
        expect(spec.startsWith("@/server")).toBe(false);
      }
    }
  });

  test("every use server module enforces assertSamePageAction", () => {
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const trimmed = content.trimStart();
      if (!trimmed.startsWith('"use server"') && !trimmed.startsWith("'use server'")) {
        continue;
      }
      expect(content).toContain("assertSamePageAction");
    }
  });
});
