import type { InkStroke, WeightClass } from "./types";

export interface SeedRikishiDefinition {
  readonly id: string;
  readonly name: string;
  readonly authorName: string;
  readonly expectedClass: WeightClass;
  readonly isYokozuna: boolean;
  readonly initialWins: number;
  readonly initialLosses: number;
  readonly initialBestStreak: number;
  readonly strokes: readonly InkStroke[];
}

/**
 * Built-in initial NPC roster across all 3 weight classes so fresh D1 databases have lively
 * undefeated Yokozuna and diverse physical shapes from the very first play session.
 */
export const SEED_RIKISHI_DEFINITIONS: readonly SeedRikishiDefinition[] = [
  // ========== 軽量級 (5% - 30% ink) ==========
  {
    id: "npc_light_yokozuna",
    name: "一筆ノ富士",
    authorName: "公式部屋",
    expectedClass: "light",
    isYokozuna: true,
    initialWins: 18,
    initialLosses: 0,
    initialBestStreak: 18,
    strokes: [
      {
        mat: "blue",
        pts: [
          [74, 214],
          [176, 214],
        ],
      },
      {
        mat: "black",
        pts: [
          [82, 210],
          [130, 148],
          [168, 210],
        ],
      },
    ],
  },
  {
    id: "npc_light_hook",
    name: "くノ一関",
    authorName: "公式部屋",
    expectedClass: "light",
    isYokozuna: false,
    initialWins: 9,
    initialLosses: 3,
    initialBestStreak: 6,
    strokes: [
      {
        mat: "red",
        pts: [
          [148, 128],
          [94, 174],
          [158, 214],
        ],
      },
    ],
  },
  {
    id: "npc_light_stick",
    name: "棒人間ノ海",
    authorName: "公式部屋",
    expectedClass: "light",
    isYokozuna: false,
    initialWins: 5,
    initialLosses: 4,
    initialBestStreak: 3,
    strokes: [
      {
        mat: "black",
        pts: [
          [120, 134],
          [120, 186],
          [92, 216],
        ],
      },
      {
        mat: "black",
        pts: [
          [120, 186],
          [152, 216],
        ],
      },
      {
        mat: "red",
        pts: [
          [96, 158],
          [154, 154],
        ],
      },
    ],
  },

  // ========== 中量級 (31% - 65% ink) ==========
  {
    id: "npc_mid_yokozuna",
    name: "どすこい猫山",
    authorName: "公式部屋",
    expectedClass: "mid",
    isYokozuna: true,
    initialWins: 24,
    initialLosses: 0,
    initialBestStreak: 24,
    strokes: [
      {
        mat: "black",
        pts: [
          [66, 214],
          [62, 148],
          [82, 114],
          [96, 136],
          [144, 136],
          [158, 114],
          [178, 148],
          [174, 214],
          [66, 214],
        ],
      },
      {
        mat: "red",
        pts: [
          [80, 184],
          [160, 184],
        ],
      },
    ],
  },
  {
    id: "npc_mid_daruma",
    name: "だるま富士",
    authorName: "公式部屋",
    expectedClass: "mid",
    isYokozuna: false,
    initialWins: 12,
    initialLosses: 4,
    initialBestStreak: 7,
    strokes: [
      {
        mat: "black",
        pts: [
          [78, 214],
          [66, 174],
          [80, 132],
          [120, 118],
          [160, 132],
          [174, 174],
          [162, 214],
          [78, 214],
        ],
      },
      {
        mat: "blue",
        pts: [
          [76, 216],
          [164, 216],
        ],
      },
    ],
  },
  {
    id: "npc_mid_lightning",
    name: "カミナリ関",
    authorName: "公式部屋",
    expectedClass: "mid",
    isYokozuna: false,
    initialWins: 8,
    initialLosses: 5,
    initialBestStreak: 4,
    strokes: [
      {
        mat: "red",
        pts: [
          [110, 108],
          [76, 160],
          [136, 160],
          [94, 214],
          [166, 214],
          [142, 146],
        ],
      },
    ],
  },

  // ========== ヘビー級 (66% - 100% ink) ==========
  {
    id: "npc_heavy_yokozuna",
    name: "鉄壁ピラミッド海",
    authorName: "公式部屋",
    expectedClass: "heavy",
    isYokozuna: true,
    initialWins: 15,
    initialLosses: 0,
    initialBestStreak: 15,
    strokes: [
      {
        mat: "black",
        pts: [
          [44, 216],
          [196, 216],
          [156, 116],
          [84, 116],
          [44, 216],
        ],
      },
      {
        mat: "black",
        pts: [
          [56, 192],
          [184, 192],
          [166, 152],
          [74, 152],
          [56, 192],
        ],
      },
      {
        mat: "blue",
        pts: [
          [48, 218],
          [192, 218],
        ],
      },
    ],
  },
  {
    id: "npc_heavy_tank",
    name: "重戦車ノ山",
    authorName: "公式部屋",
    expectedClass: "heavy",
    isYokozuna: false,
    initialWins: 11,
    initialLosses: 3,
    initialBestStreak: 6,
    strokes: [
      {
        mat: "black",
        pts: [
          [46, 216],
          [194, 216],
          [194, 162],
          [46, 162],
          [46, 216],
        ],
      },
      {
        mat: "black",
        pts: [
          [72, 162],
          [72, 120],
          [162, 120],
          [162, 162],
        ],
      },
      {
        mat: "red",
        pts: [
          [162, 138],
          [206, 134],
          [206, 150],
          [162, 150],
        ],
      },
    ],
  },
  {
    id: "npc_heavy_rubber",
    name: "ゴム爆弾関",
    authorName: "公式部屋",
    expectedClass: "heavy",
    isYokozuna: false,
    initialWins: 7,
    initialLosses: 4,
    initialBestStreak: 4,
    strokes: [
      {
        mat: "red",
        pts: [
          [56, 214],
          [48, 154],
          [82, 108],
          [158, 108],
          [192, 154],
          [184, 214],
          [56, 214],
        ],
      },
      {
        mat: "red",
        pts: [
          [76, 190],
          [164, 190],
          [164, 136],
          [76, 136],
          [76, 190],
        ],
      },
    ],
  },
];
