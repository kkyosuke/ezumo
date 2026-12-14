import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "イラスト相撲 — 描いた絵がそのまま物理で戦う",
    short_name: "イラスト相撲",
    description:
      "指で描いたイラストがそのまま 2D 物理演算で戦うスマホ向け非同期相撲ゲーム。ログイン不要で 10 秒土俵入り！",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f7f1e3",
    theme_color: "#c62828",
    lang: "ja",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
