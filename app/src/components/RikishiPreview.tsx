"use client";

import { useEffect, useRef } from "react";
import { drawRikishiThumbnail } from "@/lib/sumoCanvas";
import type { InkStroke } from "@/lib/types";

interface RikishiPreviewProps {
  readonly strokes: readonly InkStroke[];
  readonly size: number;
  readonly label: string;
  readonly mirrorX?: boolean;
  readonly className?: string;
}

export function RikishiPreview({
  strokes,
  size,
  label,
  mirrorX = false,
  className,
}: RikishiPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawRikishiThumbnail(ctx, size, size, strokes, {
      mirrorX,
      padding: Math.max(4, Math.round(size * 0.08)),
    });
  }, [strokes, size, mirrorX]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className={className}
      style={{ width: size, height: size, display: "block" }}
      role="img"
      aria-label={`${label}のイラスト`}
    />
  );
}
