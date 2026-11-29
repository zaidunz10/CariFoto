import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildSubs } from './vo_times.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const { subs } = buildSubs();
fs.mkdirSync(path.join(here, 'out'), { recursive: true });
fs.writeFileSync(path.join(here, 'out', 'subs.json'), JSON.stringify(subs, null, 2));
console.log(`wrote ${subs.length} cues -> out/subs.json`);
