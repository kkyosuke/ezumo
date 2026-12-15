export const NAV_START_EVENT = "ezumo:navigation-start";
export const NAV_END_EVENT = "ezumo:navigation-end";

export interface NavigationStartDetail {
  readonly label?: string;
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
