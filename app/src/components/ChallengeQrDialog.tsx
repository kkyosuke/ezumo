"use client";

import { useMemo, useState } from "react";
import { buildQrSvgPath, encodeQrCode, type QrMatrix, renderQrToCanvas } from "@/lib/qrCode";
import { playSumoSfx } from "@/lib/sumoAudio";
import styles from "./ChallengeQrDialog.module.css";
import { SumoDialog } from "./SumoDialog";

interface ChallengeQrDialogProps {
  readonly open: boolean;
  readonly rikishiName: string;
  readonly rikishiId: string;
  readonly challengeUrl: string;
  readonly onClose: () => void;
}

function sanitizeFilenameSegment(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 48) : "rikishi";
}

async function renderChallengeQrCardPng(
  matrix: QrMatrix,
  rikishiName: string,
): Promise<Blob | null> {
  if (typeof document === "undefined") {
    return null;
  }
  const width = 520;
  const height = 620;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }

  ctx.fillStyle = "#f7f1e3";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#1f1916";
  ctx.lineWidth = 8;
  ctx.strokeRect(14, 14, width - 28, height - 28);

  ctx.fillStyle = "#1f1916";
  ctx.fillRect(14, 14, width - 28, 66);
  ctx.fillStyle = "#c62828";
  ctx.fillRect(30, 26, 42, 42);
  ctx.fillStyle = "#fffdf7";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '900 24px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText("紙", 51, 48);

  ctx.textAlign = "left";
  ctx.font = '900 26px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText("イラスト相撲 · 挑戦状QR", 86, 48);

  const qrSize = 360;
  const qrX = (width - qrSize) / 2;
  const qrY = 104;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
  ctx.strokeStyle = "#1f1916";
  ctx.lineWidth = 3;
  ctx.strokeRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
  renderQrToCanvas(ctx, matrix, qrX, qrY, qrSize, { quietZoneModules: 4 });

  ctx.fillStyle = "#1f1916";
  ctx.textAlign = "center";
  ctx.font = '900 28px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText(`「${rikishiName}」に挑め！`, width / 2, 514, width - 56);

  ctx.fillStyle = "#544a42";
  ctx.font = '700 18px "Hiragino Sans", sans-serif';
  ctx.fillText("スマホカメラで読み取って1タップ対戦", width / 2, 558, width - 56);

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

export function ChallengeQrDialog({
  open,
  rikishiName,
  rikishiId,
  challengeUrl,
  onClose,
}: ChallengeQrDialogProps) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const encoded = useMemo(() => {
    if (!open || !challengeUrl) {
      return null;
    }
    try {
      const matrix = encodeQrCode(challengeUrl);
      const svg = buildQrSvgPath(matrix, 4);
      return { matrix, svg };
    } catch {
      return null;
    }
  }, [open, challengeUrl]);

  const handleClose = () => {
    setStatusMsg(null);
    onClose();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(challengeUrl);
      playSumoSfx("tick");
      setStatusMsg("挑戦状URLをコピーしました");
    } catch {
      setStatusMsg(`URL: ${challengeUrl}`);
    }
  };

  const handleDownloadPng = async () => {
    if (!encoded || saving) {
      return;
    }
    setSaving(true);
    try {
      const blob = await renderChallengeQrCardPng(encoded.matrix, rikishiName);
      if (!blob) {
        setStatusMsg("QR画像の生成に失敗しました");
        return;
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `paper-sumo-qr-${sanitizeFilenameSegment(rikishiId)}.png`;
      anchor.style.display = "none";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      playSumoSfx("tick");
      setStatusMsg("挑戦状QR画像を保存しました");
    } catch {
      setStatusMsg("QR画像の保存に失敗しました");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SumoDialog open={open} title={`「${rikishiName}」への挑戦状QR`} onClose={handleClose}>
      <div className={styles.body}>
        <p className={styles.caption}>
          友達のスマホカメラで読み取ると、この力士へ1タップで対戦を挑めます。
        </p>

        {encoded ? (
          <div className={styles.qrFrame}>
            <svg
              viewBox={`0 0 ${encoded.svg.viewBoxSize} ${encoded.svg.viewBoxSize}`}
              className={styles.qrSvg}
              role="img"
              aria-label={`「${rikishiName}」への挑戦状QRコード`}
              data-testid="challenge-qr-svg"
              shapeRendering="crispEdges"
            >
              <rect
                width={encoded.svg.viewBoxSize}
                height={encoded.svg.viewBoxSize}
                fill="#ffffff"
              />
              <path d={encoded.svg.pathData} fill="#1f1916" />
            </svg>
          </div>
        ) : (
          <p className={styles.errorText}>QRコードを生成できませんでした</p>
        )}

        <div className={styles.urlBox} data-testid="challenge-qr-url">
          {challengeUrl}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.actionBtn}
            onClick={handleCopy}
            data-testid="challenge-qr-copy-btn"
          >
            URLをコピー
          </button>
          <button
            type="button"
            className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
            onClick={handleDownloadPng}
            disabled={!encoded || saving}
            data-testid="challenge-qr-download-btn"
          >
            {saving ? "保存中…" : "QR画像を保存"}
          </button>
        </div>

        {statusMsg ? (
          <output className={styles.statusMsg} aria-live="polite" data-testid="challenge-qr-status">
            {statusMsg}
          </output>
        ) : null}
      </div>
    </SumoDialog>
  );
}
