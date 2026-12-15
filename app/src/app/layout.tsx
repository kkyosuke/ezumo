import type { Metadata, Viewport } from "next";
import { type ReactNode, Suspense } from "react";
import { NavigationLoader } from "@/components/NavigationLoader";
import {
  BRAND_DESCRIPTION,
  BRAND_MANIFEST_NAME,
  BRAND_NAME,
  BRAND_TITLE_DEFAULT,
  BRAND_TITLE_TEMPLATE,
} from "@/lib/brand";
import { OG_HEIGHT, OG_WIDTH } from "@/lib/ogRaster";
import { resolveSiteOrigin } from "@/lib/siteUrl";
import "@/styles/tokens.css";
import "@/styles/globals.css";

const DEFAULT_METADATA_ORIGIN = "https://ezumo.kyosuke.dev";

export const metadata: Metadata = {
  metadataBase: new URL(resolveSiteOrigin() ?? DEFAULT_METADATA_ORIGIN),
  title: {
    default: BRAND_TITLE_DEFAULT,
    template: BRAND_TITLE_TEMPLATE,
  },
  description: BRAND_DESCRIPTION,
  openGraph: {
    title: BRAND_TITLE_DEFAULT,
    description: BRAND_DESCRIPTION,
    type: "website",
    locale: "ja_JP",
    siteName: BRAND_NAME,
    images: [
      {
        url: "/og-home.png",
        width: OG_WIDTH,
        height: OG_HEIGHT,
        alt: BRAND_MANIFEST_NAME,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: BRAND_TITLE_DEFAULT,
    description: BRAND_DESCRIPTION,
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
      <body>
        <Suspense fallback={null}>
          <NavigationLoader />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
