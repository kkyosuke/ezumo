import Link from "next/link";
import type { ReactNode } from "react";
import { BRAND_NAME, BRAND_SUBTITLE } from "@/lib/brand";
import { EzumoHeaderLogo } from "./EzumoBrandMark";
import styles from "./SumoShell.module.css";
import { SumoShellControls } from "./SumoShellControls";

interface SumoShellProps {
  readonly headerActions?: ReactNode;
  readonly children: ReactNode;
}

export function SumoShell({ headerActions, children }: SumoShellProps) {
  return (
    <div className={styles.viewport}>
      <div className={styles.frame}>
        <header className={styles.header}>
          <Link
            href="/"
            prefetch={false}
            className={styles.brand}
            aria-label={`${BRAND_NAME}（${BRAND_SUBTITLE}）トップへ`}
          >
            <EzumoHeaderLogo className={styles.brandLogo} />
          </Link>
          <div className={styles.actions}>
            {headerActions}
            <SumoShellControls />
          </div>
        </header>
        <main className={styles.main}>{children}</main>
      </div>
    </div>
  );
}
