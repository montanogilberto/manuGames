import { useSyncExternalStore } from 'react';
import { SIGNAL_BATCH, type Speaker, type VoiceNews, type VoiceServer, type VoiceSignal } from '../shared/voice.ts';
import { post, type ApiError } from './friends.ts';

/** `joining`: the microphone is open and the group does not know yet. */
export type VoiceStatus = 'off' | 'asking' | 'joining' | 'on' | 'leaving';
export interface VoiceState {
  status: VoiceStatus;
  muted: boolean;
  /** Everyone in the voice chat of the group, also while this person is not in it. */
  speakers: Speaker[];
  /** Sessions heard right now. Only known by who is in the voice chat. */
  talking: ReadonlySet<string>;
  /** Sessions whose sound arrives. */
  linked: ReadonlySet<string>;
  problem: string;
  volume: number;
}
/** The direct connection with one person. */
interface Peer {
  session: string;
  link: { id: string; pc: RTCPeerConnection; /** Candidates that arrived before the other side's description. */ early: RTCIceCandidateInit[]; ready: boolean } | null;
  audio: HTMLAudioElement;
  timer: ReturnType<typeof setTimeout> | null;
  heard: number;
}

/** Longer than the server keeps a question waiting. */
const LISTEN_PATIENCE = 35_000;
/** Finding a route takes a few seconds at most; after this, try again from scratch. */
const CONNECT_MS = 20_000;
const RETRY_MS = 3000;
const METER_MS = 200;
const SPEAKING_LEVEL = 0.015;
/** Keeps the bubble lit between words. */
const SPEAKING_HOLD_MS = 400;
const VOLUME = 'manugames.voice.volume';

const savedVolume = (): number => { try { const v = Number(localStorage.getItem(VOLUME) ?? 1); return v >= 0 && v <= 1 ? v : 1; } catch { return 1; } };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/**
 * Voice chat of the group, from superGMO's, for any number of people. The microphone is only opened when someone
 * asks for it, and the audio goes directly between browsers; the server just introduces them. In each pair, the one
 * whose session sorts first makes the connection.
 */
class Voice {
  private state: VoiceState = { status: 'off', muted: false, speakers: [], talking: new Set(), linked: new Set(), problem: '', volume: savedVolume() };
  private readonly watchers = new Set<() => void>();
  private token = '';
  private group = '';
  private loop = 0;
  /** The first news after loading the page, or after failing to say goodbye, may still list this person. */
  private ghost = true;
  /** News older than this were sent before leaving. */
  private floor = 0;
  private attempt = 0;
  private mic: MediaStream | null = null;
  private ears: AudioContext | null = null;
  private level: AnalyserNode | null = null;
  private meHeard = -Infinity;
  private me = '';
  private servers: VoiceServer[] = [];
  private readonly peers = new Map<string, Peer>();
  private meter: ReturnType<typeof setInterval> | null = null;
  private readonly outbox: { to: string; signal: VoiceSignal }[] = [];
  private sending = false;

  readonly get = () => this.state;
  readonly subscribe = (watcher: () => void) => { this.watchers.add(watcher); return () => { this.watchers.delete(watcher); }; };
  private set(change: Partial<VoiceState>): void { this.state = { ...this.state, ...change }; for (const w of this.watchers) w(); }

  /** Follows the person's session in the group. Voice never moves to another group by itself. */
  follow(token: string, group: string): void {
    if (token === this.token) return;
    const stays = token !== '' && group === this.group;
    this.token = token; this.group = group; this.floor = 0;
    this.loop++;
    if (!stays) { this.close(); this.set({ status: 'off', speakers: [], problem: '' }); }
    else if (this.mic) { this.set({ status: 'joining' }); void this.enter(); }
    if (token) void this.listen(this.loop);
  }

  private async listen(loop: number): Promise<void> {
    let after = 0;
    while (loop === this.loop) {
      try {
        const news = await post<VoiceNews>('listen', this.token, { after }, false, LISTEN_PATIENCE);
        if (loop !== this.loop) return;
        after = news.version;
        if (after >= this.floor) this.apply(news);
      } catch { await pause(RETRY_MS); } // when the session is gone, the list of friends starts another
    }
  }

  private apply({ speakers, servers, signals }: VoiceNews): void {
    this.set({ speakers });
    const me = speakers.find((s) => s.me);
    if (!this.mic) {
      if (me && this.ghost && this.state.status === 'off') void this.sayGoodbye();
      this.ghost = false;
      return;
    }
    this.ghost = false;
    if (!me) {
      // The server took this person out (silence, or a page that was away). The microphone is still open: come back.
      if (this.state.status === 'on') { this.closePeers(); this.set({ status: 'joining' }); void this.enter(); }
      return;
    }
    if (me.session !== this.me) { this.closePeers(); this.me = me.session; }
    this.servers = servers;
    if (this.state.status !== 'on') this.set({ status: 'on' });
    const present = new Set(speakers.filter((s) => !s.me).map((s) => s.session));
    for (const peer of [...this.peers.values()]) if (!present.has(peer.session)) this.closePeer(peer);
    for (const session of present) {
      if (this.peers.has(session)) continue;
      const peer: Peer = { session, link: null, audio: new Audio(), timer: null, heard: -Infinity };
      this.peers.set(session, peer);
      this.dial(peer);
    }
    for (const { from, signal } of signals) { const peer = this.peers.get(from); if (peer) void this.receive(peer, signal); }
  }

  /** Turns voice on. */
  async join(): Promise<void> {
    if (this.state.status !== 'off' || !this.token) return;
    // Browsers hide the microphone from pages without HTTPS (except localhost).
    if (!navigator.mediaDevices) { this.set({ problem: 'La voz necesita una dirección segura (https).' }); return; }
    const attempt = ++this.attempt;
    this.set({ status: 'asking', problem: '', muted: false });
    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      if (attempt !== this.attempt) return;
      const { name } = e as DOMException;
      this.set({ status: 'off', problem: name === 'NotAllowedError' ? 'El navegador no dio permiso para usar el micrófono. Actívalo en los permisos del sitio.'
        : name === 'NotFoundError' ? 'No se encontró un micrófono.' : 'No se pudo usar el micrófono. Revisa que otra aplicación no lo tenga ocupado.' });
      return;
    }
    // Left the group, or cancelled, while the browser was asking.
    if (attempt !== this.attempt) { mic.getTracks().forEach((track) => track.stop()); return; }
    this.mic = mic;
    mic.getAudioTracks()[0]!.onended = () => { void this.leave(); this.set({ problem: 'Se desconectó el micrófono y saliste de la voz.' }); };
    this.hearMyself(mic);
    this.meter = setInterval(() => void this.measure(), METER_MS);
    this.set({ status: 'joining' });
    await this.enter();
  }

  async leave(): Promise<void> {
    if (this.state.status === 'off' || this.state.status === 'leaving') return;
    this.close();
    this.set({ status: 'leaving', problem: '' });
    await this.sayGoodbye();
    if (this.get().status === 'leaving') this.set({ status: 'off' });
  }

  toggleMute(): void {
    if (!this.mic) return;
    const muted = !this.state.muted;
    for (const track of this.mic.getAudioTracks()) track.enabled = !muted;
    this.set({ muted });
    void this.tellMuted(muted);
  }
  setVolume(volume: number): void {
    for (const { audio } of this.peers.values()) audio.volume = volume;
    try { localStorage.setItem(VOLUME, String(volume)); } catch { /* not saved */ }
    this.set({ volume });
  }
  readonly clearProblem = () => this.set({ problem: '' });

  /** Tells the group, and insists while the microphone is open. */
  private async enter(): Promise<void> {
    const { token, attempt } = this;
    while (this.mic && token === this.token && attempt === this.attempt && this.state.status === 'joining') {
      try { await post('speak', token, { muted: this.state.muted }); return; } catch { await pause(RETRY_MS); }
    }
  }
  private async tellMuted(muted: boolean): Promise<void> {
    const { token } = this;
    while (this.mic && token === this.token && this.state.muted === muted) {
      try { await post('mute', token, { muted }); return; } catch { await pause(RETRY_MS); }
    }
  }
  private async sayGoodbye(): Promise<void> {
    const { token } = this;
    try {
      const { version } = await post<{ version: number }>('quiet', token);
      if (token === this.token) { this.floor = version; this.set({ speakers: this.state.speakers.filter((s) => !s.me) }); }
    } catch (e) { if ((e as ApiError).code !== 'GONE') this.ghost = true; }
  }

  // Connections

  private dial(peer: Peer): void {
    if (this.me > peer.session) return; // the other side connects
    const link = this.open(peer, crypto.randomUUID());
    peer.timer = setTimeout(() => this.lost(peer, link), CONNECT_MS);
    link.pc.setLocalDescription().then(() => {
      if (peer.link === link) this.send(peer, { t: 'offer', call: link.id, sdp: link.pc.localDescription!.sdp });
    }).catch((e: Error) => { console.warn('[voice] could not call', e.name); this.lost(peer, link); });
  }

  private async receive(peer: Peer, signal: VoiceSignal): Promise<void> {
    if (signal.t === 'ice') {
      const { link } = peer;
      const candidate: RTCIceCandidateInit = { candidate: signal.candidate, sdpMid: signal.mid, sdpMLineIndex: signal.line };
      if (link?.id !== signal.call) return;
      if (link.ready) await link.pc.addIceCandidate(candidate).catch(() => undefined);
      else link.early.push(candidate);
      return;
    }
    if (signal.t === 'answer' && peer.link?.id !== signal.call) return;
    const link = signal.t === 'offer' ? this.open(peer, signal.call) : peer.link!;
    try {
      await link.pc.setRemoteDescription({ type: signal.t, sdp: signal.sdp });
      link.ready = true;
      for (const c of link.early.splice(0)) void link.pc.addIceCandidate(c).catch(() => undefined);
      if (signal.t === 'answer') return;
      await link.pc.setLocalDescription();
      if (peer.link === link) this.send(peer, { t: 'answer', call: link.id, sdp: link.pc.localDescription!.sdp });
    } catch (e) { console.warn('[voice] could not connect', (e as Error).name); this.lost(peer, link); }
  }

  private open(peer: Peer, id: string): NonNullable<Peer['link']> {
    this.unlink(peer);
    const pc = new RTCPeerConnection({ iceServers: this.servers });
    const link: NonNullable<Peer['link']> = { id, pc, early: [], ready: false };
    peer.link = link;
    for (const track of this.mic!.getAudioTracks()) pc.addTrack(track, this.mic!);
    pc.onicecandidate = ({ candidate: c }) => {
      if (c && peer.link === link) this.send(peer, { t: 'ice', call: id, candidate: c.candidate, mid: c.sdpMid, line: c.sdpMLineIndex });
    };
    pc.ontrack = ({ track, streams }) => {
      if (peer.link !== link) return;
      peer.audio.srcObject = streams[0] ?? new MediaStream([track]);
      peer.audio.volume = this.state.volume;
      void peer.audio.play().catch((e: Error) => { if (e.name !== 'AbortError') console.warn('[voice] could not play', e.name); });
    };
    pc.onconnectionstatechange = () => {
      if (peer.link !== link) return;
      if (pc.connectionState === 'connected') this.stopTimer(peer);
      else if (pc.connectionState === 'failed') this.lost(peer, link);
      this.showLinked();
    };
    return link;
  }

  /** The connection broke. The side that dials tries again after a pause; the other waits. */
  private lost(peer: Peer, link: Peer['link']): void {
    if (peer.link !== link) return;
    this.unlink(peer);
    peer.timer = setTimeout(() => { peer.timer = null; this.dial(peer); }, RETRY_MS);
  }
  private showLinked(): void {
    const linked = new Set([...this.peers.values()].filter((p) => p.link?.pc.connectionState === 'connected').map((p) => p.session));
    if (!same(linked, this.state.linked)) this.set({ linked });
  }
  private stopTimer(peer: Peer): void { if (peer.timer) clearTimeout(peer.timer); peer.timer = null; }
  private unlink(peer: Peer): void {
    this.stopTimer(peer);
    const { link } = peer;
    peer.link = null; peer.heard = -Infinity; peer.audio.srcObject = null;
    link?.pc.close();
    this.showLinked();
  }
  private closePeer(peer: Peer): void { this.peers.delete(peer.session); this.unlink(peer); }
  private closePeers(): void { for (const peer of [...this.peers.values()]) this.closePeer(peer); this.outbox.length = 0; this.me = ''; }
  /** Closes the microphone and every connection, without telling anyone. */
  private close(): void {
    this.attempt++;
    this.closePeers();
    if (this.meter) clearInterval(this.meter);
    this.meter = null;
    this.mic?.getTracks().forEach((track) => { track.onended = null; track.stop(); });
    this.mic = null;
    void this.ears?.close().catch(() => undefined);
    this.ears = null; this.level = null; this.meHeard = -Infinity;
    this.set({ muted: false, talking: new Set() });
  }

  /** In order, and several at once. What fails is not repeated: the connection is tried again from scratch. */
  private send(peer: Peer, signal: VoiceSignal): void {
    this.outbox.push({ to: peer.session, signal });
    if (!this.sending) void this.flush();
  }
  private async flush(): Promise<void> {
    this.sending = true;
    await Promise.resolve(); // lets signals of the same moment travel together
    while (this.outbox.length) await post('signal', this.token, { signals: this.outbox.splice(0, SIGNAL_BATCH) }).catch(() => undefined);
    this.sending = false;
  }

  // Who is talking

  private hearMyself(mic: MediaStream): void {
    try {
      this.ears = new AudioContext();
      this.level = this.ears.createAnalyser();
      this.ears.createMediaStreamSource(mic).connect(this.level);
    } catch (e) { console.warn('[voice] cannot measure the microphone', (e as Error).name); }
  }
  private async measure(): Promise<void> {
    const now = performance.now();
    if (this.level && !this.state.muted) {
      const wave = new Float32Array(this.level.fftSize);
      this.level.getFloatTimeDomainData(wave);
      if (Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length) >= SPEAKING_LEVEL) this.meHeard = now;
    }
    await Promise.all([...this.peers.values()].map(async (peer) => {
      const { link } = peer;
      const stats = link?.pc.connectionState === 'connected' ? await link.pc.getStats().catch(() => null) : null;
      if (peer.link !== link) return;
      stats?.forEach((s: { type: string; kind?: string; audioLevel?: number }) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio' && (s.audioLevel ?? 0) >= SPEAKING_LEVEL) peer.heard = now;
      });
    }));
    if (!this.mic) return;
    const talking = new Set([...this.peers.values()].filter((p) => now - p.heard < SPEAKING_HOLD_MS).map((p) => p.session));
    if (this.me && !this.state.muted && now - this.meHeard < SPEAKING_HOLD_MS) talking.add(this.me);
    if (!same(talking, this.state.talking)) this.set({ talking });
  }
}

export const voice = new Voice();
export const useVoice = (): VoiceState => useSyncExternalStore(voice.subscribe, voice.get);
