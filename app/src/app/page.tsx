import { SumoShell } from "@/components/SumoShell";
import styles from "./page.module.css";

export default function HomePage() {
  return (
    <SumoShell>
      <section className={styles.hero} aria-label="イラスト相撲トップ">
        <div className={styles.card}>
          <span className={styles.badge}>完全オート × 非同期物理相撲</span>
          <h1 className={styles.title}>描いた絵がそのまま力士になる</h1>
          <p className={styles.lead}>
            指で描いた形とインク量で階級と重心が決まる。15秒のオート取組で連勝と金星を狙え！
          </p>
          <div className={styles.classes}>
            <div className={styles.classItem}>
              <div className={styles.className}>軽量級</div>
              <div className={styles.classHint}>一筆・機敏</div>
            </div>
            <div className={styles.classItem}>
              <div className={styles.className}>中量級</div>
              <div className={styles.classHint}>キャラ映え</div>
            </div>
            <div className={styles.classItem}>
              <div className={styles.className}>ヘビー級</div>
              <div className={styles.classHint}>質量カオス</div>
            </div>
          </div>
        </div>

        <output className={styles.cta}>
          <span>土俵準備中（PR #1 基盤構築完了）</span>
          <span className={styles.ctaSub}>次PRで物理エンジン・お絵描き・対戦を順次統合します</span>
        </output>
      </section>
    </SumoShell>
  );
}
