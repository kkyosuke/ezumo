import Link from "next/link";
import { SumoShell } from "@/components/SumoShell";

export default function NotFoundPage() {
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
        <h1 style={{ margin: 0, fontSize: "1.375rem" }}>ページが見つかりません</h1>
        <p style={{ margin: 0, fontSize: "0.875rem", color: "var(--sumo-ink-muted)" }}>
          指定された土俵または力士は存在しません。
        </p>
        <Link
          href="/"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            minHeight: "48px",
            padding: "0 20px",
            backgroundColor: "var(--sumo-vermilion)",
            color: "var(--sumo-white)",
            border: "var(--sumo-frame-border)",
            fontWeight: 800,
            fontSize: "0.875rem",
          }}
        >
          トップへ戻る
        </Link>
      </section>
    </SumoShell>
  );
}
