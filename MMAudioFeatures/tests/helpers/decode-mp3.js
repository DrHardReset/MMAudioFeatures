'use strict';

const path = require('path');
const { execFileSync } = require('child_process');

/**
 * Decodes an MP3 file to mono Float32 PCM at 44100 Hz (test helper).
 */
function decodeMp3File(filePath) {
    const output = execFileSync(process.execPath, [path.join(__dirname, 'decode-mp3.mjs'), filePath], {
        maxBuffer: 1024 * 1024 * 1024,
        cwd: __dirname
    });
    const copy = new Uint8Array(output.byteLength);
    copy.set(output);
    return new Float32Array(copy.buffer);
}

module.exports = { decodeMp3File };
