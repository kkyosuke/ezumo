import { WEIGHT_CLASS_META } from "./inkPhysics";
import { encodeQrCode, renderQrToCanvas } from "./qrCode";
import { computeXWeightedLength, normalizePublicUrl } from "./siteUrl";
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

/**
 * Renders a 1280x720 high-contrast Washi/Sumi/Vermilion Result Card PNG Blob on client Canvas.
 * When a valid public `challengeUrl` is supplied, embeds an ISO-compliant scannable QR badge in the footer.
 */
export async function renderResultCardPng(
  match: MatchDetailDto,
  challengeUrl?: string,
): Promise<Blob | null> {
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

  // Header bar
  ctx.fillStyle = "#1f1916";
  ctx.fillRect(20, 20, width - 40, 86);

  // Shuin stamp
  ctx.fillStyle = "#c62828";
  ctx.fillRect(46, 36, 54, 54);
  ctx.fillStyle = "#fffdf7";
  ctx.font = '900 32px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("紙", 73, 64);

  ctx.textAlign = "left";
  ctx.font = '900 36px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText("イラスト相撲", 118, 64);

  const classLabel = WEIGHT_CLASS_META[match.weightClass].label;
  ctx.fillStyle = match.isKinboshi ? "#e8c446" : "#f7e8b0";
  ctx.fillRect(width - 280, 38, 224, 50);
  ctx.fillStyle = "#1f1916";
  ctx.textAlign = "center";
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

  // East & West fighter cards (bottom <= 546px even with Kinboshi ribbon -> clean gap above 124px QR)
  const cardY = match.isKinboshi ? 172 : 144;
  const cardH = 374;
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
      ctx.drawImage(thumb, x + (cardW - 216) / 2, cardY + 50, 216, 216);
    }

    // Dohyo underline
    ctx.fillStyle = "#c9ab78";
    ctx.fillRect(x + 48, cardY + 266, cardW - 96, 12);

    ctx.fillStyle = "#1f1916";
    ctx.font = '900 30px "Hiragino Mincho ProN", "Yu Mincho", serif';
    ctx.fillText(rikishi.name, x + cardW / 2, cardY + 308, cardW - 24);

    ctx.fillStyle = "#544a42";
    ctx.font = '700 20px "Hiragino Sans", sans-serif';
    const sub =
      rikishi.currentStreak > 1
        ? `作: ${rikishi.authorName} · ${rikishi.currentStreak}連勝中`
        : `作: ${rikishi.authorName} · 勝率${rikishi.winRate}%`;
    ctx.fillText(sub, x + cardW / 2, cardY + 344, cardW - 24);
    ctx.restore();
  };

  drawFighterCard(56, "東（挑戦）", match.east, eastWon, false);
  drawFighterCard(width - 56 - cardW, "西（防衛）", match.west, !eastWon, true);

  // Center Kimarite Calligraphy Stamp
  ctx.save();
  ctx.fillStyle = "#c62828";
  ctx.strokeStyle = "#1f1916";
  ctx.lineWidth = 5;
  ctx.fillRect(width / 2 - 150, cardY + 108, 300, 152);
  ctx.strokeRect(width / 2 - 150, cardY + 108, 300, 152);

  ctx.fillStyle = "#fffdf7";
  ctx.textAlign = "center";
  ctx.font = '900 22px "Hiragino Sans", sans-serif';
  ctx.fillText("決まり手", width / 2, cardY + 142);
  ctx.font = '900 50px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText(match.kimarite, width / 2, cardY + 200, 276);
  ctx.font = '800 20px "Hiragino Sans", sans-serif';
  ctx.fillText(`取組時間 ${(match.durationMs / 1000).toFixed(1)}秒`, width / 2, cardY + 240, 276);
  ctx.restore();

  // Optional scannable QR code badge in bottom-right footer (ISO 4-module quiet zone + crisp 3px modules on V4)
  let qrRendered = false;
  const safeChallengeUrl = challengeUrl ? normalizePublicUrl(challengeUrl) : null;
  if (safeChallengeUrl) {
    try {
      const qrMatrix = encodeQrCode(safeChallengeUrl);
      const qrSize = 124;
      const qrX = width - 46 - qrSize;
      const qrY = height - 28 - qrSize;
      ctx.save();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8);
      renderQrToCanvas(ctx, qrMatrix, qrX, qrY, qrSize, { quietZoneModules: 4 });
      ctx.strokeStyle = "#1f1916";
      ctx.lineWidth = 3;
      ctx.strokeRect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8);
      ctx.restore();
      qrRendered = true;
    } catch {
      qrRendered = false;
    }
  }

  // Footer
  ctx.fillStyle = "#544a42";
  ctx.textAlign = qrRendered ? "left" : "center";
  ctx.font = '800 24px "Hiragino Sans", sans-serif';
  ctx.fillText(
    qrRendered
      ? "右のQRまたはリンクから1タップでこの力士に挑もう！"
      : "指で描いた絵がそのまま物理演算で戦う！ 1タップで挑戦しよう",
    qrRendered ? 56 : width / 2,
    height - 62,
    qrRendered ? width - 260 : width - 120,
  );

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}
