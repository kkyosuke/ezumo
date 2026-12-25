import { afterEach, describe, expect, test } from "bun:test";
import { triggerSumoHaptic } from "./haptics";

const origNavigator = globalThis.navigator;
const origDocument = globalThis.document;
const origWindow = globalThis.window;

afterEach(() => {
  Object.defineProperty(globalThis, "navigator", { value: origNavigator, configurable: true });
  Object.defineProperty(globalThis, "document", { value: origDocument, configurable: true });
  Object.defineProperty(globalThis, "window", { value: origWindow, configurable: true });
});

describe("haptics", () => {
  test("returns false safely when navigator.vibrate is unavailable", () => {
    Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
    expect(triggerSumoHaptic("tap")).toBe(false);
  });

  test("respects document.hidden and prefers-reduced-motion: reduce", () => {
    const calls: unknown[] = [];
    Object.defineProperty(globalThis, "navigator", {
      value: {
        vibrate: (pattern: unknown) => {
          calls.push(pattern);
          return true;
        },
      },
      configurable: true,
    });

    Object.defineProperty(globalThis, "document", {
      value: { hidden: true },
      configurable: true,
    });
    expect(triggerSumoHaptic("nokotta")).toBe(false);
    expect(calls.length).toBe(0);

    Object.defineProperty(globalThis, "document", {
      value: { hidden: false },
      configurable: true,
    });
    Object.defineProperty(globalThis, "window", {
      value: {
        matchMedia: () => ({ matches: true }),
      },
      configurable: true,
    });
    expect(triggerSumoHaptic("finish")).toBe(false);
    expect(calls.length).toBe(0);

    Object.defineProperty(globalThis, "window", {
      value: {
        matchMedia: () => ({ matches: false }),
      },
      configurable: true,
    });
    expect(triggerSumoHaptic("kinboshi")).toBe(true);
    expect(calls).toEqual([[24, 35, 28, 35, 65]]);
  });
});
