import Matter from "matter-js";
import { DRAW_CANVAS_SIZE, getInkMaterialSpec } from "@/lib/inkPhysics";
import type { InkStroke, Kimarite, MatchReplayData, MatchSide, ReplayFrame } from "@/lib/types";
import {
  classifyRingOutKimarite,
  classifyToppleKimarite,
  computeAgilityScale,
  computeTargetMass,
  DOHYO_CENTER_X,
  DOHYO_HALF_WIDTH,
  DOHYO_HEIGHT,
  DOHYO_Y,
  getBattlePhase,
  isRingOutPosition,
  PHASE2_END_STEP,
  resolveTimeoutWinner,
  STAGE_HEIGHT,
  STAGE_WIDTH,
} from "./rules";

export { DOHYO_HALF_WIDTH, DOHYO_Y, STAGE_HEIGHT, STAGE_WIDTH };

export const STAGE_DRAW_SCALE = 0.5;
export const STROKE_THICKNESS_STAGE = 7;

const STEP_DT_MS = 1000 / 60;
const MAX_STEPS = 900;
const TOPPLE_ANGLE_RAD = 1.42;
const TOPPLE_HOLD_STEPS = 18;

export interface SimulateMatchInput {
  readonly eastStrokes: readonly InkStroke[];
  readonly eastInkPercent: number;
  readonly westStrokes: readonly InkStroke[];
  readonly westInkPercent: number;
  readonly seed: number;
}

export interface SimulateMatchResult {
  readonly winnerSide: MatchSide;
  readonly kimarite: Kimarite;
  readonly durationMs: number;
  readonly replay: MatchReplayData;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function normalizeAngle(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

interface BuiltRikishiBody {
  readonly body: Matter.Body;
  readonly anchorOffset: readonly [number, number];
  readonly agility: number;
  readonly footBlueRatio: number;
  readonly footBlackRatio: number;
  readonly frontRedRatio: number;
}

function buildRikishiBody(options: {
  readonly strokes: readonly InkStroke[];
  readonly inkPercent: number;
  readonly label: MatchSide;
  readonly spawnCenterX: number;
  readonly mirrorX: boolean;
}): BuiltRikishiBody {
  // First pass: measure stage-space bounds so foot/front zones reflect actual drawing anatomy
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const stroke of options.strokes) {
    for (const pt of stroke.pts) {
      const x = (options.mirrorX ? DRAW_CANVAS_SIZE - pt[0] : pt[0]) * STAGE_DRAW_SCALE;
      const y = pt[1] * STAGE_DRAW_SCALE;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const hasBounds = Number.isFinite(minX) && Number.isFinite(maxY);
  const spanX = hasBounds ? Math.max(12, maxX - minX) : 60;
  const spanY = hasBounds ? Math.max(12, maxY - minY) : 60;
  const footThresholdY = hasBounds ? maxY - Math.max(8, spanY * 0.28) : 999;
  const frontCutX = options.mirrorX
    ? minX + Math.max(10, spanX * 0.34)
    : maxX - Math.max(10, spanX * 0.34);

  const parts: Matter.Body[] = [];
  let totalLen = 0;
  let weightedFriction = 0;
  let weightedFrictionStatic = 0;
  let weightedRestitution = 0;
  let footLen = 0;
  let footBlueLen = 0;
  let footBlackLen = 0;
  let frontLen = 0;
  let frontRedLen = 0;

  for (const stroke of options.strokes) {
    const matSpec = getInkMaterialSpec(stroke.mat);
    for (let i = 1; i < stroke.pts.length; i += 1) {
      const p0 = stroke.pts[i - 1]!;
      const p1 = stroke.pts[i]!;
      const x0 = (options.mirrorX ? DRAW_CANVAS_SIZE - p0[0] : p0[0]) * STAGE_DRAW_SCALE;
      const y0 = p0[1] * STAGE_DRAW_SCALE;
      const x1 = (options.mirrorX ? DRAW_CANVAS_SIZE - p1[0] : p1[0]) * STAGE_DRAW_SCALE;
      const y1 = p1[1] * STAGE_DRAW_SCALE;

      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 1.5) {
        continue;
      }
      const midX = (x0 + x1) / 2;
      const midY = (y0 + y1) / 2;
      const angle = Math.atan2(dy, dx);

      const inFootZone = hasBounds && midY >= footThresholdY;
      const inFrontZone = hasBounds && (options.mirrorX ? midX <= frontCutX : midX >= frontCutX);
      if (inFootZone) {
        footLen += len;
        if (stroke.mat === "blue") footBlueLen += len;
        if (stroke.mat === "black") footBlackLen += len;
      }
      if (inFrontZone) {
        frontLen += len;
        if (stroke.mat === "red") frontRedLen += len;
      }

      // Emphasize zone-localized material behavior: icy feet glide cleanly, ink feet anchor firmly, rubber fronts bounce
      const partFriction =
        inFootZone && stroke.mat === "blue"
          ? 0.02
          : inFootZone && stroke.mat === "black"
            ? 0.74
            : matSpec.friction;
      const partFrictionStatic =
        inFootZone && stroke.mat === "blue"
          ? 0.03
          : inFootZone && stroke.mat === "black"
            ? 0.84
            : matSpec.frictionStatic;
      const partRestitution =
        inFrontZone && stroke.mat === "red"
          ? Math.min(0.96, matSpec.restitution + 0.08)
          : matSpec.restitution;

      totalLen += len;
      weightedFriction += partFriction * len;
      weightedFrictionStatic += partFrictionStatic * len;
      weightedRestitution += partRestitution * len;

      parts.push(
        Matter.Bodies.rectangle(
          midX,
          midY,
          len + STROKE_THICKNESS_STAGE * 0.65,
          STROKE_THICKNESS_STAGE,
          {
            angle,
            chamfer: { radius: STROKE_THICKNESS_STAGE * 0.45 },
            friction: partFriction,
            frictionStatic: partFrictionStatic,
            restitution: partRestitution,
            density: 0.002 * matSpec.densityFactor,
            label: options.label,
          },
        ),
      );
    }
  }

  const effFriction = totalLen > 0 ? weightedFriction / totalLen : 0.62;
  const effFrictionStatic = totalLen > 0 ? weightedFrictionStatic / totalLen : 0.72;
  const effRestitution = totalLen > 0 ? weightedRestitution / totalLen : 0.2;
  const footBlueRatio = footLen > 0 ? footBlueLen / footLen : 0;
  const footBlackRatio = footLen > 0 ? footBlackLen / footLen : 0;
  const frontRedRatio = frontLen > 0 ? frontRedLen / frontLen : 0;

  if (parts.length === 0) {
    parts.push(
      Matter.Bodies.rectangle(60, 100, 32, 32, {
        friction: effFriction,
        frictionStatic: effFrictionStatic,
        restitution: effRestitution,
        label: options.label,
      }),
    );
  }

  const compound = Matter.Body.create({
    parts,
    label: options.label,
    friction: effFriction,
    frictionStatic: effFrictionStatic,
    restitution: effRestitution,
    frictionAir: 0.024,
  });

  const anchorOffset: readonly [number, number] = [
    round1(-compound.position.x),
    round1(-compound.position.y),
  ];

  const targetMass = computeTargetMass(options.inkPercent);
  Matter.Body.setMass(compound, targetMass);
  const minInertia = targetMass * 900;
  if (compound.inertia < minInertia) {
    Matter.Body.setInertia(compound, minInertia);
  }

  const dohyoTopY = DOHYO_Y - DOHYO_HEIGHT / 2;
  const shiftX = options.spawnCenterX - (compound.bounds.min.x + compound.bounds.max.x) / 2;
  const shiftY = dohyoTopY - 3 - compound.bounds.max.y;
  Matter.Body.translate(compound, { x: shiftX, y: shiftY });

  return {
    body: compound,
    anchorOffset,
    agility: computeAgilityScale(targetMass),
    footBlueRatio,
    footBlackRatio,
    frontRedRatio,
  };
}

export function simulateSumoMatch(input: SimulateMatchInput): SimulateMatchResult {
  const rng = createMulberry32(input.seed);
  const engine = Matter.Engine.create({
    gravity: { x: 0, y: 1.35, scale: 0.001 },
    positionIterations: 8,
    velocityIterations: 6,
  });

  const dohyoPlank = Matter.Bodies.rectangle(
    DOHYO_CENTER_X,
    DOHYO_Y,
    DOHYO_HALF_WIDTH * 2,
    DOHYO_HEIGHT,
    {
      isStatic: true,
      friction: 0.65,
      frictionStatic: 0.75,
      restitution: 0.15,
      label: "dohyo",
    },
  );

  const eastBuilt = buildRikishiBody({
    strokes: input.eastStrokes,
    inkPercent: input.eastInkPercent,
    label: "east",
    spawnCenterX: DOHYO_CENTER_X - 78,
    mirrorX: false,
  });
  const westBuilt = buildRikishiBody({
    strokes: input.westStrokes,
    inkPercent: input.westInkPercent,
    label: "west",
    spawnCenterX: DOHYO_CENTER_X + 78,
    mirrorX: true,
  });

  Matter.Composite.add(engine.world, [dohyoPlank, eastBuilt.body, westBuilt.body]);

  let hadContact = false;
  let stepImpact = 0;

  Matter.Events.on(engine, "collisionStart", (event) => {
    let reboundApplied = false;
    for (const pair of event.pairs) {
      const aLabel = pair.bodyA.parent.label;
      const bLabel = pair.bodyB.parent.label;
      if ((aLabel === "east" && bLabel === "west") || (aLabel === "west" && bLabel === "east")) {
        hadContact = true;
        const relSpeed = Math.hypot(
          eastBuilt.body.velocity.x - westBuilt.body.velocity.x,
          eastBuilt.body.velocity.y - westBuilt.body.velocity.y,
        );
        // More sensitive impact normalization so medium clashes spark & heavy slams hit 0.8-1.0
        stepImpact = Math.max(stepImpact, Math.min(1, relSpeed / 4.2));

        // Localized rubber rebound when a fighter leads with red-rubber strokes on its front edge.
        // Apply at most once per step so multi-part compound collisions cannot stack N× impulse.
        if (!reboundApplied && relSpeed >= 1.2) {
          reboundApplied = true;
          const pushDirFromEast = westBuilt.body.position.x >= eastBuilt.body.position.x ? 1 : -1;
          if (eastBuilt.frontRedRatio >= 0.3) {
            const boost = Math.min(0.015, relSpeed * 0.0028) * eastBuilt.frontRedRatio;
            Matter.Body.applyForce(westBuilt.body, westBuilt.body.position, {
              x: pushDirFromEast * boost * westBuilt.body.mass,
              y: -boost * 0.45 * westBuilt.body.mass,
            });
          }
          if (westBuilt.frontRedRatio >= 0.3) {
            const boost = Math.min(0.015, relSpeed * 0.0028) * westBuilt.frontRedRatio;
            Matter.Body.applyForce(eastBuilt.body, eastBuilt.body.position, {
              x: -pushDirFromEast * boost * eastBuilt.body.mass,
              y: -boost * 0.45 * eastBuilt.body.mass,
            });
          }
        }
      } else if (
        (aLabel === "dohyo" && (bLabel === "east" || bLabel === "west")) ||
        (bLabel === "dohyo" && (aLabel === "east" || aLabel === "west"))
      ) {
        const fighter = aLabel === "dohyo" ? pair.bodyB.parent : pair.bodyA.parent;
        const slamSpeed = Math.abs(fighter.velocity.y);
        if (slamSpeed > 2.2) {
          stepImpact = Math.max(stepImpact, Math.min(0.42, slamSpeed / 7.5));
        }
      }
    }
  });

  const frames: ReplayFrame[] = [];
  let eastToppleSteps = 0;
  let westToppleSteps = 0;
  let dohyoTilt = 0;
  let winnerSide: MatchSide | null = null;
  let kimarite: Kimarite = "寄り切り";
  let finishStep = MAX_STEPS;

  const suddenDeathBias = rng() < 0.5 ? 1 : -1;
  // Blue-ice feet hug the dohyo with low hop & extra slide thrust; black-ink feet stay grounded
  const eastDriveMult = 1 + (eastBuilt.footBlueRatio >= 0.35 ? 0.22 * eastBuilt.footBlueRatio : 0);
  const westDriveMult = 1 + (westBuilt.footBlueRatio >= 0.35 ? 0.22 * westBuilt.footBlueRatio : 0);
  const eastHopMult =
    1 -
    (eastBuilt.footBlueRatio >= 0.35
      ? 0.28 * eastBuilt.footBlueRatio
      : eastBuilt.footBlackRatio >= 0.5
        ? 0.1 * eastBuilt.footBlackRatio
        : 0);
  const westHopMult =
    1 -
    (westBuilt.footBlueRatio >= 0.35
      ? 0.28 * westBuilt.footBlueRatio
      : westBuilt.footBlackRatio >= 0.5
        ? 0.1 * westBuilt.footBlackRatio
        : 0);

  for (let step = 0; step <= MAX_STEPS; step += 1) {
    const phase = getBattlePhase(step);

    if (step > 0) {
      if (phase === 1) {
        // Opening tachiai dash burst right at the start so both wrestlers slam into center quickly
        if (step === 4 || step === 10 || step === 16) {
          const lungeE = 0.0145 * (0.9 + rng() * 0.25) * eastDriveMult;
          const lungeW = 0.0145 * (0.9 + rng() * 0.25) * westDriveMult;
          const dirE = eastBuilt.body.position.x < westBuilt.body.position.x ? 1 : -1;
          Matter.Body.applyForce(eastBuilt.body, eastBuilt.body.position, {
            x: dirE * lungeE * eastBuilt.body.mass * eastBuilt.agility,
            y: -0.0085 * eastHopMult * eastBuilt.body.mass * eastBuilt.agility,
          });
          Matter.Body.applyForce(westBuilt.body, westBuilt.body.position, {
            x: -dirE * lungeW * westBuilt.body.mass * westBuilt.agility,
            y: -0.0085 * westHopMult * westBuilt.body.mass * westBuilt.agility,
          });
        } else if (step % 9 === 0) {
          // Rhythmic paper-sumo "tonton" board-tap hops and forward charges
          const jitterE = (0.85 + rng() * 0.4) * eastDriveMult;
          const jitterW = (0.85 + rng() * 0.4) * westDriveMult;
          const dirE = eastBuilt.body.position.x < westBuilt.body.position.x ? 1 : -1;
          const dirW = -dirE;
          Matter.Body.applyForce(eastBuilt.body, eastBuilt.body.position, {
            x: dirE * 0.0125 * eastBuilt.body.mass * eastBuilt.agility * jitterE,
            y: -(0.007 + rng() * 0.0055) * eastHopMult * eastBuilt.body.mass * eastBuilt.agility,
          });
          Matter.Body.applyForce(westBuilt.body, westBuilt.body.position, {
            x: dirW * 0.0125 * westBuilt.body.mass * westBuilt.agility * jitterW,
            y: -(0.007 + rng() * 0.0055) * westHopMult * westBuilt.body.mass * westBuilt.agility,
          });
        }
      } else if (phase === 2 && step % 8 === 0) {
        // Phase 2 grapple: rhythmic tonton taps + periodic explosive tsuppari thrusts
        const isTsuppari = step % 24 === 0;
        const baseScale = isTsuppari ? 0.0175 : 0.0125;
        const tapE = (rng() - (isTsuppari ? 0.14 : 0.28)) * baseScale * eastDriveMult;
        const tapW = (rng() - (isTsuppari ? 0.14 : 0.28)) * baseScale * westDriveMult;
        const centerDirE = Math.sign(westBuilt.body.position.x - eastBuilt.body.position.x) || 1;
        const centerDirW = -centerDirE;
        const hopE = ((isTsuppari ? 0.009 : 0.006) + rng() * 0.0065) * eastHopMult;
        const hopW = ((isTsuppari ? 0.009 : 0.006) + rng() * 0.0065) * westHopMult;
        Matter.Body.applyForce(eastBuilt.body, eastBuilt.body.position, {
          x: centerDirE * tapE * eastBuilt.body.mass * eastBuilt.agility,
          y: -hopE * eastBuilt.body.mass * eastBuilt.agility,
        });
        Matter.Body.applyForce(westBuilt.body, westBuilt.body.position, {
          x: centerDirW * tapW * westBuilt.body.mass * westBuilt.agility,
          y: -hopW * westBuilt.body.mass * westBuilt.agility,
        });
      } else if (phase === 3) {
        const progress = (step - PHASE2_END_STEP) / (MAX_STEPS - PHASE2_END_STEP);
        dohyoTilt =
          Math.sin(progress * Math.PI * 3.5) * (0.075 + progress * 0.145) +
          suddenDeathBias * progress * 0.125;
        Matter.Body.setAngle(dohyoPlank, dohyoTilt);
        if (step % 7 === 0) {
          const push = (0.0105 + progress * 0.0135) * (0.72 + rng() * 0.58);
          const dirE = Math.sign(westBuilt.body.position.x - eastBuilt.body.position.x) || 1;
          Matter.Body.applyForce(eastBuilt.body, eastBuilt.body.position, {
            x: dirE * push * eastBuilt.body.mass * eastBuilt.agility,
            y: -(0.009 + progress * 0.0065) * eastBuilt.body.mass * eastBuilt.agility,
          });
          Matter.Body.applyForce(westBuilt.body, westBuilt.body.position, {
            x: -dirE * push * westBuilt.body.mass * westBuilt.agility,
            y: -(0.009 + progress * 0.0065) * westBuilt.body.mass * westBuilt.agility,
          });
        }
      }

      Matter.Engine.update(engine, STEP_DT_MS);
    }

    const eastAngle = normalizeAngle(eastBuilt.body.angle);
    const westAngle = normalizeAngle(westBuilt.body.angle);

    if (step % 2 === 0 || step === MAX_STEPS) {
      frames.push([
        Math.round(step * STEP_DT_MS),
        round1(eastBuilt.body.position.x),
        round1(eastBuilt.body.position.y),
        round3(eastAngle),
        round1(westBuilt.body.position.x),
        round1(westBuilt.body.position.y),
        round3(westAngle),
        round3(dohyoTilt),
        phase,
        round3(stepImpact),
      ]);
      stepImpact = 0;
    }

    const eastOut = isRingOutPosition(eastBuilt.body.position.x, eastBuilt.body.position.y);
    const westOut = isRingOutPosition(westBuilt.body.position.x, westBuilt.body.position.y);

    if (eastOut || westOut) {
      finishStep = step;
      if (eastOut && !westOut) {
        winnerSide = "west";
        kimarite = classifyRingOutKimarite({
          hadContact,
          phase,
          loserSpeed: Math.hypot(eastBuilt.body.velocity.x, eastBuilt.body.velocity.y),
          fromBehind:
            eastBuilt.body.position.x > DOHYO_CENTER_X ||
            (Math.abs(eastAngle) > 1.0 && westBuilt.body.position.x < eastBuilt.body.position.x),
        });
      } else if (westOut && !eastOut) {
        winnerSide = "east";
        kimarite = classifyRingOutKimarite({
          hadContact,
          phase,
          loserSpeed: Math.hypot(westBuilt.body.velocity.x, westBuilt.body.velocity.y),
          fromBehind:
            westBuilt.body.position.x < DOHYO_CENTER_X ||
            (Math.abs(westAngle) > 1.0 && eastBuilt.body.position.x > westBuilt.body.position.x),
        });
      } else {
        winnerSide = eastBuilt.body.position.y >= westBuilt.body.position.y ? "west" : "east";
        kimarite = phase === 3 ? "うっちゃり" : "押し出し";
      }
      break;
    }

    eastToppleSteps = Math.abs(eastAngle) >= TOPPLE_ANGLE_RAD ? eastToppleSteps + 1 : 0;
    westToppleSteps = Math.abs(westAngle) >= TOPPLE_ANGLE_RAD ? westToppleSteps + 1 : 0;

    if (eastToppleSteps >= TOPPLE_HOLD_STEPS || westToppleSteps >= TOPPLE_HOLD_STEPS) {
      finishStep = step;
      if (eastToppleSteps >= TOPPLE_HOLD_STEPS && westToppleSteps < TOPPLE_HOLD_STEPS) {
        winnerSide = "west";
        kimarite = classifyToppleKimarite({
          hadContact,
          winnerAbove: westBuilt.body.position.y < eastBuilt.body.position.y - 8,
          winnerBelow: westBuilt.body.position.y > eastBuilt.body.position.y + 8,
          loserFallingFast: eastBuilt.body.velocity.y >= 1.8,
          nearEdge: Math.abs(eastBuilt.body.position.x - DOHYO_CENTER_X) >= DOHYO_HALF_WIDTH - 42,
        });
      } else if (westToppleSteps >= TOPPLE_HOLD_STEPS && eastToppleSteps < TOPPLE_HOLD_STEPS) {
        winnerSide = "east";
        kimarite = classifyToppleKimarite({
          hadContact,
          winnerAbove: eastBuilt.body.position.y < westBuilt.body.position.y - 8,
          winnerBelow: eastBuilt.body.position.y > westBuilt.body.position.y + 8,
          loserFallingFast: westBuilt.body.velocity.y >= 1.8,
          nearEdge: Math.abs(westBuilt.body.position.x - DOHYO_CENTER_X) >= DOHYO_HALF_WIDTH - 42,
        });
      } else {
        winnerSide = Math.abs(eastAngle) <= Math.abs(westAngle) ? "east" : "west";
        kimarite = "上手投げ";
      }
      break;
    }
  }

  if (winnerSide === null) {
    finishStep = MAX_STEPS;
    winnerSide = resolveTimeoutWinner({
      eastX: eastBuilt.body.position.x,
      eastAngle: normalizeAngle(eastBuilt.body.angle),
      westX: westBuilt.body.position.x,
      westAngle: normalizeAngle(westBuilt.body.angle),
    });
    kimarite = "寄り切り";
  }

  if (finishStep % 2 === 1) {
    frames.push([
      Math.round(finishStep * STEP_DT_MS),
      round1(eastBuilt.body.position.x),
      round1(eastBuilt.body.position.y),
      round3(normalizeAngle(eastBuilt.body.angle)),
      round1(westBuilt.body.position.x),
      round1(westBuilt.body.position.y),
      round3(normalizeAngle(westBuilt.body.angle)),
      round3(dohyoTilt),
      getBattlePhase(finishStep),
      round3(stepImpact),
    ]);
  }

  Matter.World.clear(engine.world, false);
  Matter.Engine.clear(engine);

  return {
    winnerSide,
    kimarite,
    durationMs: Math.max(100, Math.round(finishStep * STEP_DT_MS)),
    replay: {
      stageWidth: STAGE_WIDTH,
      stageHeight: STAGE_HEIGHT,
      dohyoY: DOHYO_Y,
      dohyoHalfWidth: DOHYO_HALF_WIDTH,
      eastOffset: eastBuilt.anchorOffset,
      westOffset: westBuilt.anchorOffset,
      frames,
    },
  };
}
