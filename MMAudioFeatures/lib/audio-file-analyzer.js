'use strict';

/**
 * Analyzes a local audio file for tracks that ReccoBeats does not know.
 * Tempo, key and mode are computed locally (LocalAudioAnalyzer / Essentia), nothing is uploaded.
 */
class AudioFileAnalyzer {
    /**
     * @param {Object} deps
     * @param {function(): Promise<Object>} deps.createLocalAnalyzer - Resolves to an object with analyze(samples)
     * @param {function(string): Promise<Uint8Array>} [deps.readFile]
     * @param {function(Uint8Array): Promise<Float32Array>} [deps.decode] - Resolves to mono PCM at 44100 Hz
     */
    constructor({ createLocalAnalyzer, readFile, decode }) {
        if (!createLocalAnalyzer) {
            throw new Error('createLocalAnalyzer is required');
        }
        this.createLocalAnalyzer = createLocalAnalyzer;
        this.readFile = readFile || AudioFileAnalyzer.readFileWithXhr;
        this.decode = decode || AudioFileAnalyzer.decodeWithWebAudio;
        this._localAnalyzer = null;
    }

    /**
    * Builds a file:// URL for a local path.
    */
    static toFileUrl(path) {
        const normalized = String(path).replace(/\\/g, '/');

        // UNC network path (\\server\share\...): a host part ("file://server/...",
        // two slashes) is blocked by Chromium's network/security checks for XHR
        // requests (fails with a network error). Using five slashes keeps the
        // server name in the path instead of the URL authority; Chromium's
        // FileURLToFilePath still resolves this back to \\server\share\... correctly.
        if (/^\/\/[^/]+/.test(normalized)) {
            const parts = normalized.replace(/^\/+/, '').split('/');
            const encoded = parts.map(part => encodeURIComponent(part));
            return 'file://///' + encoded.join('/');
        }

        const parts = normalized.split('/');
        // The first part of a Windows path is the drive (C:) and must stay unencoded
        const encoded = parts.map((part, i) => (i === 0 && /^[A-Za-z]:$/.test(part)) ? part : encodeURIComponent(part));
        return 'file:///' + encoded.join('/').replace(/^\/+/, '');
    }

    /**
     * Reads a file with a regular XMLHttpRequest. The MediaMonkey file API (app.filesystem)
     * returns native buffers that are released by the garbage collector and crash MediaMonkey.
     */
    static readFileWithXhr(path) {
        return new Promise((resolve, reject) => {
            const request = new XMLHttpRequest();
            request.open('GET', AudioFileAnalyzer.toFileUrl(path));
            request.responseType = 'arraybuffer';
            request.onload = () => {
                const buffer = request.response;
                if (buffer && buffer.byteLength > 0) {
                    resolve(new Uint8Array(buffer));
                } else {
                    reject(new Error('Reading the file returned no data'));
                }
            };
            request.onerror = () => reject(new Error('Reading the file failed'));
            request.send();
        });
    }

    /**
     * Decodes audio with the browser engine (MediaMonkey is Chromium based) to mono PCM at 44100 Hz.
     */
    static async decodeWithWebAudio(data) {
        const context = new OfflineAudioContext(1, 1, 44100);
        // decodeAudioData detaches the buffer, so hand over a copy
        const buffer = await context.decodeAudioData(data.slice().buffer);
        const channels = [];
        for (let i = 0; i < buffer.numberOfChannels; i++) {
            channels.push(buffer.getChannelData(i));
        }
        return window.LocalAudioAnalyzer.toMono(channels);
    }

    /**
     * @param {string} path - Path of the audio file
     * @param {Object} [options]
     * @param {function(string)} [options.onProgress] - Receives a status text
     * @returns {Promise<Object>} `{ source: 'analysis', tempo, key, mode }`
     */
    async analyze(path, options = {}) {
        const { onProgress = () => { } } = options;
        if (!path) {
            throw new Error('File path is required');
        }

        onProgress('Reading file...');
        const data = await this.readFile(path);

        onProgress('Decoding audio...');
        const samples = await this.decode(data);

        onProgress('Detecting tempo and key...');
        if (!this._localAnalyzer) {
            this._localAnalyzer = await this.createLocalAnalyzer();
        }
        const local = this._localAnalyzer.analyze(samples);

        return { source: 'analysis', tempo: local.tempo, key: local.key, mode: local.mode };
    }
}

// For Node.js environments
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AudioFileAnalyzer };
} else {
    // For browser/MediaMonkey environments
    window.AudioFileAnalyzer = AudioFileAnalyzer;
}
