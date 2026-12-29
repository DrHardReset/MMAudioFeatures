// Decodes an MP3 file to raw mono Float32 PCM (44100 Hz) written to stdout.
// mpg123-decoder is an ES module, so it is run in its own process (Jest runs as CommonJS).
import { readFileSync } from 'node:fs';
import { MPEGDecoder } from 'mpg123-decoder';

const TARGET_RATE = 44100;

const decoder = new MPEGDecoder();
await decoder.ready;
const { channelData, sampleRate, samplesDecoded } = decoder.decode(new Uint8Array(readFileSync(process.argv[2])));
decoder.free();

const mono = new Float32Array(samplesDecoded);
for (const channel of channelData) {
    for (let i = 0; i < samplesDecoded; i++) {
        mono[i] += channel[i] / channelData.length;
    }
}

let output = mono;
if (sampleRate !== TARGET_RATE) {
    const ratio = sampleRate / TARGET_RATE;
    output = new Float32Array(Math.floor(samplesDecoded / ratio));
    for (let i = 0; i < output.length; i++) {
        const position = i * ratio;
        const index = Math.floor(position);
        const fraction = position - index;
        output[i] = mono[index] * (1 - fraction) + (mono[index + 1] ?? mono[index]) * fraction;
    }
}

process.stdout.write(Buffer.from(output.buffer, output.byteOffset, output.byteLength));
