import Link from "next/link";
import type { ReactNode } from "react";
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
          <Link href="/" prefetch={false} className={styles.brand}>
            <span className={styles.stamp} aria-hidden="true">
              紙
            </span>
            <span>イラスト相撲</span>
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
