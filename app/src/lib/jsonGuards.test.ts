import { describe, expect, test } from "bun:test";
import { isPlainRecord, readTrimmedString } from "./jsonGuards";

describe("jsonGuards", () => {
  test("detects plain records and rejects arrays, primitives, and class instances", () => {
    expect(isPlainRecord({ a: 1 })).toBe(true);
    expect(isPlainRecord(Object.create(null))).toBe(true);
    expect(isPlainRecord(null)).toBe(false);
    expect(isPlainRecord([])).toBe(false);
    expect(isPlainRecord("x")).toBe(false);
    expect(isPlainRecord(new Date())).toBe(false);
  });

  test("reads trimmed bounded non-empty strings", () => {
    expect(readTrimmedString("  まるまる山  ", 10)).toBe("まるまる山");
    expect(readTrimmedString("   ", 10)).toBeNull();
    expect(readTrimmedString("123456", 5)).toBeNull();
    expect(readTrimmedString(123, 5)).toBeNull();
  });
});
