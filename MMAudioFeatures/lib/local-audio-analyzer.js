'use strict';

/**
 * Local audio analysis with Essentia.js (tempo and key). Essentia is licensed under AGPL-3.0,
 * see LICENSE.md. The analysis works on decoded PCM data, decoding the audio file
 * is up to the caller (see AudioDecoder).
 */
class LocalAudioAnalyzer {
    // Sample rate the Essentia algorithms are designed for
    static SAMPLE_RATE = 44100;

    // Pitch class (0 = C) for every spelling Essentia may return
    static PITCH_CLASSES = {
        'C': 0, 'B#': 0,
        'C#': 1, 'Db': 1,
        'D': 2,
        'D#': 3, 'Eb': 3,
        'E': 4, 'Fb': 4,
        'F': 5, 'E#': 5,
        'F#': 6, 'Gb': 6,
        'G': 7,
        'G#': 8, 'Ab': 8,
        'A': 9,
        'A#': 10, 'Bb': 10,
        'B': 11, 'Cb': 11
    };

    /**
     * @param {Object} essentia - An initialized Essentia instance
     */
    constructor(essentia) {
        if (!essentia) {
            throw new Error('An Essentia instance is required');
        }
        this.essentia = essentia;
    }

    /**
     * Loads Essentia.js (WebAssembly) and returns an analyzer. The runtime is loaded only once
     * and shared, because initializing it is slow (several MB of WebAssembly).
     * In Node the packages are used, in MediaMonkey the files from lib/vendor.
     *
     * @returns {Promise<LocalAudioAnalyzer>}
     */
    static create() {
        if (!LocalAudioAnalyzer._instancePromise) {
            LocalAudioAnalyzer._instancePromise = LocalAudioAnalyzer._load().catch(error => {
                LocalAudioAnalyzer._instancePromise = null;
                throw error;
            });
        }
        return LocalAudioAnalyzer._instancePromise;
    }

    static async _load() {
        let wasm;
        let EssentiaCore;

        if (typeof module !== 'undefined' && module.exports) {
            wasm = require('essentia.js/dist/essentia-wasm.umd.js');
            EssentiaCore = require('essentia.js/dist/essentia.js-core.umd.min.js');
        } else {
            // The Essentia files are CommonJS/UMD builds, provide a temporary module object
            const loadWithModuleShim = name => {
                const previous = { module: window.module, exports: window.exports };
                window.module = { exports: {} };
                window.exports = window.module.exports;
                try {
                    requirejs(name);
                    return window.module.exports;
                } finally {
                    window.module = previous.module;
                    window.exports = previous.exports;
                    if (window.module === undefined) delete window.module;
                    if (window.exports === undefined) delete window.exports;
                }
            };
            wasm = loadWithModuleShim('lib/vendor/essentia-wasm.umd');
            EssentiaCore = loadWithModuleShim('lib/vendor/essentia.js-core.umd.min');
        }

        wasm = wasm.EssentiaWASM || wasm;
        await LocalAudioAnalyzer._waitForRuntime(wasm);
        return new LocalAudioAnalyzer(new EssentiaCore(wasm));
    }

    static async _waitForRuntime(wasm, timeoutMs = 30000) {
        const start = Date.now();
        while (typeof wasm.EssentiaJS !== 'function') {
            if (Date.now() - start > timeoutMs) {
                throw new Error('Essentia WebAssembly runtime did not initialize');
            }
            await new Promise(resolve => setTimeout(resolve, 50));
        }
    }

    /**
     * Converts an Essentia key name and scale to pitch class and mode as used by ReccoBeats/Spotify.
     *
     * @param {string} keyName - e.g. 'C#', 'Bb'
     * @param {string} scale - 'major' or 'minor'
     * @returns {{key: number, mode: number}} key: 0-11 (0 = C), mode: 1 = major, 0 = minor
     */
    static toKeyAndMode(keyName, scale) {
        const key = LocalAudioAnalyzer.PITCH_CLASSES[keyName];
        if (key === undefined) {
            throw new Error(`Unknown key: ${keyName}`);
        }
        return { key, mode: scale === 'minor' ? 0 : 1 };
    }

    /**
     * Downmixes decoded channels to mono.
     *
     * @param {Float32Array[]} channels
     * @returns {Float32Array}
     */
    static toMono(channels) {
        if (!channels || channels.length === 0) {
            throw new Error('At least one audio channel is required');
        }
        if (channels.length === 1) {
            return channels[0];
        }
        const mono = new Float32Array(channels[0].length);
        for (const channel of channels) {
            for (let i = 0; i < mono.length; i++) {
                mono[i] += channel[i] / channels.length;
            }
        }
        return mono;
    }

    /**
     * Estimates tempo and key.
     *
     * @param {Float32Array} samples - Mono PCM data at 44100 Hz
     * @param {Object} [options]
     * @param {number} [options.maxSeconds=120] - Analyze only this many seconds from the middle of the song
     * @param {number} [options.minTempo=60]
     * @param {number} [options.maxTempo=200]
     * @returns {{tempo: number, tempoConfidence: number, key: number, mode: number, keyName: string, scale: string, keyStrength: number}}
     */
    analyze(samples, options = {}) {
        const { maxSeconds = 120, minTempo = 60, maxTempo = 200 } = options;
        const rate = LocalAudioAnalyzer.SAMPLE_RATE;

        if (!samples || samples.length < 10 * rate) {
            throw new Error('At least 10 seconds of audio are required');
        }

        let segment = samples;
        if (maxSeconds && samples.length > maxSeconds * rate) {
            const start = Math.floor((samples.length - maxSeconds * rate) / 2);
            segment = samples.subarray(start, start + maxSeconds * rate);
        }

        const vector = this.essentia.arrayToVector(segment);
        let rhythm;
        let keyResult;
        try {
            rhythm = this.essentia.RhythmExtractor2013(vector, maxTempo, 'multifeature', minTempo);
            keyResult = this.essentia.KeyExtractor(vector);
            const { key, mode } = LocalAudioAnalyzer.toKeyAndMode(keyResult.key, keyResult.scale);

            return {
                tempo: Math.round(rhythm.bpm * 100) / 100,
                tempoConfidence: rhythm.confidence,
                key,
                mode,
                keyName: keyResult.key,
                scale: keyResult.scale,
                keyStrength: keyResult.strength
            };
        } finally {
            vector.delete();
            LocalAudioAnalyzer._freeResult(rhythm);
            LocalAudioAnalyzer._freeResult(keyResult);
        }
    }

    // Algorithm results may contain WebAssembly vectors, which must be freed explicitly
    static _freeResult(result) {
        if (!result) return;
        for (const value of Object.values(result)) {
            if (value && typeof value.delete === 'function') {
                value.delete();
            }
        }
    }
}

// For Node.js environments
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LocalAudioAnalyzer };
} else {
    // For browser/MediaMonkey environments
    window.LocalAudioAnalyzer = LocalAudioAnalyzer;
}
