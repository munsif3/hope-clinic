// Tiny offline audio toolkit for the films: WAV I/O, an original procedural
// score, interface sound effects and a voice-aware mixer. No samples, no
// downloads — every sound is synthesised here.
import { readFile, writeFile } from 'node:fs/promises';

export const RATE = 44100;

export function readWav(buffer) {
    let offset = 12, channels = 1, rate = RATE, bits = 16, data = null;
    while (offset + 8 <= buffer.length) {
        const id = buffer.toString('ascii', offset, offset + 4);
        const size = buffer.readUInt32LE(offset + 4);
        if (id === 'fmt ') {
            channels = buffer.readUInt16LE(offset + 10);
            rate = buffer.readUInt32LE(offset + 12);
            bits = buffer.readUInt16LE(offset + 22);
        }
        if (id === 'data') { data = buffer.subarray(offset + 8, offset + 8 + size); break; }
        offset += 8 + size + (size % 2);
    }
    if (!data || bits !== 16) throw new Error('Expected 16-bit PCM WAV');
    const frames = data.length / 2 / channels;
    const mono = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) {
        let sum = 0;
        for (let c = 0; c < channels; c += 1) sum += data.readInt16LE((i * channels + c) * 2);
        mono[i] = sum / channels / 32768;
    }
    return rate === RATE ? mono : resample(mono, rate, RATE);
}

function resample(input, from, to) {
    const out = new Float32Array(Math.floor(input.length * to / from));
    for (let i = 0; i < out.length; i += 1) {
        const position = i * from / to, index = Math.floor(position), frac = position - index;
        out[i] = (input[index] || 0) * (1 - frac) + (input[index + 1] || 0) * frac;
    }
    return out;
}

export async function loadWav(path) { return readWav(await readFile(path)); }

export async function writeStereoWav(path, left, right) {
    const frames = left.length, buffer = Buffer.alloc(44 + frames * 4);
    buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + frames * 4, 4); buffer.write('WAVEfmt ', 8);
    buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(2, 22);
    buffer.writeUInt32LE(RATE, 24); buffer.writeUInt32LE(RATE * 4, 28); buffer.writeUInt16LE(4, 32);
    buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(frames * 4, 40);
    for (let i = 0; i < frames; i += 1) {
        buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), 44 + i * 4);
        buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), 46 + i * 4);
    }
    await writeFile(path, buffer);
}

// ---------------------------------------------------------------- synthesis

const midi = note => 440 * 2 ** ((note - 69) / 12);
function random(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

class Bus {
    constructor(seconds) { this.l = new Float32Array(Math.ceil(seconds * RATE)); this.r = new Float32Array(this.l.length); }
    add(start, samples, gain = 1, pan = 0) {
        const offset = Math.round(start * RATE), gl = gain * Math.cos((pan + 1) * Math.PI / 4), gr = gain * Math.sin((pan + 1) * Math.PI / 4);
        for (let i = 0; i < samples.length; i += 1) {
            const j = offset + i;
            if (j < 0 || j >= this.l.length) continue;
            this.l[j] += samples[i] * gl; this.r[j] += samples[i] * gr;
        }
    }
    mixInto(target, gain = 1) {
        for (let i = 0; i < Math.min(target.l.length, this.l.length); i += 1) { target.l[i] += this.l[i] * gain; target.r[i] += this.r[i] * gain; }
    }
}

// A small Schroeder reverb: gives the synthetic instruments a room to live in.
function reverb(bus, wet = 0.3, size = 1) {
    const combs = [1557, 1617, 1491, 1422].map(n => Math.round(n * size));
    const allpasses = [225, 556];
    for (const [channel, spread] of [[bus.l, 0], [bus.r, 23]]) {
        const dry = channel.slice(), out = new Float32Array(channel.length);
        for (const length of combs.map(n => n + spread)) {
            const line = new Float32Array(length); let index = 0, store = 0;
            for (let i = 0; i < dry.length; i += 1) {
                const y = line[index]; store = y * 0.8 + store * 0.2;
                line[index] = dry[i] + store * 0.84; out[i] += y; index = (index + 1) % length;
            }
        }
        for (const length of allpasses) {
            const line = new Float32Array(length); let index = 0;
            for (let i = 0; i < out.length; i += 1) {
                const buffered = line[index]; const y = -out[i] + buffered;
                line[index] = out[i] + buffered * 0.5; out[i] = y; index = (index + 1) % length;
            }
        }
        for (let i = 0; i < channel.length; i += 1) channel[i] = dry[i] * (1 - wet) + out[i] * wet * 0.18;
    }
}

function envelope(i, n, attack, release) {
    const a = Math.min(1, i / Math.max(1, attack * RATE));
    const r = Math.min(1, (n - i) / Math.max(1, release * RATE));
    return Math.min(a, r);
}

const memo = new Map();
function cached(key, make) { if (!memo.has(key)) memo.set(key, make()); return memo.get(key); }

// Warm pad: detuned additive saw voices through a gentle one-pole lowpass.
function pad(notes, seconds, { brightness = 0.25, attack = 1.2, release = 1.6 } = {}) {
    const n = Math.round(seconds * RATE), out = new Float32Array(n);
    for (const note of notes) {
        for (const detune of [-0.07, 0.06]) {
            const f = midi(note + detune); let phase = Math.random() * 6.28;
            for (let i = 0; i < n; i += 1) {
                phase += 2 * Math.PI * f / RATE;
                let s = 0;
                for (let h = 1; h <= 6; h += 1) s += Math.sin(phase * h) / h * (h === 1 ? 1 : brightness);
                out[i] += s * envelope(i, n, attack, release) * 0.09;
            }
        }
    }
    let lp = 0; for (let i = 0; i < n; i += 1) { lp += (out[i] - lp) * 0.18; out[i] = lp; }
    return out;
}

function pluck(note, seconds = 0.5, tone = 1) {
    const n = Math.round(seconds * RATE), out = new Float32Array(n), f = midi(note);
    for (let i = 0; i < n; i += 1) {
        const t = i / RATE, decay = Math.exp(-t * 7);
        out[i] = (Math.sin(2 * Math.PI * f * t) + 0.35 * tone * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 16)) * decay * Math.min(1, i / 60);
    }
    return out;
}

function bell(note, seconds = 2.4) {
    const n = Math.round(seconds * RATE), out = new Float32Array(n), f = midi(note);
    for (let i = 0; i < n; i += 1) {
        const t = i / RATE;
        out[i] = (Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 1.6) + 0.4 * Math.sin(2 * Math.PI * f * 2.76 * t) * Math.exp(-t * 3.5)
            + 0.18 * Math.sin(2 * Math.PI * f * 5.4 * t) * Math.exp(-t * 6)) * Math.min(1, i / 40);
    }
    return out;
}

function kick() {
    const n = Math.round(0.42 * RATE), out = new Float32Array(n); let phase = 0;
    for (let i = 0; i < n; i += 1) {
        const t = i / RATE; phase += 2 * Math.PI * (48 + 110 * Math.exp(-t * 28)) / RATE;
        out[i] = Math.tanh(Math.sin(phase) * 1.6) * Math.exp(-t * 7.5);
    }
    return out;
}

function noiseHit(seconds, decay, highpass, seed) {
    const n = Math.round(seconds * RATE), out = new Float32Array(n), rand = random(seed); let prev = 0, lp = 0;
    for (let i = 0; i < n; i += 1) {
        const x = rand() * 2 - 1; const hp = x - prev; prev = x;
        lp += (x - lp) * 0.35;
        out[i] = (highpass ? hp : lp) * Math.exp(-(i / RATE) * decay);
    }
    return out;
}

function bass(note, seconds) {
    const n = Math.round(seconds * RATE), out = new Float32Array(n), f = midi(note);
    for (let i = 0; i < n; i += 1) {
        const t = i / RATE;
        out[i] = Math.tanh((Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * 1.3) * envelope(i, n, 0.01, 0.06) * 0.8;
    }
    return out;
}

function riser(seconds, seed = 9) {
    const n = Math.round(seconds * RATE), out = new Float32Array(n), rand = random(seed); let lp = 0;
    for (let i = 0; i < n; i += 1) {
        const p = i / n; lp += ((rand() * 2 - 1) - lp) * (0.01 + p * 0.12);
        out[i] = lp * p ** 2.6 * 1.4;
    }
    return out;
}

function master(bus, drive = 1.1) {
    for (const channel of [bus.l, bus.r]) for (let i = 0; i < channel.length; i += 1) channel[i] = Math.tanh(channel[i] * drive) * 0.9;
    return bus;
}

// Calm, unhurried bed for the doctor's guide: a slow four-chord cycle with
// sparse glass-bell notes. It never competes with the narration.
export function scoreCalm(seconds) {
    const beat = 60 / 68, bar = beat * 4;
    const chords = [[50, 57, 62, 66, 69], [47, 54, 59, 62, 66], [43, 50, 55, 59, 62], [45, 52, 57, 61, 64]]; // D, Bm, G, A (add9 colours)
    const pads = new Bus(seconds + 4), bells = new Bus(seconds + 4), rand = random(7);
    for (let b = 0, t = 0; t < seconds; b += 1, t += bar) {
        const chord = chords[b % 4];
        pads.add(t, cached('calm' + (b % 4), () => pad(chord, bar * 1.25, { brightness: 0.18, attack: 1.6, release: 1.8 })), 0.55);
        for (let k = 0; k < 4; k += 1) if (rand() < 0.42) {
            const note = chord[1 + Math.floor(rand() * 4)] + 12;
            bells.add(t + k * beat + (rand() < 0.3 ? beat / 2 : 0), cached('bell' + note, () => bell(note)), 0.07, rand() * 1.2 - 0.6);
        }
    }
    reverb(pads, 0.35); reverb(bells, 0.55, 1.2);
    const mix = new Bus(seconds + 4); pads.mixInto(mix); bells.mixInto(mix);
    return master(mix, 1.0);
}

// Upbeat, optimistic track for the advertisement. Sections are passed in
// seconds so the drop lands exactly on the product reveal.
export function scorePulse(seconds, { bpm = 100, dropAt, outroAt }) {
    const beat = 60 / bpm, bar = beat * 4, sixteenth = beat / 4;
    const chords = [[50, 57, 62, 66, 69], [45, 52, 57, 61, 64], [47, 54, 59, 62, 66], [43, 50, 55, 59, 62]]; // D A Bm G
    const roots = [38, 33, 35, 31];
    const pads = new Bus(seconds + 4), plucks = new Bus(seconds + 4), drums = new Bus(seconds + 4), low = new Bus(seconds + 4);
    const arp = [0, 2, 3, 4, 3, 2, 1, 2, 0, 3, 4, 2, 3, 1, 2, 4];
    for (let b = 0, t = 0; t < seconds; b += 1, t += bar) {
        const chord = chords[b % 4], root = roots[b % 4];
        const intro = t < dropAt, outro = t >= outroAt;
        pads.add(t, cached('pulse' + (b % 4) + intro, () => pad(chord, bar * 1.15, { brightness: intro ? 0.2 : 0.32, attack: intro ? 1.2 : 0.4, release: 0.9 })), intro ? 0.5 : 0.42);
        const arpFrom = intro ? Math.max(0, dropAt - bar * 4) : 0;
        if (t >= arpFrom && !(outro && t > outroAt + bar * 2)) {
            for (let s = 0; s < 16; s += 1) plucks.add(t + s * sixteenth, cached('pluck' + chord[arp[s]] + intro, () => pluck(chord[arp[s]] + 12, 0.42, intro ? 0.6 : 1)), (s % 4 === 0 ? 0.16 : 0.1) * (intro ? 0.7 : 1), s % 2 ? 0.35 : -0.35);
        }
        if (!intro && !outro) {
            for (let q = 0; q < 4; q += 1) {
                drums.add(t + q * beat, cached('kick', kick), 0.85);
                drums.add(t + q * beat + beat / 2, noiseHit(0.06, 70, true, b * 16 + q), 0.12, 0.3);
                if (q % 2 === 1) drums.add(t + q * beat, noiseHit(0.22, 18, false, 99 + b), 0.32, -0.1);
                low.add(t + q * beat + beat / 2, cached('b45' + root, () => bass(root, beat * 0.45)), 0.34);
                low.add(t + q * beat, cached('b30' + root, () => bass(root, beat * 0.3)), 0.22);
            }
        }
        if (outro) low.add(t, bass(root, bar * 0.9), 0.18);
    }
    pads.add(dropAt - bar * 2, riser(bar * 2), 0.22);
    pads.add(dropAt, bell(74, 3.5), 0.18); pads.add(dropAt, bell(81, 3.5), 0.1);
    reverb(pads, 0.3); reverb(plucks, 0.35, 0.9);
    const mix = new Bus(seconds + 4);
    pads.mixInto(mix); plucks.mixInto(mix); drums.mixInto(mix); low.mixInto(mix);
    // Final chord rings out rather than stopping dead.
    const tail = Math.max(0, seconds - 2.5);
    for (let i = Math.round(tail * RATE); i < mix.l.length; i += 1) { const g = Math.max(0, 1 - (i / RATE - tail) / 3.5); mix.l[i] *= g; mix.r[i] *= g; }
    return master(mix, 1.15);
}

// ---------------------------------------------------------------- effects

export const sfx = {
    click() {
        const n = Math.round(0.05 * RATE), out = new Float32Array(n), rand = random(3);
        for (let i = 0; i < n; i += 1) { const t = i / RATE; out[i] = (Math.sin(2 * Math.PI * 1900 * t) * 0.6 + (rand() - 0.5) * 0.5) * Math.exp(-t * 140); }
        return out;
    },
    key(seed) { return noiseHit(0.025, 220, true, seed).map(x => x * 0.5); },
    whoosh(seconds = 0.9) {
        const n = Math.round(seconds * RATE), out = new Float32Array(n), rand = random(11); let lp = 0, bp = 0;
        for (let i = 0; i < n; i += 1) {
            const p = i / n, cutoff = 0.02 + Math.sin(p * Math.PI) * 0.22;
            lp += ((rand() * 2 - 1) - lp) * cutoff; bp += (lp - bp) * 0.5;
            out[i] = (lp - bp * 0.6) * Math.sin(p * Math.PI) ** 1.5;
        }
        return out;
    },
    chime() {
        const out = new Float32Array(Math.round(1.6 * RATE));
        for (const [note, delay] of [[79, 0], [86, 0.09]]) {
            const b = bell(note, 1.4), offset = Math.round(delay * RATE);
            for (let i = 0; i < b.length && i + offset < out.length; i += 1) out[i + offset] += b[i] * 0.5;
        }
        return out;
    },
};

// ---------------------------------------------------------------- mixer

// Places narration, effects and music on one timeline. Music is ducked
// smoothly wherever the voice is speaking.
export function mixFilm(seconds, { voice = [], effects = [], music, musicGain = 0.22, duckTo = 0.35 }) {
    const out = new Bus(seconds + 1), voiceBus = new Bus(seconds + 1), active = new Float32Array(Math.ceil((seconds + 1) * 100));
    for (const clip of voice) {
        voiceBus.add(clip.at, clip.samples, clip.gain ?? 1);
        const from = Math.floor(clip.at * 100), to = Math.ceil((clip.at + clip.samples.length / RATE) * 100);
        for (let i = Math.max(0, from); i < Math.min(active.length, to); i += 1) active[i] = 1;
    }
    for (const effect of effects) out.add(effect.at, effect.samples, effect.gain ?? 0.3, effect.pan ?? 0);
    voiceBus.mixInto(out);
    if (music) {
        let duck = 1;
        const smooth = 1 - Math.exp(-1 / (RATE * 0.25));
        for (let i = 0; i < out.l.length && i < music.l.length; i += 1) {
            const target = active[Math.floor(i / RATE * 100)] ? duckTo : 1;
            duck += (target - duck) * smooth;
            const fade = Math.min(1, i / (RATE * 1.5), (out.l.length - i) / (RATE * 2.5));
            out.l[i] += music.l[i] * musicGain * duck * fade; out.r[i] += music.r[i] * musicGain * duck * fade;
        }
    }
    return out;
}
