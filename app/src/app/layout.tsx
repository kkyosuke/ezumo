import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import {
  BRAND_DESCRIPTION,
  BRAND_NAME,
  BRAND_TITLE_DEFAULT,
  BRAND_TITLE_TEMPLATE,
} from "@/lib/brand";
import "@/styles/tokens.css";
import "@/styles/globals.css";

export const metadata: Metadata = {
  title: {
    default: BRAND_TITLE_DEFAULT,
    template: BRAND_TITLE_TEMPLATE,
  },
  description: BRAND_DESCRIPTION,
  openGraph: {
    siteName: BRAND_NAME,
    title: BRAND_TITLE_DEFAULT,
    description: BRAND_DESCRIPTION,
    type: "website",
    locale: "ja_JP",
  },
  twitter: {
    card: "summary",
    title: BRAND_TITLE_DEFAULT,
    description: BRAND_DESCRIPTION,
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
