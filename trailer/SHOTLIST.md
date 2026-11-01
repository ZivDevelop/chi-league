# Chi League trailer — recording shot list

Record these clips, drop them in `trailer/clips/` with the names below, and I'll assemble the 60s cut.

## Setup (once)

1. `npm run dev`, then open **http://localhost:5173/?trailer** in Chrome.
2. Press **F11** for fullscreen at 1920×1080. Browser zoom 100%.
3. Recorder settings: **OBS** (Display or Window capture), 1920×1080, **60 fps**, CQP 18 or a high bitrate, MKV or MP4. **Win+Alt+R** (Xbox Game Bar) works too.
4. Record **game audio on**: the combat SFX and crowd are useful. Leave music **off** (it starts off in trailer mode; **M** toggles it). I lay the music in the edit.
5. Start a career and use **Watch live** for gameplay clips, or **Play as a bender** where noted. Press **Space** to skip the pre-match show.

## Trailer hotkeys (the key card bottom-right hides with H)

| Key | Does |
|---|---|
| **H** | Clean mode: hides HUD, menus and this key card |
| **L** | Letterbox: auto (director's cinematic bars) → always on → always off |
| **M** | Music on/off |
| **[ / ]** | Crowd size: Mudpit (sparse) ↔ Grand Arena (packed) |
| **U** | Fire an ultimate now (whoever is closest to a foe), with the director's ultimate cam + slow-mo |
| **K** | Ring-out: launches the fighter nearest their back edge into the pool, with the splash cam + slow-mo |
| **N** | Jump to the **Element Clash**: the next round is the 1v1 decider and the duel ring rises |
| **J** | Hold slow-mo at 0.35x (press again to release) |
| **P** | Freeze frame (press again to resume) |

Camera tips: leave the camera on **Auto Director** (default; **C** cycles cameras). It cuts to cinematic angles on its own when U, K and N fire. Do 3–4 takes of each big moment; I'll pick the best frames. Start recording ~2s before you press, and stop ~3s after.

## Clips

| # | File | Length | How |
|---|---|---|---|
| 01 | `01_title_orbit` | 15s | Title screen, press **H**. Just the empty arena orbiting in the fog. Opening shot. |
| 02 | `02_mudpit_faceplant` | 10s ×3 takes | Watch live, **H**, press **[** three times (sparse Mudpit crowd). Press **K**. Want: a fighter flying into the pool. |
| 03 | `03_found_club` | 8s | **New Career** screen ("FOUND YOUR CLUB"): type a town name, flick the mascot dropdown and colours. HUD on. |
| 04 | `04_roster` | 6s | Team screen showing the 3 portraits. Slow mouse moves only. |
| 05 | `05_whiffs_rails` | 20s | Watch live, **H**, Mudpit crowd, **J** slow-mo. Let them brawl. Want rope-rail slams and missed shots. |
| 06 | `06_draft` | 5s | Transfers/market screen: scroll, click a bender. |
| 07 | `07_training` | 8s | A training mini-game being played. |
| 08 | `08_tactics` | 5s | Tactics/playbook screen: change a setting. |
| 09 | `09_press` | 5s | The press screen, or the pre-match show cards (don't skip them). |
| 10 | `10_play_fire` | 10s | **Play as a bender** (Fire if possible). Over-the-shoulder: hit someone with a primary. HUD on is fine (crosshair sells "you play"). |
| 11 | `11_hype_elements` | 60s+ | Watch live, **H**, press **]** to the Grand Arena crowd. Just let a good match run. I cut the best hit of each element: Lightning, Water Whip, Boulder Toss, Cyclone. |
| 12 | `12_ultimate` | 8s ×4 takes | Watch live, **H**, Grand Arena crowd, press **U**. Different teams/elements each take if possible. |
| 13 | `13_clash` | 15s ×2 takes | Watch live, **H**, Grand Arena crowd, press **N**. Record the ring rising and the orbit, then press **K** during the duel for the slow-mo splash. |
| 14 | `14_grand_wide` | 8s | Grand Arena crowd, **H**, **C** → *Broadcast* or *Sky Cam*. Wide shot with the crowd bouncing; press **U** for a cheer. |
| 15 | `15_endcard_bg` | 10s | Title screen, **H**, as background for the logo endcard (a second take of 01 is fine). |

Bonus, if easy: any genuinely funny moment (someone walking off the edge on their own, a whiffed ultimate). Name it `99_funny_*.mp4`.
