// Game audio: short effects decoded into Web Audio buffers, long music streamed through <audio> elements.
// Browsers block sound until a user gesture, so everything starts on the first tap or key press.

const AUDIO_DIR = '/audio/';
const STORAGE_KEY = 'npb_sound_enabled';

// Variations of one effect: play() picks one at random, never the same twice in a row.
const GROUPS = {
  'elf-lift-single': ['elf-lift-single-1', 'elf-lift-single-2', 'elf-lift-single-3'],
  'elf-lift-group': ['elf-lift-group-1', 'elf-lift-group-2'],
  'elves-scream': ['elves-scream-1', 'elves-scream-2', 'elves-scream-3', 'elves-scream-long'],
  'miss-laugh-group': ['miss-laugh-group-1', 'miss-laugh-group-2'],
  'elf-oof': ['elf-oof-1', 'elf-oof-2', 'elf-oof-3'],
  'dance-music': ['dance-music-1', 'dance-music-2', 'dance-music-3'],
  'ball-impact': ['ball-impact-1', 'ball-impact-2', 'ball-impact-3']
};

const SINGLES = [
  'cottage-destroyed',
  'outhouse-destroyed',
  'elves-explode',
  'fart-cloud-cover',
  'fart-cloud-start',
  'elves-fart',
  'elf-scream-single',
  'gutter-laugh-group',
  'gutter-laugh-single',
  'miss-laugh-single',
  'taunt-all-you-got',
  'ball-roll',
  'ball-thud',
  'elves-run-for-it',
  'strike-jingle',
  'spare-jingle',
  'start-game-jingle',
  'pinsetter-sweep',
  'game-over-fanfare',
  'ui-click',
  'ui-aim-lock',
  'ui-turn-chime'
];

const MUSIC = {
  splash: { tracks: ['music-splash'], volume: 0.5 },
  game: { tracks: ['music-game-1', 'music-game-2'], volume: 0.16 }
};

export class AudioManager {
  constructor() {
    this.enabled = localStorage.getItem(STORAGE_KEY) !== 'false';
    this.ctx = null;
    this.buffers = new Map();
    this.lastPick = {};
    this.lastPlayedAt = {};
    this.musicMode = null;
    this.musicEl = null;
    this.musicTrackIdx = 0;
    this.ballRoll = null;
    this.scream = null;
    this.danceMusic = null;
    this.sweep = null;

    const unlock = () => this.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    document.addEventListener('visibilitychange', () => this.syncRunning());
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 1 : 0;
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(this.master);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0;
      this.musicGain.connect(this.master);
      this.loadEffects();
    }
    this.syncRunning();
    if (this.musicMode && !this.musicEl) this.startMusic();
  }

  loadEffects() {
    const names = [...SINGLES, ...Object.values(GROUPS).flat()];
    for (const name of names) {
      fetch(`${AUDIO_DIR}${name}.mp3`)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(String(res.status)))))
        .then((data) => this.ctx.decodeAudioData(data))
        .then((buffer) => this.buffers.set(name, buffer))
        .catch((err) => console.warn(`Sound ${name} failed to load:`, err));
    }
  }

  /** Keeps the audio clock and music stopped while the tab is hidden or sound is off. */
  syncRunning() {
    if (!this.ctx) return;
    const shouldRun = this.enabled && !document.hidden;
    if (shouldRun) {
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      if (this.musicEl && this.musicEl.paused) this.musicEl.play().catch(() => {});
    } else {
      if (this.musicEl) this.musicEl.pause();
      if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    }
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    localStorage.setItem(STORAGE_KEY, String(this.enabled));
    if (this.master) this.master.gain.value = this.enabled ? 1 : 0;
    this.syncRunning();
    if (this.enabled && this.ctx && this.musicMode && !this.musicEl) this.startMusic();
  }

  /**
   * Plays an effect or a random variation of a group. Returns a handle for stop(), or null if nothing played.
   * Options: volume, rate, delay (seconds), minInterval (seconds since this name last played).
   */
  play(name, { volume = 1, rate = 1, delay = 0, minInterval = 0 } = {}) {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return null;
    const now = this.ctx.currentTime;
    if (minInterval > 0 && now - (this.lastPlayedAt[name] ?? -Infinity) < minInterval) return null;

    let clip = name;
    const variations = GROUPS[name];
    if (variations) {
      const choices = variations.filter((v) => v !== this.lastPick[name] && this.buffers.has(v));
      if (choices.length === 0) return null;
      clip = choices[Math.floor(Math.random() * choices.length)];
      this.lastPick[name] = clip;
    }
    const buffer = this.buffers.get(clip);
    if (!buffer) return null;

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(this.sfxGain);
    source.start(now + delay);
    this.lastPlayedAt[name] = now;
    return { source, gain, duration: buffer.duration / rate + delay };
  }

  stop(handle, fadeSeconds = 0.15) {
    if (!handle || !this.ctx) return;
    const now = this.ctx.currentTime;
    handle.gain.gain.cancelScheduledValues(now);
    handle.gain.gain.setTargetAtTime(0, now, fadeSeconds / 3);
    try {
      handle.source.stop(now + fadeSeconds);
    } catch {
      // Already stopped
    }
  }

  // --- Ball rolling down the lane: runs until the ball reaches the elves or leaves the lane ---

  startBallRoll(powerNormalized = 0.5) {
    this.stopBallRoll(0.05);
    this.play('ball-thud', { volume: 0.55 + powerNormalized * 0.4 });
    // A faster ball rumbles slightly higher; the clip is 8s, longer than the slowest roll
    this.ballRoll = this.play('ball-roll', { volume: 0.9, rate: 0.92 + powerNormalized * 0.2 });
  }

  stopBallRoll(fadeSeconds = 0.18) {
    if (!this.ballRoll) return;
    this.stop(this.ballRoll, fadeSeconds);
    this.ballRoll = null;
  }

  /** The ball reaching the elves: the rumble gives way to the crash. Later hits in the same throw are ignored. */
  ballHitElves(powerNormalized = 0.5) {
    if (!this.ballRoll) return;
    this.stopBallRoll(0.12);
    this.play('ball-impact', { volume: 0.6 + powerNormalized * 0.4 });
  }

  // --- Pinsetter machinery while the sweeper bar clears the deck ---

  startSweep() {
    this.stopSweep(0.05);
    this.sweep = this.play('pinsetter-sweep', { volume: 0.5 });
  }

  stopSweep(fadeSeconds = 0.5) {
    if (!this.sweep) return;
    this.stop(this.sweep, fadeSeconds);
    this.sweep = null;
  }

  /** A one-off musical sting (strike, spare, game over): the background music dips under it. */
  playSting(name, volume = 0.7) {
    const handle = this.play(name, { volume, minInterval: 3 });
    if (handle) this.duckMusic(handle.duration);
  }

  // --- Elves screaming as the ball charges at them ---

  startScream(standingCount) {
    if (this.scream || standingCount <= 0) return;
    this.scream = this.play(standingCount === 1 ? 'elf-scream-single' : 'elves-scream', { volume: 0.75 });
  }

  stopScream() {
    if (!this.scream) return;
    this.stop(this.scream, 0.35);
    this.scream = null;
  }

  // --- Short dance sting after a gutterball: the background music steps aside while it plays ---

  startDanceMusic() {
    this.stopDanceMusic(0.05);
    this.danceMusic = this.play('dance-music', { volume: 0.6 });
    if (this.danceMusic) this.duckMusic(this.danceMusic.duration);
  }

  stopDanceMusic(fadeSeconds = 0.4) {
    if (!this.danceMusic) return;
    this.stop(this.danceMusic, fadeSeconds);
    this.danceMusic = null;
    this.duckMusic(0);
  }

  // --- Background music ---

  /** mode: 'splash', 'game' or null. Safe to call before the first user gesture. */
  setMusic(mode) {
    if (mode === this.musicMode) return;
    this.musicMode = mode;
    if (this.ctx && this.enabled) this.startMusic();
  }

  startMusic() {
    const previous = this.musicEl;
    if (previous) {
      this.musicEl = null;
      const now = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(0, now, 0.15);
      setTimeout(() => {
        previous.pause();
        previous.removeAttribute('src');
        if (!this.musicEl) this.startMusic();
      }, 600);
      return;
    }
    const config = MUSIC[this.musicMode];
    if (!config) return;

    this.musicTrackIdx = Math.floor(Math.random() * config.tracks.length);
    const el = new Audio();
    el.preload = 'auto';
    // A single track loops; several alternate
    el.loop = config.tracks.length === 1;
    el.addEventListener('ended', () => {
      if (this.musicEl !== el) return;
      this.musicTrackIdx = (this.musicTrackIdx + 1) % config.tracks.length;
      el.src = `${AUDIO_DIR}${config.tracks[this.musicTrackIdx]}.mp3`;
      el.play().catch(() => {});
    });
    el.src = `${AUDIO_DIR}${config.tracks[this.musicTrackIdx]}.mp3`;
    // Routed through a gain node because iOS ignores the element's own volume
    this.ctx.createMediaElementSource(el).connect(this.musicGain);
    this.musicEl = el;
    this.musicBaseVolume = config.volume;
    const now = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(config.volume, now, 0.5);
    if (!document.hidden) el.play().catch(() => {});
  }

  /** Drops the background music for the given time, then brings it back. 0 restores it now. */
  duckMusic(seconds) {
    if (!this.ctx || !this.musicEl) return;
    const now = this.ctx.currentTime;
    const base = this.musicBaseVolume || 0;
    this.musicGain.gain.cancelScheduledValues(now);
    if (seconds > 0) {
      this.musicGain.gain.setTargetAtTime(base * 0.12, now, 0.12);
      this.musicGain.gain.setTargetAtTime(base, now + seconds, 0.5);
    } else {
      this.musicGain.gain.setTargetAtTime(base, now, 0.4);
    }
  }
}
