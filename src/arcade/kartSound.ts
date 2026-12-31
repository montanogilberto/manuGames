import type { Maker } from './gfx/space.ts';

/** The sounds of kartGMO that go on. All of them are made here, from waves and noise. */

const ease = (p: AudioParam, value: number, at: number, soon = 0.04) => { p.setTargetAtTime(value, at, soon); };
const cents = (times: number) => 1200 * Math.log2(Math.max(0.2, times));

/** A small motor of one cylinder. `rpm` and `load` from 0 to 1: with load it opens up, without it it only hums. `size` makes each kart sound different. */
export const engine = (size = 1): Maker => (audio, out, noise) => {
  const mouth = audio.createBiquadFilter();
  mouth.type = 'lowpass'; mouth.frequency.value = 400; mouth.Q.value = 1.6;
  mouth.connect(out);
  const waves = ([['sawtooth', 1, 0.17], ['square', 0.5, 0.1], ['triangle', 2.01, 0.07]] as const).map(([type, times, much]) => {
    const [wave, gain] = [audio.createOscillator(), audio.createGain()];
    wave.type = type; gain.gain.value = much;
    wave.connect(gain).connect(mouth); wave.start();
    return { wave, times };
  });
  // The blasts of the exhaust: noise that opens and closes with each turn.
  const [air, band, gate, beat, depth] = [audio.createBufferSource(), audio.createBiquadFilter(), audio.createGain(), audio.createOscillator(), audio.createGain()];
  air.buffer = noise; air.loop = true; band.type = 'bandpass'; band.frequency.value = 320; band.Q.value = 0.8; gate.gain.value = 0.05; depth.gain.value = 0.05; beat.type = 'sawtooth';
  beat.connect(depth).connect(gate.gain); air.connect(band).connect(gate).connect(mouth);
  air.start(); beat.start();
  return {
    set: {
      rpm(v, at) { const hertz = (42 + v * 128) * size; for (const { wave, times } of waves) ease(wave.frequency, hertz * times, at, 0.03); ease(beat.frequency, hertz / 2, at, 0.03); ease(band.frequency, 260 + v * 520, at); },
      load(v, at) { ease(mouth.frequency, 260 + v * 1100, at, 0.05); ease(depth.gain, 0.02 + v * 0.09, at); },
    },
    bend(times, at) { for (const { wave } of waves) ease(wave.detune, cents(times), at, 0.05); },
    stop() { for (const { wave } of waves) wave.stop(); air.stop(); beat.stop(); },
  };
};

/** Rubber that slides. `much` from 0 to 1. */
export const squeal: Maker = (audio, out, noise) => {
  const [air, band, high, gain, cry, song] = [audio.createBufferSource(), audio.createBiquadFilter(), audio.createBiquadFilter(), audio.createGain(), audio.createOscillator(), audio.createGain()];
  air.buffer = noise; air.loop = true; band.type = high.type = 'bandpass'; band.frequency.value = 950; band.Q.value = 5; high.frequency.value = 1720; high.Q.value = 9;
  gain.gain.value = 0; cry.type = 'triangle'; cry.frequency.value = 780; song.gain.value = 0;
  air.connect(band).connect(gain); air.connect(high).connect(gain); cry.connect(song).connect(gain); gain.connect(out);
  air.start(); cry.start();
  return {
    set: { much(v, at) { ease(gain.gain, v * 0.5, at, 0.05); ease(song.gain, v * 0.05, at); ease(band.frequency, 800 + v * 330, at, 0.08); ease(cry.frequency, 690 + v * 210, at, 0.08); } },
    bend(times, at) { ease(cry.detune, cents(times), at); },
    stop() { air.stop(); cry.stop(); },
  };
};

/** Noise that goes by: the wind in the helmet, and earth, sand or snow under the tires. `much` from 0 to 1, `hertz` its tone. */
export const rush = (kind: BiquadFilterType, narrow: number): Maker => (audio, out, noise) => {
  const [air, band, gain] = [audio.createBufferSource(), audio.createBiquadFilter(), audio.createGain()];
  air.buffer = noise; air.loop = true; air.playbackRate.value = 0.8; band.type = kind; band.Q.value = narrow; band.frequency.value = 500; gain.gain.value = 0;
  air.connect(band).connect(gain).connect(out); air.start();
  return { set: { much(v, at) { ease(gain.gain, v, at, 0.08); }, hertz(v, at) { ease(band.frequency, v, at, 0.08); } }, stop() { air.stop(); } };
};
