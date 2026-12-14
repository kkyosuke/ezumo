import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ChallengeQrDialog } from "./ChallengeQrDialog";

describe("ChallengeQrDialog SSR", () => {
  test("renders nothing when closed", () => {
    const html = renderToStaticMarkup(
      <ChallengeQrDialog
        open={false}
        rikishiName="雷電丸"
        rikishiId="rk_demo1"
        challengeUrl="https://paper-sumo.kyosuke.dev/c/rk_demo1"
        onClose={() => {}}
      />,
    );
    expect(html).toBe("");
  });

  test("renders crisp QR SVG, accessible labels, and action buttons when open", () => {
    const html = renderToStaticMarkup(
      <ChallengeQrDialog
        open
        rikishiName="雷電丸"
        rikishiId="rk_demo1"
        challengeUrl="https://paper-sumo.kyosuke.dev/c/rk_demo1?token=secret#frag"
        onClose={() => {}}
      />,
    );
    expect(html).toContain('<dialog open="" aria-modal="true"');
    expect(html).toContain('data-testid="challenge-qr-svg"');
    expect(html).toContain("雷電丸");
    // Query and hash must be stripped via normalizePublicUrl
    expect(html).toContain("https://paper-sumo.kyosuke.dev/c/rk_demo1");
    expect(html).not.toContain("token=secret");
    expect(html).not.toContain("#frag");
    expect(html).toContain("URLをコピー");
    expect(html).toContain("QR画像を保存");
    expect(html).toContain("<path ");
  });

  test("disables copy and download buttons and renders fallback on empty or non-http URLs", () => {
    for (const badUrl of ["", "javascript:alert(1)", "data:text/html,hi"]) {
      const html = renderToStaticMarkup(
        <ChallengeQrDialog
          open
          rikishiName="雷電丸"
          rikishiId="rk_demo1"
          challengeUrl={badUrl}
          onClose={() => {}}
        />,
      );
      expect(html).toContain("QRコードを生成できませんでした");
      expect(html).not.toContain('data-testid="challenge-qr-svg"');
      expect(html).toContain('disabled="" data-testid="challenge-qr-copy-btn"');
      expect(html).toContain('disabled="" data-testid="challenge-qr-download-btn"');
    }
  });
});
