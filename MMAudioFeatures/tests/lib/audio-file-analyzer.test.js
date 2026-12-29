const { AudioFileAnalyzer } = require('../../lib/audio-file-analyzer');

function createDeps(overrides = {}) {
    const localAnalyzer = { analyze: jest.fn(() => ({ tempo: 120.08, key: 4, mode: 0 })) };
    return {
        localAnalyzer,
        deps: {
            createLocalAnalyzer: jest.fn(async () => localAnalyzer),
            readFile: jest.fn(async () => new Uint8Array([9, 9, 9])),
            decode: jest.fn(async () => new Float32Array(10)),
            ...overrides
        }
    };
}

describe('AudioFileAnalyzer', () => {
    test('should require its dependencies', () => {
        expect(() => new AudioFileAnalyzer({})).toThrow('createLocalAnalyzer is required');
    });

    describe('toFileUrl', () => {
        test('should build an encoded file URL for a Windows path', () => {
            expect(AudioFileAnalyzer.toFileUrl('C:\\Users\\Me\\Music\\A & B #1 - 100%.mp3'))
                .toBe('file:///C:/Users/Me/Music/A%20%26%20B%20%231%20-%20100%25.mp3');
        });

        test('should keep absolute Unix paths usable', () => {
            expect(AudioFileAnalyzer.toFileUrl('/home/me/song.mp3')).toBe('file:///home/me/song.mp3');
        });

        // Regression test: UNC paths with a host part ("file://server/...", two slashes) are
        // blocked by Chromium's network/security checks for XHR requests and fail with
        // "Reading the file failed" (network error). Using five slashes keeps the server name
        // in the URL path instead of the authority, which Chromium still resolves correctly.
        test('should build a usable file URL for a UNC network path', () => {
            expect(AudioFileAnalyzer.toFileUrl('\\\\server\\share\\song.mp3')).toBe('file://///server/share/song.mp3');
        });

        test('should encode a UNC path with special characters like the reported bug', () => {
            expect(AudioFileAnalyzer.toFileUrl('\\\\server\\Klangkarussell - Sonnentanz (Bonnie Strange Remix).mp3'))
                .toBe('file://///server/Klangkarussell%20-%20Sonnentanz%20(Bonnie%20Strange%20Remix).mp3');
        });
    });

    describe('analyze', () => {
        test('should require a path', async () => {
            const { deps } = createDeps();
            await expect(new AudioFileAnalyzer(deps).analyze('')).rejects.toThrow('File path is required');
        });

        test('should return tempo, key and mode of the local analysis', async () => {
            const { deps, localAnalyzer } = createDeps();

            const result = await new AudioFileAnalyzer(deps).analyze('song.mp3');

            expect(result).toEqual({ source: 'analysis', tempo: 120.08, key: 4, mode: 0 });
            expect(deps.readFile).toHaveBeenCalledWith('song.mp3');
            expect(localAnalyzer.analyze).toHaveBeenCalledWith(expect.any(Float32Array));
        });

        test('should report progress', async () => {
            const { deps } = createDeps();
            const messages = [];

            await new AudioFileAnalyzer(deps).analyze('song.mp3', { onProgress: m => messages.push(m) });

            expect(messages).toEqual(['Reading file...', 'Decoding audio...', 'Detecting tempo and key...']);
        });

        test('should create the local analyzer only once', async () => {
            const { deps } = createDeps();
            const analyzer = new AudioFileAnalyzer(deps);

            await analyzer.analyze('a.mp3');
            await analyzer.analyze('b.mp3');

            expect(deps.createLocalAnalyzer).toHaveBeenCalledTimes(1);
        });

        test('should fail when the file cannot be read', async () => {
            const { deps } = createDeps({ readFile: jest.fn(async () => { throw new Error('not found'); }) });

            await expect(new AudioFileAnalyzer(deps).analyze('missing.mp3')).rejects.toThrow('not found');
        });

        test('should fail when the audio cannot be decoded', async () => {
            const { deps } = createDeps({ decode: jest.fn(async () => { throw new Error('Unable to decode'); }) });

            await expect(new AudioFileAnalyzer(deps).analyze('song.wma')).rejects.toThrow('Unable to decode');
        });
    });
});
