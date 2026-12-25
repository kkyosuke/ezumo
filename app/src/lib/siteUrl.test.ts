import { describe, expect, test } from "bun:test";
import {
  buildChallengeUrl,
  buildHomeOgImageUrl,
  buildMatchOgImageUrl,
  buildMatchUrl,
  buildPublicUrl,
  buildRikishiOgImageUrl,
  buildXShareIntentUrl,
  computeXWeightedLength,
  isSafeGoogleOAuthRedirectUrl,
  normalizeHttpOrigin,
  normalizePagePath,
  normalizePublicUrl,
} from "./siteUrl";

describe("siteUrl", () => {
  test("normalizes valid HTTP(S) origins and rejects invalid or credentialed URLs", () => {
    expect(normalizeHttpOrigin("https://ezumo.kyosuke.dev/draw?x=1")).toBe(
      "https://ezumo.kyosuke.dev",
    );
    expect(normalizeHttpOrigin("http://127.0.0.1:8788/")).toBe("http://127.0.0.1:8788");
    expect(normalizeHttpOrigin("javascript:alert(1)")).toBeNull();
    expect(normalizeHttpOrigin("https://user:pass@example.com")).toBeNull();
    expect(normalizeHttpOrigin("")).toBeNull();
  });

  test("normalizes page paths and rejects query/hash/backslash", () => {
    expect(normalizePagePath("/")).toBe("/");
    expect(normalizePagePath("/draw/")).toBe("/draw");
    expect(normalizePagePath("//c//abc/")).toBe("/c/abc");
    expect(normalizePagePath("draw")).toBe("");
    expect(normalizePagePath("/draw?x=1")).toBe("");
    expect(normalizePagePath("/draw#top")).toBe("");
  });

  test("strips query strings and fragments in normalizePublicUrl and buildXShareIntentUrl", () => {
    expect(normalizePublicUrl("https://ezumo.kyosuke.dev/c/rikishi_1/?token=abc#frag")).toBe(
      "https://ezumo.kyosuke.dev/c/rikishi_1",
    );
    expect(normalizePublicUrl("javascript:alert(1)")).toBeNull();

    expect(buildPublicUrl("/banzuke", "https://ezumo.kyosuke.dev")).toBe(
      "https://ezumo.kyosuke.dev/banzuke",
    );
    expect(buildChallengeUrl("rikishi_123", "https://ezumo.kyosuke.dev")).toBe(
      "https://ezumo.kyosuke.dev/c/rikishi_123",
    );
    expect(buildMatchUrl("mt_abc", "https://ezumo.kyosuke.dev")).toBe(
      "https://ezumo.kyosuke.dev/battle/mt_abc",
    );
    expect(buildHomeOgImageUrl("https://ezumo.kyosuke.dev")).toBe(
      "https://ezumo.kyosuke.dev/og-home.png",
    );
    expect(buildRikishiOgImageUrl("rikishi_123", "https://ezumo.kyosuke.dev")).toBe(
      "https://ezumo.kyosuke.dev/og/rikishi_123.png",
    );
    expect(buildMatchOgImageUrl("mt_abc", "https://ezumo.kyosuke.dev")).toBe(
      "https://ezumo.kyosuke.dev/og/match/mt_abc.png",
    );

    const intent = buildXShareIntentUrl({
      text: "決まり手：押し出し！",
      url: "https://ezumo.kyosuke.dev/c/rikishi_123?session=leak#hash",
      hashtags: ["#ezumo", "イラスト紙相撲"],
    });
    const parsed = new URL(intent);
    expect(parsed.origin).toBe("https://x.com");
    expect(parsed.pathname).toBe("/intent/post");
    expect(parsed.searchParams.get("url")).toBe("https://ezumo.kyosuke.dev/c/rikishi_123");
    expect(parsed.searchParams.get("text")).toBe("決まり手：押し出し！");
    expect(parsed.searchParams.get("hashtags")).toBe("ezumo,イラスト紙相撲");

    const emptyTagsIntent = buildXShareIntentUrl({
      text: "勝利",
      url: "https://ezumo.kyosuke.dev/",
      hashtags: ["#", "  "],
    });
    expect(new URL(emptyTagsIntent).searchParams.has("hashtags")).toBe(false);
    expect(computeXWeightedLength("abcあ")).toBe(5);
  });

  test("validates Google OAuth redirect URLs strictly against host allowlist", () => {
    expect(
      isSafeGoogleOAuthRedirectUrl(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id=abc",
        "https://ezumo.kyosuke.dev",
      ),
    ).toBe(true);
    expect(
      isSafeGoogleOAuthRedirectUrl(
        "https://ezumo.kyosuke.dev/api/auth/callback/google",
        "https://ezumo.kyosuke.dev",
      ),
    ).toBe(true);

    expect(
      isSafeGoogleOAuthRedirectUrl("https://evil.example/oauth", "https://ezumo.kyosuke.dev"),
    ).toBe(false);
    expect(
      isSafeGoogleOAuthRedirectUrl(
        "https://accounts.google.com.evil.example/",
        "https://ezumo.kyosuke.dev",
      ),
    ).toBe(false);
    expect(isSafeGoogleOAuthRedirectUrl("http://accounts.google.com/o/oauth2/v2/auth")).toBe(false);
    expect(isSafeGoogleOAuthRedirectUrl("https://user:pass@accounts.google.com/")).toBe(false);
    expect(isSafeGoogleOAuthRedirectUrl("javascript:alert(1)")).toBe(false);
    expect(
      isSafeGoogleOAuthRedirectUrl(
        "https://ezumo.kyosuke.dev/my-beya",
        "https://ezumo.kyosuke.dev",
      ),
    ).toBe(false);
  });
});
