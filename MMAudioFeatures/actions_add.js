"use strict";
(() => {
    requirejs('lib/spotify-client');
    requirejs('lib/reccobeats-client');
    requirejs('lib/utils');

    // The audio file analysis (Essentia/WebAssembly) runs in the window that opens the dialog,
    // which stays alive. Running it in the short-lived dialog window caused MediaMonkey crashes
    // (EAccessViolation) when that window was closed or analyzed a second time.
    // Dialog and this window only exchange plain values through the app storage:
    // the dialog writes a request, this window polls for it and writes the response.
    const ANALYSIS_REQUEST_KEY = 'MMAudioFeatures_analysisRequest';
    const ANALYSIS_RESPONSE_KEY = 'MMAudioFeatures_analysisResponse';
    const ANALYSIS_POLL_MS = 250;
    const ANALYSIS_IDLE_TIMEOUT_MS = 2 * 60 * 1000;

    let fileAnalyzer = null;
    let analysisBusy = false;
    let analysisPollTimer = null;
    let analysisPollDeadline = 0;
    let lastHandledRequestId = null;

    function isUncPath(path) {
        const normalized = String(path).replace(/\\/g, '/');
        return /^\/\/[^/]+\//.test(normalized);
    }

    // Network shares cannot be read with file:// XHR: Chromium treats a file:// request to a
    // different host as cross-origin, and the "file" scheme is not on the CORS allowlist, so the
    // request is blocked regardless of how the URL is formatted. As a workaround, the file is
    // first copied to a local temp path with the file system API (a plain OS file copy, not a JS
    // buffer) and then read from there with the existing, working local-file XHR logic.
    async function readFileForAnalysis(path) {
        if (!isUncPath(path)) {
            return window.AudioFileAnalyzer.readFileWithXhr(path);
        }

        const ext = (String(path).match(/\.[^.\\/]+$/) || [''])[0];
        const tempPath = app.filesystem.getDataFolder() + '\\MMAudioFeatures_analysis_' + Date.now() + ext;

        const copied = await app.filesystem.copyFileAsync(path, tempPath);
        if (!copied) {
            throw new Error('Could not copy the network file to a local temp location');
        }

        try {
            return await window.AudioFileAnalyzer.readFileWithXhr(tempPath);
        } finally {
            try {
                await app.filesystem.deleteFileAsync(tempPath);
            } catch (cleanupError) {
                console.warn('Could not delete temp analysis file:', cleanupError);
            }
        }
    }

    function getFileAnalyzer() {
        if (!fileAnalyzer) {
            requirejs('lib/local-audio-analyzer');
            requirejs('lib/audio-file-analyzer');
            fileAnalyzer = new window.AudioFileAnalyzer({
                createLocalAnalyzer: () => window.LocalAudioAnalyzer.create(),
                readFile: readFileForAnalysis
            });
        }
        return fileAnalyzer;
    }

    async function handleAnalysisRequest() {
        if (analysisBusy) return;

        const request = app.getValue(ANALYSIS_REQUEST_KEY, {});
        if (!request || !request.id || request.id === lastHandledRequestId) return;

        analysisBusy = true;
        lastHandledRequestId = request.id;
        const respond = data => app.setValue(ANALYSIS_RESPONSE_KEY, Object.assign({ id: request.id }, data));

        try {
            respond({ done: false, progress: 'Starting...' });
            const result = await getFileAnalyzer().analyze(request.path, {
                onProgress: text => respond({ done: false, progress: String(text) })
            });
            respond({ done: true, tempo: result.tempo, key: result.key, mode: result.mode });
        } catch (error) {
            respond({ done: true, error: String((error && error.message) || error) });
        } finally {
            analysisBusy = false;
            analysisPollDeadline = Date.now() + ANALYSIS_IDLE_TIMEOUT_MS;
        }
    }

    function startAnalysisPolling() {
        analysisPollDeadline = Date.now() + ANALYSIS_IDLE_TIMEOUT_MS;
        if (analysisPollTimer) return;

        analysisPollTimer = setInterval(() => {
            if (!analysisBusy && Date.now() > analysisPollDeadline) {
                clearInterval(analysisPollTimer);
                analysisPollTimer = null;
                return;
            }
            handleAnalysisRequest();
        }, ANALYSIS_POLL_MS);
    }

    window.whenReady(() => {
        function getConfig() {
            const defaults = {
                spotifyClient: '',
                spotifySecret: '',
                analyzeFiles: true,
                localOnly: false,
                saveBPM: true,
                saveInitialKey: true,
                saveDanceability: true,
                saveEnergy: true,
                saveValence: true,
                saveAcousticness: true,
                saveInstrumentalness: true,
                saveComment: true
            };

            try {
                // Defaults are merged, so options added in newer versions get their default value
                // instead of being missing in a configuration saved by an older version
                return Object.assign({}, defaults, app.getValue('MMAudioFeatures_config', {}));
            } catch (error) {
                console.error('Error loading configuration:', error);
                return defaults;
            }
        }

        // MMAudioFeatures addon object
        var MMAudioFeaturesAddon = {
            openSearchDialog: async function (tracks) {
                // Close previous dialog if exists
                if (window.currentDialog) {
                    try {
                        window.currentDialog.closeWindow();
                    } catch (e) {
                        console.log('Error closing previous dialog:', e);
                    }
                    window.currentDialog = null;
                }

                // Get current selected tracks and configuration
                const currentTracklist = uitools.getSelectedTracklist();
                const config = getConfig();

                // Open dialog with initial data
                startAnalysisPolling();

                var dlg = uitools.openDialog('dlgAudioFeaturesSearch', {
                    show: true,
                    notShared: true,
                    title: 'Audio Features Search',
                    // Pass data to dialog
                    inData: {
                        tracks: tracks,
                        tracklist: currentTracklist,
                        config: config
                    }
                });

                window.currentDialog = dlg;
            }
        };

        async function searchAudioFeatures() {
            var list = uitools.getSelectedTracklist();
            await list.whenLoaded();

            if (list.count === 0) {
                messageDlg(_("Select tracks to be updated"), 'Error', ['btnOK'], {
                    defaultButton: 'btnOK'
                }, function (result) {
                    modalResult = 0;
                });
                return;
            }

            list.locked(function () {
                const selectedTracks = [];
                for (let i = 0; i < list.count; i++) {
                    const track = list.getValue(i);
                    if (track) {
                        selectedTracks.push({
                            artist: track.artist,
                            title: track.title,
                            album: track.album,
                            albumArtist: track.albumArtist,
                            isrc: track.isrc,
                            path: track.path,
                            index: i
                        });
                    }
                }

                if (selectedTracks.length > 0) {
                    MMAudioFeaturesAddon.openSearchDialog(selectedTracks);
                } else {
                    console.log('No tracks found.');
                }
            });
        }

        // Menu action
        actions.searchAudioFeatures = {
            title: _('Search Audio Features'),
            hotkeyAble: true,
            disabled: uitools.notMediaListSelected,
            visible: window.uitools.getCanEdit,
            icon: 'Scripts/MMAudioFeatures/icon.svg',
            execute: function () {
                searchAudioFeatures();
            }
        }

        window._menuItems.editTags.action.submenu.push({
            action: actions.searchAudioFeatures,
            order: 20,
            grouporder: 20
        });

        // Keyboard hotkey/shortcut
        hotkeys.addHotkey('Ctrl+Shift+A', searchAudioFeatures.name);
    });
})();