import { normalizeHttpOrigin, resolveSiteOrigin } from "@/lib/siteUrl";

export interface HeaderReader {
  get(name: string): string | null;
}

const VALID_HOST_PATTERN = /^[a-z0-9.-]+(?::\d{1,5})?$|^\[[0-9a-f:]+\](?::\d{1,5})?$/i;

function firstHeaderValue(value: string | null): string {
  if (!value) {
    return "";
  }
  return value.split(",")[0]?.trim() ?? "";
}

function isLoopbackHost(host: string): boolean {
  const lower = host.toLowerCase();
  return (
    lower === "localhost" ||
    lower.startsWith("localhost:") ||
    lower === "127.0.0.1" ||
    lower.startsWith("127.0.0.1:") ||
    lower === "[::1]" ||
    lower.startsWith("[::1]:")
  );
}

export function resolveRequestOriginFromHeaders(
  headerStore: HeaderReader,
  configuredSiteOrigin: string | undefined = resolveSiteOrigin(),
): string | null {
  const hostHeader = firstHeaderValue(headerStore.get("host"));
  const forwardedHost = firstHeaderValue(headerStore.get("x-forwarded-host"));

  if (hostHeader && forwardedHost && hostHeader.toLowerCase() !== forwardedHost.toLowerCase()) {
    return null;
  }

  const rawHost = hostHeader || (configuredSiteOrigin ? forwardedHost : "");
  if (!rawHost) {
    return configuredSiteOrigin ?? null;
  }
  if (!VALID_HOST_PATTERN.test(rawHost)) {
    return null;
  }

  const rawProto = firstHeaderValue(headerStore.get("x-forwarded-proto")).toLowerCase();
  const proto =
    rawProto === "http" || rawProto === "https"
      ? rawProto
      : isLoopbackHost(rawHost)
        ? "http"
        : "https";

  const derivedOrigin = normalizeHttpOrigin(`${proto}://${rawHost}`);
  if (!derivedOrigin) {
    return null;
  }

  if (configuredSiteOrigin && derivedOrigin !== configuredSiteOrigin) {
    return null;
  }

  return derivedOrigin;
}
