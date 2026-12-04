/**
 * Clean up announcer clips so they chain into one another without dead air:
 * trims the silence off both ends (keeping a 40 ms tail), evens out the
 * loudness (about -16 LUFS, peaks under -1 dB) and saves mono mp3.
 *
 *   node tools/vo-process.mjs                 # every clip in public/audio/vo
 *   node tools/vo-process.mjs id1 id2         # just these
 *   node tools/vo-process.mjs --import <dir> <map.tsv>
 *       # copy new takes in first: each map line is "<file in dir>\t<clip id>"
 *
 * Originals are copied to vo-raw-backup/ once (never overwritten), and every
 * run works from that backup, so processing twice gives the same result.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vo = join(root, 'public', 'audio', 'vo');
const raw = join(root, 'vo-raw-backup');
mkdirSync(raw, { recursive: true });

const args = process.argv.slice(2);
let ids = [];
if (args[0] === '--import') {
  const [, dir, map] = args;
  for (const line of readFileSync(map, 'utf8').split(/\r?\n/)) {
    const [file, id] = line.split('\t').map((s) => s?.trim());
    if (!file || !id) continue;
    // A new take replaces any old raw for this id.
    copyFileSync(join(dir, file), join(raw, `${id}.mp3`));
    ids.push(id);
  }
} else {
  ids = args.length ? args : readdirSync(vo).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4));
}

// Silence below -40 dB counts as silence; keep 40 ms after the last sound.
const trim = 'silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.01,'
  + 'areverse,silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.04,areverse';
const norm = 'loudnorm=I=-16:TP=-1:LRA=11';
let done = 0;
for (const id of ids) {
  const src = join(raw, `${id}.mp3`);
  const out = join(vo, `${id}.mp3`);
  if (!existsSync(src)) {
    if (!existsSync(out)) { console.warn(`skip ${id}: no file`); continue; }
    copyFileSync(out, src);
  }
  const tmp = join(vo, `${id}.tmp.mp3`);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src,
    '-af', `${trim},${norm},aresample=44100`, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k', tmp]);
  renameSync(tmp, out);
  done++;
}
console.log(`processed ${done} clip(s)`);
