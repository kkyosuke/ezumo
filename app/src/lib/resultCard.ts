import {
  BRAND_NAME,
  BRAND_STAMP_CHAR,
  BRAND_SUBTITLE,
  EZUMO_WORDMARK_GLYPHS,
  EZUMO_WORDMARK_RAW_WIDTH,
} from "./brand";
import { WEIGHT_CLASS_META } from "./inkPhysics";
import { computeXWeightedLength } from "./siteUrl";
import { drawRikishiThumbnail } from "./sumoCanvas";
import type { MatchDetailDto } from "./types";

const MAX_SHARE_TEXT_WEIGHT = 236;

function truncateByXWeight(text: string, maxWeight: number): string {
  let out = "";
  let weight = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const chWeight = code <= 0x7f ? 1 : 2;
    if (weight + chWeight > maxWeight - 2) {
      return `${out}…`;
    }
    out += ch;
    weight += chWeight;
  }
  return out;
}

/**
 * Builds concise Japanese share copy for X without PII, user IDs, or query secrets,
 * guaranteed within X's 280 weighted character limit (including URL + hashtag budget).
 */
export function buildSumoShareText(match: MatchDetailDto): string {
  const classLabel = WEIGHT_CLASS_META[match.weightClass].label;
  const sec = (match.durationMs / 1000).toFixed(1);
  let text: string;

  if (match.isKinboshi) {
    text = `★金星獲得！★【${classLabel}】「${match.east.name}」が無敗の横綱「${match.west.name}」を${sec}秒の「${match.kimarite}」で初撃破！俺のイラスト力士に挑んでみろ！`;
  } else if (match.winnerSide === "east") {
    const streakNote = match.east.currentStreak > 1 ? `（${match.east.currentStreak}連勝中）` : "";
    text = `【${classLabel}】手描き力士「${match.east.name}」${streakNote}が「${match.west.name}」に${sec}秒の「${match.kimarite}」で勝利！挑戦求む！`;
  } else {
    text = `【${classLabel}】手描き力士「${match.east.name}」が「${match.west.name}」と激突！${sec}秒「${match.kimarite}」で惜敗…リベンジ求む！`;
  }

  if (computeXWeightedLength(text) > MAX_SHARE_TEXT_WEIGHT) {
    return truncateByXWeight(text, MAX_SHARE_TEXT_WEIGHT);
  }
  return text;
}

function drawMiniYellowPencil(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((-42 * Math.PI) / 180);
  ctx.scale(scale, scale);

  // Graphite tip
  ctx.fillStyle = "#1f1916";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(10, -4.5);
  ctx.lineTo(10, 4.5);
  ctx.closePath();
  ctx.fill();

  // Wood cone
  ctx.fillStyle = "#f3d5a5";
  ctx.strokeStyle = "#1f1916";
  ctx.lineWidth = 2.8;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(6, -3);
  ctx.lineTo(20, -8);
  ctx.lineTo(20, 8);
  ctx.lineTo(6, 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Yellow body
  ctx.fillStyle = "#f5b82e";
  ctx.fillRect(20, -8, 32, 16);
  ctx.strokeRect(20, -8, 32, 16);

  // Ferrule
  ctx.fillStyle = "#d6d3d1";
  ctx.fillRect(52, -8, 7, 16);
  ctx.strokeRect(52, -8, 7, 16);

  // Eraser
  ctx.fillStyle = "#ef6b6b";
  ctx.beginPath();
  ctx.moveTo(59, -8);
  ctx.lineTo(66, -8);
  ctx.quadraticCurveTo(72, -8, 72, 0);
  ctx.quadraticCurveTo(72, 8, 66, 8);
  ctx.lineTo(59, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawResultCardBrandHeader(ctx: CanvasRenderingContext2D): void {
  // Circular Concept 01 emblem badge on dark sumi header bar
  ctx.save();
  ctx.translate(44, 30);
  ctx.scale(0.52, 0.52);

  ctx.fillStyle = "#fffdf6";
  ctx.strokeStyle = "#f7e8b0";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (typeof Path2D !== "undefined") {
    ctx.save();
    ctx.translate(-4, 2);
    // Hand-drawn wobbly sand dohyo fill
    ctx.fillStyle = "#e5cc94";
    ctx.beginPath();
    ctx.moveTo(18, 93);
    ctx.bezierCurveTo(28, 80, 86, 79, 100, 92);
    ctx.bezierCurveTo(108, 99, 93, 110, 58, 110);
    ctx.bezierCurveTo(28, 110, 11, 102, 18, 93);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "#1f1916";
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke(
      new Path2D("M16 95 C30 82 86 83 102 94 C107 101 88 109 56 108 C27 107 12 101 16 95"),
    );

    // Offset red crayon mawashi fill
    ctx.fillStyle = "#e03a3a";
    ctx.beginPath();
    ctx.moveTo(38, 75.5);
    ctx.quadraticCurveTo(57, 82.5, 75, 74.5);
    ctx.lineTo(73, 85.5);
    ctx.quadraticCurveTo(57, 92.5, 39, 84.5);
    ctx.closePath();
    ctx.fill();

    // Chonmage topknot
    ctx.fillStyle = "#1f1916";
    ctx.beginPath();
    ctx.moveTo(47, 36);
    ctx.bezierCurveTo(46, 28, 53, 26, 58, 28);
    ctx.bezierCurveTo(63, 30, 61, 36, 58, 37);
    ctx.closePath();
    ctx.fill();

    // Wrestler head fill & stroke
    ctx.fillStyle = "#fffdf8";
    ctx.beginPath();
    ctx.moveTo(42, 46);
    ctx.bezierCurveTo(41, 37, 49, 34, 55, 34);
    ctx.bezierCurveTo(63, 34, 69, 39, 68, 47);
    ctx.bezierCurveTo(68, 54, 62, 59, 54, 59);
    ctx.bezierCurveTo(45, 59, 41, 53, 42, 46);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 3.8;
    ctx.stroke();

    // Hairline, face, body, and pencil
    ctx.lineWidth = 4.5;
    ctx.stroke(new Path2D("M43 43 C47 36 63 36 67 43"));
    ctx.lineWidth = 2.5;
    ctx.stroke(new Path2D("M47 45 L53 47.5 M63 45 L58 47.5"));
    ctx.fillStyle = "#1f1916";
    ctx.beginPath();
    ctx.arc(50, 50.5, 2.2, 0, Math.PI * 2);
    ctx.arc(60.5, 50.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.3;
    ctx.stroke(new Path2D("M52 55 Q55.5 53 59 55.5"));
    ctx.lineWidth = 4;
    ctx.stroke(
      new Path2D(
        "M42 54 C30 57 22 65 25 70 C28 73 34 69 37 68 L35 83 C30 88 28 96 31 99 L41 99 C42 94 45 90 49 88 L59 88 C63 90 65 95 67 99 L77 98 C79 93 76 86 71 82 L71 67 C76 67 80 63 83 59",
      ),
    );
    ctx.lineWidth = 3.2;
    ctx.stroke(new Path2D("M35 74 Q54 81 71 74 M36 82 Q54 89 71 82 M49 81 L51 89 L58 89 L60 81"));
    ctx.lineWidth = 3.8;
    ctx.stroke(new Path2D("M67 54 C73 55 78 56 82 59"));
    drawMiniYellowPencil(ctx, 82, 59, 0.8);
    ctx.restore();
  }
  ctx.restore();

  // Hand-drawn "ezumo" wordmark + mini yellow pencil
  if (typeof Path2D !== "undefined") {
    ctx.save();
    ctx.translate(122, 33);
    ctx.scale(0.92, 0.92);
    ctx.strokeStyle = "#fffdf7";
    ctx.lineWidth = 9.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const glyph of EZUMO_WORDMARK_GLYPHS) {
      ctx.save();
      ctx.translate(glyph.x + 22, 32);
      ctx.rotate((glyph.rotateDeg * Math.PI) / 180);
      ctx.translate(-22, -32);
      ctx.stroke(new Path2D(glyph.path));
      ctx.restore();
    }
    drawMiniYellowPencil(ctx, EZUMO_WORDMARK_RAW_WIDTH - 8, 16, 0.56);
    ctx.restore();
  } else {
    ctx.fillStyle = "#fffdf7";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = '900 40px "Hiragino Sans", sans-serif';
    ctx.fillText(BRAND_NAME, 122, 64);
  }

  // Tilted vermilion hanko stamp
  ctx.save();
  ctx.translate(398, 63);
  ctx.rotate((-6 * Math.PI) / 180);
  ctx.fillStyle = "#c62828";
  ctx.strokeStyle = "#f28b82";
  ctx.lineWidth = 2.5;
  ctx.fillRect(-21, -21, 42, 42);
  ctx.strokeRect(-21, -21, 42, 42);
  ctx.fillStyle = "#fffdf7";
  ctx.font = '900 26px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(BRAND_STAMP_CHAR, 0, 1);
  ctx.restore();

  // Subtitle
  ctx.fillStyle = "#f7e8b0";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = '800 24px "Hiragino Sans", sans-serif';
  ctx.fillText(BRAND_SUBTITLE, 438, 65);
}

/**
 * Renders a 1280x720 high-contrast Washi/Sumi/Vermilion Result Card PNG Blob on client Canvas.
 */
export async function renderResultCardPng(match: MatchDetailDto): Promise<Blob | null> {
  if (typeof document === "undefined") {
    return null;
  }
  const width = 1280;
  const height = 720;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }

  // Outer washi backdrop & bold sumi frame
  ctx.fillStyle = "#f7f1e3";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#1f1916";
  ctx.lineWidth = 10;
  ctx.strokeRect(20, 20, width - 40, height - 40);

  // Header bar with Concept 01 ezumo brand lockup
  ctx.fillStyle = "#1f1916";
  ctx.fillRect(20, 20, width - 40, 86);
  drawResultCardBrandHeader(ctx);

  const classLabel = WEIGHT_CLASS_META[match.weightClass].label;
  ctx.fillStyle = match.isKinboshi ? "#e8c446" : "#f7e8b0";
  ctx.fillRect(width - 280, 38, 224, 50);
  ctx.fillStyle = "#1f1916";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '900 26px "Hiragino Sans", sans-serif';
  ctx.fillText(classLabel, width - 168, 64);

  // Top outcome ribbon
  if (match.isKinboshi) {
    ctx.fillStyle = "#b58900";
    ctx.fillRect(20, 106, width - 40, 56);
    ctx.fillStyle = "#fffdf7";
    ctx.font = '900 30px "Hiragino Mincho ProN", "Yu Mincho", serif';
    ctx.fillText("★ 金星獲得！無敗横綱を歴史上初撃破 ★", width / 2, 134);
  }

  // East & West fighter cards
  const cardY = match.isKinboshi ? 184 : 154;
  const cardH = 380;
  const cardW = 410;
  const eastWon = match.winnerSide === "east";

  const drawFighterCard = (
    x: number,
    sideLabel: string,
    rikishi: MatchDetailDto["east"],
    won: boolean,
    mirrorX: boolean,
  ) => {
    ctx.save();
    ctx.fillStyle = won ? "#fff9e6" : "#fffdf7";
    ctx.strokeStyle = won ? "#c62828" : "#1f1916";
    ctx.lineWidth = won ? 6 : 3;
    ctx.fillRect(x, cardY, cardW, cardH);
    ctx.strokeRect(x, cardY, cardW, cardH);

    // Side & win ribbon
    ctx.fillStyle = won ? "#c62828" : "#1f1916";
    ctx.fillRect(x, cardY, cardW, 44);
    ctx.fillStyle = "#fffdf7";
    ctx.textAlign = "center";
    ctx.font = '900 22px "Hiragino Sans", sans-serif';
    ctx.fillText(won ? `${sideLabel} · 勝者！` : sideLabel, x + cardW / 2, cardY + 23);

    // Offscreen Rikishi thumbnail
    const thumb = document.createElement("canvas");
    thumb.width = 240;
    thumb.height = 240;
    const tCtx = thumb.getContext("2d");
    if (tCtx) {
      drawRikishiThumbnail(tCtx, 240, 240, rikishi.strokes, { mirrorX, padding: 14 });
      ctx.drawImage(thumb, x + (cardW - 220) / 2, cardY + 52, 220, 220);
    }

    // Dohyo underline
    ctx.fillStyle = "#c9ab78";
    ctx.fillRect(x + 48, cardY + 272, cardW - 96, 12);

    ctx.fillStyle = "#1f1916";
    ctx.font = '900 30px "Hiragino Mincho ProN", "Yu Mincho", serif';
    ctx.fillText(rikishi.name, x + cardW / 2, cardY + 314, cardW - 24);

    ctx.fillStyle = "#544a42";
    ctx.font = '700 20px "Hiragino Sans", sans-serif';
    const sub =
      rikishi.currentStreak > 1
        ? `作: ${rikishi.authorName} · ${rikishi.currentStreak}連勝中`
        : `作: ${rikishi.authorName} · 勝率${rikishi.winRate}%`;
    ctx.fillText(sub, x + cardW / 2, cardY + 350, cardW - 24);
    ctx.restore();
  };

  drawFighterCard(56, "東（挑戦）", match.east, eastWon, false);
  drawFighterCard(width - 56 - cardW, "西（防衛）", match.west, !eastWon, true);

  // Center Kimarite Calligraphy Stamp
  ctx.save();
  ctx.fillStyle = "#c62828";
  ctx.strokeStyle = "#1f1916";
  ctx.lineWidth = 5;
  ctx.fillRect(width / 2 - 150, cardY + 110, 300, 152);
  ctx.strokeRect(width / 2 - 150, cardY + 110, 300, 152);

  ctx.fillStyle = "#fffdf7";
  ctx.textAlign = "center";
  ctx.font = '900 22px "Hiragino Sans", sans-serif';
  ctx.fillText("決まり手", width / 2, cardY + 144);
  ctx.font = '900 50px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText(match.kimarite, width / 2, cardY + 202, 276);
  ctx.font = '800 20px "Hiragino Sans", sans-serif';
  ctx.fillText(`取組時間 ${(match.durationMs / 1000).toFixed(1)}秒`, width / 2, cardY + 242, 276);
  ctx.restore();

  // Footer
  ctx.fillStyle = "#544a42";
  ctx.textAlign = "center";
  ctx.font = '800 24px "Hiragino Sans", sans-serif';
  ctx.fillText(
    `${BRAND_SUBTITLE}「${BRAND_NAME}」 — 指で描いた絵がそのまま物理演算で戦う！ 1タップで挑戦しよう`,
    width / 2,
    height - 56,
  );

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}
