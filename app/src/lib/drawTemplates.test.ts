import { describe, expect, test } from "bun:test";
import { DRAW_TEMPLATES, getDrawTemplateById, getNextDrawTemplate } from "./drawTemplates";
import { DRAW_CANVAS_SIZE } from "./inkPhysics";

describe("drawTemplates", () => {
  test("cycles cleanly through all templates and keeps every guide coordinate inside canvas bounds", () => {
    expect(DRAW_TEMPLATES.length).toBe(5);
    let cur = DRAW_TEMPLATES[0]!.id;
    const visited: string[] = [];
    for (let i = 0; i < DRAW_TEMPLATES.length; i += 1) {
      const next = getNextDrawTemplate(cur);
      visited.push(next.id);
      cur = next.id;
    }
    expect(cur).toBe("none");
    expect(new Set(visited).size).toBe(DRAW_TEMPLATES.length);

    for (const tpl of DRAW_TEMPLATES) {
      expect(getDrawTemplateById(tpl.id)).toBe(tpl);
      for (const path of tpl.paths) {
        expect(path.length).toBeGreaterThanOrEqual(2);
        for (const [x, y] of path) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(DRAW_CANVAS_SIZE);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(DRAW_CANVAS_SIZE);
        }
      }
    }
  });
});
