import { MAX_POINTS_PER_STROKE, MAX_STROKES, parseStoredStrokes } from "./inkPhysics";
import type { InkStroke, MatchMode, WeightClass } from "./types";

const DRAFT_KEY_PREFIX = "ezumo_draw_draft_v1:";

export function buildDrawDraftKey(options: {
  readonly mode: MatchMode;
  readonly targetWeightClass: WeightClass | null;
  readonly targetOpponentId: string | null;
}): string {
  return `${DRAFT_KEY_PREFIX}${options.mode}:${options.targetWeightClass ?? "auto"}:${options.targetOpponentId ?? "none"}`;
}

export function readDrawDraft(key: string): InkStroke[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) {
      return [];
    }
    const parsed = parseStoredStrokes(raw);
    return parsed.slice(0, MAX_STROKES).map((stroke) => ({
      mat: stroke.mat,
      pts: stroke.pts.slice(0, MAX_POINTS_PER_STROKE).map((pt) => [pt[0], pt[1]] as const),
    }));
  } catch {
    return [];
  }
}

export function writeDrawDraft(key: string, strokes: readonly InkStroke[]): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const valid = strokes.filter((s) => s.pts.length >= 2);
    if (valid.length === 0) {
      window.sessionStorage.removeItem(key);
      return;
    }
    window.sessionStorage.setItem(key, JSON.stringify(valid));
  } catch {
    // Ignore quota or private-mode sessionStorage errors
  }
}

export function clearDrawDraft(key: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}
