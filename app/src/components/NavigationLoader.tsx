"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  NAV_END_EVENT,
  NAV_START_EVENT,
  type NavigationStartDetail,
  resolveRouteLoadingLabel,
} from "@/lib/navigationEvents";
import styles from "./NavigationLoader.module.css";
import { SketchbookLoader } from "./SketchbookLoader";

interface PendingNav {
  readonly fromKey: string;
  readonly label: string;
}

const FAILSAFE_TIMEOUT_MS = 12_000;

/**
 * Global instant transition feedback layer:
 * - Shows a 3px vermilion top progress bar at 0ms + SketchbookLoader card after a brief grace delay
 *   when tapping any internal <Link> or triggering programmatic navigation (Draw -> Battle / Next Streak).
 * - Automatically clears on the exact render frame that pathname/searchParams commits (zero stale frame).
 */
export function NavigationLoader() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchStr = searchParams.toString();
  const routeKey = searchStr ? `${pathname}?${searchStr}` : pathname;

  const [pending, setPending] = useState<PendingNav | null>(null);
  const routeKeyRef = useRef(routeKey);
  const failsafeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    routeKeyRef.current = routeKey;
    if (failsafeTimerRef.current !== null) {
      window.clearTimeout(failsafeTimerRef.current);
      failsafeTimerRef.current = null;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setPending((prev) => (prev && prev.fromKey !== routeKey ? null : prev));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [routeKey]);

  useEffect(() => {
    const clearFailsafe = () => {
      if (failsafeTimerRef.current !== null) {
        window.clearTimeout(failsafeTimerRef.current);
        failsafeTimerRef.current = null;
      }
    };

    const startLoading = (label: string) => {
      clearFailsafe();
      const fromKey = routeKeyRef.current;
      setPending({ fromKey, label });
      failsafeTimerRef.current = window.setTimeout(() => {
        failsafeTimerRef.current = null;
        setPending(null);
      }, FAILSAFE_TIMEOUT_MS);
    };

    const stopLoading = () => {
      clearFailsafe();
      setPending(null);
    };

    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) {
        return;
      }
      if (
        anchor.hasAttribute("download") ||
        (anchor.target && anchor.target !== "_self") ||
        anchor.getAttribute("href")?.startsWith("#")
      ) {
        return;
      }

      let dest: URL;
      try {
        dest = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (dest.origin !== window.location.origin) {
        return;
      }
      const destKey = dest.search ? `${dest.pathname}${dest.search}` : dest.pathname;
      if (destKey === routeKeyRef.current) {
        return;
      }

      startLoading(resolveRouteLoadingLabel(dest.pathname));
    };

    const handleCustomStart = (event: Event) => {
      const detail = (event as CustomEvent<NavigationStartDetail>).detail;
      startLoading(detail?.label || "土俵を準備中…");
    };

    document.addEventListener("click", handleClick, true);
    window.addEventListener(NAV_START_EVENT, handleCustomStart);
    window.addEventListener(NAV_END_EVENT, stopLoading);
    window.addEventListener("popstate", stopLoading);

    return () => {
      clearFailsafe();
      document.removeEventListener("click", handleClick, true);
      window.removeEventListener(NAV_START_EVENT, handleCustomStart);
      window.removeEventListener(NAV_END_EVENT, stopLoading);
      window.removeEventListener("popstate", stopLoading);
    };
  }, []);

  // Derive visibility synchronously against current routeKey so the overlay vanishes on the exact commit frame
  if (!pending || pending.fromKey !== routeKey) {
    return null;
  }

  return (
    <div className={styles.layer} data-testid="nav-loading-overlay">
      <div className={styles.barTrack} aria-hidden="true" data-testid="nav-progress-bar">
        <div className={styles.barFill} />
      </div>
      <div className={styles.backdrop}>
        <SketchbookLoader label={pending.label} />
      </div>
    </div>
  );
}
