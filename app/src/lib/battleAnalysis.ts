import { analyzeStrokes } from "./inkPhysics";
import type { InkAnalysis, Kimarite, MatchDetailDto } from "./types";

export const ALL_KIMARITE: readonly Kimarite[] = [
  "押し出し",
  "突き出し",
  "送り出し",
  "上手投げ",
  "浴びせ倒し",
  "すくい投げ",
  "叩き込み",
  "押し倒し",
  "うっちゃり",
  "勇み足",
  "つきひざ",
  "寄り切り",
];

const KIMARITE_SET = new Set<string>(ALL_KIMARITE);

export function isKimarite(value: unknown): value is Kimarite {
  return typeof value === "string" && KIMARITE_SET.has(value);
}

export interface BattleOutcomeInsight {
  readonly headline: string;
  readonly nextTip: string;
  readonly peakImpact: number;
  readonly eastAnalysis: InkAnalysis;
  readonly westAnalysis: InkAnalysis;
}

/**
 * Derives a concise 1-line Japanese victory explanation and actionable rematch hint
 * purely from a match's strokes, replay telemetry, and official Kimarite.
 */
export function analyzeBattleOutcome(match: MatchDetailDto): BattleOutcomeInsight {
  const eastAnalysis = analyzeStrokes(match.east.strokes);
  const westAnalysis = analyzeStrokes(match.west.strokes);

  let peakImpact = 0;
  let reachedSuddenDeath = false;
  for (const frame of match.replay.frames) {
    if (frame[9] > peakImpact) {
      peakImpact = frame[9];
    }
    if (frame[8] === 3) {
      reachedSuddenDeath = true;
    }
  }

  const eastWon = match.winnerSide === "east";
  const winnerAnalysis = eastWon ? eastAnalysis : westAnalysis;
  const loserAnalysis = eastWon ? westAnalysis : eastAnalysis;
  const sec = (match.durationMs / 1000).toFixed(1);

  let headline: string;
  if (match.kimarite === "勇み足" || match.kimarite === "つきひざ") {
    headline = "相手の自滅を誘い、落ち着いて土俵中央を守り切った！";
  } else if (match.kimarite === "すくい投げ") {
    headline =
      winnerAnalysis.materialRatios.blue >= 25
        ? "青氷の超低摩擦で足元へ潜り込み、見事にすくい上げた！"
        : "低い姿勢で相手の懐に潜り込み、体勢を鮮やかに崩した！";
  } else if (match.kimarite === "うっちゃり" || reachedSuddenDeath) {
    headline = "土俵が傾くサドンデスを粘り腰の重心バランスで制した！";
  } else if (winnerAnalysis.materialRatios.red >= 30 && peakImpact >= 0.55) {
    headline = "赤ゴムの高反発が炸裂！強烈なバウンドで相手を弾き飛ばした！";
  } else if (winnerAnalysis.materialRatios.blue >= 35) {
    headline = "青氷の滑走スピードで一気に懐へ踏み込み押し勝った！";
  } else if (match.durationMs <= 3200) {
    headline = `立ち合い電光石火！わずか${sec}秒のスピード決着！`;
  } else if (winnerAnalysis.stabilityScore >= loserAnalysis.stabilityScore + 12) {
    headline = "どっしり低い重心と広い足幅で、真っ向勝負を押し切った！";
  } else if (winnerAnalysis.massScore >= loserAnalysis.massScore + 12) {
    headline = "圧倒的なインク質量とパワーで正面から土俵際へ運んだ！";
  } else if (match.kimarite === "送り出し") {
    headline = "相手の背後へ回り込み、鮮やかな一押しで土俵外へ送った！";
  } else if (match.kimarite === "叩き込み") {
    headline = "鋭い当たりで相手の体勢を前へ崩し、一気に叩き落とした！";
  } else if (match.kimarite === "押し倒し") {
    headline = "土俵際まで力強く押し込み、踏ん張る相手をそのまま倒した！";
  } else {
    headline = "拮抗した組み合いを制し、土俵際の攻防で一歩上回った！";
  }

  if (match.isKinboshi) {
    headline = `歴史的初撃破！${headline}`;
  }

  let nextTip: string;
  if (!eastAnalysis.cogBalanced || eastAnalysis.stabilityScore < 58) {
    nextTip = "足元の幅を広げて重心を低くすると、倒されにくく粘り強くなります";
  } else if (
    eastAnalysis.materialRatios.red < 15 &&
    westAnalysis.massScore >= eastAnalysis.massScore
  ) {
    nextTip = "正面側に赤・ゴムを少し足すと、ぶつかった反発で重い相手も押し返せます";
  } else if (eastAnalysis.materialRatios.blue < 15) {
    nextTip = "底面へ青・氷を敷くと、立ち合いで相手の足元へ一気に潜り込みやすくなります";
  } else if (eastAnalysis.massScore < westAnalysis.massScore - 10) {
    nextTip = "階級上限ギリギリまでインクを足すと、押し合いの質量負けを防げます";
  } else {
    nextTip = "好バランス！前傾の突き出しや材質配置を微調整して連勝を伸ばそう";
  }

  return {
    headline,
    nextTip,
    peakImpact: Math.round(peakImpact * 100) / 100,
    eastAnalysis,
    westAnalysis,
  };
}
