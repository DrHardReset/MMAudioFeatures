'use strict';

// Image object used across various Spotify entities
class SpotifyImage {
    constructor(data) {
        this.url = data.url;
        this.height = data.height;
        this.width = data.width;
    }
}

// External URLs object
class ExternalUrls {
    constructor(data) {
        this.spotify = data.spotify;
    }
}

// External IDs object for tracks
class ExternalIds {
    constructor(data) {
        this.isrc = data.isrc;
        this.ean = data.ean;
        this.upc = data.upc;
    }
}

// Simplified Artist object (used in albums, tracks)
class SpotifyArtist {
    constructor(data) {
        this.external_urls = data.external_urls ? new ExternalUrls(data.external_urls) : null;
        this.href = data.href;
        this.id = data.id;
        this.name = data.name;
        this.type = data.type;
        this.uri = data.uri;
        // Full artist object additional properties
        this.followers = data.followers;
        this.genres = data.genres || [];
        this.images = data.images ? data.images.map(img => new SpotifyImage(img)) : [];
        this.popularity = data.popularity;
    }
}

// Album object (both full and simplified)
class SpotifyAlbum {
    constructor(data) {
        this.album_type = data.album_type;
        this.total_tracks = data.total_tracks;
        this.available_markets = data.available_markets || [];
        this.external_urls = data.external_urls ? new ExternalUrls(data.external_urls) : null;
        this.href = data.href;
        this.id = data.id;
        this.images = data.images ? data.images.map(img => new SpotifyImage(img)) : [];
        this.name = data.name;
        this.release_date = data.release_date;
        this.release_date_precision = data.release_date_precision;
        this.restrictions = data.restrictions;
        this.type = data.type;
        this.uri = data.uri;
        this.artists = data.artists ? data.artists.map(artist => new SpotifyArtist(artist)) : [];
    }
}

// Track object
class SpotifyTrack {
    constructor(data) {
        this.album = data.album ? new SpotifyAlbum(data.album) : null;
        this.artists = data.artists ? data.artists.map(artist => new SpotifyArtist(artist)) : [];
        this.available_markets = data.available_markets || [];
        this.disc_number = data.disc_number;
        this.duration_ms = data.duration_ms;
        this.explicit = data.explicit;
        this.external_ids = data.external_ids ? new ExternalIds(data.external_ids) : null;
        this.external_urls = data.external_urls ? new ExternalUrls(data.external_urls) : null;
        this.href = data.href;
        this.id = data.id;
        this.is_playable = data.is_playable;
        this.linked_from = data.linked_from;
        this.restrictions = data.restrictions;
        this.name = data.name;
        this.popularity = data.popularity;
        this.preview_url = data.preview_url;
        this.track_number = data.track_number;
        this.type = data.type;
        this.uri = data.uri;
        this.is_local = data.is_local;
    }
}

// Pagination object for search results
class SpotifyPaging {
    constructor(data, ItemClass) {
        this.href = data.href;
        this.limit = data.limit;
        this.next = data.next;
        this.offset = data.offset;
        this.previous = data.previous;
        this.total = data.total;
        this.items = data.items ? data.items.map(item => new ItemClass(item)) : [];
    }
}

// Search response object
class SpotifySearchResponse {
    constructor(data) {
        this.tracks = data.tracks ? new SpotifyPaging(data.tracks, SpotifyTrack) : null;
        this.artists = data.artists ? new SpotifyPaging(data.artists, SpotifyArtist) : null;
        this.albums = data.albums ? new SpotifyPaging(data.albums, SpotifyAlbum) : null;
        this.playlists = data.playlists ? new SpotifyPaging(data.playlists, Object) : null; // Simplified for now
        this.shows = data.shows ? new SpotifyPaging(data.shows, Object) : null; // Simplified for now
        this.episodes = data.episodes ? new SpotifyPaging(data.episodes, Object) : null; // Simplified for now
        this.audiobooks = data.audiobooks ? new SpotifyPaging(data.audiobooks, Object) : null; // Simplified for now
    }
}

// Authentication response
class SpotifyAuthResponse {
    constructor(data) {
        this.access_token = data.access_token;
        this.token_type = data.token_type;
        this.expires_in = data.expires_in;
        this.scope = data.scope;
    }
}

class SpotifyClient {
    constructor(clientId, clientSecret) {
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        this.accessToken = null;
        this.tokenExpiresAt = 0;
        this.webUrl = 'https://open.spotify.com';

        // Rate limit (HTTP 429) handling
        this.maxRetries = 5;                      // Max retries per request after a 429
        this.maxRetryWaitMs = 5 * 60 * 1000;      // Give up instead of hanging the UI if Spotify asks for more than this
        this.onRateLimit = null;                  // Optional callback({ waitMs, attempt, maxRetries, url }) before each wait
    }

    /**
     * Resolves after the given number of milliseconds.
     * Separate method so it can be stubbed in tests.
     *
     * @param {number} ms - Milliseconds to wait
     * @returns {Promise<void>}
     */
    _sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Parses a Retry-After response header value into milliseconds.
     * Spotify sends the value as an integer number of seconds. The HTTP-date form
     * is also accepted for robustness.
     *
     * @param {string|null|undefined} headerValue - Raw header value
     * @returns {number|null} Wait time in ms, or null if missing/unparseable
     */
    _parseRetryAfterMs(headerValue) {
        if (headerValue === null || headerValue === undefined || String(headerValue).trim() === '') {
            return null;
        }

        const trimmed = String(headerValue).trim();

        if (/^\d+(\.\d+)?$/.test(trimmed)) {
            return Math.ceil(parseFloat(trimmed) * 1000);
        }

        const dateMs = Date.parse(trimmed);
        if (!isNaN(dateMs)) {
            return Math.max(0, dateMs - Date.now());
        }

        return null;
    }

    /**
     * fetch() wrapper that handles Spotify rate limiting.
     * On HTTP 429 the Retry-After header is read and the request is retried after
     * waiting that many seconds plus 1 extra second. If the header is missing or
     * invalid, 0 seconds is assumed, so the wait is the 1 extra second.
     * Non-429 responses (success or error) are returned unchanged for the caller to handle.
     *
     * @param {string} url - Request URL
     * @param {Object} options - fetch options
     * @returns {Promise<Response>} The first non-429 response
     * @throws {Error} When still rate limited after maxRetries, or Retry-After exceeds maxRetryWaitMs
     */
    async _fetchWithRetry(url, options) {
        for (let attempt = 0; ; attempt++) {
            const response = await fetch(url, options);

            if (response.status !== 429) {
                return response;
            }

            if (attempt >= this.maxRetries) {
                throw new Error(`Rate limited (429) - gave up after ${this.maxRetries} retries`);
            }

            const retryAfterHeader = response.headers && typeof response.headers.get === 'function'
                ? response.headers.get('Retry-After')
                : null;
            const retryAfterMs = this._parseRetryAfterMs(retryAfterHeader) ?? 0;
            const waitMs = retryAfterMs + 1000;

            if (waitMs > this.maxRetryWaitMs) {
                throw new Error(`Rate limited (429) - Retry-After of ${Math.round(retryAfterMs / 1000)}s exceeds the maximum wait of ${Math.round(this.maxRetryWaitMs / 1000)}s`);
            }

            if (typeof this.onRateLimit === 'function') {
                try {
                    this.onRateLimit({ waitMs, attempt: attempt + 1, maxRetries: this.maxRetries, url });
                } catch (callbackError) {
                    // A faulty UI callback must never break the request flow
                    console.warn('onRateLimit callback failed:', callbackError);
                }
            }

            await this._sleep(waitMs);
        }
    }

    /**
     * Helper function to extract the first artist from a semicolon-separated list.
     * MediaMonkey often stores multiple artists as "Artist 1; Artist 2; Artist 3".
     *
     * @param {string} artistString - The artist string, potentially with multiple artists
     * @returns {string} The first artist name, trimmed
     */
    _getFirstArtist(artistString) {
        if (!artistString) {
            return '';
        }

        return artistString.split(';')[0].trim();
    }

    /**
     * Sanitizes a value for use inside a quoted Spotify field-filter (e.g. artist:"...").
     * Strips double quotes to avoid breaking out of the quoted value and prevent malformed queries.
     *
     * @param {string} value - The raw field value
     * @returns {string} Sanitized value safe to embed in a quoted filter
     */
    _sanitizeFieldValue(value) {
        if (!value) {
            return '';
        }

        return value.replace(/"/g, '').trim();
    }

    /**
     * Authenticate with Spotify using Client Credentials flow.
     *
     * @returns {Promise<SpotifyAuthResponse>} Authentication response with access token
     * @throws {Error} When authentication fails
     */
    async authenticate() {
        const now = Date.now();
        if (this.accessToken && now < this.tokenExpiresAt) {
            return new SpotifyAuthResponse({ access_token: this.accessToken });
        }

        const credentials = btoa(`${this.clientId}:${this.clientSecret}`);

        try {
            const response = await this._fetchWithRetry('https://accounts.spotify.com/api/token', {
                method: 'POST',
                headers: {
                    'Authorization': `Basic ${credentials}`,
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                body: 'grant_type=client_credentials'
            });

            if (!response.ok) {
                throw new Error(`Authentication failed: ${response.status}`);
            }

            const data = await response.json();
            const authResponse = new SpotifyAuthResponse(data);
            this.accessToken = authResponse.access_token;
            this.tokenExpiresAt = now + authResponse.expires_in * 1000;
            return authResponse;
        } catch (error) {
            throw new Error(`Spotify authentication error: ${error.message}`);
        }
    }

    /**
     * Search for tracks using artist, track name, and optional album.
     *
     * @param {string} artist - Artist name
     * @param {string} track - Track name
     * @param {string|null} [album=null] - Optional album name
     * @param {Object} [options={}] - Search options
     * @param {number} [options.limit=10] - Maximum number of results (1-10)
     * @param {string} [options.market='DE'] - Market/country code
     * @returns {Promise<SpotifySearchResponse>} Search results with structured objects
     * @throws {Error} When search fails or parameters are invalid
     *
     * @example
     * const results = await client.searchTracks('The Weeknd', 'Blinding Lights');
     * console.log(results.tracks.items[0].name); // 'Blinding Lights'
     * console.log(results.tracks.items[0].artists[0].name); // 'The Weeknd'
     */
    async searchTracks(artist, track, album = null, options = {}) {
        if (!this.accessToken) {
            await this.authenticate();
        }

        // Use only the first artist for the search (MediaMonkey may store multiple artists separated by semicolon)
        const firstArtist = artist ? this._getFirstArtist(artist) : '';

        let query = '';
        if (firstArtist && track) {
            query = `artist:"${this._sanitizeFieldValue(firstArtist)}" track:"${this._sanitizeFieldValue(track)}"`;
        } else if (firstArtist) {
            query = `artist:"${this._sanitizeFieldValue(firstArtist)}"`;
        } else if (track) {
            query = `track:"${this._sanitizeFieldValue(track)}"`;
        } else {
            throw new Error('Artist or track must be specified.');
        }

        if (album) {
            query += ` album:"${this._sanitizeFieldValue(album)}"`;
        }

        const limit = options.limit || 10;
        const market = options.market || 'DE';

        try {
            const response = await this._fetchWithRetry(
                `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=${limit}&market=${market}`,
                {
                    headers: {
                        'Authorization': `Bearer ${this.accessToken}`
                    }
                }
            );

            if (!response.ok) {
                throw new Error(`Search failed: ${response.status}`);
            }

            const data = await response.json();
            return new SpotifySearchResponse(data);
        } catch (error) {
            throw new Error(`Spotify search error: ${error.message}`);
        }
    }

    /**
     * Search for a track by its ISRC (International Standard Recording Code).
     * Uses Spotify's search endpoint with the `isrc:` filter, which reliably
     * finds the exact recording associated with the given ISRC.
     *
     * @param {string} isrc - The ISRC of the track (e.g. 'NLH2L1900062')
     * @param {Object} [options={}] - Search options
     * @param {number} [options.limit=1] - Maximum number of results (1-10)
     * @param {string} [options.market='DE'] - Market/country code
     * @returns {Promise<SpotifySearchResponse>} Search results with structured objects
     * @throws {Error} When ISRC is missing or the search fails
     *
     * @example
     * const results = await client.searchTrackByIsrc('NLH2L1900062');
     * console.log(results.tracks.items[0].name);
     */
    async searchTrackByIsrc(isrc, options = {}) {
        if (!isrc) {
            throw new Error('ISRC is required');
        }

        if (!this.accessToken) {
            await this.authenticate();
        }

        const query = `isrc:${isrc}`;
        const limit = options.limit || 1;
        const market = options.market || 'DE';

        try {
            const response = await this._fetchWithRetry(
                `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=${limit}&market=${market}`,
                {
                    headers: {
                        'Authorization': `Bearer ${this.accessToken}`
                    }
                }
            );

            if (!response.ok) {
                throw new Error(`Search failed: ${response.status}`);
            }

            const data = await response.json();
            return new SpotifySearchResponse(data);
        } catch (error) {
            throw new Error(`Spotify ISRC search error: ${error.message}`);
        }
    }

    /**
     * Generates a Spotify track URL from a track ID.
     *
     * @param {string} trackId - The Spotify track ID
     * @returns {string} The complete Spotify track URL
     * @throws {Error} When track ID is missing
     *
     * @example
     * const url = client.getTrackUrl('6Gf7assZMey5UGOhYTBaaU');
     * // Returns: 'https://open.spotify.com/track/6Gf7assZMey5UGOhYTBaaU'
     */
    getTrackUrl(trackId) {
        if (!trackId) {
            throw new Error('Track ID is required');
        }
        return `${this.webUrl}/track/${trackId}`;
    }
}

// For MediaMonkey compatibility
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        SpotifyClient,
        SpotifySearchResponse,
        SpotifyTrack,
        SpotifyAlbum,
        SpotifyArtist,
        SpotifyImage,
        SpotifyPaging,
        SpotifyAuthResponse,
        ExternalUrls,
        ExternalIds
    };
} else {
    // Browser/MediaMonkey environment
    window.SpotifyClient = SpotifyClient;
    window.SpotifySearchResponse = SpotifySearchResponse;
    window.SpotifyTrack = SpotifyTrack;
    window.SpotifyAlbum = SpotifyAlbum;
    window.SpotifyArtist = SpotifyArtist;
    window.SpotifyImage = SpotifyImage;
    window.SpotifyPaging = SpotifyPaging;
    window.SpotifyAuthResponse = SpotifyAuthResponse;
    window.ExternalUrls = ExternalUrls;
    window.ExternalIds = ExternalIds;
}