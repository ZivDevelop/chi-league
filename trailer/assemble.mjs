// Builds the 60s trailer from the recorded clips with one ffmpeg filter graph.
// Edit list below: video segments (with their in-game sound), narration,
// one-shot SFX, title-card slams and the music bed.
// Run: node trailer/assemble.mjs [edl.json] [out name]   (defaults: the 60s cut)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const ROOT = 'C:/Users/ziv27/Desktop/ChiLeague';
const T = `${ROOT}/trailer`;
const FFMPEG = 'C:/Users/ziv27/AppData/Local/Microsoft/WinGet/Links/ffmpeg.exe';
const OUT = `${T}/out/${process.argv[3] ?? 'chi-league-trailer-60s'}.mp4`;
fs.mkdirSync(`${T}/out`, { recursive: true });

/** Picture, in order. `at` = clip time to start from, `dur` = seconds used, `game` = in-game sound gain. */
const SEGMENTS = JSON.parse(fs.readFileSync(`${T}/${process.argv[2] ?? 'edl.json'}`, 'utf8'));

const inputs = [];
const input = (args) => { inputs.push(...args); return inputs.filter((a) => a === '-i').length - 1; };
const fc = [];
const total = SEGMENTS.segments.reduce((s, g) => s + g.dur, 0);

// --- picture + per-segment game audio
const vlabels = [], alabels = [];
SEGMENTS.segments.forEach((s, i) => {
  if (s.still) {
    // UI screenshot with a slow push-in toward focus point [fx, fy]
    const k = input(['-loop', '1', '-framerate', '60', '-t', String(s.dur), '-i', `${T}/${s.still}`]);
    const [z0, z1] = s.zoom ?? [1, 1.08], [fx, fy] = s.focus ?? [0.5, 0.5], n = Math.round(s.dur * 60);
    fc.push(`[${k}:v]scale=3840:2160,zoompan=z='${z0}+(${z1 - z0})*on/${n}':x='(iw-iw/zoom)*${fx}':y='(ih-ih/zoom)*${fy}':d=1:s=1920x1080:fps=60,format=yuv420p${s.fadeIn ? `,fade=t=in:st=0:d=${s.fadeIn}` : ''}[v${i}]`);
    fc.push(`anullsrc=r=48000:cl=stereo,atrim=0:${s.dur}[a${i}]`);
  } else if (s.card) {
    const k = input(['-f', 'lavfi', '-t', String(s.dur), '-i', 'color=c=0x05060c:s=1920x1080:r=60']);
    fc.push(`[${k}:v]format=yuv420p[v${i}]`);
    fc.push(`anullsrc=r=48000:cl=stereo,atrim=0:${s.dur}[a${i}]`);
  } else {
    const k = input(['-i', `${T}/clips/${s.clip}.mp4`]);
    const rate = s.rate ?? 1, hold = s.hold ?? 0, end = s.at + (s.dur - hold) * rate;
    fc.push(`[${k}:v]trim=${s.at}:${end},setpts=(PTS-STARTPTS)/${rate},fps=60,scale=1920:1080${hold ? `,tpad=stop_mode=clone:stop_duration=${hold}` : ''}${s.holdGray ? `,hue=s='if(gte(t,${s.dur - hold}),0.25,1)'` : ''},format=yuv420p${s.fadeIn ? `,fade=t=in:st=0:d=${s.fadeIn}` : ''}${s.fadeOut ? `,fade=t=out:st=${s.dur - s.fadeOut}:d=${s.fadeOut}` : ''}[v${i}]`);
    const stems = ['sfx', 'vo'].filter((st) => fs.existsSync(`${T}/clips/${s.clip}_${st}.wav`) && (s[st] ?? s.game ?? 1) > 0);
    if (stems.length) {
      const parts = stems.map((st) => {
        const a = input(['-i', `${T}/clips/${s.clip}_${st}.wav`]);
        fc.push(`[${a}:a]atrim=${s.at}:${end},asetpts=PTS-STARTPTS${rate !== 1 ? `,atempo=${1 / rate}` : ''},volume=${s[st] ?? s.game ?? 1}[a${i}${st}]`);
        return `[a${i}${st}]`;
      });
      fc.push(`${parts.join('')}amix=inputs=${parts.length}:normalize=0,apad,atrim=0:${s.dur},afade=t=in:d=0.04,afade=t=out:st=${Math.max(0, s.dur - 0.06)}:d=0.06[a${i}]`);
    } else fc.push(`anullsrc=r=48000:cl=stereo,atrim=0:${s.dur}[a${i}]`);
  }
  vlabels.push(`[v${i}]`); alabels.push(`[a${i}]`);
});
fc.push(`${vlabels.map((v, i) => v + alabels[i]).join('')}concat=n=${SEGMENTS.segments.length}:v=1:a=1[vcat][game]`);

// --- title cards: a quick scale-down slam, hold, fade out
let vcur = '[vcat]';
SEGMENTS.cards.forEach((c, i) => {
  const k = input(['-loop', '1', '-t', String(c.dur), '-framerate', '60', '-i', `${T}/cards/${c.card}.png`]);
  const s = c.scale ?? 1;
  fc.push(`[${k}:v]format=rgba,scale=w='trunc(1920*${s}*(1+0.35*max(0,1-t/0.14))/2)*2':h=-2:eval=frame,fade=t=out:st=${c.dur - 0.2}:d=0.2:alpha=1,setpts=PTS-STARTPTS+${c.at}/TB[c${i}]`);
  fc.push(`${vcur}[c${i}]overlay=x=(W-w)/2:y=(H-h)/2+${c.y ?? 0}:eof_action=pass:enable='between(t,${c.at},${c.at + c.dur})'[vc${i}]`);
  vcur = `[vc${i}]`;
});
fc.push(`${vcur}eq=contrast=1.06:saturation=1.08,vignette=PI/5,fade=t=out:st=${total - 1.2}:d=1.2,format=yuv420p[vout]`);

// --- narration (also the ducking key)
const nar = SEGMENTS.narration.map((n, i) => {
  const k = input(['-i', `${T}/vo/${SEGMENTS.voDir ?? 'takes'}/${n.take}.mp3`]);
  fc.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${n.gain ?? 1.6},adelay=${Math.round(n.at * 1000)}:all=1[n${i}]`);
  return `[n${i}]`;
});
fc.push(`${nar.join('')}amix=inputs=${nar.length}:normalize=0,apad,atrim=0:${total},asplit=3[narr][duckkey][duckkey2]`);

// --- one-shots (ElevenLabs SFX and announcer clips)
const fx = SEGMENTS.sfx.map((s, i) => {
  const k = input(['-i', s.file.startsWith('vo:') ? `${ROOT}/public/audio/vo/${s.file.slice(3)}.mp3` : `${T}/sfx/${s.file}.mp3`]);
  fc.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${s.gain ?? 1},adelay=${Math.round(s.at * 1000)}:all=1[f${i}]`);
  return `[f${i}]`;
});
fc.push(`${fx.join('')}amix=inputs=${fx.length}:normalize=0,apad,atrim=0:${total}[fx]`);

// --- music: starts `from` into the track, rides under the narration
const m = SEGMENTS.music;
const mk = input(['-i', `${ROOT}/public/audio/arena-music.mp3`]);
fc.push(`[${mk}:a]atrim=${m.from}:${m.from + total},asetpts=PTS-STARTPTS,aresample=48000,volume='${m.volume}':eval=frame,afade=t=in:d=${m.fadeIn},afade=t=out:st=${total - m.fadeOut}:d=${m.fadeOut}[mus0]`);
fc.push(`[mus0][duckkey]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=400[mus]`);
fc.push(`[game][duckkey2]sidechaincompress=threshold=0.03:ratio=3:attack=15:release=300[gamed]`);
fc.push(`[mus][gamed][narr][fx]amix=inputs=4:normalize=0,alimiter=limit=0.95,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`);

const args = ['-y', ...inputs, '-filter_complex', fc.join(';\n'), '-map', '[vout]', '-map', '[aout]',
  '-t', String(total), '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', '60',
  '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', OUT];
fs.writeFileSync(`${T}/out/filter.txt`, fc.join(';\n'));
console.log(`total ${total.toFixed(2)}s, ${inputs.filter((a) => a === '-i').length} inputs`);
const r = spawnSync(FFMPEG, args, { stdio: ['ignore', 'inherit', 'pipe'], maxBuffer: 1 << 26 });
const err = r.stderr.toString();
console.log(r.status === 0 ? `ok ${OUT}` : err.split('\n').slice(-25).join('\n'));
