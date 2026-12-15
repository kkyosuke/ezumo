export const NAV_START_EVENT = "ezumo:navigation-start";
export const NAV_END_EVENT = "ezumo:navigation-end";

export interface NavigationStartDetail {
  readonly label?: string;
}

export interface InternalNavigationCheckInput {
  readonly hrefAttr: string | null;
  readonly resolvedHref: string;
  readonly targetAttr: string;
  readonly hasDownload: boolean;
  readonly ariaDisabled: string | null;
  readonly currentHref: string;
  readonly currentRouteKey: string;
}

/**
 * Normalizes pathname + URLSearchParams into a single canonical route key so both
 * `usePathname()`/`useSearchParams()` and anchor destination URLs compare identically
 * (handling `%20` vs `+`, valueless `?foo` vs `?foo=`, and trailing `&`).
 */
export function normalizeRouteKey(pathname: string, searchParams: { toString(): string }): string {
  const qs = searchParams.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/**
 * Resolves a concise Japanese loading label tailored to the destination route.
 */
export function resolveRouteLoadingLabel(pathname: string): string {
  if (pathname === "/draw") {
    return "お絵描きスタジオを準備中…";
  }
  if (pathname === "/yokozuna") {
    return "現横綱を呼び出し中…";
  }
  if (pathname === "/banzuke") {
    return "番付・王座リレーを開いています…";
  }
  if (pathname === "/my-beya") {
    return "マイ部屋を開いています…";
  }
  if (pathname.startsWith("/battle/")) {
    return "土俵へ入場中…";
  }
  if (pathname.startsWith("/c/")) {
    return "挑戦状を開いています…";
  }
  return "土俵を準備中…";
}

/**
 * Pure predicate deciding whether clicking an anchor initiates an in-app navigation that should
 * display NavigationLoader, returning the destination loading label or `null` to ignore.
 */
export function resolveInternalNavigationLabel(input: InternalNavigationCheckInput): string | null {
  const trimmedHrefAttr = input.hrefAttr?.trim() ?? "";
  if (
    !trimmedHrefAttr ||
    trimmedHrefAttr.startsWith("#") ||
    input.hasDownload ||
    input.ariaDisabled === "true" ||
    (input.targetAttr && input.targetAttr.toLowerCase() !== "_self")
  ) {
    return null;
  }

  let currentUrl: URL;
  let dest: URL;
  try {
    currentUrl = new URL(input.currentHref);
    dest = new URL(input.resolvedHref, currentUrl);
  } catch {
    return null;
  }

  // Explicitly require http(s) so `blob:https://same-origin/...`, `javascript:`, etc. never match
  if (dest.protocol !== "http:" && dest.protocol !== "https:") {
    return null;
  }
  if (dest.origin !== currentUrl.origin) {
    return null;
  }

  const destKey = normalizeRouteKey(dest.pathname, dest.searchParams);
  if (destKey === input.currentRouteKey) {
    return null;
  }

  return resolveRouteLoadingLabel(dest.pathname);
}

/**
 * Signals NavigationLoader immediately for programmatic navigations (e.g., Server Action -> router.push).
 */
export function notifyNavigationStart(label?: string): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent<NavigationStartDetail>(NAV_START_EVENT, { detail: { label } }),
  );
}

/**
 * Clears an active programmatic loading indicator (for example, if a Server Action returns an error).
 */
export function notifyNavigationEnd(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new Event(NAV_END_EVENT));
}
