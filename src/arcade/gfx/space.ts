import type { PerspectiveCamera } from 'three';
import { sound } from '../sound.ts';

/**
 * Sound with a place in the world. Everything is made on the spot, like in `sound.ts`: there are no files to download. It obeys the mute and the first
 * touch of `sound.ts`, and does nothing at all until there is an `AudioContext` running.
 *
 * ```ts
 * const space = createSpace('field');
 * space.bed('wind', 0.4);                            // a sound that is everywhere, from 0 to 1
 * space.hit('metal', x, y, z, 0.8);                  // something hit something, from 0 to 1
 * const motor = space.voice(engineSound);            // goes on until `stop`; see `Maker`
 * motor.at(x, y, z); motor.set('pitch', 0.5);        // each frame
 * space.frame(camera, dt);                           // each frame, last
 * space.dispose();                                   // at the end
 * ```
 * The pure functions at the top work without a browser, so they have tests.
 */

/** Meters per second. */
export const SOUND_SPEED = 343;
/** How the pitch changes because of the movement of both, along the line that joins them. Kept within reason: a kart is not a jet. */
export function doppler(toward: number, strength = 1): number {
  const v = Math.max(-0.45, Math.min(0.45, (toward * strength) / SOUND_SPEED));
  return 1 / (1 - v);
}
/** How loud something is `far` meters away: 1 up to `near`, and nothing at all at `gone`. */
export function falloff(far: number, near: number, gone: number): number {
  if (far <= near) return 1;
  if (far >= gone) return 0;
  const edge = 1 - (far - near) / (gone - near);
  return (near / far) * Math.min(1, edge * 3);
}
/** The highest frequency that arrives: the air takes the high ones first, and something in between takes most of them. `behind` goes from 0 to 1. */
export const muffled = (far: number, behind = 0): number => Math.max(180, 19000 * Math.exp(-far / 70) * (1 - behind) + 420 * behind);

/** What was hit. Solid things ring at several frequencies that do not match; soft ones only make noise. */
export type Material = 'metal' | 'wood' | 'stone' | 'glass' | 'ceramic' | 'grass' | 'net' | 'rubber' | 'snow';
interface Ring { /** Hertz of the lowest tone. */ base: number; /** The others, as times the lowest, with how loud each is. */ tones: readonly (readonly [times: number, loud: number])[]; /** Seconds until silence. */ long: number; /** The noise of the blow: hertz, how narrow, seconds and how loud. */ noise: readonly [hertz: number, narrow: number, long: number, loud: number] }
export const MATERIALS: Record<Material, Ring> = {
  metal: { base: 310, tones: [[1, 0.5], [2.76, 0.34], [5.4, 0.2], [8.93, 0.1]], long: 0.7, noise: [2600, 0.8, 0.05, 0.6] },
  wood: { base: 190, tones: [[1, 0.8], [2.4, 0.3], [4.1, 0.1]], long: 0.14, noise: [900, 0.9, 0.03, 0.6] },
  stone: { base: 120, tones: [[1, 0.6], [1.9, 0.2]], long: 0.09, noise: [1500, 0.6, 0.07, 0.9] },
  glass: { base: 1450, tones: [[1, 0.4], [2.32, 0.3], [4.25, 0.18], [6.63, 0.08]], long: 0.5, noise: [6200, 1, 0.03, 0.4] },
  ceramic: { base: 720, tones: [[1, 0.5], [2.1, 0.28], [3.7, 0.14]], long: 0.2, noise: [3200, 1, 0.025, 0.5] },
  grass: { base: 75, tones: [[1, 0.5]], long: 0.09, noise: [1100, 0.4, 0.12, 0.5] },
  net: { base: 60, tones: [[1, 0.12]], long: 0.08, noise: [3400, 0.5, 0.26, 0.55] },
  rubber: { base: 85, tones: [[1, 0.9], [1.6, 0.25]], long: 0.13, noise: [420, 0.7, 0.06, 0.6] },
  snow: { base: 60, tones: [[1, 0.25]], long: 0.08, noise: [1900, 0.35, 0.16, 0.5] },
};

/** How a place answers: seconds of echo, how much of it, and how dull it is (hertz). */
export type Hall = 'open' | 'field' | 'stadium' | 'room';
const HALLS: Record<Hall, { long: number; wet: number; dull: number }> = {
  open: { long: 0.5, wet: 0.06, dull: 2400 }, field: { long: 1.1, wet: 0.13, dull: 2600 }, stadium: { long: 2.2, wet: 0.26, dull: 3200 }, room: { long: 0.35, wet: 0.2, dull: 5200 },
};
/** Sounds that are everywhere. */
export type Bed = 'rain' | 'wind' | 'waves' | 'crowd' | 'birds' | 'room';
const BEDS: Record<Bed, { kind: BiquadFilterType; hertz: number; narrow: number; /** It comes and goes: times per second, and how much. */ sway: readonly [speed: number, much: number]; loud: number }> = {
  rain: { kind: 'highpass', hertz: 2600, narrow: 0.3, sway: [0.17, 0.18], loud: 0.16 },
  wind: { kind: 'bandpass', hertz: 420, narrow: 0.5, sway: [0.13, 0.4], loud: 0.5 },
  waves: { kind: 'lowpass', hertz: 620, narrow: 0.2, sway: [0.11, 0.75], loud: 0.5 },
  crowd: { kind: 'bandpass', hertz: 620, narrow: 0.7, sway: [0.21, 0.22], loud: 0.6 },
  birds: { kind: 'highpass', hertz: 5200, narrow: 0.5, sway: [0.7, 0.9], loud: 0.05 },
  room: { kind: 'lowpass', hertz: 170, narrow: 0.3, sway: [0.05, 0.1], loud: 0.5 },
};

/** Builds a sound that goes on: it connects to `out` and says what can be changed from outside. `pitch` receives the Doppler, if there is one. */
export type Maker = (audio: AudioContext, out: AudioNode, noise: AudioBuffer) => { set: Record<string, (value: number, at: number) => void>; bend?: (times: number, at: number) => void; stop: () => void };
export interface Voice {
  at(x: number, y: number, z: number): void; /** Changes something of the sound. Unknown names are ignored. */ set(name: string, value: number): void;
  /** From 0 to 1, before the distance. */ loud(value: number): void; /** From 0 (clear) to 1 (something in between). */ behind(value: number): void; stop(): void;
}
export interface VoiceOptions { /** Meters where it is loudest, and where it is no longer heard. */ near?: number; gone?: number; /** Times the real Doppler; 0 turns it off. */ doppler?: number; /** It is with the listener: no place, no distance. */ here?: boolean }

/** At most this many blows at once; the ones that go on are limited apart, the nearest first. */
const BLOWS = 14;
const LOUDEST = 10;

export function createSpace(hall: Hall, { voices: most = LOUDEST }: { /** Sounds that go on heard at once. */ voices?: number } = {}) {
  const ear = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, placed: false };
  interface Live { x: number; y: number; z: number; px: number; py: number; pz: number; moved: boolean; loud: number; behind: number; far: number; gain: number; bend: number; maker: Maker; o: Required<VoiceOptions>; wants: Map<string, number>; on: { gain: GainNode; low: BiquadFilterNode; pan: PannerNode | null; made: ReturnType<Maker> } | null }
  const live: Live[] = [];
  const beds = new Map<Bed, { want: number; gain: GainNode | null; stop: () => void }>();
  interface Rig { audio: AudioContext; out: GainNode; send: GainNode; noise: AudioBuffer; blows: { gain: GainNode; low: BiquadFilterNode; pan: PannerNode; until: number }[] }
  let rig: Rig | null = null;
  let closed = false;

  /** Everything is made the first time that the browser lets us make noise. */
  const ready = () => {
    const audio = closed || sound.quiet() ? null : sound.audio();
    if (audio?.state !== 'running') return null;
    if (rig) return rig;
    const { long, wet, dull } = HALLS[hall];
    const rate = audio.sampleRate;
    // Two seconds of noise serve for everything.
    const noise = audio.createBuffer(1, rate * 2, rate);
    const n = noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    // The echo is noise that dies away, different in each ear and duller each time.
    const answer = audio.createBuffer(2, Math.ceil(rate * long), rate);
    for (const side of [0, 1]) {
      const d = answer.getChannelData(side);
      let soft = 0;
      for (let i = 0; i < d.length; i++) { const t = i / d.length; soft += (Math.random() * 2 - 1 - soft) * Math.min(1, ((dull * 6.28) / rate) * (1 - t * 0.7)); d[i] = soft * (1 - t) ** 3; }
    }
    const out = audio.createGain();
    // So that many things at once do not distort.
    const press = audio.createDynamicsCompressor();
    press.threshold.value = -14; press.ratio.value = 5; press.attack.value = 0.004; press.release.value = 0.18;
    out.connect(press).connect(audio.destination);
    const [send, echo] = [audio.createGain(), audio.createConvolver()];
    send.gain.value = wet; echo.buffer = answer;
    send.connect(echo).connect(out);
    rig = { audio, out, send, noise, blows: [] };
    return rig;
  };
  const panner = ({ audio }: Rig) => {
    const pan = audio.createPanner();
    // The distance is worked out here, so that the same numbers decide who is heard.
    pan.panningModel = 'equalpower'; pan.distanceModel = 'linear'; pan.rolloffFactor = 0;
    return pan;
  };
  const follow = (p: AudioParam, value: number, at: number) => { p.setTargetAtTime(value, at, 0.02); };
  /** Somebody who was put in another place did not travel there. */
  const calm = (v: number) => (Math.abs(v) < 150 ? v : 0);
  const louder = (a: Live, b: Live) => b.gain * (b.on ? 1.25 : 1) - a.gain * (a.on ? 1.25 : 1);

  const start = (r: Rig, v: Live) => {
    const { audio, out, send, noise } = r;
    const [gain, low, pan] = [audio.createGain(), audio.createBiquadFilter(), v.o.here ? null : panner(r)];
    gain.gain.value = 0; low.type = 'lowpass'; low.frequency.value = 18000;
    low.connect(gain);
    if (pan) { pan.positionX.value = v.x; pan.positionY.value = v.y; pan.positionZ.value = v.z; gain.connect(pan); pan.connect(out); pan.connect(send); } else gain.connect(out);
    v.on = { gain, low, pan, made: v.maker(audio, low, noise) };
    for (const [name, value] of v.wants) v.on.made.set[name]?.(value, audio.currentTime);
  };
  /** Fades it before it is cut, so that it makes no click. */
  const end = (v: Live) => {
    const { on } = v;
    if (!on || !rig) return;
    v.on = null;
    on.gain.gain.setTargetAtTime(0, rig.audio.currentTime, 0.03);
    setTimeout(() => { on.made.stop(); on.gain.disconnect(); on.low.disconnect(); on.pan?.disconnect(); }, 200);
  };

  return {
    /** A sound that goes on and moves. It can be made before there is permission for sound. */
    voice(maker: Maker, { near = 6, gone = 120, doppler: bend = 1, here = false }: VoiceOptions = {}): Voice {
      const v: Live = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, moved: false, loud: 1, behind: 0, far: 0, gain: 0, bend: 1, maker, o: { near, gone, doppler: bend, here }, wants: new Map(), on: null };
      live.push(v);
      return {
        at(x, y, z) { v.x = x; v.y = y; v.z = z; if (!v.moved) { v.px = x; v.py = y; v.pz = z; v.moved = true; } },
        set(name, value) { if (v.wants.get(name) === value) return; v.wants.set(name, value); if (v.on && rig) v.on.made.set[name]?.(value, rig.audio.currentTime); },
        loud(value) { v.loud = value; }, behind(value) { v.behind = value; },
        stop() { const i = live.indexOf(v); if (i >= 0) live.splice(i, 1); end(v); },
      };
    },
    /** Something hit something. `power` from 0 to 1. `behind` as in a voice. */
    hit(material: Material, x: number, y: number, z: number, power: number, { near = 7, gone = 130, behind = 0 }: { near?: number; gone?: number; behind?: number } = {}): void {
      const r = ready();
      const far = Math.hypot(x - ear.x, y - ear.y, z - ear.z);
      const loud = Math.min(1, power) * falloff(far, near, gone);
      if (!r || loud < 0.01) return;
      const { audio, blows } = r;
      // The sound takes its time to arrive.
      const at = audio.currentTime + Math.min(0.4, far / SOUND_SPEED);
      let b = blows.find((o) => o.until < audio.currentTime);
      if (!b) {
        if (blows.length >= BLOWS) return;
        const [gain, low] = [audio.createGain(), audio.createBiquadFilter()];
        low.type = 'lowpass';
        b = { gain, low, pan: panner(r), until: 0 };
        low.connect(gain).connect(b.pan); b.pan.connect(r.out); b.pan.connect(r.send);
        blows.push(b);
      }
      const { base, tones, long, noise: [hertz, narrow, short, hiss] } = MATERIALS[material];
      // A harder blow is louder, brighter and a little longer; no two are the same.
      const [vary, hard] = [0.92 + Math.random() * 0.16, 0.55 + 0.45 * power];
      b.until = at + long * 1.3 + 0.1;
      b.gain.gain.setValueAtTime(loud * 0.5, audio.currentTime);
      b.low.frequency.setValueAtTime(muffled(far, behind) * hard, audio.currentTime);
      b.pan.positionX.setValueAtTime(x, audio.currentTime); b.pan.positionY.setValueAtTime(y, audio.currentTime); b.pan.positionZ.setValueAtTime(z, audio.currentTime);
      for (const [i, [times, much]] of tones.entries()) {
        const [wave, gain] = [audio.createOscillator(), audio.createGain()];
        const last = (long * hard) / (1 + i * 0.6);
        wave.frequency.setValueAtTime(base * times * vary * 1.03, at); wave.frequency.exponentialRampToValueAtTime(base * times * vary, at + last);
        gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(much, at + 0.002); gain.gain.exponentialRampToValueAtTime(0.0008, at + last);
        wave.connect(gain).connect(b.low);
        wave.start(at); wave.stop(at + last + 0.02);
        wave.onended = () => { wave.disconnect(); gain.disconnect(); };
      }
      const [dust, band, gain] = [audio.createBufferSource(), audio.createBiquadFilter(), audio.createGain()];
      dust.buffer = r.noise; band.type = 'bandpass'; band.frequency.value = hertz * vary; band.Q.value = narrow;
      gain.gain.setValueAtTime(hiss, at); gain.gain.exponentialRampToValueAtTime(0.0008, at + short * (0.7 + power * 0.8));
      dust.connect(band).connect(gain).connect(b.low);
      dust.start(at, Math.random() * 1.5, short * 2 + 0.05);
      dust.onended = () => { dust.disconnect(); band.disconnect(); gain.disconnect(); };
    },
    /** How much of a sound that is everywhere, from 0 to 1. */
    bed(name: Bed, want: number): void { const b = beds.get(name); if (b) b.want = want; else beds.set(name, { want, gain: null, stop: () => { /* not started */ } }); },
    /** Once per frame, when everything has moved. */
    frame(camera: PerspectiveCamera, dt: number): void {
      const e = camera.matrixWorld.elements;
      const [x, y, z] = [e[12]!, e[13]!, e[14]!];
      const step = Math.max(dt, 1e-3);
      const ease = Math.min(1, dt * 8);
      if (ear.placed) { ear.vx += (calm((x - ear.x) / step) - ear.vx) * ease; ear.vy += (calm((y - ear.y) / step) - ear.vy) * ease; ear.vz += (calm((z - ear.z) / step) - ear.vz) * ease; }
      ear.x = x; ear.y = y; ear.z = z; ear.placed = true;
      const r = ready();
      for (const v of live) {
        const [dx, dy, dz] = [ear.x - v.x, ear.y - v.y, ear.z - v.z];
        v.far = v.o.here ? 0 : Math.hypot(dx, dy, dz);
        v.gain = v.o.here ? v.loud : v.loud * falloff(v.far, v.o.near, v.o.gone);
        if (v.o.here || !v.o.doppler) continue;
        const line = Math.max(0.5, v.far);
        // Speed of one toward the other. A jump is somebody who was put in another place, and is not heard.
        const speed = (((v.x - v.px) / step - ear.vx) * dx + ((v.y - v.py) / step - ear.vy) * dy + ((v.z - v.pz) / step - ear.vz) * dz) / line;
        v.px = v.x; v.py = v.y; v.pz = v.z;
        if (Math.abs(speed) < 150) v.bend += (doppler(speed, v.o.doppler) - v.bend) * ease;
      }
      if (!r) return;
      const { audio } = r;
      const at = audio.currentTime;
      const { listener } = audio;
      if (listener.positionX) {
        follow(listener.positionX, x, at); follow(listener.positionY, y, at); follow(listener.positionZ, z, at);
        follow(listener.forwardX, -e[8]!, at); follow(listener.forwardY, -e[9]!, at); follow(listener.forwardZ, -e[10]!, at);
        follow(listener.upX, e[4]!, at); follow(listener.upY, e[5]!, at); follow(listener.upZ, e[6]!, at);
      } else { listener.setPosition(x, y, z); listener.setOrientation(-e[8]!, -e[9]!, -e[10]!, e[4]!, e[5]!, e[6]!); }
      // Only the loudest are made. One that is already heard keeps its turn unless another is clearly louder.
      live.sort(louder);
      for (let i = 0; i < live.length; i++) {
        const v = live[i]!;
        if (i >= most || v.gain < 0.004) { end(v); continue; }
        if (!v.on) start(r, v);
        const on = v.on!;
        on.gain.gain.setTargetAtTime(v.gain, at, 0.04);
        on.low.frequency.setTargetAtTime(v.o.here ? 18000 : muffled(v.far, v.behind), at, 0.06);
        on.made.bend?.(v.bend, at);
        if (on.pan) { follow(on.pan.positionX, v.x, at); follow(on.pan.positionY, v.y, at); follow(on.pan.positionZ, v.z, at); }
      }
      beds.forEach((b, name) => {
        const { kind, hertz, narrow, sway: [speed, much], loud } = BEDS[name];
        if (!b.gain && b.want > 0) {
          const [source, filter, breath, gain, slow, depth] = [audio.createBufferSource(), audio.createBiquadFilter(), audio.createGain(), audio.createGain(), audio.createOscillator(), audio.createGain()];
          source.buffer = r.noise; source.loop = true; source.playbackRate.value = 0.8 + Math.random() * 0.3;
          filter.type = kind; filter.frequency.value = hertz; filter.Q.value = narrow;
          breath.gain.value = 1 - much / 2; slow.frequency.value = speed; depth.gain.value = much / 2; gain.gain.value = 0;
          slow.connect(depth).connect(breath.gain);
          source.connect(filter).connect(breath).connect(gain).connect(r.out);
          source.start(); slow.start();
          b.gain = gain; b.stop = () => { source.stop(); slow.stop(); gain.disconnect(); };
        }
        b.gain?.gain.setTargetAtTime(b.want * loud * 0.3, at, 0.4);
      });
    },
    /** For testing: what is being heard now. */
    stats: () => ({ running: rig !== null, voices: live.filter((v) => v.on).length, waiting: live.filter((v) => !v.on).length, blows: rig ? rig.blows.filter((b) => b.until > rig!.audio.currentTime).length : 0 }),
    dispose(): void {
      closed = true;
      for (const v of [...live]) end(v);
      live.length = 0;
      for (const b of beds.values()) b.stop();
      beds.clear();
      const old = rig;
      rig = null;
      if (old) { old.out.gain.setTargetAtTime(0, old.audio.currentTime, 0.04); setTimeout(() => old.out.disconnect(), 300); }
    },
  };
}
export type Space = ReturnType<typeof createSpace>;
