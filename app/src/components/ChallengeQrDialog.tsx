"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BRAND_DOWNLOAD_PREFIX, BRAND_NAME, BRAND_STAMP_CHAR, BRAND_SUBTITLE } from "@/lib/brand";
import { triggerBlobDownload } from "@/lib/browserDownload";
import { buildQrSvgPath, encodeQrCode, type QrMatrix, renderQrToCanvas } from "@/lib/qrCode";
import { normalizePublicUrl } from "@/lib/siteUrl";
import { playSumoSfx } from "@/lib/sumoAudio";
import styles from "./ChallengeQrDialog.module.css";
import { LinkIcon, QrIcon } from "./EzumoIcons";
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

  ctx.fillStyle = "#fbf7ee";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#2b231d";
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, width - 28, height - 28);

  ctx.fillStyle = "#2b231d";
  ctx.fillRect(14, 14, width - 28, 66);
  ctx.fillStyle = "#c9312b";
  ctx.fillRect(30, 26, 42, 42);
  ctx.fillStyle = "#fffdf8";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '900 24px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText(BRAND_STAMP_CHAR, 51, 48);

  ctx.textAlign = "left";
  ctx.font = '900 26px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText(`${BRAND_NAME}（${BRAND_SUBTITLE}）· 挑戦状QR`, 86, 48, width - 116);

  const qrSize = 360;
  const qrX = (width - qrSize) / 2;
  const qrY = 104;
  ctx.fillStyle = "#fffdf8";
  ctx.fillRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
  renderQrToCanvas(ctx, matrix, qrX, qrY, qrSize, { quietZoneModules: 4 });
  ctx.strokeStyle = "#2b231d";
  ctx.lineWidth = 3;
  ctx.strokeRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);

  ctx.fillStyle = "#2b231d";
  ctx.textAlign = "center";
  ctx.font = '900 28px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText(`「${rikishiName}」に挑め！`, width / 2, 514, width - 56);

  ctx.fillStyle = "#5c5047";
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
  const safeUrl = useMemo(() => normalizePublicUrl(challengeUrl), [challengeUrl]);
  const contextKey = open && safeUrl ? `${rikishiId}:${safeUrl}` : "";

  const [asyncState, setAsyncState] = useState<{
    readonly key: string;
    readonly statusMsg: string | null;
    readonly saving: boolean;
  }>({ key: "", statusMsg: null, saving: false });

  const activeContextRef = useRef(contextKey);
  const runSeqRef = useRef(0);
  useEffect(() => {
    runSeqRef.current += 1;
    activeContextRef.current = contextKey;
    return () => {
      runSeqRef.current += 1;
      activeContextRef.current = "";
    };
  }, [contextKey]);

  const statusMsg = asyncState.key === contextKey ? asyncState.statusMsg : null;
  const saving = asyncState.key === contextKey && asyncState.saving;

  const encoded = useMemo(() => {
    if (!open || !safeUrl) {
      return null;
    }
    try {
      const matrix = encodeQrCode(safeUrl);
      const svg = buildQrSvgPath(matrix, 4);
      return { matrix, svg };
    } catch {
      return null;
    }
  }, [open, safeUrl]);

  const handleClose = () => {
    runSeqRef.current += 1;
    activeContextRef.current = "";
    setAsyncState({ key: "", statusMsg: null, saving: false });
    onClose();
  };

  const handleCopy = async () => {
    if (!safeUrl || !contextKey) {
      return;
    }
    const startedKey = contextKey;
    const startedSeq = runSeqRef.current;
    try {
      await navigator.clipboard.writeText(safeUrl);
      if (activeContextRef.current !== startedKey || runSeqRef.current !== startedSeq) {
        return;
      }
      playSumoSfx("tick");
      setAsyncState((prev) => ({
        key: startedKey,
        saving: prev.key === startedKey ? prev.saving : false,
        statusMsg: "挑戦状URLをコピーしました",
      }));
    } catch {
      if (activeContextRef.current !== startedKey || runSeqRef.current !== startedSeq) {
        return;
      }
      setAsyncState((prev) => ({
        key: startedKey,
        saving: prev.key === startedKey ? prev.saving : false,
        statusMsg: `URL: ${safeUrl}`,
      }));
    }
  };

  const handleDownloadPng = async () => {
    if (!encoded || !contextKey || saving) {
      return;
    }
    const startedKey = contextKey;
    const startedSeq = runSeqRef.current;
    setAsyncState({ key: startedKey, statusMsg: null, saving: true });
    try {
      const blob = await renderChallengeQrCardPng(encoded.matrix, rikishiName);
      if (activeContextRef.current !== startedKey || runSeqRef.current !== startedSeq) {
        return;
      }
      if (!blob) {
        setAsyncState({
          key: startedKey,
          statusMsg: "QR画像の生成に失敗しました",
          saving: false,
        });
        return;
      }
      triggerBlobDownload(
        blob,
        `${BRAND_DOWNLOAD_PREFIX}-qr-${sanitizeFilenameSegment(rikishiId)}.png`,
      );
      playSumoSfx("tick");
      setAsyncState({
        key: startedKey,
        statusMsg: "挑戦状QR画像を保存しました",
        saving: false,
      });
    } catch {
      if (activeContextRef.current !== startedKey || runSeqRef.current !== startedSeq) {
        return;
      }
      setAsyncState({
        key: startedKey,
        statusMsg: "QR画像の保存に失敗しました",
        saving: false,
      });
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
              <path d={encoded.svg.pathData} fill="#2b231d" />
            </svg>
          </div>
        ) : (
          <p className={styles.errorText}>QRコードを生成できませんでした</p>
        )}

        {safeUrl ? (
          <div className={styles.urlBox} data-testid="challenge-qr-url">
            {safeUrl}
          </div>
        ) : null}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.actionBtn}
            onClick={handleCopy}
            disabled={!safeUrl}
            data-testid="challenge-qr-copy-btn"
          >
            <LinkIcon size={15} />
            <span>URLをコピー</span>
          </button>
          <button
            type="button"
            className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
            onClick={handleDownloadPng}
            disabled={!encoded || saving}
            data-testid="challenge-qr-download-btn"
          >
            <QrIcon size={15} />
            <span>{saving ? "保存中…" : "QR画像を保存"}</span>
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
