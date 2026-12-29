'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/**
 * Loads the lamejs MP3 encoder (test dependency only). The package is ESM-only, so its
 * IIFE bundle is evaluated in a separate context to keep the CommonJS test setup.
 */
function loadLamejs() {
    const bundlePath = path.join(__dirname, '..', '..', 'node_modules', '@breezystack', 'lamejs', 'dist', 'lamejs.iife.js');
    const context = vm.createContext({});
    vm.runInContext(fs.readFileSync(bundlePath, 'utf8'), context);
    return context.lamejs;
}

module.exports = { loadLamejs };
