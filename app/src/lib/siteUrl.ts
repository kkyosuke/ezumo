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

export function normalizePublicUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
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
  const cleanPath = normalizePagePath(parsed.pathname) || "/";
  return `${parsed.origin}${cleanPath}`;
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

export function buildMatchUrl(matchId: string, origin?: string): string {
  const safeId = encodeURIComponent(matchId.trim());
  return buildPublicUrl(`/battle/${safeId}`, origin);
}

export function buildHomeOgImageUrl(origin?: string): string {
  return buildPublicUrl("/og-home.png", origin);
}

export function buildRikishiOgImageUrl(rikishiId: string, origin?: string): string {
  const safeId = encodeURIComponent(rikishiId.trim());
  return buildPublicUrl(`/og/${safeId}.png`, origin);
}

export function buildMatchOgImageUrl(matchId: string, origin?: string): string {
  const safeId = encodeURIComponent(matchId.trim());
  return buildPublicUrl(`/og/match/${safeId}.png`, origin);
}

/**
 * Computes X weighted text length (ASCII=1, non-ASCII/emoji=2; URL weight is counted separately
 * as 23 by X).
 */
export function computeXWeightedLength(text: string): number {
  let weight = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    weight += code <= 0x7f ? 1 : 2;
  }
  return weight;
}

/**
 * Builds a sanitized `https://x.com/intent/post` URL, stripping query strings and fragments from
 * `options.url` so session/PII query parameters can never leak into social shares.
 */
export function buildXShareIntentUrl(options: {
  readonly text: string;
  readonly url: string;
  readonly hashtags?: readonly string[];
}): string {
  const safeUrl = normalizePublicUrl(options.url) ?? DEFAULT_LOCAL_SITE_ORIGIN;
  const trimmedText = options.text.trim();
  const params = new URLSearchParams();
  params.set("text", trimmedText);
  params.set("url", safeUrl);
  const cleanTags = (options.hashtags ?? [])
    .map((tag) => tag.replace(/^#/, "").trim())
    .filter((tag) => tag.length > 0);
  if (cleanTags.length > 0) {
    params.set("hashtags", cleanTags.join(","));
  }
  return `https://x.com/intent/post?${params.toString()}`;
}

/**
 * Validates OAuth redirect URLs returned by Better Auth social sign-in to prevent open redirects.
 * Allows only `https://accounts.google.com/...` (no credentials) or same-origin `/api/auth/...`.
 */
export function isSafeGoogleOAuthRedirectUrl(rawUrl: string, currentOrigin?: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  if (parsed.protocol === "https:" && parsed.hostname.toLowerCase() === "accounts.google.com") {
    return true;
  }
  const normalizedOrigin = currentOrigin ? normalizeHttpOrigin(currentOrigin) : null;
  if (
    normalizedOrigin &&
    parsed.origin === normalizedOrigin &&
    parsed.pathname.startsWith("/api/auth/")
  ) {
    return true;
  }
  return false;
}
