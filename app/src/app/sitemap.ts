import type { MetadataRoute } from "next";
import { buildPublicUrl } from "@/lib/siteUrl";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: buildPublicUrl("/"),
      changeFrequency: "hourly",
      priority: 1.0,
    },
    {
      url: buildPublicUrl("/banzuke"),
      changeFrequency: "hourly",
      priority: 0.9,
    },
    {
      url: buildPublicUrl("/draw"),
      changeFrequency: "weekly",
      priority: 0.8,
    },
  ];
}
