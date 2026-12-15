"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export const BEYA_READ_EVENT = "paper-sumo:beya-read";

/**
 * Lazily polls unread offline defense count without blocking SSR or minting guest cookies.
 * Shared by SumoShellControls (header pill) and TopScreen (bottom My Beya button) as SSOT.
 */
export function useUnreadDefenses(enabled = true): number {
  const pathname = usePathname();
  const [unreadDefenses, setUnreadDefenses] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const handleBeyaRead = () => {
      setUnreadDefenses(0);
    };
    window.addEventListener(BEYA_READ_EVENT, handleBeyaRead);

    // Avoid racing GET /api/me/beya against POST /api/me/beya mark-read on /my-beya
    if (pathname === "/my-beya") {
      return () => {
        window.removeEventListener(BEYA_READ_EVENT, handleBeyaRead);
      };
    }

    const controller = new AbortController();
    let cleared = false;
    const handleReadDuringFetch = () => {
      cleared = true;
    };
    window.addEventListener(BEYA_READ_EVENT, handleReadDuringFetch);

    void fetch("/api/me/beya", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (
          !cleared &&
          data &&
          typeof data === "object" &&
          "unreadDefenses" in data &&
          typeof (data as { unreadDefenses: unknown }).unreadDefenses === "number"
        ) {
          setUnreadDefenses(Math.max(0, (data as { unreadDefenses: number }).unreadDefenses));
        }
      })
      .catch(() => {
        // Non-blocking: never interrupt gameplay if badge fetch fails
      });

    return () => {
      controller.abort();
      window.removeEventListener(BEYA_READ_EVENT, handleBeyaRead);
      window.removeEventListener(BEYA_READ_EVENT, handleReadDuringFetch);
    };
  }, [enabled, pathname]);

  return unreadDefenses;
}
