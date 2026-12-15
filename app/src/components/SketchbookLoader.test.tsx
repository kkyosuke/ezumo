import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SketchbookLoader } from "./SketchbookLoader";

describe("SketchbookLoader SSR", () => {
  test("renders accessible output card with Concept 01 nested pencil emblem and default label", () => {
    const html = renderToStaticMarkup(<SketchbookLoader />);
    expect(html).toContain("<output ");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('data-testid="nav-loading-card"');
    expect(html).toContain("土俵を準備中…");
    expect(html).toContain('transform="translate(80, 58)"');
  });

  test("renders custom route-specific loading label", () => {
    const html = renderToStaticMarkup(<SketchbookLoader label="現横綱を呼び出し中…" />);
    expect(html).toContain('data-testid="nav-loading-card"');
    expect(html).toContain("現横綱を呼び出し中…");
  });
});
