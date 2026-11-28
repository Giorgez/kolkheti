// Build step: writes server/texts-index.json — every text key with its Georgian (and known English) default.
// Run after changing client/js/ka.js:  node tools/build-texts.mjs   (the release build runs it too)
import fs from 'fs';
import { buildIndex, INDEX_FILE } from '../server/texts.js';
const idx = await buildIndex();
fs.writeFileSync(INDEX_FILE, JSON.stringify(idx));
console.log(`texts-index.json: ${Object.keys(idx.keys).length} texts`);
