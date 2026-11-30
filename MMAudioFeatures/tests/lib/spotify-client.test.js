'use strict';

const {
    SpotifyClient,
    SpotifySearchResponse,
    SpotifyTrack,
    SpotifyArtist,
    SpotifyAlbum,
    SpotifyAuthResponse
} = require('../../lib/spotify-client');

// Mock fetch globally
global.fetch = jest.fn();
global.btoa = jest.fn();

describe('SpotifyClient', () => {
    let spotifyClient;

    beforeEach(() => {
        spotifyClient = new SpotifyClient('test-client-id', 'test-client-secret');
        jest.clearAllMocks();
        global.btoa.mockReturnValue('dGVzdC1jbGllbnQtaWQ6dGVzdC1jbGllbnQtc2VjcmV0');
    });

    describe('constructor', () => {
        test('should initialize with client credentials', () => {
            expect(spotifyClient.clientId).toBe('test-client-id');
            expect(spotifyClient.clientSecret).toBe('test-client-secret');
            expect(spotifyClient.accessToken).toBeNull();
        });
    });

    describe('authenticate', () => {
        test('should successfully authenticate and return SpotifyAuthResponse', async () => {
            const mockTokenResponse = {
                access_token: 'test-access-token',
                token_type: 'Bearer',
                expires_in: 3600
            };

            global.fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve(mockTokenResponse)
            });

            const result = await spotifyClient.authenticate();

            expect(global.fetch).toHaveBeenCalledWith('https://accounts.spotify.com/api/token', {
                method: 'POST',
                headers: {
                    'Authorization': 'Basic dGVzdC1jbGllbnQtaWQ6dGVzdC1jbGllbnQtc2VjcmV0',
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                body: 'grant_type=client_credentials'
            });

            expect(spotifyClient.accessToken).toBe('test-access-token');

            // Test that result is a SpotifyAuthResponse instance
            expect(result).toBeInstanceOf(SpotifyAuthResponse);
            expect(result.access_token).toBe('test-access-token');
            expect(result.token_type).toBe('Bearer');
            expect(result.expires_in).toBe(3600);
        });

        test('should return existing token as SpotifyAuthResponse if already authenticated', async () => {
            spotifyClient.accessToken = 'existing-token';
            spotifyClient.tokenExpiresAt = Date.now() + 3600000;

            const result = await spotifyClient.authenticate();

            expect(global.fetch).not.toHaveBeenCalled();
            expect(result).toBeInstanceOf(SpotifyAuthResponse);
            expect(result.access_token).toBe('existing-token');
        });

        test('should reject on authentication error', async () => {
            global.fetch.mockResolvedValueOnce({
                ok: false,
                status: 401
            });

            await expect(spotifyClient.authenticate()).rejects.toThrow('Authentication failed: 401');
        });

        test('should reject on network error', async () => {
            global.fetch.mockRejectedValueOnce(new Error('Network error'));

            await expect(spotifyClient.authenticate()).rejects.toThrow('Spotify authentication error: Network error');
        });
    });

    describe('searchTracks', () => {
        beforeEach(() => {
            spotifyClient.accessToken = 'test-access-token';
        });

        test('should authenticate if no access token', async () => {
            spotifyClient.accessToken = null;

            const mockTokenResponse = {
                access_token: 'new-access-token',
                token_type: 'Bearer',
                expires_in: 3600
            };

            const mockSearchResponse = {
                tracks: {
                    items: [],
                    href: 'test-href',
                    limit: 20,
                    next: null,
                    offset: 0,
                    previous: null,
                    total: 0
                }
            };

            global.fetch
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockTokenResponse)
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(mockSearchResponse)
                });

            const result = await spotifyClient.searchTracks('artist', 'track');

            expect(global.fetch).toHaveBeenCalledTimes(2);
            expect(spotifyClient.accessToken).toBe('new-access-token');
            expect(result).toBeInstanceOf(SpotifySearchResponse);
        });

        test('should build correct query and return SpotifySearchResponse', async () => {
            const mockSearchResponse = {
                tracks: {
                    href: 'test-href',
                    limit: 20,
                    next: null,
                    offset: 0,
                    previous: null,
                    total: 1,
                    items: [
                        {
                            id: 'track-id',
                            name: 'Test Track',
                            artists: [{
                                id: 'artist-id',
                                name: 'Test Artist',
                                href: 'artist-href',
                                type: 'artist',
                                uri: 'spotify:artist:artist-id'
                            }],
                            album: {
                                id: 'album-id',
                                name: 'Test Album',
                                album_type: 'album',
                                total_tracks: 10,
                                available_markets: ['DE'],
                                external_urls: { spotify: 'https://open.spotify.com/album/album-id' },
                                href: 'album-href',
                                images: [],
                                release_date: '2023-01-01',
                                release_date_precision: 'day',
                                type: 'album',
                                uri: 'spotify:album:album-id',
                                artists: []
                            },
                            duration_ms: 180000,
                            explicit: false,
                            external_urls: { spotify: 'https://open.spotify.com/track/track-id' },
                            href: 'track-href',
                            popularity: 85,
                            type: 'track',
                            uri: 'spotify:track:track-id'
                        }
                    ]
                }
            };

            global.fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve(mockSearchResponse)
            });

            const result = await spotifyClient.searchTracks('Test Artist', 'Test Track');

            expect(global.fetch).toHaveBeenCalledWith(
                'https://api.spotify.com/v1/search?q=artist%3A%22Test%20Artist%22%20track%3A%22Test%20Track%22&type=track&limit=10&market=DE',
                {
                    headers: {
                        'Authorization': 'Bearer test-access-token'
                    }
                }
            );

            // Test that result is a SpotifySearchResponse with structured objects
            expect(result).toBeInstanceOf(SpotifySearchResponse);
            expect(result.tracks).toBeDefined();
            expect(result.tracks.items).toHaveLength(1);
            expect(result.tracks.items[0]).toBeInstanceOf(SpotifyTrack);
            expect(result.tracks.items[0].name).toBe('Test Track');
            expect(result.tracks.items[0].artists[0]).toBeInstanceOf(SpotifyArtist);
            expect(result.tracks.items[0].artists[0].name).toBe('Test Artist');
            expect(result.tracks.items[0].album).toBeInstanceOf(SpotifyAlbum);
            expect(result.tracks.items[0].album.name).toBe('Test Album');
        });

        test('should include album in query when provided', async () => {
            const mockSearchResponse = {
                tracks: {
                    items: [],
                    href: 'test-href',
                    limit: 10,
                    next: null,
                    offset: 0,
                    previous: null,
                    total: 0
                }
            };

            global.fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve(mockSearchResponse)
            });

            const result = await spotifyClient.searchTracks('Artist', 'Track', 'Test Album');

            expect(global.fetch).toHaveBeenCalledWith(
                'https://api.spotify.com/v1/search?q=artist%3A%22Artist%22%20track%3A%22Track%22%20album%3A%22Test%20Album%22&type=track&limit=10&market=DE',
                {
                    headers: {
                        'Authorization': 'Bearer test-access-token'
                    }
                }
            );

            expect(result).toBeInstanceOf(SpotifySearchResponse);
        });

        test('should handle search with only artist', async () => {
            const mockSearchResponse = {
                tracks: {
                    items: [],
                    href: 'test-href',
                    limit: 10,
                    next: null,
                    offset: 0,
                    previous: null,
                    total: 0
                }
            };

            global.fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve(mockSearchResponse)
            });

            const result = await spotifyClient.searchTracks('Test Artist', '');

            expect(global.fetch).toHaveBeenCalledWith(
                'https://api.spotify.com/v1/search?q=artist%3A%22Test%20Artist%22&type=track&limit=10&market=DE',
                {
                    headers: {
                        'Authorization': 'Bearer test-access-token'
                    }
                }
            );

            expect(result).toBeInstanceOf(SpotifySearchResponse);
        });

        test('should handle search with only track', async () => {
            const mockSearchResponse = {
                tracks: {
                    items: [],
                    href: 'test-href',
                    limit: 10,
                    next: null,
                    offset: 0,
                    previous: null,
                    total: 0
                }
            };

            global.fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve(mockSearchResponse)
            });

            const result = await spotifyClient.searchTracks('', 'Test Track');

            expect(global.fetch).toHaveBeenCalledWith(
                'https://api.spotify.com/v1/search?q=track%3A%22Test%20Track%22&type=track&limit=10&market=DE',
                {
                    headers: {
                        'Authorization': 'Bearer test-access-token'
                    }
                }
            );

            expect(result).toBeInstanceOf(SpotifySearchResponse);
        });

        test('should throw error when neither artist nor track provided', async () => {
            await expect(spotifyClient.searchTracks('', '')).rejects.toThrow('Artist or track must be specified');
        });

        test('should reject on search error', async () => {
            global.fetch.mockResolvedValueOnce({
                ok: false,
                status: 400
            });

            await expect(spotifyClient.searchTracks('Artist', 'Track')).rejects.toThrow('Search failed: 400');
        });

        test('should respect custom options', async () => {
            const mockSearchResponse = {
                tracks: {
                    items: [],
                    href: 'test-href',
                    limit: 10,
                    next: null,
                    offset: 0,
                    previous: null,
                    total: 0
                }
            };

            global.fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve(mockSearchResponse)
            });

            const result = await spotifyClient.searchTracks('Artist', 'Track', null, { limit: 10, market: 'US' });

            expect(global.fetch).toHaveBeenCalledWith(
                'https://api.spotify.com/v1/search?q=artist%3A%22Artist%22%20track%3A%22Track%22&type=track&limit=10&market=US',
                {
                    headers: {
                        'Authorization': 'Bearer test-access-token'
                    }
                }
            );

            expect(result).toBeInstanceOf(SpotifySearchResponse);
        });
    });

    describe('rate limit handling (429 / Retry-After)', () => {
        const emptySearch = {
            tracks: { items: [], href: 'h', limit: 10, next: null, offset: 0, previous: null, total: 0 }
        };

        const rateLimited = (retryAfter) => ({
            ok: false,
            status: 429,
            headers: { get: (name) => (name.toLowerCase() === 'retry-after' ? retryAfter : null) }
        });

        const okResponse = (body = emptySearch) => ({
            ok: true,
            status: 200,
            json: () => Promise.resolve(body)
        });

        beforeEach(() => {
            spotifyClient.accessToken = 'test-access-token';
            spotifyClient._sleep = jest.fn().mockResolvedValue(undefined);
        });

        test('waits Retry-After seconds + 1 extra second, then retries', async () => {
            global.fetch
                .mockResolvedValueOnce(rateLimited('3'))
                .mockResolvedValueOnce(okResponse());

            const result = await spotifyClient.searchTracks('Artist', 'Track');

            expect(global.fetch).toHaveBeenCalledTimes(2);
            expect(spotifyClient._sleep).toHaveBeenCalledTimes(1);
            expect(spotifyClient._sleep).toHaveBeenCalledWith(4000);
            expect(result).toBeInstanceOf(SpotifySearchResponse);
        });

        test('Retry-After of 0 still waits the 1 extra second', async () => {
            global.fetch
                .mockResolvedValueOnce(rateLimited('0'))
                .mockResolvedValueOnce(okResponse());

            await spotifyClient.searchTracks('Artist', 'Track');

            expect(spotifyClient._sleep).toHaveBeenCalledWith(1000);
        });

        test('missing Retry-After header falls back to the 1 extra second', async () => {
            global.fetch
                .mockResolvedValueOnce(rateLimited(null))
                .mockResolvedValueOnce(okResponse());

            await spotifyClient.searchTracks('Artist', 'Track');

            expect(spotifyClient._sleep).toHaveBeenCalledWith(1000);
        });

        test('429 response without a headers object does not crash', async () => {
            global.fetch
                .mockResolvedValueOnce({ ok: false, status: 429 })
                .mockResolvedValueOnce(okResponse());

            await spotifyClient.searchTracks('Artist', 'Track');

            expect(spotifyClient._sleep).toHaveBeenCalledWith(1000);
        });

        test('retries with the same URL and headers', async () => {
            global.fetch
                .mockResolvedValueOnce(rateLimited('1'))
                .mockResolvedValueOnce(okResponse());

            await spotifyClient.searchTracks('Artist', 'Track');

            expect(global.fetch.mock.calls[1]).toEqual(global.fetch.mock.calls[0]);
        });

        test('honors multiple consecutive 429s', async () => {
            global.fetch
                .mockResolvedValueOnce(rateLimited('2'))
                .mockResolvedValueOnce(rateLimited('5'))
                .mockResolvedValueOnce(okResponse());

            await spotifyClient.searchTracks('Artist', 'Track');

            expect(global.fetch).toHaveBeenCalledTimes(3);
            expect(spotifyClient._sleep).toHaveBeenNthCalledWith(1, 3000);
            expect(spotifyClient._sleep).toHaveBeenNthCalledWith(2, 6000);
        });

        test('gives up after maxRetries', async () => {
            spotifyClient.maxRetries = 2;
            global.fetch.mockResolvedValue(rateLimited('1'));

            await expect(spotifyClient.searchTracks('Artist', 'Track'))
                .rejects.toThrow('gave up after 2 retries');

            // initial attempt + 2 retries
            expect(global.fetch).toHaveBeenCalledTimes(3);
            expect(spotifyClient._sleep).toHaveBeenCalledTimes(2);
            global.fetch.mockReset();
        });

        test('throws instead of waiting when Retry-After exceeds maxRetryWaitMs', async () => {
            spotifyClient.maxRetryWaitMs = 10000;
            global.fetch.mockResolvedValueOnce(rateLimited('3600'));

            await expect(spotifyClient.searchTracks('Artist', 'Track'))
                .rejects.toThrow('exceeds the maximum wait');

            expect(spotifyClient._sleep).not.toHaveBeenCalled();
            expect(global.fetch).toHaveBeenCalledTimes(1);
        });

        test('non-429 errors are not retried', async () => {
            global.fetch.mockResolvedValueOnce({ ok: false, status: 500 });

            await expect(spotifyClient.searchTracks('Artist', 'Track'))
                .rejects.toThrow('Search failed: 500');

            expect(global.fetch).toHaveBeenCalledTimes(1);
            expect(spotifyClient._sleep).not.toHaveBeenCalled();
        });

        test('applies to searchTrackByIsrc', async () => {
            global.fetch
                .mockResolvedValueOnce(rateLimited('2'))
                .mockResolvedValueOnce(okResponse());

            const result = await spotifyClient.searchTrackByIsrc('NLH2L1900062');

            expect(spotifyClient._sleep).toHaveBeenCalledWith(3000);
            expect(result).toBeInstanceOf(SpotifySearchResponse);
        });

        test('applies to authenticate', async () => {
            spotifyClient.accessToken = null;
            global.fetch
                .mockResolvedValueOnce(rateLimited('4'))
                .mockResolvedValueOnce(okResponse({ access_token: 'tok', token_type: 'Bearer', expires_in: 3600 }));

            await spotifyClient.authenticate();

            expect(spotifyClient._sleep).toHaveBeenCalledWith(5000);
            expect(spotifyClient.accessToken).toBe('tok');
        });

        test('calls onRateLimit with wait details before sleeping', async () => {
            const onRateLimit = jest.fn();
            spotifyClient.onRateLimit = onRateLimit;
            global.fetch
                .mockResolvedValueOnce(rateLimited('2'))
                .mockResolvedValueOnce(okResponse());

            await spotifyClient.searchTracks('Artist', 'Track');

            expect(onRateLimit).toHaveBeenCalledTimes(1);
            expect(onRateLimit).toHaveBeenCalledWith(expect.objectContaining({ waitMs: 3000, attempt: 1, maxRetries: 5 }));
        });

        test('a throwing onRateLimit callback does not break the retry', async () => {
            spotifyClient.onRateLimit = () => { throw new Error('ui broke'); };
            jest.spyOn(console, 'warn').mockImplementation(() => { });
            global.fetch
                .mockResolvedValueOnce(rateLimited('1'))
                .mockResolvedValueOnce(okResponse());

            const result = await spotifyClient.searchTracks('Artist', 'Track');

            expect(result).toBeInstanceOf(SpotifySearchResponse);
            console.warn.mockRestore();
        });

        test('_parseRetryAfterMs handles seconds, fractions, dates and junk', () => {
            expect(spotifyClient._parseRetryAfterMs('5')).toBe(5000);
            expect(spotifyClient._parseRetryAfterMs(' 7 ')).toBe(7000);
            expect(spotifyClient._parseRetryAfterMs('1.2')).toBe(1200);
            expect(spotifyClient._parseRetryAfterMs(null)).toBeNull();
            expect(spotifyClient._parseRetryAfterMs(undefined)).toBeNull();
            expect(spotifyClient._parseRetryAfterMs('')).toBeNull();
            expect(spotifyClient._parseRetryAfterMs('soon')).toBeNull();

            const future = new Date(Date.now() + 10000).toUTCString();
            const ms = spotifyClient._parseRetryAfterMs(future);
            expect(ms).toBeGreaterThan(7000);
            expect(ms).toBeLessThanOrEqual(10000);

            const past = new Date(Date.now() - 10000).toUTCString();
            expect(spotifyClient._parseRetryAfterMs(past)).toBe(0);
        });
    });

    afterAll(() => {
        console.log('🏁 Spotify Client Test completed');
    });
});