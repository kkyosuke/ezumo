import type { StrokePoint } from "./types";

export type DrawTemplateId = "none" | "rikishi" | "quadruped" | "wedge" | "ram";

export interface DrawTemplateSpec {
  readonly id: DrawTemplateId;
  readonly label: string;
  readonly hint: string;
  readonly paths: readonly (readonly StrokePoint[])[];
}

/**
 * Right-facing (right = front attack) tracing guides in 240x240 canvas space.
 * Purely visual underlay hints — players still draw their own strokes over them.
 */
export const DRAW_TEMPLATES: readonly DrawTemplateSpec[] = [
  {
    id: "none",
    label: "なし",
    hint: "型紙ガイドをオフにしました",
    paths: [],
  },
  {
    id: "rikishi",
    label: "力士",
    hint: "型紙「力士」：どっしり低重心の基本フォーム（右が正面）",
    paths: [
      [
        [62, 214],
        [72, 168],
        [98, 128],
        [146, 128],
        [176, 168],
        [182, 214],
        [62, 214],
      ],
      [
        [114, 124],
        [124, 96],
        [148, 96],
        [156, 124],
      ],
      [
        [164, 152],
        [208, 146],
      ],
    ],
  },
  {
    id: "quadruped",
    label: "四つ足",
    hint: "型紙「四つ足」：足幅が広く最も転びにくい安定型",
    paths: [
      [
        [44, 214],
        [54, 164],
        [184, 156],
        [200, 214],
      ],
      [
        [52, 186],
        [192, 186],
      ],
      [
        [176, 156],
        [208, 134],
        [216, 154],
      ],
    ],
  },
  {
    id: "wedge",
    label: "クサビ",
    hint: "型紙「クサビ」：底面を青・氷にすると相手の足元へ潜り込める",
    paths: [
      [
        [56, 216],
        [208, 216],
        [96, 144],
        [56, 216],
      ],
      [
        [74, 198],
        [164, 198],
      ],
    ],
  },
  {
    id: "ram",
    label: "戦車",
    hint: "型紙「戦車」：正面に赤・ゴムを塗ると高反発で弾き飛ばせる",
    paths: [
      [
        [48, 216],
        [192, 216],
        [192, 168],
        [48, 168],
        [48, 216],
      ],
      [
        [80, 168],
        [92, 132],
        [168, 132],
        [176, 168],
      ],
      [
        [176, 148],
        [214, 146],
      ],
    ],
  },
];

export function getNextDrawTemplate(current: DrawTemplateId): DrawTemplateSpec {
  const idx = DRAW_TEMPLATES.findIndex((t) => t.id === current);
  const nextIdx = idx < 0 ? 1 : (idx + 1) % DRAW_TEMPLATES.length;
  return DRAW_TEMPLATES[nextIdx]!;
}

export function getDrawTemplateById(id: DrawTemplateId): DrawTemplateSpec {
  return DRAW_TEMPLATES.find((t) => t.id === id) ?? DRAW_TEMPLATES[0]!;
}
