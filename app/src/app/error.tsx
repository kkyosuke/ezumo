"use client";

import { SumoShell } from "@/components/SumoShell";

interface ErrorPageProps {
  readonly reset: () => void;
}

export default function ErrorPage({ reset }: ErrorPageProps) {
  return (
    <SumoShell>
      <section
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          gap: "12px",
          textAlign: "center",
          padding: "20px",
          backgroundColor: "var(--sumo-paper)",
          border: "var(--sumo-frame-border)",
        }}
      >
        <h1 style={{ margin: 0, fontSize: "1.25rem" }}>通信または表示エラーが発生しました</h1>
        <p style={{ margin: 0, fontSize: "0.875rem", color: "var(--sumo-ink-muted)" }}>
          時間をおいて再試行してください。
        </p>
        <button
          type="button"
          onClick={reset}
          style={{
            minHeight: "48px",
            padding: "0 20px",
            backgroundColor: "var(--sumo-vermilion)",
            color: "var(--sumo-white)",
            border: "var(--sumo-frame-border)",
            fontWeight: 800,
            fontSize: "0.875rem",
            cursor: "pointer",
          }}
        >
          再試行する
        </button>
      </section>
    </SumoShell>
  );
}
