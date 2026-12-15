export const SOUND_PREF_KEY = "paper_sumo_sound_v1";
export const BGM_PREF_KEY = "paper_sumo_bgm_v1";

export type SumoSfxKind =
  | "tick"
  | "classUp"
  | "taiko"
  | "hyoshigi"
  | "clash"
  | "heavyClash"
  | "tonton"
  | "rubberBoing"
  | "iceSlide"
  | "crowdRoar"
  | "edgeWarn"
  | "win"
  | "kinboshi"
  | "lose";

let sharedCtx: AudioContext | null = null;
let sharedNoiseBuffer: AudioBuffer | null = null;
let sharedNoiseCtx: AudioContext | null = null;
const soundListeners = new Set<() => void>();
const bgmListeners = new Set<() => void>();

export function isDocumentHidden(): boolean {
  return typeof document !== "undefined" && Boolean(document.hidden);
}

export function disconnectNodesOnEnded(
  source: AudioScheduledSourceNode,
  nodes: readonly AudioNode[],
): void {
  source.addEventListener(
    "ended",
    () => {
      for (const node of nodes) {
        try {
          node.disconnect();
        } catch {
          // Ignore double-disconnect errors on closed audio graphs
        }
      }
    },
    { once: true },
  );
}

function readBooleanPref(key: string): boolean {
  if (typeof window === "undefined") {
    return true;
  }
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? true : stored === "1";
  } catch {
    return true;
  }
}

function writeBooleanPref(key: string, enabled: boolean): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(key, enabled ? "1" : "0");
    } catch {
      // Ignore private-mode storage errors
    }
  }
}

export function readSoundEnabled(): boolean {
  return readBooleanPref(SOUND_PREF_KEY);
}

export function writeSoundEnabled(enabled: boolean): void {
  writeBooleanPref(SOUND_PREF_KEY, enabled);
  if (!enabled && sharedCtx && sharedCtx.state === "running") {
    void sharedCtx.suspend().catch(() => {});
  }
  for (const listener of soundListeners) {
    listener();
  }
}

export function subscribeSoundPref(listener: () => void): () => void {
  soundListeners.add(listener);
  return () => {
    soundListeners.delete(listener);
  };
}

export function readBgmEnabled(): boolean {
  return readBooleanPref(BGM_PREF_KEY);
}

export function writeBgmEnabled(enabled: boolean): void {
  writeBooleanPref(BGM_PREF_KEY, enabled);
  for (const listener of bgmListeners) {
    listener();
  }
}

export function subscribeBgmPref(listener: () => void): () => void {
  bgmListeners.add(listener);
  return () => {
    bgmListeners.delete(listener);
  };
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined" || isDocumentHidden()) {
    return null;
  }
  if (!readSoundEnabled()) {
    return null;
  }
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return null;
  }
  try {
    if (!sharedCtx || sharedCtx.state === "closed") {
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === "suspended") {
      void sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  if (sharedNoiseBuffer && sharedNoiseCtx === ctx) {
    return sharedNoiseBuffer;
  }
  try {
    const sampleRate = ctx.sampleRate || 44_100;
    const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(sampleRate * 0.45)), sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic LFSR noise for crisp slaps, drum snaps, and crowd cheers
    let lfsr = 0x6c41;
    for (let i = 0; i < data.length; i += 1) {
      const bit = (lfsr ^ (lfsr >> 1)) & 1;
      lfsr = (lfsr >> 1) | (bit << 14);
      data[i] = ((lfsr & 0xff) / 127.5 - 1) * 0.85;
    }
    sharedNoiseBuffer = buffer;
    sharedNoiseCtx = ctx;
    return buffer;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  options: {
    readonly type: OscillatorType;
    readonly startFreq: number;
    readonly endFreq: number;
    readonly startOffset: number;
    readonly duration: number;
    readonly gainPeak: number;
    readonly attackSec?: number;
  },
): void {
  const now = ctx.currentTime + options.startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = options.type;
  osc.frequency.setValueAtTime(Math.max(20, options.startFreq), now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.endFreq), now + options.duration);

  const attack = Math.min(options.duration * 0.4, options.attackSec ?? 0.01);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(options.gainPeak, now + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  disconnectNodesOnEnded(osc, [osc, gain]);
  osc.start(now);
  osc.stop(now + options.duration + 0.02);
}

function scheduleNoiseBurst(
  ctx: AudioContext,
  options: {
    readonly filterType: BiquadFilterType;
    readonly freqStart: number;
    readonly freqEnd?: number;
    readonly q?: number;
    readonly startOffset: number;
    readonly duration: number;
    readonly gainPeak: number;
    readonly attackSec?: number;
  },
): void {
  const buffer = getNoiseBuffer(ctx);
  if (!buffer) {
    return;
  }
  const now = ctx.currentTime + options.startOffset;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = options.filterType;
  filter.frequency.setValueAtTime(Math.max(40, options.freqStart), now);
  if (options.freqEnd !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, options.freqEnd),
      now + options.duration,
    );
  }
  if (options.q !== undefined) {
    filter.Q.setValueAtTime(options.q, now);
  }

  const gain = ctx.createGain();
  const attack = Math.min(options.duration * 0.4, options.attackSec ?? 0.008);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(options.gainPeak, now + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  disconnectNodesOnEnded(src, [src, filter, gain]);
  src.start(now);
  src.stop(now + Math.min(0.44, options.duration + 0.02));
}

export function playSumoSfx(kind: SumoSfxKind): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  try {
    switch (kind) {
      case "tick":
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 540,
          endFreq: 410,
          startOffset: 0,
          duration: 0.045,
          gainPeak: 0.055,
        });
        break;
      case "classUp":
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 440,
          endFreq: 660,
          startOffset: 0,
          duration: 0.12,
          gainPeak: 0.12,
        });
        break;
      case "hyoshigi":
        // Classic wooden sumo clapper pair ("kan-kan!") with crisp transient snap
        scheduleTone(ctx, {
          type: "square",
          startFreq: 1480,
          endFreq: 1020,
          startOffset: 0,
          duration: 0.06,
          gainPeak: 0.12,
        });
        scheduleNoiseBurst(ctx, {
          filterType: "bandpass",
          freqStart: 2200,
          q: 3.5,
          startOffset: 0,
          duration: 0.04,
          gainPeak: 0.09,
        });
        scheduleTone(ctx, {
          type: "square",
          startFreq: 1560,
          endFreq: 1060,
          startOffset: 0.14,
          duration: 0.07,
          gainPeak: 0.13,
        });
        scheduleNoiseBurst(ctx, {
          filterType: "bandpass",
          freqStart: 2400,
          q: 3.5,
          startOffset: 0.14,
          duration: 0.045,
          gainPeak: 0.09,
        });
        break;
      case "taiko":
        // Deep resonant O-daiko boom + taut skin slap
        scheduleTone(ctx, {
          type: "sine",
          startFreq: 162,
          endFreq: 48,
          startOffset: 0,
          duration: 0.32,
          gainPeak: 0.28,
        });
        scheduleNoiseBurst(ctx, {
          filterType: "lowpass",
          freqStart: 620,
          freqEnd: 160,
          startOffset: 0,
          duration: 0.09,
          gainPeak: 0.14,
        });
        break;
      case "tonton":
        // Paper-sumo cardboard box tap ("tonton!")
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 235,
          endFreq: 112,
          startOffset: 0,
          duration: 0.075,
          gainPeak: 0.16,
        });
        scheduleNoiseBurst(ctx, {
          filterType: "bandpass",
          freqStart: 950,
          q: 1.8,
          startOffset: 0,
          duration: 0.045,
          gainPeak: 0.1,
        });
        break;
      case "clash":
        // Crisp sumo palm slap ("bachin!") + body thud
        scheduleNoiseBurst(ctx, {
          filterType: "bandpass",
          freqStart: 1650,
          freqEnd: 620,
          q: 1.4,
          startOffset: 0,
          duration: 0.085,
          gainPeak: 0.18,
        });
        scheduleTone(ctx, {
          type: "sine",
          startFreq: 185,
          endFreq: 62,
          startOffset: 0,
          duration: 0.11,
          gainPeak: 0.19,
        });
        break;
      case "heavyClash":
        // Heavy collision ("dosu!") with deep sub punch + sharp slap crack
        scheduleNoiseBurst(ctx, {
          filterType: "bandpass",
          freqStart: 2100,
          freqEnd: 460,
          q: 1.1,
          startOffset: 0,
          duration: 0.12,
          gainPeak: 0.24,
        });
        scheduleTone(ctx, {
          type: "sine",
          startFreq: 150,
          endFreq: 42,
          startOffset: 0,
          duration: 0.2,
          gainPeak: 0.28,
        });
        scheduleTone(ctx, {
          type: "sawtooth",
          startFreq: 220,
          endFreq: 75,
          startOffset: 0.01,
          duration: 0.09,
          gainPeak: 0.11,
        });
        break;
      case "rubberBoing":
        // Elastic red-rubber rebound ("biyo-n!")
        scheduleTone(ctx, {
          type: "sine",
          startFreq: 210,
          endFreq: 520,
          startOffset: 0,
          duration: 0.11,
          gainPeak: 0.16,
        });
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 520,
          endFreq: 290,
          startOffset: 0.09,
          duration: 0.13,
          gainPeak: 0.13,
        });
        break;
      case "iceSlide":
        // Crisp blue-ice glide ("tsuru!")
        scheduleNoiseBurst(ctx, {
          filterType: "highpass",
          freqStart: 3200,
          freqEnd: 5400,
          startOffset: 0,
          duration: 0.11,
          gainPeak: 0.09,
        });
        scheduleTone(ctx, {
          type: "sine",
          startFreq: 1320,
          endFreq: 1860,
          startOffset: 0,
          duration: 0.09,
          gainPeak: 0.075,
        });
        break;
      case "crowdRoar":
        // Warm stadium cheer swell on big throws & finishes
        scheduleNoiseBurst(ctx, {
          filterType: "bandpass",
          freqStart: 620,
          freqEnd: 920,
          q: 0.9,
          startOffset: 0,
          duration: 0.38,
          gainPeak: 0.14,
          attackSec: 0.09,
        });
        break;
      case "edgeWarn":
        // Taut rim warning beat at tawara brink
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 680,
          endFreq: 520,
          startOffset: 0,
          duration: 0.06,
          gainPeak: 0.09,
        });
        break;
      case "win":
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 523,
          endFreq: 523,
          startOffset: 0,
          duration: 0.12,
          gainPeak: 0.16,
        });
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 659,
          endFreq: 659,
          startOffset: 0.11,
          duration: 0.12,
          gainPeak: 0.16,
        });
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 784,
          endFreq: 784,
          startOffset: 0.22,
          duration: 0.28,
          gainPeak: 0.2,
        });
        break;
      case "kinboshi":
        scheduleTone(ctx, {
          type: "sine",
          startFreq: 150,
          endFreq: 52,
          startOffset: 0,
          duration: 0.28,
          gainPeak: 0.26,
        });
        scheduleNoiseBurst(ctx, {
          filterType: "bandpass",
          freqStart: 700,
          freqEnd: 1100,
          q: 0.8,
          startOffset: 0.04,
          duration: 0.4,
          gainPeak: 0.16,
          attackSec: 0.1,
        });
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 587,
          endFreq: 587,
          startOffset: 0.08,
          duration: 0.12,
          gainPeak: 0.16,
        });
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 740,
          endFreq: 740,
          startOffset: 0.2,
          duration: 0.14,
          gainPeak: 0.18,
        });
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 880,
          endFreq: 1174,
          startOffset: 0.34,
          duration: 0.38,
          gainPeak: 0.22,
        });
        break;
      case "lose":
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 330,
          endFreq: 196,
          startOffset: 0,
          duration: 0.28,
          gainPeak: 0.14,
        });
        break;
    }
  } catch {
    // Non-blocking: ignore Web Audio scheduling errors in restricted or partial browser environments
  }
}
