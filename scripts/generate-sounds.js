// Generates every RotShot sound effect and music loop as a WAV file in
// public/audio/. Everything is synthesised from simple waves and noise, so the
// sounds are free to use with no licence worries.
//
// Run with:  npm run sounds
//
// To use your own sounds instead, drop files into public/audio/ and point the
// manifest at the top of src/audio.js to them.
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RATE = 22050; // sample rate (Hz). Plenty for chunky game sounds.
const OUT_DIR = fileURLToPath(new URL('../public/audio/', import.meta.url));
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

// Deterministic noise so the files come out the same every run
let seed = 12345;
function noise() {
  seed = (seed * 16807) % 2147483647;
  return (seed / 2147483647) * 2 - 1;
}

const WAVES = {
  sine: (p) => Math.sin(TAU * p),
  square: (p) => (p % 1 < 0.5 ? 1 : -1),
  saw: (p) => 2 * (p % 1) - 1,
  tri: (p) => 1 - 4 * Math.abs((p % 1) - 0.5),
};

function makeBuffer(seconds) {
  return new Float32Array(Math.ceil(seconds * RATE));
}

// MIDI note number or name ("A4") to frequency
const NOTE_INDEX = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
function midi(note) {
  if (typeof note === 'number') return note;
  const m = /^([A-G]#?)(-?\d)$/.exec(note);
  return NOTE_INDEX[m[1]] + (Number(m[2]) + 1) * 12;
}
function freq(note) {
  return 440 * Math.pow(2, (midi(note) - 69) / 12);
}

// Write a sample, either clipped at the end or wrapped around (for loops)
function put(buf, index, value, wrap) {
  if (wrap) buf[((index % buf.length) + buf.length) % buf.length] += value;
  else if (index >= 0 && index < buf.length) buf[index] += value;
}

/**
 * Add a tone to a buffer.
 * @param {Float32Array} buf
 * @param {object} o
 *   start, dur (seconds), from, to (Hz, pitch slides exponentially),
 *   type (sine/square/saw/tri), vol, attack, release (seconds),
 *   decay (exponential fade speed), vibRate, vibDepth, wrap (for loops)
 */
function tone(buf, o) {
  const { start = 0, dur, from, to = from, type = 'sine', vol = 0.5, attack = 0.004, decay = 0, vibRate = 0, vibDepth = 0, wrap = false } = o;
  const release = o.release ?? dur * 0.3;
  const n = Math.floor(dur * RATE);
  const s0 = Math.floor(start * RATE);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let f = from * Math.pow(to / from, i / n);
    if (vibDepth) f *= 1 + vibDepth * Math.sin(TAU * vibRate * t);
    phase += f / RATE;
    const env = Math.min(1, t / attack) * Math.min(1, (dur - t) / release) * Math.exp(-t * decay);
    put(buf, s0 + i, WAVES[type](phase) * vol * env, wrap);
  }
}

// Add a burst of noise. `tone` (0..1) is a simple low-pass: low = dull thud,
// 1 = bright hiss. `high` = true keeps only the hiss (for hi-hats).
function noiseBurst(buf, o) {
  const { start = 0, dur, vol = 0.5, decay = 20, tone: lp = 0.5, high = false, attack = 0.001, wrap = false } = o;
  const n = Math.floor(dur * RATE);
  const s0 = Math.floor(start * RATE);
  let low = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const x = noise();
    low += lp * (x - low);
    const sample = high ? x - low : low;
    const env = Math.min(1, t / attack) * Math.exp(-t * decay) * Math.min(1, (dur - t) / 0.005);
    put(buf, s0 + i, sample * vol * env, wrap);
  }
}

// One-pole low-pass over a whole buffer (softens harsh square waves).
// For loops it runs twice so the filter state wraps around cleanly.
function lowpass(buf, a, wrap = false) {
  let y = 0;
  if (wrap) for (let i = 0; i < buf.length; i++) y += a * (buf[i] - y);
  for (let i = 0; i < buf.length; i++) {
    y += a * (buf[i] - y);
    buf[i] = y;
  }
}

function mix(target, source, gain = 1) {
  for (let i = 0; i < target.length; i++) target[i] += source[i] * gain;
}

function normalize(buf, peak) {
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  if (max > 0) for (let i = 0; i < buf.length; i++) buf[i] *= peak / max;
}

// Save as 16-bit mono PCM WAV
function writeWav(name, buf) {
  const data = Buffer.alloc(44 + buf.length * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + buf.length * 2, 4);
  data.write('WAVE', 8);
  data.write('fmt ', 12);
  data.writeUInt32LE(16, 16); // fmt chunk size
  data.writeUInt16LE(1, 20); // PCM
  data.writeUInt16LE(1, 22); // mono
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 2, 28); // byte rate
  data.writeUInt16LE(2, 32); // block align
  data.writeUInt16LE(16, 34); // bits per sample
  data.write('data', 36);
  data.writeUInt32LE(buf.length * 2, 40);
  for (let i = 0; i < buf.length; i++) {
    const v = Math.max(-1, Math.min(1, buf[i]));
    data.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  writeFileSync(OUT_DIR + name, data);
  console.log(`  ${name.padEnd(20)} ${(buf.length / RATE).toFixed(2)}s  ${Math.round(data.length / 1024)} KB`);
}

// ---------------------------------------------------------------------------
// Sound effects
// ---------------------------------------------------------------------------
const SFX = {
  shoot() {
    const b = makeBuffer(0.14);
    tone(b, { dur: 0.09, from: 820, to: 180, type: 'square', vol: 0.45, decay: 25 });
    noiseBurst(b, { dur: 0.07, vol: 0.7, decay: 45, tone: 0.55 });
    tone(b, { dur: 0.1, from: 150, to: 60, vol: 0.6, decay: 20 });
    lowpass(b, 0.6);
    return b;
  },
  zombieHit() {
    const b = makeBuffer(0.13);
    tone(b, { dur: 0.11, from: 240, to: 90, vol: 0.8, decay: 22 });
    noiseBurst(b, { dur: 0.06, vol: 0.6, decay: 55, tone: 0.3 });
    return b;
  },
  zombieDie() {
    const b = makeBuffer(0.6);
    tone(b, { dur: 0.5, from: 190, to: 65, type: 'saw', vol: 0.5, vibRate: 11, vibDepth: 0.06, attack: 0.02 });
    lowpass(b, 0.16);
    noiseBurst(b, { dur: 0.25, vol: 0.9, decay: 14, tone: 0.25 });
    tone(b, { dur: 0.15, from: 120, to: 50, vol: 0.6, decay: 15 });
    return b;
  },
  // --- Single player upgrade sounds ---
  streakTick() {
    // A short bright pluck. Played faster (higher) for each kill in a streak.
    const b = makeBuffer(0.12);
    tone(b, { dur: 0.1, from: freq('E5'), type: 'tri', vol: 0.6, decay: 30 });
    tone(b, { dur: 0.06, from: freq('E6'), type: 'square', vol: 0.12, decay: 40 });
    return b;
  },
  tierUp() {
    const b = makeBuffer(0.7);
    ['C5', 'G5', 'C6'].forEach((n, i) => {
      tone(b, { start: i * 0.07, dur: i === 2 ? 0.5 : 0.08, from: freq(n), type: 'square', vol: 0.22, release: i === 2 ? 0.35 : 0.02 });
      tone(b, { start: i * 0.07, dur: i === 2 ? 0.5 : 0.08, from: freq(n) / 2, type: 'saw', vol: 0.15, release: 0.03 });
    });
    lowpass(b, 0.5);
    noiseBurst(b, { start: 0.14, dur: 0.3, vol: 0.25, decay: 10, tone: 0.9, high: true });
    return b;
  },
  powerup() {
    const b = makeBuffer(0.5);
    tone(b, { dur: 0.4, from: 400, to: 1600, type: 'tri', vol: 0.5, attack: 0.01, release: 0.15 });
    tone(b, { start: 0.05, dur: 0.35, from: 800, to: 3200, type: 'sine', vol: 0.2, release: 0.15, vibRate: 25, vibDepth: 0.03 });
    return b;
  },
  gunPickup() {
    const b = makeBuffer(0.45);
    noiseBurst(b, { dur: 0.05, vol: 0.6, decay: 60, tone: 0.7 }); // click
    noiseBurst(b, { start: 0.12, dur: 0.06, vol: 0.7, decay: 50, tone: 0.5 }); // clack
    tone(b, { start: 0.18, dur: 0.25, from: freq('A4'), to: freq('A5'), type: 'square', vol: 0.15, release: 0.1 });
    lowpass(b, 0.6);
    return b;
  },
  dodge() {
    const b = makeBuffer(0.25);
    noiseBurst(b, { dur: 0.22, vol: 0.7, decay: 9, tone: 0.35, attack: 0.04 });
    tone(b, { dur: 0.2, from: 300, to: 160, vol: 0.2, release: 0.1 });
    return b;
  },
  explosion() {
    const b = makeBuffer(0.9);
    noiseBurst(b, { dur: 0.85, vol: 1, decay: 4.5, tone: 0.18 });
    tone(b, { dur: 0.6, from: 110, to: 30, vol: 1, decay: 5 });
    noiseBurst(b, { dur: 0.08, vol: 0.6, decay: 40, tone: 0.8 });
    lowpass(b, 0.55);
    return b;
  },
  bloaterPop() {
    const b = makeBuffer(0.6);
    tone(b, { dur: 0.12, from: 240, to: 60, vol: 0.9, decay: 18 });
    noiseBurst(b, { dur: 0.5, vol: 0.9, decay: 7, tone: 0.1 }); // wet splatter
    for (const s of [0.1, 0.18, 0.27]) noiseBurst(b, { start: s, dur: 0.06, vol: 0.4, decay: 40, tone: 0.2 });
    return b;
  },
  bossRoar() {
    const b = makeBuffer(1.4);
    tone(b, { dur: 1.3, from: 95, to: 70, type: 'saw', vol: 0.6, attack: 0.15, release: 0.5, vibRate: 9, vibDepth: 0.08 });
    tone(b, { dur: 1.3, from: 142, to: 104, type: 'square', vol: 0.25, attack: 0.15, release: 0.5, vibRate: 11, vibDepth: 0.06 });
    noiseBurst(b, { dur: 1.2, vol: 0.5, decay: 1.8, tone: 0.15, attack: 0.1 });
    lowpass(b, 0.22);
    return b;
  },
  bossSlam() {
    const b = makeBuffer(1.0);
    tone(b, { dur: 0.7, from: 80, to: 28, vol: 1, decay: 4 });
    noiseBurst(b, { dur: 0.9, vol: 0.8, decay: 4, tone: 0.12 });
    lowpass(b, 0.4);
    return b;
  },
  splash() {
    const b = makeBuffer(0.7);
    noiseBurst(b, { dur: 0.6, vol: 0.9, decay: 6, tone: 0.5, attack: 0.01 });
    for (const [s, f] of [[0.05, 900], [0.15, 1200], [0.24, 1500]]) tone(b, { start: s, dur: 0.06, from: f, to: f * 1.6, vol: 0.2, release: 0.03 });
    lowpass(b, 0.6);
    return b;
  },
  blower() {
    const b = makeBuffer(0.25);
    noiseBurst(b, { dur: 0.24, vol: 0.8, decay: 3, tone: 0.3, attack: 0.02 });
    tone(b, { dur: 0.24, from: 180, to: 200, type: 'saw', vol: 0.1, release: 0.05 });
    lowpass(b, 0.4);
    return b;
  },
  sprintWarn() {
    const b = makeBuffer(0.4);
    tone(b, { dur: 0.35, from: 520, to: 900, type: 'saw', vol: 0.4, vibRate: 30, vibDepth: 0.05, release: 0.1 });
    lowpass(b, 0.35);
    return b;
  },
  sparkZap() {
    const b = makeBuffer(0.45);
    for (let i = 0; i < 6; i++) noiseBurst(b, { start: i * 0.06, dur: 0.04, vol: 0.7, decay: 60, tone: 0.9, high: true });
    tone(b, { dur: 0.4, from: 1400, to: 300, type: 'square', vol: 0.15, release: 0.1 });
    return b;
  },
  zombieRise() {
    const b = makeBuffer(0.8);
    // Crumbling dirt: a few dull noise bursts
    for (const [start, vol] of [[0, 0.7], [0.12, 0.5], [0.3, 0.45], [0.45, 0.3]]) {
      noiseBurst(b, { start, dur: 0.18, vol, decay: 16, tone: 0.12 });
    }
    // A low groan that swells up as the zombie climbs out
    tone(b, { start: 0.1, dur: 0.65, from: 75, to: 125, type: 'saw', vol: 0.4, attack: 0.25, release: 0.25, vibRate: 7, vibDepth: 0.05 });
    lowpass(b, 0.2);
    return b;
  },
  playerHurt() {
    const b = makeBuffer(0.28);
    tone(b, { dur: 0.22, from: 330, to: 140, type: 'square', vol: 0.35, decay: 7 });
    tone(b, { dur: 0.22, from: 120, to: 70, vol: 0.7, decay: 9 });
    noiseBurst(b, { dur: 0.08, vol: 0.5, decay: 40, tone: 0.4 });
    lowpass(b, 0.45);
    return b;
  },
  coin() {
    const b = makeBuffer(0.26);
    tone(b, { dur: 0.07, from: freq('B5'), type: 'square', vol: 0.3, release: 0.01 });
    tone(b, { start: 0.06, dur: 0.18, from: freq('E6'), type: 'square', vol: 0.3, release: 0.14 });
    lowpass(b, 0.55);
    return b;
  },
  upgrade() {
    const b = makeBuffer(0.55);
    ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => {
      const last = i === 3;
      tone(b, { start: i * 0.08, dur: last ? 0.3 : 0.1, from: freq(n), type: 'tri', vol: 0.5, release: last ? 0.25 : 0.03 });
      tone(b, { start: i * 0.08, dur: last ? 0.3 : 0.1, from: freq(n) * 2, type: 'square', vol: 0.08, release: 0.03 });
    });
    return b;
  },
  levelStart() {
    const b = makeBuffer(0.95);
    tone(b, { dur: 0.16, from: freq('E4'), type: 'saw', vol: 0.35, release: 0.03 });
    tone(b, { start: 0.18, dur: 0.7, from: freq('A4'), type: 'saw', vol: 0.35, attack: 0.03, release: 0.4 });
    tone(b, { start: 0.18, dur: 0.7, from: freq('E5'), type: 'saw', vol: 0.2, attack: 0.03, release: 0.4 });
    lowpass(b, 0.25);
    tone(b, { dur: 0.25, from: 140, to: 45, vol: 0.8, decay: 12 }); // drum hit
    tone(b, { start: 0.18, dur: 0.25, from: 140, to: 45, vol: 0.8, decay: 12 });
    return b;
  },
  levelComplete() {
    const b = makeBuffer(1.25);
    ['C5', 'E5', 'G5'].forEach((n, i) => {
      tone(b, { start: i * 0.1, dur: 0.1, from: freq(n), type: 'square', vol: 0.18, release: 0.03 });
      tone(b, { start: i * 0.1, dur: 0.1, from: freq(n), type: 'tri', vol: 0.4, release: 0.03 });
    });
    for (const n of ['C5', 'E5', 'G5', 'C6']) {
      tone(b, { start: 0.3, dur: 0.85, from: freq(n), type: 'tri', vol: 0.3, release: 0.5 });
      tone(b, { start: 0.3, dur: 0.85, from: freq(n), type: 'square', vol: 0.06, release: 0.5 });
    }
    lowpass(b, 0.6);
    return b;
  },
  gameOver() {
    const b = makeBuffer(1.8);
    ['G4', 'E4', 'C4'].forEach((n, i) => {
      tone(b, { start: i * 0.3, dur: 0.28, from: freq(n), type: 'tri', vol: 0.5, release: 0.08 });
      tone(b, { start: i * 0.3, dur: 0.28, from: freq(n), type: 'square', vol: 0.1, release: 0.08 });
    });
    tone(b, { start: 0.9, dur: 0.85, from: freq('C3'), to: freq('C3') * 0.94, type: 'saw', vol: 0.5, vibRate: 6, vibDepth: 0.02, release: 0.5 });
    lowpass(b, 0.35);
    return b;
  },
  pvpHit() {
    const b = makeBuffer(0.13);
    tone(b, { dur: 0.06, from: 640, to: 260, type: 'square', vol: 0.4, decay: 30 });
    noiseBurst(b, { dur: 0.05, vol: 0.6, decay: 60, tone: 0.6 });
    tone(b, { dur: 0.1, from: 170, to: 80, vol: 0.7, decay: 22 });
    lowpass(b, 0.55);
    return b;
  },
  pvpKill() {
    const b = makeBuffer(0.75);
    noiseBurst(b, { dur: 0.65, vol: 1, decay: 6, tone: 0.12 });
    tone(b, { dur: 0.55, from: 130, to: 35, vol: 0.9, decay: 5 });
    tone(b, { dur: 0.16, from: 420, to: 110, type: 'square', vol: 0.3, decay: 15 });
    lowpass(b, 0.5);
    return b;
  },
  respawn() {
    const b = makeBuffer(0.6);
    tone(b, { dur: 0.5, from: 300, to: 1200, vol: 0.4, attack: 0.05, release: 0.2 });
    tone(b, { dur: 0.5, from: 600, to: 2400, type: 'tri', vol: 0.18, attack: 0.05, release: 0.2, vibRate: 30, vibDepth: 0.02 });
    return b;
  },
  uiClick() {
    const b = makeBuffer(0.05);
    tone(b, { dur: 0.04, from: 1500, to: 900, vol: 0.6, decay: 70 });
    noiseBurst(b, { dur: 0.01, vol: 0.3, decay: 200, tone: 0.8 });
    return b;
  },
  matchWin() {
    const b = makeBuffer(2.1);
    const notes = [
      ['G4', 0, 0.12],
      ['C5', 0.13, 0.12],
      ['E5', 0.26, 0.12],
      ['G5', 0.39, 0.3],
      ['E5', 0.7, 0.12],
      ['G5', 0.83, 1.1],
    ];
    for (const [n, start, dur] of notes) {
      tone(b, { start, dur, from: freq(n), type: 'square', vol: 0.2, release: Math.min(0.6, dur * 0.6) });
      tone(b, { start, dur, from: freq(n), type: 'tri', vol: 0.45, release: Math.min(0.6, dur * 0.6) });
    }
    for (const n of ['C4', 'E4', 'G4']) tone(b, { start: 0.83, dur: 1.1, from: freq(n), type: 'saw', vol: 0.12, attack: 0.05, release: 0.6 });
    lowpass(b, 0.45);
    for (const s of [0, 0.39, 0.83]) tone(b, { start: s, dur: 0.25, from: 150, to: 45, vol: 0.8, decay: 12 });
    return b;
  },
  // --- Co-op shouts (tones only, no noise, so the files above stay identical) ---
  shoutWatchOut() {
    // Urgent alarm whistle: high-low, high-low
    const b = makeBuffer(0.75);
    [['A5', 0], ['E5', 0.16], ['A5', 0.36], ['E5', 0.52]].forEach(([n, start]) => {
      tone(b, { start, dur: 0.15, from: freq(n), type: 'square', vol: 0.22, attack: 0.01, release: 0.04, vibRate: 18, vibDepth: 0.015 });
      tone(b, { start, dur: 0.15, from: freq(n) * 2, type: 'sine', vol: 0.18, attack: 0.01, release: 0.04 });
    });
    lowpass(b, 0.55);
    return b;
  },
  shoutSave() {
    // A pleading call that rises, with a soft wobble on the last note
    const b = makeBuffer(0.8);
    [['E5', 0, 0.14], ['G5', 0.15, 0.14], ['B5', 0.3, 0.45]].forEach(([n, start, dur]) => {
      tone(b, { start, dur, from: freq(n), type: 'tri', vol: 0.5, attack: 0.015, release: dur * 0.5, vibRate: 7, vibDepth: start > 0.2 ? 0.025 : 0 });
      tone(b, { start, dur, from: freq(n) / 2, type: 'sine', vol: 0.25, attack: 0.015, release: dur * 0.5 });
    });
    return b;
  },
  shoutKeepGoing() {
    // A short bright rally fanfare: "da-da-DAA!"
    const b = makeBuffer(0.7);
    [['C5', 0, 0.09], ['C5', 0.1, 0.09], ['G5', 0.21, 0.42]].forEach(([n, start, dur]) => {
      tone(b, { start, dur, from: freq(n), type: 'saw', vol: 0.2, attack: 0.01, release: Math.min(0.25, dur * 0.5) });
      tone(b, { start, dur, from: freq(n), type: 'square', vol: 0.14, attack: 0.01, release: Math.min(0.25, dur * 0.5) });
      tone(b, { start, dur, from: freq(n) * 1.26, type: 'tri', vol: 0.18, attack: 0.01, release: Math.min(0.25, dur * 0.5) }); // a third above
    });
    lowpass(b, 0.4);
    return b;
  },
};

// ---------------------------------------------------------------------------
// Music loops
// ---------------------------------------------------------------------------
// Each track is 8 bars of 4 beats. Everything wraps around the end of the
// buffer, so the loop has no click or gap when it repeats.
const CHORD_SHAPES = { maj: [0, 4, 7], min: [0, 3, 7] };

function music({ bpm, chords, bass, kick, snare, hats, arp, padVol, leadType }) {
  const beat = 60 / bpm;
  const bars = chords.length;
  const total = makeBuffer(bars * 4 * beat);
  const layer = () => new Float32Array(total.length);
  const pad = layer();
  const low = layer();
  const lead = layer();
  const drums = layer();
  const wrap = true;

  chords.forEach(([root, shape], bar) => {
    const r = midi(root);
    const tones = CHORD_SHAPES[shape].map((x) => r + x);
    const barStart = bar * 4 * beat;

    // Pad: soft sustained chord for the whole bar
    for (const t of tones) {
      tone(pad, { start: barStart, dur: 4 * beat, from: freq(t + 12), type: 'saw', vol: padVol, attack: 0.25, release: 0.4, wrap });
    }

    // Bass line
    for (let i = 0; i < 4 * bass.perBeat; i++) {
      const start = barStart + (i * beat) / bass.perBeat;
      const note = r - 12 + (bass.octaveJump && i % 2 === 1 ? 12 : 0);
      tone(low, { start, dur: (beat / bass.perBeat) * 0.9, from: freq(note), type: bass.type, vol: 0.5, decay: bass.decay, release: 0.03, wrap });
    }

    // Arpeggio over the chord tones
    if (arp) {
      const steps = 4 * arp.perBeat;
      for (let i = 0; i < steps; i++) {
        const t = tones[arp.pattern[i % arp.pattern.length]] + 12 * arp.octave;
        const start = barStart + (i * beat) / arp.perBeat;
        tone(lead, { start, dur: (beat / arp.perBeat) * 0.95, from: freq(t), type: leadType, vol: arp.vol, decay: arp.decay, release: 0.02, wrap });
      }
    }

    // Drums
    for (let b = 0; b < 4; b++) {
      const t = barStart + b * beat;
      if (kick.includes(b)) tone(drums, { start: t, dur: 0.3, from: 150, to: 42, vol: 0.9, decay: 11, wrap });
      if (kick.includes(b + 0.5)) tone(drums, { start: t + beat / 2, dur: 0.3, from: 150, to: 42, vol: 0.7, decay: 11, wrap });
      if (snare.includes(b)) {
        noiseBurst(drums, { start: t, dur: 0.2, vol: 0.55, decay: 18, tone: 0.45, wrap });
        tone(drums, { start: t, dur: 0.1, from: 210, to: 160, vol: 0.3, decay: 25, wrap });
      }
      for (let h = 0; h < hats; h++) {
        noiseBurst(drums, { start: t + (h * beat) / hats, dur: 0.05, vol: h % 2 ? 0.12 : 0.2, decay: 70, tone: 0.5, high: true, wrap });
      }
    }
  });

  lowpass(pad, 0.08, true);
  lowpass(low, 0.25, true);
  lowpass(lead, 0.35, true);
  mix(total, pad, 1);
  mix(total, low, 1);
  mix(total, lead, 1);
  mix(total, drums, 0.8);
  normalize(total, 0.8);
  return total;
}

const MUSIC = {
  // Calm, slightly spooky autumn stroll
  musicMenu: () =>
    music({
      bpm: 88,
      chords: [['A3', 'min'], ['F3', 'maj'], ['C4', 'maj'], ['G3', 'maj'], ['A3', 'min'], ['F3', 'maj'], ['G3', 'maj'], ['E3', 'maj']],
      bass: { perBeat: 1, type: 'tri', decay: 3 },
      kick: [0, 2.5],
      snare: [],
      hats: 1,
      arp: { perBeat: 2, pattern: [0, 1, 2, 1], octave: 1, vol: 0.16, decay: 6 },
      padVol: 0.14,
      leadType: 'tri',
    }),
  // Driving minor groove for zombie waves
  musicSolo: () =>
    music({
      bpm: 124,
      chords: [['D3', 'min'], ['D3', 'min'], ['A#2', 'maj'], ['C3', 'maj'], ['D3', 'min'], ['D3', 'min'], ['A#2', 'maj'], ['A2', 'maj']],
      bass: { perBeat: 2, type: 'square', decay: 6, octaveJump: true },
      kick: [0, 2, 2.5],
      snare: [1, 3],
      hats: 2,
      arp: { perBeat: 2, pattern: [0, 2, 1, 2], octave: 2, vol: 0.1, decay: 9 },
      padVol: 0.1,
      leadType: 'square',
    }),
  // Fast and punchy for PvP
  musicPvp: () =>
    music({
      bpm: 138,
      chords: [['E3', 'min'], ['C3', 'maj'], ['G3', 'maj'], ['D3', 'maj'], ['E3', 'min'], ['C3', 'maj'], ['D3', 'maj'], ['B2', 'maj']],
      bass: { perBeat: 2, type: 'saw', decay: 7, octaveJump: true },
      kick: [0, 1, 2, 3],
      snare: [1, 3],
      hats: 4,
      arp: { perBeat: 4, pattern: [0, 1, 2, 1, 2, 0, 1, 2], octave: 2, vol: 0.08, decay: 12 },
      padVol: 0.09,
      leadType: 'square',
    }),
};

// ---------------------------------------------------------------------------
mkdirSync(OUT_DIR, { recursive: true });
console.log(`Writing sounds to ${OUT_DIR}`);
for (const [name, make] of Object.entries(SFX)) {
  const buf = make();
  normalize(buf, 0.9);
  writeWav(`${name}.wav`, buf);
}
for (const [name, make] of Object.entries(MUSIC)) {
  writeWav(`${name}.wav`, make());
}
console.log('Done.');
