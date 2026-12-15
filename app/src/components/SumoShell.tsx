import Link from "next/link";
import type { ReactNode } from "react";
import { BRAND_NAME, BRAND_SUBTITLE } from "@/lib/brand";
import { EzumoHeaderLogo } from "./EzumoBrandMark";
import styles from "./SumoShell.module.css";
import { SumoShellControls } from "./SumoShellControls";

interface SumoShellProps {
  readonly variant?: "default" | "top";
  readonly topBadgeText?: string;
  readonly headerActions?: ReactNode;
  readonly children: ReactNode;
}

export function SumoShell({
  variant = "default",
  topBadgeText,
  headerActions,
  children,
}: SumoShellProps) {
  const isTop = variant === "top";

  return (
    <div className={styles.viewport}>
      <div className={styles.frame}>
        <header className={styles.header}>
          {isTop ? (
            topBadgeText ? (
              <span className={styles.topBadge} data-testid="top-total-matches-badge">
                <span className={styles.topBadgeDot} aria-hidden="true" />
                <span>{topBadgeText}</span>
              </span>
            ) : (
              <span className={styles.topSpacer} aria-hidden="true" />
            )
          ) : (
            <Link
              href="/"
              prefetch={false}
              className={styles.brand}
              aria-label={`${BRAND_NAME}（${BRAND_SUBTITLE}）トップへ`}
            >
              <EzumoHeaderLogo className={styles.brandLogo} />
            </Link>
          )}
          <div className={styles.actions}>
            {headerActions}
            <SumoShellControls hideBeya={isTop} />
          </div>
        </header>
        <main className={styles.main}>{children}</main>
      </div>
    </div>
  );
}
