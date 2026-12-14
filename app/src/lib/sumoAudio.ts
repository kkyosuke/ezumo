export const SOUND_PREF_KEY = "paper_sumo_sound_v1";
export const BGM_PREF_KEY = "paper_sumo_bgm_v1";

type SumoSfxKind =
  "tick" | "classUp" | "taiko" | "hyoshigi" | "clash" | "win" | "kinboshi" | "lose";

let sharedCtx: AudioContext | null = null;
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

function scheduleTone(
  ctx: AudioContext,
  options: {
    readonly type: OscillatorType;
    readonly startFreq: number;
    readonly endFreq: number;
    readonly startOffset: number;
    readonly duration: number;
    readonly gainPeak: number;
  },
): void {
  const now = ctx.currentTime + options.startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = options.type;
  osc.frequency.setValueAtTime(options.startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.endFreq), now + options.duration);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(options.gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  disconnectNodesOnEnded(osc, [osc, gain]);
  osc.start(now);
  osc.stop(now + options.duration + 0.02);
}

export function playSumoSfx(kind: SumoSfxKind): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  switch (kind) {
    case "tick":
      scheduleTone(ctx, {
        type: "triangle",
        startFreq: 520,
        endFreq: 400,
        startOffset: 0,
        duration: 0.04,
        gainPeak: 0.05,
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
      // Classic wooden sumo clapper pair ("kan-kan!")
      scheduleTone(ctx, {
        type: "square",
        startFreq: 1450,
        endFreq: 980,
        startOffset: 0,
        duration: 0.06,
        gainPeak: 0.14,
      });
      scheduleTone(ctx, {
        type: "square",
        startFreq: 1520,
        endFreq: 1020,
        startOffset: 0.14,
        duration: 0.07,
        gainPeak: 0.14,
      });
      break;
    case "taiko":
      scheduleTone(ctx, {
        type: "sine",
        startFreq: 155,
        endFreq: 52,
        startOffset: 0,
        duration: 0.28,
        gainPeak: 0.25,
      });
      break;
    case "clash":
      scheduleTone(ctx, {
        type: "sawtooth",
        startFreq: 210,
        endFreq: 68,
        startOffset: 0,
        duration: 0.11,
        gainPeak: 0.15,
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
        duration: 0.26,
        gainPeak: 0.2,
      });
      break;
    case "kinboshi":
      scheduleTone(ctx, {
        type: "sine",
        startFreq: 150,
        endFreq: 55,
        startOffset: 0,
        duration: 0.25,
        gainPeak: 0.24,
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
        duration: 0.36,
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
}
