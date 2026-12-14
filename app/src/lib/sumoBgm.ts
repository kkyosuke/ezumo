"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  disconnectNodesOnEnded,
  isDocumentHidden,
  readBgmEnabled,
  subscribeBgmPref,
} from "./sumoAudio";

/**
 * Zero-dependency Japanese pentatonic (Yo-scale / Miyako-bushi) Web Audio BGM sequencer.
 * - Synthesizes shamisen/koto plucks, yokobue accents, o-daiko/shime-daiko drums, and hyoshigi
 *   clappers without external MP3/OGG assets.
 * - Respects browser autoplay policy (never triggers loud playback before a user gesture; unlocks
 *   on first pointerdown/keydown/click when BGM is enabled).
 * - Automatically suspends when `document.hidden` is true, softens volume under
 *   `prefers-reduced-motion: reduce`, and disconnects all audio nodes on `ended`.
 * - Uses owner tokens so App Router transitions never let an outgoing page silence a newly
 *   mounted screen's BGM track.
 */

export type SumoBgmTrackId = "lobby" | "draw" | "battle_1" | "battle_2" | "battle_3" | "victory";

export interface SumoBgmTrackSpec {
  readonly id: SumoBgmTrackId;
  readonly bpm: number;
  readonly transpose: number;
  /** Shamisen / koto main pentatonic phrase (32 sixteenth steps; 0 = rest). */
  readonly shamisen: readonly number[];
  /** Secondary koto / yokobue harmonic accompaniment (32 steps; 0 = rest). */
  readonly koto: readonly number[];
  /** Low shamisen / taiko root bass pulse (32 steps; 0 = rest). */
  readonly bass: readonly number[];
  /**
   * 32-step percussion string:
   * - `D`: O-daiko (deep sumo drum)
   * - `T`: Shime-daiko (tight high-tension drum + rim snap)
   * - `H`: Hyoshigi (wooden sumo clapper)
   * - `.`: rest
   */
  readonly taiko: string;
}

export const SUMO_BGM_STEP_COUNT = 32;
const SCHEDULE_AHEAD_SEC = 0.12;
const SCHEDULER_INTERVAL_MS = 25;
const MASTER_BGM_GAIN = 0.5;
const REDUCED_MOTION_BGM_GAIN = 0.34;

export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/**
 * Six Japanese pentatonic tracks covering every phase of Paper Sumo:
 * - `lobby`: D Yo-scale (D E G A B) festive sumo venue groove
 * - `draw`: D Yo-scale light playful koto/shamisen craft beat
 * - `battle_1` (立ち合い): A Miyako-bushi (A Bb D E F) bold charging theme (128 BPM)
 * - `battle_2` (組み合い): A Miyako-bushi driving interlocking clash (146 BPM)
 * - `battle_3` (サドンデス): B Miyako-bushi (+2 transpose) urgent sprint (168 BPM)
 * - `victory`: D Yo-scale celebratory matsuri fanfare loop (122 BPM)
 */
export const SUMO_BGM_TRACKS: Readonly<Record<SumoBgmTrackId, SumoBgmTrackSpec>> = {
  lobby: {
    id: "lobby",
    bpm: 104,
    transpose: 0,
    shamisen: [
      74, 0, 76, 0, 79, 0, 81, 79, 76, 0, 74, 0, 71, 0, 74, 0, 76, 0, 79, 0, 81, 0, 83, 81, 79, 0,
      76, 74, 76, 0, 74, 0,
    ],
    koto: [
      62, 0, 0, 69, 67, 0, 0, 69, 64, 0, 0, 69, 62, 0, 67, 0, 64, 0, 0, 69, 67, 0, 0, 71, 69, 0, 67,
      0, 62, 0, 69, 0,
    ],
    bass: [
      50, 0, 0, 0, 55, 0, 0, 0, 52, 0, 0, 0, 50, 0, 57, 0, 52, 0, 0, 0, 55, 0, 0, 0, 57, 0, 55, 0,
      50, 0, 57, 0,
    ],
    taiko: "D...T..HD...T.H.D...T..HD.T.T.H.",
  },
  draw: {
    id: "draw",
    bpm: 112,
    transpose: 0,
    shamisen: [
      74, 0, 79, 0, 76, 74, 71, 0, 74, 0, 76, 79, 81, 0, 0, 0, 79, 0, 81, 0, 83, 81, 79, 0, 76, 0,
      74, 71, 74, 0, 0, 0,
    ],
    koto: [
      62, 69, 67, 69, 64, 69, 62, 69, 62, 69, 67, 69, 69, 74, 69, 67, 67, 74, 69, 74, 71, 74, 69,
      74, 64, 69, 62, 69, 62, 67, 69, 0,
    ],
    bass: [
      50, 0, 57, 0, 52, 0, 50, 0, 50, 0, 55, 0, 57, 0, 50, 0, 55, 0, 57, 0, 59, 0, 55, 0, 52, 0, 50,
      0, 50, 0, 57, 0,
    ],
    taiko: "D..T..H.D..T..T.D..T..H.D.TT.H..",
  },
  battle_1: {
    id: "battle_1",
    bpm: 128,
    transpose: 0,
    shamisen: [
      69, 0, 70, 0, 74, 0, 76, 74, 70, 0, 69, 0, 65, 0, 69, 0, 69, 0, 74, 76, 77, 0, 76, 74, 70, 0,
      74, 70, 69, 0, 76, 0,
    ],
    koto: [
      57, 0, 64, 0, 62, 0, 64, 0, 58, 0, 62, 0, 57, 0, 64, 0, 57, 0, 62, 0, 65, 0, 64, 0, 58, 0, 62,
      0, 57, 64, 69, 0,
    ],
    bass: [
      45, 0, 45, 0, 50, 0, 52, 0, 46, 0, 45, 0, 50, 0, 45, 0, 45, 0, 50, 0, 53, 0, 52, 0, 46, 0, 50,
      0, 45, 0, 52, 0,
    ],
    taiko: "D.T.D.H.D.TTD.H.D.T.D.H.DDTTD.HH",
  },
  battle_2: {
    id: "battle_2",
    bpm: 146,
    transpose: 0,
    shamisen: [
      69, 70, 74, 0, 76, 77, 76, 74, 70, 74, 76, 0, 74, 70, 69, 0, 69, 74, 76, 77, 81, 0, 77, 76,
      74, 70, 74, 76, 77, 76, 74, 0,
    ],
    koto: [
      57, 62, 64, 69, 57, 62, 64, 69, 58, 62, 65, 70, 57, 62, 64, 69, 57, 62, 65, 69, 62, 65, 69,
      74, 58, 62, 64, 70, 57, 64, 69, 76,
    ],
    bass: [
      45, 45, 52, 0, 45, 50, 52, 0, 46, 46, 53, 0, 45, 50, 52, 0, 45, 45, 50, 0, 53, 53, 57, 0, 46,
      46, 52, 0, 45, 52, 57, 52,
    ],
    taiko: "D.TTD.HTD.TTDTHHD.TTD.HTDDTTDTHH",
  },
  battle_3: {
    id: "battle_3",
    bpm: 168,
    transpose: 2,
    shamisen: [
      69, 74, 76, 77, 81, 77, 76, 74, 70, 74, 77, 81, 82, 81, 77, 74, 69, 74, 76, 81, 82, 81, 77,
      76, 74, 76, 77, 81, 86, 0, 81, 0,
    ],
    koto: [
      69, 76, 81, 76, 69, 76, 81, 76, 70, 77, 82, 77, 69, 74, 77, 81, 69, 76, 81, 86, 70, 77, 82,
      86, 69, 76, 81, 86, 81, 77, 76, 81,
    ],
    bass: [
      45, 57, 45, 57, 50, 62, 52, 64, 46, 58, 46, 58, 45, 57, 52, 64, 45, 57, 50, 62, 53, 65, 52,
      64, 46, 58, 50, 62, 45, 52, 57, 0,
    ],
    taiko: "DTHTDTHTDTTTDTHHDTHTDTHTDTTTDHHH",
  },
  victory: {
    id: "victory",
    bpm: 122,
    transpose: 0,
    shamisen: [
      74, 0, 76, 79, 81, 0, 86, 0, 83, 81, 79, 76, 79, 0, 81, 0, 86, 0, 83, 81, 79, 0, 81, 83, 86,
      0, 88, 86, 81, 0, 74, 0,
    ],
    koto: [
      62, 69, 74, 69, 67, 74, 79, 74, 64, 71, 76, 71, 67, 74, 79, 74, 69, 74, 81, 74, 67, 74, 79,
      74, 69, 76, 81, 76, 62, 69, 74, 86,
    ],
    bass: [
      50, 0, 57, 0, 55, 0, 50, 0, 52, 0, 59, 0, 55, 0, 57, 0, 50, 0, 57, 0, 55, 0, 59, 0, 57, 0, 55,
      0, 50, 0, 57, 0,
    ],
    taiko: "D.H.T.HDD.H.T.H.D.H.T.HDD.TTH.HH",
  },
};

export interface SumoBgmController {
  setState(options: { readonly trackId: SumoBgmTrackId | null; readonly enabled: boolean }): void;
  setOwnerTrack(
    owner: symbol,
    options: { readonly trackId: SumoBgmTrackId | null; readonly enabled: boolean },
  ): void;
  releaseOwner(owner: symbol): void;
  unlockFromUserGesture(): void;
  stop(): void;
  dispose(): void;
  getCurrentTrackId(): SumoBgmTrackId | null;
  isActive(): boolean;
}

function prefersReducedMotionSafe(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Schedules a plucked shamisen/koto string note using a short percussive lowpass sweep.
 */
function schedulePluck(
  audioCtx: AudioContext,
  destination: GainNode,
  freq: number,
  start: number,
  duration: number,
  type: OscillatorType,
  peakGain: number,
  cutoffHz: number,
): void {
  const osc = audioCtx.createOscillator();
  const filter = audioCtx.createBiquadFilter();
  const gain = audioCtx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  filter.type = "lowpass";
  filter.frequency.setValueAtTime(cutoffHz, start);
  filter.frequency.exponentialRampToValueAtTime(Math.max(320, cutoffHz * 0.32), start + duration);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0007, start + duration);

  disconnectNodesOnEnded(osc, [osc, filter, gain]);
  osc.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  osc.start(start);
  osc.stop(start + duration + 0.015);
}

function isAudioToggleTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }
  const maybeEl = target as { closest?: (selector: string) => unknown };
  return (
    typeof maybeEl.closest === "function" &&
    maybeEl.closest('[data-sumo-audio-toggle="true"]') !== null
  );
}

export function createSumoBgmController(): SumoBgmController {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let activeOwner: symbol | null = null;
  let trackId: SumoBgmTrackId | null = null;
  let enabled = false;
  let stepIndex = 0;
  let nextStepTime = 0;
  let schedulerId: ReturnType<typeof setInterval> | null = null;
  let gestureListenerAttached = false;
  let visibilityListenerAttached = false;

  const stopScheduler = () => {
    if (schedulerId !== null) {
      clearInterval(schedulerId);
      schedulerId = null;
    }
  };

  const detachGestureUnlock = () => {
    if (!gestureListenerAttached || typeof window === "undefined") {
      return;
    }
    gestureListenerAttached = false;
    window.removeEventListener("pointerdown", handleUserGesture, true);
    window.removeEventListener("keydown", handleUserGesture, true);
    window.removeEventListener("click", handleUserGesture, true);
  };

  const attachGestureUnlock = () => {
    if (gestureListenerAttached || typeof window === "undefined") {
      return;
    }
    gestureListenerAttached = true;
    window.addEventListener("pointerdown", handleUserGesture, { capture: true, passive: true });
    window.addEventListener("keydown", handleUserGesture, { capture: true, passive: true });
    window.addEventListener("click", handleUserGesture, { capture: true, passive: true });
  };

  const attachVisibilityListener = () => {
    if (visibilityListenerAttached || typeof document === "undefined") {
      return;
    }
    visibilityListenerAttached = true;
    document.addEventListener("visibilitychange", handleVisibilityChange);
  };

  const detachVisibilityListener = () => {
    if (!visibilityListenerAttached || typeof document === "undefined") {
      return;
    }
    visibilityListenerAttached = false;
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  };

  const ensureAudioGraph = (): AudioContext | null => {
    if (typeof window === "undefined") {
      return null;
    }
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    try {
      if (!ctx || ctx.state === "closed") {
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        const level = prefersReducedMotionSafe() ? REDUCED_MOTION_BGM_GAIN : MASTER_BGM_GAIN;
        masterGain.gain.setValueAtTime(level, ctx.currentTime);
        masterGain.connect(ctx.destination);

        const sampleRate = ctx.sampleRate || 44_100;
        const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(sampleRate * 0.16)), sampleRate);
        const channel = buffer.getChannelData(0);
        // Deterministic LFSR noise buffer for crisp shime-daiko & hyoshigi transients
        let lfsr = 0x5a3d;
        for (let i = 0; i < channel.length; i += 1) {
          const bit = (lfsr ^ (lfsr >> 1)) & 1;
          lfsr = (lfsr >> 1) | (bit << 14);
          channel[i] = (lfsr & 1) === 1 ? 0.75 : -0.75;
        }
        noiseBuffer = buffer;
      }
      return ctx;
    } catch {
      return null;
    }
  };

  const scheduleTaiko = (
    audioCtx: AudioContext,
    destination: GainNode,
    kind: string,
    start: number,
  ) => {
    if (kind === "D") {
      // Deep resonant O-daiko boom
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(138, start);
      osc.frequency.exponentialRampToValueAtTime(46, start + 0.14);
      gain.gain.setValueAtTime(0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      disconnectNodesOnEnded(osc, [osc, gain]);
      osc.connect(gain);
      gain.connect(destination);
      osc.start(start);
      osc.stop(start + 0.17);
      return;
    }

    if (kind === "T") {
      // Crisp Shime-daiko body + taut skin snap
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(265, start);
      osc.frequency.exponentialRampToValueAtTime(118, start + 0.065);
      gain.gain.setValueAtTime(0.085, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.075);
      disconnectNodesOnEnded(osc, [osc, gain]);
      osc.connect(gain);
      gain.connect(destination);
      osc.start(start);
      osc.stop(start + 0.085);

      if (noiseBuffer) {
        const src = audioCtx.createBufferSource();
        src.buffer = noiseBuffer;
        const filter = audioCtx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(1600, start);
        const nGain = audioCtx.createGain();
        nGain.gain.setValueAtTime(0.04, start);
        nGain.gain.exponentialRampToValueAtTime(0.0008, start + 0.045);
        disconnectNodesOnEnded(src, [src, filter, nGain]);
        src.connect(filter);
        filter.connect(nGain);
        nGain.connect(destination);
        src.start(start);
        src.stop(start + 0.055);
      }
      return;
    }

    if (kind === "H") {
      // Wooden Hyoshigi sumo clapper ("kan!")
      const osc = audioCtx.createOscillator();
      const filter = audioCtx.createBiquadFilter();
      const gain = audioCtx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(1480, start);
      osc.frequency.exponentialRampToValueAtTime(1020, start + 0.045);
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1650, start);
      filter.Q.setValueAtTime(2.8, start);
      gain.gain.setValueAtTime(0.055, start);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.05);
      disconnectNodesOnEnded(osc, [osc, filter, gain]);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(destination);
      osc.start(start);
      osc.stop(start + 0.06);
    }
  };

  const schedulerTick = () => {
    if (
      !enabled ||
      !trackId ||
      !ctx ||
      !masterGain ||
      ctx.state !== "running" ||
      isDocumentHidden()
    ) {
      return;
    }
    const spec = SUMO_BGM_TRACKS[trackId];
    if (!spec) {
      return;
    }
    const stepDur = 60 / spec.bpm / 4;
    // Never schedule notes in the past after tab stalls or heavy Canvas/GIF work
    if (nextStepTime < ctx.currentTime) {
      nextStepTime = ctx.currentTime + 0.02;
    }
    try {
      while (nextStepTime < ctx.currentTime + SCHEDULE_AHEAD_SEC) {
        const idx = stepIndex;
        const shamisenNote = spec.shamisen[idx] ?? 0;
        const kotoNote = spec.koto[idx] ?? 0;
        const bassNote = spec.bass[idx] ?? 0;
        const taikoChar = spec.taiko[idx] ?? ".";
        const tr = spec.transpose;

        if (shamisenNote > 0) {
          schedulePluck(
            ctx,
            masterGain,
            midiToFrequency(shamisenNote + tr),
            nextStepTime,
            stepDur * 0.92,
            "sawtooth",
            0.055,
            2400,
          );
        }
        if (kotoNote > 0) {
          schedulePluck(
            ctx,
            masterGain,
            midiToFrequency(kotoNote + tr),
            nextStepTime,
            stepDur * 0.78,
            "triangle",
            0.036,
            1900,
          );
        }
        if (bassNote > 0) {
          schedulePluck(
            ctx,
            masterGain,
            midiToFrequency(bassNote + tr),
            nextStepTime,
            stepDur * 1.05,
            "triangle",
            0.095,
            680,
          );
        }
        if (taikoChar !== ".") {
          scheduleTaiko(ctx, masterGain, taikoChar, nextStepTime);
        }

        nextStepTime += stepDur;
        stepIndex = (stepIndex + 1) % SUMO_BGM_STEP_COUNT;
      }
    } catch {
      // Never allow audio scheduling errors to interrupt gameplay
    }
  };

  const startPlayback = (fromGesture: boolean) => {
    if (!enabled || !trackId) {
      return;
    }
    attachVisibilityListener();
    if (isDocumentHidden()) {
      return;
    }
    // Wait for first user gesture before creating AudioContext on initial page load
    if (!ctx && !fromGesture) {
      attachGestureUnlock();
      return;
    }
    const audioCtx = ensureAudioGraph();
    if (!audioCtx || !masterGain) {
      return;
    }
    const runScheduler = () => {
      if (!enabled || !trackId || !ctx || ctx.state !== "running" || isDocumentHidden()) {
        return;
      }
      detachGestureUnlock();
      if (schedulerId === null) {
        if (nextStepTime < ctx.currentTime) {
          nextStepTime = ctx.currentTime + 0.04;
        }
        schedulerId = setInterval(schedulerTick, SCHEDULER_INTERVAL_MS);
        schedulerTick();
      }
    };

    if (audioCtx.state === "running") {
      runScheduler();
      return;
    }
    attachGestureUnlock();
    void audioCtx
      .resume()
      .then(() => {
        if (!enabled || !trackId || isDocumentHidden()) {
          if (audioCtx.state === "running") {
            void audioCtx.suspend().catch(() => undefined);
          }
          return;
        }
        runScheduler();
      })
      .catch(() => undefined);
  };

  const pausePlayback = () => {
    stopScheduler();
    detachGestureUnlock();
    if (ctx && ctx.state === "running") {
      void ctx.suspend().catch(() => undefined);
    }
  };

  function handleUserGesture(event?: Event) {
    // Do not auto-start BGM when the user's very first tap is on a mute/audio toggle button
    if (event && isAudioToggleTarget(event.target)) {
      return;
    }
    if (!enabled || !trackId || isDocumentHidden()) {
      detachGestureUnlock();
      return;
    }
    startPlayback(true);
  }

  function handleVisibilityChange() {
    if (isDocumentHidden()) {
      stopScheduler();
      if (ctx && ctx.state === "running") {
        void ctx.suspend().catch(() => undefined);
      }
      return;
    }
    if (enabled && trackId) {
      startPlayback(ctx !== null);
    }
  }

  const applyState = (options: {
    readonly trackId: SumoBgmTrackId | null;
    readonly enabled: boolean;
  }) => {
    const nextTrack = options.trackId;
    const nextEnabled = options.enabled && nextTrack !== null;
    const trackChanged = trackId !== nextTrack;
    trackId = nextTrack;
    enabled = nextEnabled;
    if (trackChanged) {
      stepIndex = 0;
      if (ctx) {
        // Start new track immediately after any already-scheduled lookahead notes to avoid cross-key clash
        nextStepTime = Math.min(
          ctx.currentTime + SCHEDULE_AHEAD_SEC,
          Math.max(nextStepTime, ctx.currentTime + 0.04),
        );
      }
    }
    if (enabled) {
      startPlayback(ctx !== null);
    } else {
      pausePlayback();
      detachVisibilityListener();
    }
  };

  return {
    setState(options) {
      activeOwner = null;
      applyState(options);
    },
    setOwnerTrack(owner, options) {
      activeOwner = owner;
      applyState(options);
    },
    releaseOwner(owner) {
      if (activeOwner !== owner) {
        return;
      }
      activeOwner = null;
      applyState({ trackId: null, enabled: false });
    },
    unlockFromUserGesture() {
      if (isDocumentHidden()) {
        return;
      }
      const audioCtx = ensureAudioGraph();
      if (!audioCtx) {
        return;
      }
      attachVisibilityListener();
      if (enabled && trackId) {
        startPlayback(true);
        return;
      }
      // On silent screens, unlock the context cleanly then suspend immediately so it never idles running
      if (audioCtx.state === "suspended") {
        void audioCtx
          .resume()
          .then(() => {
            if (!enabled || !trackId || isDocumentHidden()) {
              if (audioCtx.state === "running") {
                void audioCtx.suspend().catch(() => undefined);
              }
            } else {
              startPlayback(true);
            }
          })
          .catch(() => undefined);
      } else if (audioCtx.state === "running") {
        void audioCtx.suspend().catch(() => undefined);
      }
    },
    stop() {
      activeOwner = null;
      applyState({ trackId: null, enabled: false });
    },
    dispose() {
      activeOwner = null;
      enabled = false;
      trackId = null;
      stepIndex = 0;
      stopScheduler();
      detachGestureUnlock();
      detachVisibilityListener();
      if (ctx) {
        const closing = ctx;
        ctx = null;
        masterGain = null;
        noiseBuffer = null;
        void closing.close().catch(() => undefined);
      }
    },
    getCurrentTrackId() {
      return trackId;
    },
    isActive() {
      return enabled && trackId !== null;
    },
  };
}

let sharedSumoBgmController: SumoBgmController | null = null;

function getSharedSumoBgmController(): SumoBgmController {
  if (!sharedSumoBgmController) {
    sharedSumoBgmController = createSumoBgmController();
  }
  return sharedSumoBgmController;
}

/**
 * Unlocks the shared BGM AudioContext synchronously inside a user tap/click handler so iOS Safari
 * and mobile browsers immediately start or resume BGM when toggled ON.
 */
export function unlockSumoBgmFromUserGesture(): void {
  getSharedSumoBgmController().unlockFromUserGesture();
}

function getServerBgmSnapshot(): boolean {
  return true;
}

/**
 * React hook driving the shared Japanese pentatonic BGM sequencer for the active screen.
 * Subscribes directly to the persisted `paper_sumo_bgm_v1` toggle and uses an owner symbol so
 * overlapping App Router mount/unmount transitions never silence the incoming screen.
 */
export function useSumoBgm(trackId: SumoBgmTrackId | null): void {
  const bgmEnabled = useSyncExternalStore(subscribeBgmPref, readBgmEnabled, getServerBgmSnapshot);
  const ownerRef = useRef<symbol | null>(null);

  useEffect(() => {
    if (!ownerRef.current) {
      ownerRef.current = Symbol("sumo-bgm-owner");
    }
    const controller = getSharedSumoBgmController();
    controller.setOwnerTrack(ownerRef.current, { trackId, enabled: bgmEnabled });
  }, [bgmEnabled, trackId]);

  useEffect(() => {
    return () => {
      if (ownerRef.current) {
        sharedSumoBgmController?.releaseOwner(ownerRef.current);
      }
    };
  }, []);
}
