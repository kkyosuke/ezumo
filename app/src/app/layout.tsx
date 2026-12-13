import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@/styles/tokens.css";
import "@/styles/globals.css";

export const metadata: Metadata = {
  title: {
    default: "イラスト相撲 | 描いた絵がそのまま物理で戦う紙相撲",
    template: "%s | イラスト相撲",
  },
  description:
    "指でイラストを描くだけでそのまま物理演算で戦うスマホ向け非同期相撲ゲーム。ログイン不要・10秒で土俵入り、横綱を倒して金星を刻め！",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f4ece0",
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
