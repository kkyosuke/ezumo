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
  readonly verdict: string;
}

/**
 * Runs a lightweight 1.5-second local Matter.js balance drop in the drawing studio (S3)
 * so players can test whether their drawn shape stands firm or tips over before entering battle.
 */
export function runClientTrialDrop(strokes: readonly InkStroke[]): TrialDropResult {
  const normalized = normalizeAndValidateStrokes(strokes, { maxInkPercent: MAX_INK_PERCENT });
  if (!normalized.ok) {
    return { frames: [], maxTiltDeg: 0, verdict: "まず線を描いてみよう" };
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
    return { frames: [], maxTiltDeg: 0, verdict: "もう少し描いてみよう" };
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

  const floor = Matter.Bodies.rectangle(120, floorY + 12, 320, 24, {
    isStatic: true,
    friction: 0.65,
  });

  Matter.Composite.add(engine.world, [floor, compound]);

  const frames: TrialDropFrame[] = [];
  let maxTiltRad = 0;

  for (let step = 0; step < 90; step += 1) {
    if (step === 35 || step === 60) {
      // Gentle paper-sumo tap to reveal top-heavy wobble
      Matter.Body.applyForce(compound, compound.position, {
        x: (step === 35 ? 1 : -1) * 0.004 * compound.mass,
        y: -0.005 * compound.mass,
      });
    }
    Matter.Engine.update(engine, 1000 / 60);
    const tilt = Math.abs(compound.angle);
    if (tilt > maxTiltRad) {
      maxTiltRad = tilt;
    }
    frames.push({
      dx: Math.round((compound.position.x - initialX) * 10) / 10,
      dy: Math.round((compound.position.y - initialY) * 10) / 10,
      angle: Math.round(compound.angle * 1000) / 1000,
    });
  }

  Matter.World.clear(engine.world, false);
  Matter.Engine.clear(engine);

  const maxTiltDeg = Math.round((maxTiltRad * 180) / Math.PI);
  const verdict =
    maxTiltDeg < 22
      ? "どっしり安定！このまま出陣OK"
      : maxTiltDeg < 55
        ? "少し揺れるが粘り強い形！"
        : "転びやすい！足元を広げると安定";

  return { frames, maxTiltDeg, verdict };
}
