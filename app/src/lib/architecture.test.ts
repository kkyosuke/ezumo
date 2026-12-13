import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const SRC_DIR = resolve(import.meta.dir, "..");
const transpiler = new Bun.Transpiler({ loader: "tsx" });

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

function stripLeadingComments(source: string): string {
  let rest = source.trimStart();
  while (true) {
    if (rest.startsWith("//")) {
      const nl = rest.indexOf("\n");
      rest = nl === -1 ? "" : rest.slice(nl + 1).trimStart();
    } else if (rest.startsWith("/*")) {
      const end = rest.indexOf("*/");
      rest = end === -1 ? "" : rest.slice(end + 2).trimStart();
    } else {
      break;
    }
  }
  return rest;
}

function stripAllComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function resolveLayerOfSpecifier(filePath: string, spec: string): string | null {
  if (spec.startsWith("node:")) {
    return "node";
  }
  if (spec.startsWith("@/")) {
    const firstSeg = spec.slice(2).split("/")[0] ?? "";
    return firstSeg || null;
  }
  if (spec.startsWith(".")) {
    const target = resolve(dirname(filePath), spec);
    const rel = relative(SRC_DIR, target).replace(/\\/g, "/");
    if (!rel.startsWith("..")) {
      return rel.split("/")[0] ?? null;
    }
  }
  return null;
}

function scanAllImports(filePath: string, content: string): readonly string[] {
  const scanned = transpiler.scanImports(content).map((imp) => imp.path);
  return scanned;
}

describe("clean architecture boundaries", () => {
  const files = collectSourceFiles(SRC_DIR);

  test("src/lib/ never imports node:* or higher layers (alias or relative)", () => {
    const libFiles = files.filter((f) => relative(SRC_DIR, f).startsWith("lib/"));
    const forbidden = new Set(["node", "server", "components", "features", "app"]);
    for (const file of libFiles) {
      const content = readFileSync(file, "utf8");
      for (const spec of scanAllImports(file, content)) {
        const targetLayer = resolveLayerOfSpecifier(file, spec);
        expect(targetLayer !== null && forbidden.has(targetLayer)).toBe(false);
      }
    }
  });

  test("src/components/ never imports features/, server/, or app/ (alias or relative)", () => {
    const compFiles = files.filter((f) => relative(SRC_DIR, f).startsWith("components/"));
    const forbidden = new Set(["server", "features", "app"]);
    for (const file of compFiles) {
      const content = readFileSync(file, "utf8");
      for (const spec of scanAllImports(file, content)) {
        const targetLayer = resolveLayerOfSpecifier(file, spec);
        expect(targetLayer !== null && forbidden.has(targetLayer)).toBe(false);
      }
    }
  });

  test("src/features/ never imports app/ (alias or relative)", () => {
    const featFiles = files.filter((f) => relative(SRC_DIR, f).startsWith("features/"));
    for (const file of featFiles) {
      const content = readFileSync(file, "utf8");
      for (const spec of scanAllImports(file, content)) {
        expect(resolveLayerOfSpecifier(file, spec)).not.toBe("app");
      }
    }
  });

  test("use client modules (even with leading comments) never import server/", () => {
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const head = stripLeadingComments(content);
      if (!head.startsWith('"use client"') && !head.startsWith("'use client'")) {
        continue;
      }
      for (const spec of scanAllImports(file, content)) {
        expect(resolveLayerOfSpecifier(file, spec)).not.toBe("server");
      }
    }
  });

  test("every use server module invokes assertSamePageAction outside comments", () => {
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const head = stripLeadingComments(content);
      if (!head.startsWith('"use server"') && !head.startsWith("'use server'")) {
        continue;
      }
      const executableCode = stripAllComments(content);
      expect(/\bassertSamePageAction\s*\(/.test(executableCode)).toBe(true);
    }
  });
});
