// The legacy runner resolves Papa from the pinned v2 install.
process.env.NODE_PATH = require('node:path').resolve(__dirname, '../../node_modules');
require('node:module').Module._initPaths();
