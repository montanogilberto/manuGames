/** Short sounds made on the spot: there are no files to download. */
const KEY = 'manugames.arcade.quiet';
let quiet = false;
try { quiet = localStorage.getItem(KEY) === '1'; } catch { /* with sound */ }
let audio: AudioContext | null = null;
/** Browsers only allow sound after a touch or a key. */
const wake = () => { if (!quiet) { audio ??= new AudioContext(); if (audio.state === 'suspended') void audio.resume(); } };
addEventListener('pointerdown', wake);
addEventListener('keydown', wake);

export const sound = {
  quiet: () => quiet,
  /** For `gfx/space.ts`: null until the first touch, or without sound. */
  audio: () => (quiet ? null : audio),
  toggle(): boolean {
    quiet = !quiet;
    try { localStorage.setItem(KEY, quiet ? '1' : ''); } catch { /* not saved */ }
    if (quiet) { void audio?.suspend(); globalThis.speechSynthesis?.cancel(); } else wake();
    return quiet;
  },
  /** One note: hertz at the start and end, and seconds. */
  tone(from: number, to = from, time = 0.12, type: OscillatorType = 'triangle', volume = 0.16, wait = 0): void {
    if (quiet || audio?.state !== 'running') return;
    const at = audio.currentTime + wait;
    const [wave, gain] = [audio.createOscillator(), audio.createGain()];
    wave.type = type;
    wave.frequency.setValueAtTime(from, at); wave.frequency.exponentialRampToValueAtTime(to, at + time);
    gain.gain.setValueAtTime(volume, at); gain.gain.exponentialRampToValueAtTime(0.001, at + time);
    wave.connect(gain).connect(audio.destination);
    wave.start(at); wave.stop(at + time);
  },
  tune(notes: number[], each = 0.12, type: OscillatorType = 'triangle'): void { notes.forEach((n, i) => { if (n) sound.tone(n, n, each * 1.6, type, 0.16, i * each); }); },
  good(): void { sound.tune([523, 659, 784]); },
  bad(): void { sound.tone(220, 110, 0.25, 'sawtooth', 0.08); },
  win(): void { sound.tune([523, 659, 784, 0, 784, 1047], 0.13); },
  /** The motor of a kart. Call `set` with the speed from 0 to 1, and `stop` at the end. */
  motor(): { set(speed: number): void; stop(): void } {
    let wave: OscillatorNode | null = null;
    let gain: GainNode | null = null;
    return {
      set(speed) {
        if (!wave && !quiet && audio?.state === 'running') {
          const low = audio.createBiquadFilter();
          [wave, gain] = [audio.createOscillator(), audio.createGain()];
          wave.type = 'sawtooth'; low.frequency.value = 500; gain.gain.value = 0;
          wave.connect(low).connect(gain).connect(audio.destination);
          wave.start();
        }
        if (wave && gain && audio) { wave.frequency.setTargetAtTime(45 + speed * 95, audio.currentTime, 0.06); gain.gain.setTargetAtTime(0.025 + speed * 0.03, audio.currentTime, 0.1); }
      },
      stop() { wave?.stop(); wave = null; },
    };
  },
  speak(text: string): void {
    const voice = globalThis.speechSynthesis;
    if (quiet || !voice) return;
    voice.cancel();
    const words = new SpeechSynthesisUtterance(text);
    words.lang = 'es-MX';
    voice.speak(words);
  },
};
