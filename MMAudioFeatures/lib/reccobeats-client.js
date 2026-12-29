'use strict';

class AudioFeatures {
    constructor(data) {
        this.id = data.id;
        this.href = data.href;
        this.isrc = data.isrc;
        this.acousticness = data.acousticness;
        this.danceability = data.danceability;
        this.energy = data.energy;
        this.instrumentalness = data.instrumentalness;
        this.key = data.key;
        this.liveness = data.liveness;
        this.loudness = data.loudness;
        this.mode = data.mode;
        this.speechiness = data.speechiness;
        this.tempo = data.tempo;
        this.valence = data.valence;
    }
}

class Artist {
    constructor(data) {
        this.id = data.id;
        this.name = data.name;
        this.href = data.href;
    }
}

class Album {
    constructor(data) {
        this.id = data.id;
        this.albumType = data.albumType;
        this.artists = data.artists ? data.artists.map(artist => new Artist(artist)) : [];
        this.totalTracks = data.totalTracks;
        this.href = data.href;
        this.name = data.name;
        this.availableCountries = data.availableCountries;
        this.releaseDate = data.releaseDate;
        this.releaseDateFormat = data.releaseDateFormat;
        this.isrc = data.isrc;
        this.ean = data.ean;
        this.upc = data.upc;
        this.label = data.label;
        this.popularity = data.popularity;
    }
}

class Track {
    constructor(data) {
        this.id = data.id;
        this.trackTitle = data.trackTitle;
        this.artists = data.artists ? data.artists.map(artist => new Artist(artist)) : [];
        this.durationMs = data.durationMs;
        this.isrc = data.isrc;
        this.ean = data.ean;
        this.upc = data.upc;
        this.href = data.href;
        this.availableCountries = data.availableCountries;
        this.popularity = data.popularity;
    }
}

class TrackInfo {
    constructor(data) {
        this.id = data.id;
        this.trackTitle = data.trackTitle;
        this.artists = data.artists ? data.artists.map(artist => new Artist(artist)) : [];
        this.durationMs = data.durationMs;
        this.isrc = data.isrc;
        this.ean = data.ean;
        this.upc = data.upc;
        this.href = data.href;
        this.availableCountries = data.availableCountries;
        this.popularity = data.popularity;
        this.artistInfo = data.artistInfo ? new ArtistInfo(data.artistInfo) : null;
        this.albumInfo = data.albumInfo ? new AlbumInfo(data.albumInfo) : null;
    }
}

class ArtistInfo {
    constructor(data) {
        this.id = data.id;
        this.name = data.name;
        this.href = data.href;
    }
}

class AlbumInfo {
    constructor(data) {
        this.id = data.id;
        this.name = data.name;
        this.href = data.href;
    }
}

class ReccoBeatsClient {
    constructor() {
        this.baseUrl = 'https://api.reccobeats.com';
        this.apiKey = null;

        // Rate limit (HTTP 429) handling, see https://reccobeats.com/docs/documentation/rate-limiting
        this.maxRetries = 5;                      // Max retries per request after a 429
        this.maxRetryWaitMs = 5 * 60 * 1000;      // Give up instead of hanging the UI if ReccoBeats asks for more than this
        this.onRateLimit = null;                  // Optional callback({ waitMs, attempt, maxRetries, url }) before each wait

        // Session cache for better performance
        this._cache = {
            artists: new Map(), // key: artistName -> value: Artist[]
            albums: new Map(),  // key: artistId:albumName -> value: Album[]
        };
    }

    /**
     * Resolves after the given number of milliseconds.
     * Separate method so it can be stubbed in tests.
     */
    _sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Parses a Retry-After response header value (seconds or HTTP-date) into milliseconds.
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
     * fetch() wrapper that handles ReccoBeats rate limiting.
     * On HTTP 429 the request is retried after the time given in the Retry-After header plus
     * 1 extra second. Without a usable header an exponential backoff (2s, 4s, 8s, ...) is used.
     * Non-429 responses (success or error) are returned unchanged for the caller to handle.
     *
     * @returns {Promise<Response>} The first non-429 response
     * @throws {Error} When still rate limited after maxRetries, or the wait exceeds maxRetryWaitMs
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
            const retryAfterMs = this._parseRetryAfterMs(retryAfterHeader);
            const waitMs = retryAfterMs !== null ? retryAfterMs + 1000 : 2000 * Math.pow(2, attempt);

            if (waitMs > this.maxRetryWaitMs) {
                throw new Error(`Rate limited (429) - wait of ${Math.round(waitMs / 1000)}s exceeds the maximum wait of ${Math.round(this.maxRetryWaitMs / 1000)}s`);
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

    async _fetchFromApi(endpoint) {
        const url = `${this.baseUrl}${endpoint}`;
        const headers = {};
        if (this.apiKey) {
            headers['Authorization'] = `Bearer ${this.apiKey}`;
        }
        try {
            const response = await this._fetchWithRetry(url, {
                method: 'GET',
                headers: headers
            });
            if (!response.ok) {
                throw new Error(`ReccoBeats API error: ${response.status} ${response.statusText}`);
            }
            return await response.json();
        } catch (error) {
            console.error('ReccoBeats API error:', error);
            throw new Error(`Failed to fetch from ReccoBeats endpoint '${url}': ${error.message}`);
        }
    }

    /**
     * Normalizes a string for comparison by:
     * - Converting to lowercase
     * - Trimming whitespace
     */
    _normalizeForComparison(str) {
        if (!str) {
            return '';
        }

        return str
            .toLowerCase()
            .trim();
    }

    /**
     * Checks if two strings match (case-insensitive, whitespace-insensitive)
     */
    _matchStrings(str1, str2, exact = true) {
        const norm1 = this._normalizeForComparison(str1);
        const norm2 = this._normalizeForComparison(str2);

        if (exact) {
            return norm1 === norm2;
        } else {
            return norm1.includes(norm2) || norm2.includes(norm1);
        }
    }

    /**
     * Normalizes a track title for fuzzy comparison.
     *
     * ONLY strips featured artist annotations (feat./ft./featuring) because these
     * are purely credits and do not affect the audio characteristics of the track.
     *
     * Intentionally does NOT strip: Remix, Extended Mix, Radio Edit, Original Mix,
     * Instrumental, Remaster, Live etc. - these represent genuinely different
     * versions with potentially different audio features (BPM, energy, structure).
     *
     * @param {string} title - The track title to normalize
     * @returns {string} Normalized title (lowercase, trimmed, feat. stripped)
     */
    _normalizeTrackTitle(title) {
        if (!title) return '';

        let normalized = title
            // Normalize unicode apostrophes to ASCII
            .replace(/[\u2018\u2019\u02BC]/g, "'")
            .replace(/[\u201C\u201D]/g, '"')
            // Normalize unicode dashes to ASCII hyphen
            .replace(/[\u2013\u2014]/g, '-');

        // ONLY strip featured artist annotations - these are credits, not version info
        // Handles: (feat. X), (ft. X), (featuring X), [feat. X], - feat. X
        normalized = normalized
            .replace(/\s*[\(\[]\s*fe?a?t(?:uring)?\.?\s+[^\)\]]+[\)\]]/gi, '')
            .replace(/\s+-\s+fe?a?t(?:uring)?\.?\s+.+$/gi, '');

        return normalized.toLowerCase().trim().replace(/\s+/g, ' ');
    }

    /**
     * Checks if two track titles match using a multi-pass strategy:
     * 1. Exact (case-insensitive) match
     * 2. Normalized match (both titles stripped of common suffixes)
     * 3. One-sided normalized match (DB title normalized vs raw search title, or vice versa)
     *
     * @param {string} dbTitle - Track title from the ReccoBeats database
     * @param {string} searchTitle - Track title from the user's library
     * @returns {boolean} True if the titles are considered a match
     */
    _matchTrackTitles(dbTitle, searchTitle) {
        if (!dbTitle || !searchTitle) return false;

        // Pass 1: Exact case-insensitive match (original behavior)
        const db = this._normalizeForComparison(dbTitle);
        const search = this._normalizeForComparison(searchTitle);
        if (db === search) return true;

        // Pass 2: Both sides normalized (strips feat., remixes, etc.)
        const dbNorm = this._normalizeTrackTitle(dbTitle);
        const searchNorm = this._normalizeTrackTitle(searchTitle);
        if (dbNorm === searchNorm) return true;

        // Pass 3: Normalized DB title vs raw search title
        // (useful if DB has "6's to 9's", search has "6's to 9's")
        if (dbNorm === search) return true;

        // Pass 4: Raw DB title vs normalized search title
        // (useful if DB has suffix, user query doesn't)
        if (db === searchNorm) return true;

        return false;
    }

    /**
    * Converts a trailing parenthetical postfix in a track title to a
    * dash-separated postfix instead, e.g.:
    * "She's so High (Single Version)" -> "She's so High - Single Version"
    *
    * This is used to build an additional search-title variant since some
    * ReccoBeats entries use the dash notation instead of parentheses for
    * version/edition postfixes, which `_matchTrackTitles` does not bridge.
    *
    * If the title has no trailing parenthetical postfix, `null` is returned
    * to indicate that no variant could be derived.
    *
    * @param {string} title - The track title to convert
    * @returns {string|null} The converted title, or null if no match
    */
    _convertParenthesesPostfixToDash(title) {
        if (!title) return null;

        // Normalize unicode dashes first, mirroring _normalizeTrackTitle
        const normalizedTitle = title.replace(/[\u2013\u2014]/g, '-');

        const match = normalizedTitle.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
        if (!match) {
            return null;
        }

        const [, base, postfix] = match;
        return `${base.trim()} - ${postfix.trim()}`;
    }

    /**
     * Builds the list of track title variants to check when searching for a
     * track. If the title has a trailing parenthetical postfix (e.g.
     * "Track (Single Version)"), an additional dash-separated variant is
     * included (e.g. "Track - Single Version"), since ReccoBeats entries may
     * use either notation.
     *
     * @param {string} track - The track title to build variants for
     * @returns {string[]} Array of title variants to try (always contains at least the original title)
     */
    _getTrackTitleVariants(track) {
        const variants = [track];

        const dashVariant = this._convertParenthesesPostfixToDash(track);
        if (dashVariant && dashVariant !== track) {
            variants.push(dashVariant);
        }

        return variants;
    }

    /**
     * Checks if a DB track title matches any of the given search title variants.
     * Used to check a track against both the original title and derived
     * variants (e.g. parentheses vs. dash postfix) in a single pass.
     *
     * @param {string} dbTitle - Track title from the ReccoBeats database
     * @param {string[]} titleVariants - Array of search title variants to check against
     * @returns {boolean} True if the DB title matches any of the variants
     */
    _matchesAnyTrackTitle(dbTitle, titleVariants) {
        return titleVariants.some(variant => this._matchTrackTitles(dbTitle, variant));
    }

    /**

    /**
     * Helper function to extract the first artist from a semicolon-separated list.
     * MediaMonkey often stores multiple artists as "Artist 1; Artist 2; Artist 3"
     * but ReccoBeats searches work better with single artist names.
     *
     * @param {string} artistString - The artist string, potentially with multiple artists
     * @returns {string} The first artist name, trimmed
     *
     * @example
     * _getFirstArtist("David Guetta; Sia") // returns "David Guetta"
     * _getFirstArtist("Single Artist") // returns "Single Artist"
     */
    _getFirstArtist(artistString) {
        if (!artistString) return '';

        // Split by semicolon and take the first part, then trim whitespace
        const firstArtist = artistString.split(';')[0].trim();

        console.log(`ReccoBeats: Using first artist "${firstArtist}" from "${artistString}"`);
        return firstArtist;
    }

    /**
     * Clears the internal cache. Useful when starting a new search session.
     */
    clearCache() {
        this._cache.artists.clear();
        this._cache.albums.clear();
    }

    /**
     * Searches for artists by name in the ReccoBeats database.
     * Returns all artists that match the search text.
     * Automatically uses only the first artist if multiple artists are provided (separated by semicolon).
     *
     * @param {string} artist - The name of the artist to search for (may contain multiple artists separated by semicolon)
     * @param {boolean} [exactMatch=false] - If true, returns only artists with exact name match
     * @returns {Promise<Artist[]>} Array of Artist objects
     * @throws {Error} When artist name is missing or no artists found
     *
     * @example
     * const allArtists = await client.searchArtist('Headhunterz');
     * const exactMatches = await client.searchArtist('Headhunterz', true);
     * const multipleArtists = await client.searchArtist('David Guetta; Sia', true); // Will search for "David Guetta"
     */
    async searchArtist(artist, exactMatch = true) {
        if (!artist) {
            throw new Error('Artist name is required');
        }

        // Use only the first artist for ReccoBeats searches
        const firstArtist = this._getFirstArtist(artist);
        if (!firstArtist) {
            throw new Error('No valid artist name found');
        }

        // Check cache first
        const cacheKey = `${firstArtist}:${exactMatch}`;
        if (this._cache.artists.has(cacheKey)) {
            console.log(`ReccoBeats: Using cached artist results for "${firstArtist}"`);
            return this._cache.artists.get(cacheKey);
        }

        // Not in cache, do the search
        const allArtists = [];
        let page = 0;
        const size = 50;

        // Collect all artists from all pages
        while (true) {
            const data = await this._fetchFromApi(`/v1/artist/search?searchText=${encodeURIComponent(firstArtist)}&page=${page}&size=${size}`);

            if (!data.content || !Array.isArray(data.content)) {
                break;
            }

            allArtists.push(...data.content);

            // Check if we've reached the end of results
            if (page >= data.totalPages - 1 || data.content.length < size) {
                break;
            }

            page++;
        }

        // Filter for exact matches if requested
        const results = exactMatch ? allArtists.filter(a => this._matchStrings(a.name, firstArtist, true)) : allArtists;

        if (results.length === 0) {
            const matchType = exactMatch ? 'exact match' : 'search results';
            throw new Error(`Artist '${firstArtist}' not found in ReccoBeats (${matchType}).`);
        }

        const artistObjects = results.map(artistData => new Artist(artistData));

        // Cache the results before returning
        this._cache.artists.set(cacheKey, artistObjects);

        return artistObjects;
    }

    /**
 * Searches for albums by artist ID and album name.
 * Returns all matching albums (there can be multiple editions/versions).
 * Results are cached for performance.
 *
 * @param {string} artistId - The ReccoBeats ID of the artist
 * @param {string} album - The name of the album
 * @returns {Promise<Album[]>} Array of Album objects
 * @throws {Error} When required parameters are missing or no albums found
 */
    async searchArtistAlbum(artistId, album) {
        if (!artistId || !album) {
            throw new Error('Artist id and album are required');
        }

        // Check cache first
        const cacheKey = `${artistId}:${album}`;
        if (this._cache.albums.has(cacheKey)) {
            console.log(`ReccoBeats: Using cached album results for artist ${artistId}, album "${album}"`);
            return this._cache.albums.get(cacheKey);
        }

        // Not in cache, do the search
        let page = 0;
        const size = 50;
        const matchingAlbums = [];

        while (true) {
            const albumData = await this._fetchFromApi(`/v1/artist/${encodeURIComponent(artistId)}/album?page=${page}&size=${size}`);

            if (!albumData.content || !Array.isArray(albumData.content)) {
                break;
            }

            const foundAlbums = albumData.content.filter(a =>
                this._matchStrings(a.name, album, true)
            );

            matchingAlbums.push(...foundAlbums);

            if (page >= albumData.totalPages - 1 || albumData.content.length < size) {
                break;
            }

            page++;
        }

        if (matchingAlbums.length === 0) {
            throw new Error(`Album '${album}' not found for artist ID '${artistId}' in ReccoBeats.`);
        }

        // Convert to Album objects
        const albumObjects = matchingAlbums.map(albumData => new Album(albumData));

        // Cache the results before returning
        this._cache.albums.set(cacheKey, albumObjects);

        return albumObjects;
    }

    /**
     * Searches for a track by artist name across all albums of the artist.
     * This function is unprecise by design because it returns the first matching track on any album,
     * which may not be the correct one if multiple tracks with the same name or multiple editions of an album exist.
     * Automatically uses only the first artist if multiple artists are provided (separated by semicolon).
     *
     * @param {string} artist - The name of the artist (may contain multiple artists separated by semicolon)
     * @param {string} track - The name of the track
     * @returns {Promise<Track>} Track object
     * @throws {Error} When required parameters are missing or when the track is not found
     */
    async searchArtistTrack(artist, track) {
        if (!artist || !track) {
            throw new Error('Artist name and track are required');
        }

        // Use only the first artist for ReccoBeats searches
        const firstArtist = this._getFirstArtist(artist);
        if (!firstArtist) {
            throw new Error('No valid artist name found');
        }

        // Find all artists with exact name match using the searchArtist function
        const matchingArtists = await this.searchArtist(firstArtist, true);

        // Build title variants once (original + dash-postfix fallback, if applicable)
        // so both are checked in a single pass per page, without re-fetching data.
        const titleVariants = this._getTrackTitleVariants(track);

        // Search for the track in each matching artist
        for (const foundArtist of matchingArtists) {
            let page = 0;
            const size = 50;

            while (true) {
                const trackData = await this._fetchFromApi(`/v1/artist/${encodeURIComponent(foundArtist.id)}/track?page=${page}&size=${size}`);

                if (!trackData.content || !Array.isArray(trackData.content)) {
                    break;
                }

                const foundTrack = trackData.content.find(t =>
                    this._matchesAnyTrackTitle(t.trackTitle, titleVariants)
                );

                if (foundTrack) {
                    return new Track(foundTrack);
                }

                if (page >= trackData.totalPages - 1 || trackData.content.length < size) {
                    break;
                }

                page++;
            }
        }

        throw new Error(`Track '${track}' not found for any artist named '${firstArtist}' in ReccoBeats.`);
    }

    /**
     * Search for a track by artist name, album name and track name.
     * This provides the most precise search by narrowing down to a specific album.
     * Searches all artists with matching name and all albums with matching name.
     * Results are cached for performance - repeated searches for the same artist/album are fast.
     * Automatically uses only the first artist if multiple artists are provided (separated by semicolon).
     *
     * @param {string} artist - The name of the artist (may contain multiple artists separated by semicolon)
     * @param {string} album - The name of the album
     * @param {string} track - The name of the track
     * @returns {Promise<TrackInfo>} TrackInfo object with artist and album information
     * @throws {Error} When required parameters are missing or when the track is not found
     *
     * @example
     * // Basic search with album for better accuracy
     * const track = await client.searchArtistAlbumTrack('Goldfish', 'Late Night People', 'If I Could Find');
     * console.log(track.trackTitle); // "If I Could Find"
     * console.log(track.artistInfo.name); // "Goldfish"
     * console.log(track.albumInfo.name); // "Late Night People"
     *
     * @example
     * // Works with multiple artists (uses first one)
     * const track = await client.searchArtistAlbumTrack('David Guetta; Sia', 'Nothing But The Beat', 'Titanium');
     * // Will search for "David Guetta"
     */
    async searchArtistAlbumTrack(artist, album, track) {
        if (!artist || !album || !track) {
            throw new Error('Artist name, album and track are required');
        }

        const firstArtist = this._getFirstArtist(artist);
        if (!firstArtist) {
            throw new Error('No valid artist name found');
        }

        // Use searchArtist directly - it now has caching built-in
        const matchingArtists = await this.searchArtist(firstArtist, true);

        // Build title variants once (original + dash-postfix fallback, if applicable)
        // so both are checked in a single pass per page, without re-fetching data.
        const titleVariants = this._getTrackTitleVariants(track);

        for (const foundArtist of matchingArtists) {
            // Use searchArtistAlbum directly - it now has caching built-in
            try {
                const matchingAlbums = await this.searchArtistAlbum(foundArtist.id, album);

                // Search for track in each matching album
                for (const foundAlbum of matchingAlbums) {
                    let trackPage = 0;
                    const trackSize = 50;

                    while (true) {
                        const trackData = await this._fetchFromApi(`/v1/album/${encodeURIComponent(foundAlbum.id)}/track?page=${trackPage}&size=${trackSize}`);

                        if (!trackData.content || !Array.isArray(trackData.content)) {
                            break;
                        }

                        const foundTrack = trackData.content.find(t =>
                            this._matchesAnyTrackTitle(t.trackTitle, titleVariants)
                        );

                        if (foundTrack) {
                            return new TrackInfo({
                                ...foundTrack,
                                artistInfo: {
                                    id: foundArtist.id,
                                    name: foundArtist.name,
                                    href: foundArtist.href
                                },
                                albumInfo: {
                                    id: foundAlbum.id,
                                    name: foundAlbum.name,
                                    href: foundAlbum.href
                                }
                            });
                        }

                        if (trackPage >= trackData.totalPages - 1 || trackData.content.length < trackSize) {
                            break;
                        }

                        trackPage++;
                    }
                }
            } catch (error) {
                // Album not found for this artist, continue with next artist
                console.log(`ReccoBeats: Album '${album}' not found for artist '${foundArtist.name}', trying next artist...`);
                continue;
            }
        }

        throw new Error(`Track '${track}' not found in any album named '${album}' by any artist named '${firstArtist}' in ReccoBeats.`);
    }

    /**
     * Unified search function for tracks with optional album parameter.
     * Automatically routes to the appropriate search method based on parameters.
     * Automatically uses only the first artist if multiple artists are provided (separated by semicolon).
     *
     * @param {string} artist - Artist name (may contain multiple artists separated by semicolon)
     * @param {string} track - Track name
     * @param {string|null} [album=null] - Optional album name
     * @returns {Promise<Track|TrackInfo>} Track object (with album info if album provided)
     * @throws {Error} When required parameters are missing or track not found
     *
     * @example
     * // Search without album
     * const track1 = await client.searchTracks('Headhunterz', 'Orange Heart');
     *
     * // Search with album for better accuracy
     * const track2 = await client.searchTracks('Headhunterz', 'Orange Heart', 'Orange Heart');
     */
    async searchTracks(artist, track, album = null) {
        if (!artist || !track) {
            throw new Error('Artist name and track name are required');
        }

        // If album is provided, use the more specific search
        if (album) {
            return await this.searchArtistAlbumTrack(artist, album, track);
        }

        // Otherwise use the simpler artist+track search
        return await this.searchArtistTrack(artist, track);
    }

    /**
    * Searches for multiple tracks by their ISRC (International Standard Recording Code)
    * in a single batch. Uses the ReccoBeats `/v1/track?ids=` endpoint, which accepts
    * a comma-separated list of ISRCs, and automatically chunks large batches into
    * multiple requests (max 40 ISRCs per request) - the same limit used for
    * audio-feature batch lookups.
    *
    * Always accepts and returns arrays for a consistent API, preserving the order
    * of the input ISRCs. Missing tracks are represented as `null`.
    *
    * @param {string[]} isrcs - Array of ISRC strings
    * @returns {Promise<(Track|null)[]>} Array of Track objects (null for not found)
    * @throws {Error} When input is not an array
    *
    * @example
    * const tracks = await client.searchTracksByIsrcs(['NLH2L1900062', 'UNKNOWNISRC']);
    * console.log(tracks[0].trackTitle); // Found track
    * console.log(tracks[1]); // null - not found
    */
    async searchTracksByIsrcs(isrcs) {
        if (!Array.isArray(isrcs)) {
            throw new Error('Array of ISRCs is required');
        }

        if (isrcs.length === 0) {
            return [];
        }

        const allResults = [];
        const maxChunkSize = 40;

        // Process in chunks of up to 40 ISRCs
        for (let i = 0; i < isrcs.length; i += maxChunkSize) {
            const chunk = isrcs.slice(i, i + maxChunkSize);
            const idsParam = chunk.join(',');

            try {
                const data = await this._fetchFromApi(`/v1/track?ids=${encodeURIComponent(idsParam)}`);

                // Maintain order: map each requested ISRC to its result
                const orderedResults = chunk.map(requestedIsrc => {
                    const match = (data.content || []).find(t => t && t.isrc === requestedIsrc);
                    return match ? new Track(match) : null;
                });

                allResults.push(...orderedResults);

            } catch (error) {
                console.error(`Chunk error for ISRCs ${chunk.join(',')}:`, error);
                // Add nulls for failed chunk to maintain array length
                allResults.push(...new Array(chunk.length).fill(null));
            }
        }

        return allResults;
    }

    /**
     * Fetches audio features for multiple tracks by ReccoBeats or Spotify IDs.
     * Automatically chunks large batches into multiple requests (max 40 IDs per request).
     * Always accepts and returns arrays for consistent API.
     *
     * @param {string[]} reccoOrSpotifyIds - Array of ReccoBeats or Spotify ID strings
     * @returns {Promise<(AudioFeatures|null)[]>} Array of AudioFeatures objects (null for not found)
     * @throws {Error} When input is not an array or empty
     */
    async getAudioFeaturesByReccoOrSpotifyIds(reccoOrSpotifyIds) {
        if (!Array.isArray(reccoOrSpotifyIds)) {
            throw new Error('Array of IDs is required');
        }

        if (reccoOrSpotifyIds.length === 0) {
            return [];
        }

        const allResults = [];
        const maxChunkSize = 40;

        // Process in chunks of up to 40 IDs
        for (let i = 0; i < reccoOrSpotifyIds.length; i += maxChunkSize) {
            const chunk = reccoOrSpotifyIds.slice(i, i + maxChunkSize);
            const idsParam = chunk.join(',');

            try {
                const data = await this._fetchFromApi(`/v1/audio-features?ids=${encodeURIComponent(idsParam)}`);

                // Maintain order: map each requested ID to its result
                const orderedResults = chunk.map(requestedId => {
                    const match = (data.content || []).find(result =>
                        result && (
                            result.id === requestedId ||
                            (result.href && result.href.includes(requestedId))
                        )
                    );
                    return match ? new AudioFeatures(match) : null;
                });

                allResults.push(...orderedResults);

            } catch (error) {
                console.error(`Chunk error for IDs ${chunk.join(',')}:`, error);
                // Add nulls for failed chunk to maintain array length
                allResults.push(...new Array(chunk.length).fill(null));
            }
        }

        return allResults;
    }

    /**
     * Fetches audio features for a track by ReccoBeats ID.
     *
     * @param {string} reccobeatsId - The ReccoBeats ID of the track
     * @returns {Promise<AudioFeatures>} AudioFeatures object
     * @throws {Error} When ReccoBeats ID is missing
     */
    async getAudioFeatures(reccobeatsId) {
        if (!reccobeatsId) {
            throw new Error('ReccoBeats ID is required');
        }

        const data = await this._fetchFromApi(`/v1/track/${encodeURIComponent(reccobeatsId)}/audio-features`);
        return new AudioFeatures(data);
    }

    /**
     * Generates a ReccoBeats track API URL from a track ID.
     *
     * @param {string} trackId - The ReccoBeats track ID
     * @returns {string} The complete ReccoBeats track API URL
     * @throws {Error} When track ID is missing
     *
     * @example
     * const url = client.getTrackUrl('eb5f88c9-107a-4839-a18e-aa068184beaa');
     * // Returns: 'https://api.reccobeats.com/v1/track/eb5f88c9-107a-4839-a18e-aa068184beaa'
     */
    getTrackUrl(trackId) {
        if (!trackId) {
            throw new Error('Track ID is required');
        }
        return `${this.baseUrl}/v1/track/${trackId}`;
    }

    /**
     * Generates a ReccoBeats audio features API URL from a track ID.
     *
     * @param {string} trackId - The ReccoBeats track ID
     * @returns {string} The complete ReccoBeats audio features API URL
     * @throws {Error} When track ID is missing
     *
     * @example
     * const url = client.getAudioFeaturesUrl('eb5f88c9-107a-4839-a18e-aa068184beaa');
     * // Returns: 'https://api.reccobeats.com/v1/track/eb5f88c9-107a-4839-a18e-aa068184beaa/audio-features'
     */
    getAudioFeaturesUrl(trackId) {
        if (!trackId) {
            throw new Error('Track ID is required');
        }
        return `${this.baseUrl}/v1/track/${trackId}/audio-features`;
    }
}

// For Node.js environments
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        ReccoBeatsClient,
        AudioFeatures,
        Artist,
        Album,
        Track,
        TrackInfo,
        ArtistInfo,
        AlbumInfo
    };
} else {
    // For browser/MediaMonkey environments
    window.ReccoBeatsClient = ReccoBeatsClient;
    window.AudioFeatures = AudioFeatures;
    window.Artist = Artist;
    window.Album = Album;
    window.Track = Track;
    window.TrackInfo = TrackInfo;
    window.ArtistInfo = ArtistInfo;
    window.AlbumInfo = AlbumInfo;
}