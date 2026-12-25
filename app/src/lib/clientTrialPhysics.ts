import Matter from "matter-js";
import {
  getInkMaterialSpec,
  MAX_INK_PERCENT,
  MAX_TOTAL_SEGMENTS,
  normalizeAndValidateStrokes,
} from "./inkPhysics";
import type { InkStroke } from "./types";

export interface TrialDropFrame {
  readonly dx: number;
  readonly dy: number;
  readonly angle: number;
}

export interface TrialDropResult {
  readonly frames: readonly TrialDropFrame[];
  readonly maxTiltDeg: number;
  readonly forwardReachPx: number;
  readonly verdict: string;
}

/**
 * Runs a lightweight 1.5-second local Matter.js balance + forward lunge drop in S3 Draw Studio
 * so players can verify stance stability and forward drive toward 正面 (right) before battling.
 */
export function runClientTrialDrop(strokes: readonly InkStroke[]): TrialDropResult {
  const normalized = normalizeAndValidateStrokes(strokes, { maxInkPercent: MAX_INK_PERCENT });
  if (!normalized.ok) {
    return { frames: [], maxTiltDeg: 0, forwardReachPx: 0, verdict: "まず線を描いてみよう" };
  }

  const engine = Matter.Engine.create({
    gravity: { x: 0, y: 1.35, scale: 0.001 },
  });

  const parts: Matter.Body[] = [];
  let totalLen = 0;
  let wFriction = 0;
  let wRestitution = 0;

  for (const stroke of normalized.strokes) {
    const spec = getInkMaterialSpec(stroke.mat);
    for (let i = 1; i < stroke.pts.length; i += 1) {
      if (parts.length >= MAX_TOTAL_SEGMENTS) {
        break;
      }
      const p0 = stroke.pts[i - 1]!;
      const p1 = stroke.pts[i]!;
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const len = Math.hypot(dx, dy);
      if (len < 2) continue;
      totalLen += len;
      wFriction += spec.friction * len;
      wRestitution += spec.restitution * len;
      parts.push(
        Matter.Bodies.rectangle((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, len + 5, 8, {
          angle: Math.atan2(dy, dx),
          chamfer: { radius: 3.5 },
          friction: spec.friction,
          restitution: spec.restitution,
        }),
      );
    }
    if (parts.length >= MAX_TOTAL_SEGMENTS) {
      break;
    }
  }

  if (parts.length === 0) {
    return { frames: [], maxTiltDeg: 0, forwardReachPx: 0, verdict: "もう少し描いてみよう" };
  }

  const compound = Matter.Body.create({
    parts,
    friction: totalLen > 0 ? wFriction / totalLen : 0.62,
    restitution: totalLen > 0 ? wRestitution / totalLen : 0.2,
    frictionAir: 0.02,
  });

  const floorY = 222;
  // Record origin BEFORE startOffsetY lift so dx/dy aligns drawn feet with floorY (no floor penetration)
  const initialX = compound.position.x;
  const initialY = compound.position.y;
  const startOffsetY = Math.min(0, floorY - 14 - compound.bounds.max.y);
  Matter.Body.translate(compound, { x: 0, y: startOffsetY });

  const floor = Matter.Bodies.rectangle(120, floorY + 12, 360, 24, {
    isStatic: true,
    friction: 0.65,
  });

  Matter.Composite.add(engine.world, [floor, compound]);

  const frames: TrialDropFrame[] = [];
  let maxTiltRad = 0;
  let maxForwardDx = 0;

  for (let step = 0; step < 90; step += 1) {
    if (step === 32) {
      // Rightward tachiai lunge test toward 正面 (right)
      Matter.Body.applyForce(compound, compound.position, {
        x: 0.0062 * compound.mass,
        y: -0.0048 * compound.mass,
      });
    } else if (step === 58) {
      // Counter bump from opponent direction to expose top-heavy wobble
      Matter.Body.applyForce(compound, compound.position, {
        x: -0.0044 * compound.mass,
        y: -0.0045 * compound.mass,
      });
    }
    Matter.Engine.update(engine, 1000 / 60);
    const tilt = Math.abs(compound.angle);
    if (tilt > maxTiltRad) {
      maxTiltRad = tilt;
    }
    const dx = Math.round((compound.position.x - initialX) * 10) / 10;
    if (dx > maxForwardDx) {
      maxForwardDx = dx;
    }
    frames.push({
      dx,
      dy: Math.round((compound.position.y - initialY) * 10) / 10,
      angle: Math.round(compound.angle * 1000) / 1000,
    });
  }

  Matter.World.clear(engine.world, false);
  Matter.Engine.clear(engine);

  const maxTiltDeg = Math.round((maxTiltRad * 180) / Math.PI);
  const forwardReachPx = Math.round(maxForwardDx);
  const hasBlueGlide = normalized.analysis.materialRatios.blue >= 30 && forwardReachPx >= 14;
  const verdict =
    maxTiltDeg < 22
      ? hasBlueGlide
        ? `青氷の滑走◎＆安定！（傾き${maxTiltDeg}°）このまま出陣OK`
        : `どっしり安定＆前進力◎（傾き${maxTiltDeg}°）このまま出陣OK`
      : maxTiltDeg < 55
        ? `少し揺れるが粘り強い形！（傾き${maxTiltDeg}°）`
        : `転びやすい！（傾き${maxTiltDeg}°）足元を広げて重心を低くしよう`;

  return { frames, maxTiltDeg, forwardReachPx, verdict };
}
