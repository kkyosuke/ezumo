export const DEFAULT_LOCAL_SITE_ORIGIN = "http://127.0.0.1:8788";

export function normalizeHttpOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  return parsed.origin;
}

export function normalizePagePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/")) {
    return "";
  }
  if (trimmed.includes("\\") || trimmed.includes("?") || trimmed.includes("#")) {
    return "";
  }
  const collapsed = trimmed.replace(/\/+/g, "/");
  if (collapsed.length > 1 && collapsed.endsWith("/")) {
    return collapsed.slice(0, -1);
  }
  return collapsed;
}

export function resolveSiteOrigin(): string | undefined {
  const raw = process.env.NEXT_PUBLIC_SITE_URL;
  if (!raw) {
    return undefined;
  }
  return normalizeHttpOrigin(raw) ?? undefined;
}

export function buildPublicUrl(pagePath: string, origin?: string): string {
  const resolvedOrigin =
    (origin ? normalizeHttpOrigin(origin) : null) ??
    resolveSiteOrigin() ??
    DEFAULT_LOCAL_SITE_ORIGIN;
  const normalizedPath = normalizePagePath(pagePath) || "/";
  return `${resolvedOrigin}${normalizedPath}`;
}

export function buildChallengeUrl(rikishiId: string, origin?: string): string {
  const safeId = encodeURIComponent(rikishiId.trim());
  return buildPublicUrl(`/c/${safeId}`, origin);
}

/**
 * Computes X weighted post length (ASCII=1, non-ASCII/emoji=2, URL=23) and builds
 * a safe `https://x.com/intent/post` URL without leaking query params or PII.
 */
export function computeXWeightedLength(text: string): number {
  let weight = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    weight += code <= 0x7f ? 1 : 2;
  }
  return weight;
}

export function buildXShareIntentUrl(options: {
  readonly text: string;
  readonly url: string;
  readonly hashtags?: readonly string[];
}): string {
  const safeUrl = normalizeHttpOrigin(options.url) ? options.url : DEFAULT_LOCAL_SITE_ORIGIN;
  const trimmedText = options.text.trim();
  const params = new URLSearchParams();
  params.set("text", trimmedText);
  params.set("url", safeUrl);
  if (options.hashtags && options.hashtags.length > 0) {
    params.set(
      "hashtags",
      options.hashtags
        .map((tag) => tag.replace(/^#/, "").trim())
        .filter((tag) => tag.length > 0)
        .join(","),
    );
  }
  return `https://x.com/intent/post?${params.toString()}`;
}
