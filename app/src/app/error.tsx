"use client";

import { SumoShell } from "@/components/SumoShell";
import styles from "./status-page.module.css";

interface ErrorPageProps {
  readonly reset: () => void;
}

export default function ErrorPage({ reset }: ErrorPageProps) {
  return (
    <SumoShell>
      <section className={styles.panel}>
        <h1 className={styles.heading}>通信または表示エラーが発生しました</h1>
        <p className={styles.body}>時間をおいて再試行してください。</p>
        <button type="button" onClick={reset} className={styles.action}>
          再試行する
        </button>
      </section>
    </SumoShell>
  );
}
