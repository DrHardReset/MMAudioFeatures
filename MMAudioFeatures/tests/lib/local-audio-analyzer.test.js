const { LocalAudioAnalyzer } = require('../../lib/local-audio-analyzer');

const RATE = LocalAudioAnalyzer.SAMPLE_RATE;

function createFakeEssentia({ bpm = 128, confidence = 3, key = 'C#', scale = 'minor', strength = 0.8 } = {}) {
    const vector = { delete: jest.fn() };
    return {
        vector,
        arrayToVector: jest.fn(() => vector),
        RhythmExtractor2013: jest.fn(() => ({ bpm, confidence })),
        KeyExtractor: jest.fn(() => ({ key, scale, strength }))
    };
}

describe('LocalAudioAnalyzer', () => {
    describe('constructor', () => {
        test('should require an Essentia instance', () => {
            expect(() => new LocalAudioAnalyzer(null)).toThrow('An Essentia instance is required');
        });
    });

    describe('toKeyAndMode', () => {
        test.each([
            ['C', 'major', 0, 1],
            ['C#', 'minor', 1, 0],
            ['Db', 'major', 1, 1],
            ['A', 'minor', 9, 0],
            ['Bb', 'major', 10, 1],
            ['A#', 'minor', 10, 0],
            ['B', 'major', 11, 1],
            ['E#', 'major', 5, 1],
            ['Cb', 'major', 11, 1]
        ])('%s %s -> key %i, mode %i', (name, scale, key, mode) => {
            expect(LocalAudioAnalyzer.toKeyAndMode(name, scale)).toEqual({ key, mode });
        });

        test('should throw for an unknown key', () => {
            expect(() => LocalAudioAnalyzer.toKeyAndMode('H', 'major')).toThrow('Unknown key: H');
        });
    });

    describe('toMono', () => {
        test('should throw without channels', () => {
            expect(() => LocalAudioAnalyzer.toMono([])).toThrow('At least one audio channel is required');
            expect(() => LocalAudioAnalyzer.toMono(null)).toThrow('At least one audio channel is required');
        });

        test('should return a single channel unchanged', () => {
            const channel = new Float32Array([0.1, 0.2]);
            expect(LocalAudioAnalyzer.toMono([channel])).toBe(channel);
        });

        test('should average multiple channels', () => {
            const mono = LocalAudioAnalyzer.toMono([new Float32Array([1, 0.5]), new Float32Array([0, -0.5])]);
            expect(Array.from(mono)).toEqual([0.5, 0]);
        });
    });

    describe('analyze', () => {
        test('should reject audio shorter than 10 seconds', () => {
            const analyzer = new LocalAudioAnalyzer(createFakeEssentia());
            expect(() => analyzer.analyze(new Float32Array(5 * RATE))).toThrow('At least 10 seconds of audio are required');
            expect(() => analyzer.analyze(null)).toThrow('At least 10 seconds of audio are required');
        });

        test('should return tempo, key and mode', () => {
            const essentia = createFakeEssentia({ bpm: 120.0912, key: 'Eb', scale: 'major', strength: 0.9 });
            const analyzer = new LocalAudioAnalyzer(essentia);

            const result = analyzer.analyze(new Float32Array(20 * RATE));

            expect(result).toEqual({
                tempo: 120.09,
                tempoConfidence: 3,
                key: 3,
                mode: 1,
                keyName: 'Eb',
                scale: 'major',
                keyStrength: 0.9
            });
            expect(essentia.RhythmExtractor2013).toHaveBeenCalledWith(essentia.vector, 200, 'multifeature', 60);
        });

        test('should analyze only the middle part of long songs', () => {
            const essentia = createFakeEssentia();
            const analyzer = new LocalAudioAnalyzer(essentia);
            const samples = new Float32Array(300 * RATE);

            analyzer.analyze(samples, { maxSeconds: 100 });

            const segment = essentia.arrayToVector.mock.calls[0][0];
            expect(segment.length).toBe(100 * RATE);
            expect(segment.byteOffset).toBe(100 * RATE * Float32Array.BYTES_PER_ELEMENT);
        });

        test('should analyze the whole song when maxSeconds is 0', () => {
            const essentia = createFakeEssentia();
            const analyzer = new LocalAudioAnalyzer(essentia);

            analyzer.analyze(new Float32Array(300 * RATE), { maxSeconds: 0 });

            expect(essentia.arrayToVector.mock.calls[0][0].length).toBe(300 * RATE);
        });

        test('should free the Essentia vector even when analysis fails', () => {
            const essentia = createFakeEssentia();
            essentia.RhythmExtractor2013.mockImplementation(() => { throw new Error('boom'); });
            const analyzer = new LocalAudioAnalyzer(essentia);

            expect(() => analyzer.analyze(new Float32Array(20 * RATE))).toThrow('boom');
            expect(essentia.vector.delete).toHaveBeenCalledTimes(1);
        });
    });
});
