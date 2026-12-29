'use strict';

const { loadLamejs } = require('./load-lamejs');

/**
 * Generates PCM samples with a four-on-the-floor beat (kick on every beat, hi-hat on the
 * off-beats) at a known tempo.
 */
function generateBeatSamples(bpm, seconds, sampleRate = 44100) {
    const samples = new Int16Array(Math.floor(seconds * sampleRate));
    const beatSamples = Math.round(60 / bpm * sampleRate);
    let seed = 12345;
    const noise = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0x80000000 - 1;
    };

    const add = (start, length, fn) => {
        for (let i = 0; i < length && start + i < samples.length; i++) {
            samples[start + i] += Math.round(fn(i / sampleRate) * 12000);
        }
    };

    for (let beat = 0; beat * beatSamples < samples.length; beat++) {
        const start = beat * beatSamples;
        // Kick: sine sweeping from 150 Hz down to 50 Hz with exponential decay
        add(start, Math.round(0.25 * sampleRate), t => Math.sin(2 * Math.PI * (50 * t + 100 * (1 - Math.exp(-30 * t)) / 30)) * Math.exp(-12 * t));
        // Hi-hat in the middle between two beats
        add(start + Math.round(beatSamples / 2), Math.round(0.05 * sampleRate), t => noise() * Math.exp(-80 * t) * 0.5);
    }
    return samples;
}

/**
 * Generates an MP3 with a beat at a known tempo.
 */
function generateBeatMp3(bpm, seconds, { sampleRate = 44100, channels = 2, kbps = 128 } = {}) {
    const samples = generateBeatSamples(bpm, seconds, sampleRate);
    const encoder = new (loadLamejs().Mp3Encoder)(channels, sampleRate, kbps);
    const parts = [];
    for (let i = 0; i < samples.length; i += 1152) {
        const block = samples.subarray(i, i + 1152);
        const buf = channels === 1 ? encoder.encodeBuffer(block) : encoder.encodeBuffer(block, block);
        if (buf.length > 0) {
            parts.push(Buffer.from(buf));
        }
    }
    parts.push(Buffer.from(encoder.flush()));
    return Buffer.concat(parts);
}

module.exports = { generateBeatMp3 };
