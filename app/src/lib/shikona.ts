const PREFIXES = [
  "らくがき",
  "まるまる",
  "カミナリ",
  "えんぴつ",
  "どすこい",
  "ぐるぐる",
  "いっぽん",
  "かみさま",
  "とんとん",
  "だるま",
  "ねこパンチ",
  "つるつる",
] as const;

const SUFFIXES = ["山", "富士", "海", "丸", "関", "錦", "桜", "ノ里", "嵐", "鵬"] as const;

export const MAX_SHIKONA_LENGTH = 16;
export const MAX_AUTHOR_LENGTH = 16;
export const DEFAULT_AUTHOR_NAME = "名無しの親方";

function sanitizeDisplayText(raw: unknown, maxLength: number): string {
  if (typeof raw !== "string") {
    return "";
  }
  let cleaned = "";
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      continue;
    }
    cleaned += ch;
  }
  const normalized = cleaned.replace(/\s+/g, " ").trim();
  return Array.from(normalized).slice(0, maxLength).join("");
}

export function generateRandomShikona(seed?: number): string {
  const r1 =
    seed !== undefined ? Math.abs(Math.floor(seed)) : Math.floor(Math.random() * 1_000_000);
  const r2 =
    seed !== undefined
      ? Math.abs(Math.floor(seed * 31 + 7))
      : Math.floor(Math.random() * 1_000_000);
  const prefix = PREFIXES[r1 % PREFIXES.length] ?? "らくがき";
  const suffix = SUFFIXES[r2 % SUFFIXES.length] ?? "山";
  return `${prefix}${suffix}`;
}

export function normalizeShikona(raw: unknown, fallbackSeed?: number): string {
  const clean = sanitizeDisplayText(raw, MAX_SHIKONA_LENGTH);
  return clean.length > 0 ? clean : generateRandomShikona(fallbackSeed);
}

export function normalizeAuthorName(raw: unknown): string {
  const clean = sanitizeDisplayText(raw, MAX_AUTHOR_LENGTH);
  return clean.length > 0 ? clean : DEFAULT_AUTHOR_NAME;
}
