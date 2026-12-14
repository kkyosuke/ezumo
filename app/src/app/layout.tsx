import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { OG_HEIGHT, OG_WIDTH } from "@/lib/ogRaster";
import { resolveSiteOrigin } from "@/lib/siteUrl";
import "@/styles/tokens.css";
import "@/styles/globals.css";

const DEFAULT_METADATA_ORIGIN = "https://paper-sumo.kyosuke.dev";
const DEFAULT_TITLE = "イラスト相撲 | 描いた絵がそのまま物理で戦う紙相撲";
const DEFAULT_DESCRIPTION =
  "指でイラストを描くだけでそのまま物理演算で戦うスマホ向け非同期相撲ゲーム。ログイン不要・10秒で土俵入り、横綱を倒して金星を刻め！";

export const metadata: Metadata = {
  metadataBase: new URL(resolveSiteOrigin() ?? DEFAULT_METADATA_ORIGIN),
  title: {
    default: DEFAULT_TITLE,
    template: "%s | イラスト相撲",
  },
  description: DEFAULT_DESCRIPTION,
  openGraph: {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    type: "website",
    locale: "ja_JP",
    siteName: "イラスト相撲",
    images: [
      {
        url: "/og-home.png",
        width: OG_WIDTH,
        height: OG_HEIGHT,
        alt: "イラスト相撲 — 描いた絵がそのまま物理で戦う紙相撲",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: ["/og-home.png"],
  },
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
