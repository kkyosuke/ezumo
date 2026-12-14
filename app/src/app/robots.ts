import type { MetadataRoute } from "next";
import { buildPublicUrl } from "@/lib/siteUrl";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/banzuke", "/draw", "/c/"],
        disallow: ["/api/", "/my-beya"],
      },
    ],
    sitemap: buildPublicUrl("/sitemap.xml"),
  };
}
