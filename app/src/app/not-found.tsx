import Link from "next/link";
import { SumoShell } from "@/components/SumoShell";
import styles from "./status-page.module.css";

export default function NotFoundPage() {
  return (
    <SumoShell>
      <section className={styles.panel}>
        <h1 className={styles.heading}>ページが見つかりません</h1>
        <p className={styles.body}>指定された土俵または力士は存在しません。</p>
        <Link href="/" className={styles.action}>
          トップへ戻る
        </Link>
      </section>
    </SumoShell>
  );
}
