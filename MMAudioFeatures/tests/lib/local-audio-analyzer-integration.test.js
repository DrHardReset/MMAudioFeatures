const fs = require('fs');
const { LocalAudioAnalyzer } = require('../../lib/local-audio-analyzer');
const { decodeMp3File } = require('../helpers/decode-mp3');
const { generateBeatMp3 } = require('../helpers/generate-beat');
const os = require('os');
const path = require('path');

/**
 * Integration tests with the real Essentia WebAssembly build (no network required).
 */
describe('LocalAudioAnalyzer integration test (Essentia)', () => {
    let analyzer;

    beforeAll(async () => {
        analyzer = await LocalAudioAnalyzer.create();
    }, 60000);

    test.each([100, 128, 140])('detects a generated %i BPM beat exactly', bpm => {
        const file = path.join(os.tmpdir(), `mmaf-beat-${bpm}-${process.pid}.mp3`);
        fs.writeFileSync(file, generateBeatMp3(bpm, 40));
        try {
            const result = analyzer.analyze(decodeMp3File(file));
            expect(Math.abs(result.tempo - bpm)).toBeLessThan(0.5);
        } finally {
            fs.unlinkSync(file);
        }
    }, 120000);
});
