import { describe, expect, test } from "bun:test";
import {
  BGM_PREF_KEY,
  readBgmEnabled,
  readSoundEnabled,
  SOUND_PREF_KEY,
  subscribeBgmPref,
  subscribeSoundPref,
  writeBgmEnabled,
  writeSoundEnabled,
} from "./sumoAudio";
import {
  createSumoBgmController,
  midiToFrequency,
  SUMO_BGM_STEP_COUNT,
  SUMO_BGM_TRACKS,
  type SumoBgmTrackId,
} from "./sumoBgm";

describe("sumoBgm (zero-dep Japanese pentatonic Web Audio sequencer)", () => {
  test("defines all 6 tracks with exact 32-step patterns, valid MIDI/taiko tokens, and escalating battle BPM", () => {
    const expectedIds: readonly SumoBgmTrackId[] = [
      "lobby",
      "draw",
      "battle_1",
      "battle_2",
      "battle_3",
      "victory",
    ];
    expect(new Set(Object.keys(SUMO_BGM_TRACKS))).toEqual(new Set(expectedIds));

    for (const id of expectedIds) {
      const track = SUMO_BGM_TRACKS[id];
      expect(track.id).toBe(id);
      expect(track.bpm).toBeGreaterThanOrEqual(80);
      expect(track.bpm).toBeLessThanOrEqual(200);
      expect(track.shamisen).toHaveLength(SUMO_BGM_STEP_COUNT);
      expect(track.koto).toHaveLength(SUMO_BGM_STEP_COUNT);
      expect(track.bass).toHaveLength(SUMO_BGM_STEP_COUNT);
      expect(track.taiko).toHaveLength(SUMO_BGM_STEP_COUNT);
      expect(track.taiko).toMatch(/^[DTH.]{32}$/);

      for (const note of [...track.shamisen, ...track.koto, ...track.bass]) {
        expect(note === 0 || (note >= 36 && note <= 96)).toBe(true);
      }
    }

    // Battle phases escalate in tempo: 立ち合い < 組み合い < サドンデス
    expect(SUMO_BGM_TRACKS.battle_1.bpm).toBeLessThan(SUMO_BGM_TRACKS.battle_2.bpm);
    expect(SUMO_BGM_TRACKS.battle_2.bpm).toBeLessThan(SUMO_BGM_TRACKS.battle_3.bpm);
    expect(SUMO_BGM_TRACKS.battle_3.transpose).toBeGreaterThan(SUMO_BGM_TRACKS.battle_1.transpose);
  });

  test("midiToFrequency converts standard concert pitches accurately", () => {
    expect(midiToFrequency(69)).toBeCloseTo(440, 6);
    expect(midiToFrequency(57)).toBeCloseTo(220, 6);
    expect(midiToFrequency(81)).toBeCloseTo(880, 6);
  });

  test("controller handles headless lifecycle, track transitions, and App Router owner-token safety", () => {
    const ctrl = createSumoBgmController();
    expect(ctrl.getCurrentTrackId()).toBeNull();
    expect(ctrl.isActive()).toBe(false);

    const ownerLobby = Symbol("lobby");
    const ownerDraw = Symbol("draw");

    ctrl.setOwnerTrack(ownerLobby, { trackId: "lobby", enabled: true });
    expect(ctrl.getCurrentTrackId()).toBe("lobby");
    expect(ctrl.isActive()).toBe(true);

    // Incoming screen mounts before outgoing screen unmounts
    ctrl.setOwnerTrack(ownerDraw, { trackId: "draw", enabled: true });
    expect(ctrl.getCurrentTrackId()).toBe("draw");
    expect(ctrl.isActive()).toBe(true);

    // Stale outgoing screen cleanup MUST NOT silence the newly mounted screen
    ctrl.releaseOwner(ownerLobby);
    expect(ctrl.getCurrentTrackId()).toBe("draw");
    expect(ctrl.isActive()).toBe(true);

    // Active owner unmount cleanly stops BGM
    ctrl.releaseOwner(ownerDraw);
    expect(ctrl.getCurrentTrackId()).toBeNull();
    expect(ctrl.isActive()).toBe(false);

    // Direct setState and stop/dispose remain safe without AudioContext
    ctrl.setState({ trackId: "battle_3", enabled: true });
    expect(ctrl.getCurrentTrackId()).toBe("battle_3");
    expect(ctrl.isActive()).toBe(true);
    ctrl.setState({ trackId: "battle_3", enabled: false });
    expect(ctrl.isActive()).toBe(false);
    ctrl.stop();
    ctrl.dispose();
    expect(ctrl.getCurrentTrackId()).toBeNull();
  });

  test("manages BGM and SE preferences independently with safe listener notification", () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    };

    try {
      expect(readBgmEnabled()).toBe(true);
      expect(readSoundEnabled()).toBe(true);

      let bgmCalls = 0;
      let sfxCalls = 0;
      const unsubBgm = subscribeBgmPref(() => {
        bgmCalls += 1;
      });
      const unsubSfx = subscribeSoundPref(() => {
        sfxCalls += 1;
      });

      writeBgmEnabled(false);
      expect(store.get(BGM_PREF_KEY)).toBe("0");
      expect(readBgmEnabled()).toBe(false);
      expect(readSoundEnabled()).toBe(true);
      expect(bgmCalls).toBe(1);
      expect(sfxCalls).toBe(0);

      writeSoundEnabled(false);
      expect(store.get(SOUND_PREF_KEY)).toBe("0");
      expect(readSoundEnabled()).toBe(false);
      expect(bgmCalls).toBe(1);
      expect(sfxCalls).toBe(1);

      writeBgmEnabled(true);
      expect(store.get(BGM_PREF_KEY)).toBe("1");
      expect(readBgmEnabled()).toBe(true);
      expect(readSoundEnabled()).toBe(false);

      unsubBgm();
      unsubSfx();
      writeBgmEnabled(false);
      writeSoundEnabled(true);
      expect(bgmCalls).toBe(2);
      expect(sfxCalls).toBe(1);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  test("waits for first user gesture before creating AudioContext and suspends on document.hidden", async () => {
    const winListeners = new Map<string, Set<() => void>>();
    const docListeners = new Map<string, Set<() => void>>();
    let hidden = false;
    let ctxCreatedCount = 0;
    let suspendCalls = 0;
    let resumeCalls = 0;
    let closeCalls = 0;

    class MockAudioContext {
      state: AudioContextState = "suspended";
      currentTime = 0;
      sampleRate = 44100;
      destination = {} as AudioDestinationNode;

      constructor() {
        ctxCreatedCount += 1;
      }

      createGain() {
        return {
          gain: {
            setValueAtTime: () => {},
            linearRampToValueAtTime: () => {},
            exponentialRampToValueAtTime: () => {},
          },
          connect: () => {},
          disconnect: () => {},
        };
      }

      createOscillator() {
        return {
          type: "sine",
          frequency: {
            setValueAtTime: () => {},
            exponentialRampToValueAtTime: () => {},
          },
          connect: () => {},
          disconnect: () => {},
          addEventListener: () => {},
          start: () => {},
          stop: () => {},
        };
      }

      createBiquadFilter() {
        return {
          type: "lowpass",
          frequency: {
            setValueAtTime: () => {},
            exponentialRampToValueAtTime: () => {},
          },
          Q: { setValueAtTime: () => {} },
          connect: () => {},
          disconnect: () => {},
        };
      }

      createBuffer(_ch: number, len: number) {
        const data = new Float32Array(len);
        return { getChannelData: () => data };
      }

      createBufferSource() {
        return {
          buffer: null,
          connect: () => {},
          disconnect: () => {},
          addEventListener: () => {},
          start: () => {},
          stop: () => {},
        };
      }

      async resume() {
        resumeCalls += 1;
        this.state = "running";
      }

      async suspend() {
        suspendCalls += 1;
        this.state = "suspended";
      }

      async close() {
        closeCalls += 1;
        this.state = "closed";
      }
    }

    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevDocument = (globalThis as { document?: unknown }).document;
    (globalThis as { window?: unknown }).window = {
      AudioContext: MockAudioContext,
      addEventListener: (ev: string, fn: () => void) => {
        if (!winListeners.has(ev)) winListeners.set(ev, new Set());
        winListeners.get(ev)!.add(fn);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        winListeners.get(ev)?.delete(fn);
      },
    };
    (globalThis as { document?: unknown }).document = {
      get hidden() {
        return hidden;
      },
      addEventListener: (ev: string, fn: () => void) => {
        if (!docListeners.has(ev)) docListeners.set(ev, new Set());
        docListeners.get(ev)!.add(fn);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        docListeners.get(ev)?.delete(fn);
      },
    };

    const ctrl = createSumoBgmController();
    try {
      // Enabling before any user gesture must NOT eagerly construct AudioContext
      ctrl.setState({ trackId: "lobby", enabled: true });
      expect(ctxCreatedCount).toBe(0);
      expect(winListeners.get("pointerdown")?.size).toBe(1);

      // First user gesture unlocks and starts AudioContext
      for (const fn of Array.from(winListeners.get("pointerdown") ?? [])) {
        fn();
      }
      await Promise.resolve();
      expect(ctxCreatedCount).toBe(1);
      expect(resumeCalls).toBe(1);
      expect(winListeners.get("pointerdown")?.size).toBe(0);

      // Switching tab to background suspends AudioContext
      hidden = true;
      for (const fn of Array.from(docListeners.get("visibilitychange") ?? [])) {
        fn();
      }
      expect(suspendCalls).toBe(1);

      // Returning to foreground resumes AudioContext automatically
      hidden = false;
      for (const fn of Array.from(docListeners.get("visibilitychange") ?? [])) {
        fn();
      }
      await Promise.resolve();
      expect(resumeCalls).toBe(2);

      // Dispose closes AudioContext cleanly and detaches all listeners
      ctrl.dispose();
      expect(closeCalls).toBe(1);
      expect(docListeners.get("visibilitychange")?.size).toBe(0);
    } finally {
      ctrl.dispose();
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
      if (prevDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = prevDocument;
      }
    }
  });
});
