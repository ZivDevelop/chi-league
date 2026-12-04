/**
 * Announcer clip audit: which scripted lines have no recording yet, and how
 * many ElevenLabs characters recording them would cost. Fails over budget.
 *
 *   npx tsx tools/vo-check.ts            # report
 *   npx tsx tools/vo-check.ts --script   # also print id<TAB>text for the missing lines
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { VO_LINES, isColor } from '../src/audio/announcer';
import { BAGS } from '../src/audio/commentary';

// 3,000 ElevenLabs credits for this batch (multilingual v2: 1 credit a character), less the co-host sample.
const BUDGET = 2900;
const dir = join(import.meta.dirname, '..', 'public', 'audio', 'vo');
const missing = Object.entries(VO_LINES).filter(([id]) => !existsSync(join(dir, `${id}.mp3`)));
const chars = (list: [string, string][]) => list.reduce((n, [, t]) => n + t.length, 0);
const pbp = missing.filter(([id]) => !isColor(id));
const color = missing.filter(([id]) => isColor(id));

console.log(`lines: ${Object.keys(VO_LINES).length}, recorded: ${Object.keys(VO_LINES).length - missing.length}`);
console.log(`to record: ${missing.length} lines, ${chars(missing)} chars (announcer ${pbp.length} / ${chars(pbp)}, co-host ${color.length} / ${chars(color)}); budget ${BUDGET}`);

// Every clip a bag can draw must be a scripted line.
const unknown = Object.values(BAGS).flat().filter((id) => !(id in VO_LINES));
if (unknown.length) console.log(`bag clips with no script: ${unknown.join(', ')}`);

if (process.argv.includes('--script')) for (const [id, t] of missing) console.log(`${id}\t${t}`);
if (chars(missing) > BUDGET || unknown.length) process.exit(1);
