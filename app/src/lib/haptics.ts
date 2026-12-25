export type SumoHapticKind = "tap" | "nokotta" | "heavyClash" | "finish" | "kinboshi";

const HAPTIC_PATTERNS: Readonly<Record<SumoHapticKind, number | number[]>> = {
  tap: 10,
  nokotta: 18,
  heavyClash: 24,
  finish: [20, 35, 40],
  kinboshi: [24, 35, 28, 35, 65],
};

/**
 * Triggers gentle mobile haptic vibration where supported, silently no-oping on desktop,
 * unsupported browsers, hidden tabs, or when `prefers-reduced-motion: reduce` is enabled.
 */
export function triggerSumoHaptic(kind: SumoHapticKind): boolean {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return false;
  }
  if (typeof document !== "undefined" && document.hidden) {
    return false;
  }
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return false;
  }
  try {
    return Boolean(navigator.vibrate(HAPTIC_PATTERNS[kind]));
  } catch {
    return false;
  }
}
