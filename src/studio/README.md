# Move Studio

Open **Move Studio · Create your moves** on the first ChiArena menu. You can also run `npm run studio` to open it directly.

## Make your first move

1. Give it a name. Pick Fire, Water, Earth or Air, then Move, Ultimate or Killing animation.
2. Leave the gameplay template on **None · my effects only** to build the whole attack yourself, or pick a template and press **Start from template poses** to borrow its behavior. The sentence under the dropdown spells out everything the chosen template does on its own.
3. Click a diamond in the timeline, or scrub to a new time. Select a joint dot on the fighter and drag a rotation ring. All 11 existing joints support rotation on all three axes; the sliders and number boxes offer exact control. Changes create pose keys automatically.
4. Move between keys to build the motion. Use **Mirror pose**, **Copy pose**, **Paste pose**, **Undo** and **Redo** to save work.
5. Pick an effect from any element and press **Add effect to timeline**. The library includes all 33 combat ability presets, 12 assassination effect presets and 4 dodge auras. Set start/end times and size. Set start/stop positions with numbers, or press **Drag start in 3D / Drag stop in 3D** and drag an axis arrow. Tick **Deal damage where this effect travels** to give that effect a real hitbox; a red wireframe sphere shows it in the preview and the timeline track turns red. Select a joint again to return to posing.
6. Press **Play**. Slow down to quarter speed or scrub to inspect contact. Orange HIT marks the gameplay release time.
7. Press **Save to game**. In Arena Duel or Castle Invasion's character selection, select the element and equip the named move in its slot. Ultimates use Q and the ultimate meter. A saved killing animation becomes that element's active invasion finisher; use F when the normal execution prompt is available.

## Killing animations

Choose a built-in **Finisher template** and press **Start from template poses** to seed both actors, or pose from scratch. These are editable joint-pose approximations of the cinematic; built-in contact solving and camera choreography are not imported. Select **Target fighter** to animate the victim as well as the attacker. Both have their own full set of pose keys and position offsets. Target positions use the attacker's coordinate frame. Finisher duration and contact time are respected by the invasion simulation. One custom finisher is active per element. **Disable in game** restores the built-in behavior while keeping your creation editable.

## Coordinates and scope

X is sideways, Y is height, and negative Z is forward. Joint rotations are in degrees in the interface. Effect motion follows a straight line between its start and stop offsets. One-shot effects are retimed across the clip; particle details can vary on replay.

This editor authors the current 11-joint rig, not individual fingers, wrists or facial bones. Pose offsets are visual. An effect path is visual too **until you arm it** — an armed effect carries a swept sphere along the same line the preview draws, with its own radius, damage, poise damage, knockback and repeat interval. Armed hitboxes obey the normal rules: i-frames, blocking, parries, walls and height all apply, and the damage number shown is scaled like every other attack.

Projectile travel, dash movement, cost, cooldowns, statuses and sounds still come from the gameplay template, and a template also draws its own effects alongside your clips. Choose **None · my effects only** and none of that happens: no projectile, no release flash, no chi cost, nothing but the hitboxes you armed. New moves start there, and changing a move's element never silently swaps your template — if the template does not exist for the new element it falls back to **None** and says so. Channels and dashes retain their template's active behavior.

Saved creations live in this browser's local storage at this site's address. Use **Export file** to back up a move and **Import** to bring it to another browser/computer. Clear browser data and these local saves disappear. Exported files are validated before import. Up to 100 moves, 200 pose keys and 12 effect tracks per move are supported; duration is 0.2–10 seconds. An armed effect allows 0–200 damage with a 0.1–8 metre radius, and one move's armed effects may not total more than 400 damage.

## Verification

`npm run check:studio` covers interpolation, input validation, storage, ability registration, a real simulation cast, finisher assignment, deletion, and `tools/studio-hitbox-check.ts`: armed effects damaging in the real simulation, disarmed ones staying cosmetic, misses missing, repeat intervals holding, the damage limits, and the empty template adding no projectile, release or damage of its own. `npm run check:combat` runs existing combat regressions. `npm run build` validates TypeScript and the production bundle.


## Leg behavior

- **Grounded · planted stance**: use the grounded leg stance and block voluntary walking during the move. A dash template also stays in place in this mode. Knockback and gravity still work.
- **Walking · follow movement**: use the walking legs during grounded attacks while preserving your arms. This is the default for older saved moves.
- **Authored · use my leg animation**: preserve the hip and knee poses you made, including kicks. Normal movement is still permitted by the template.
- **Directional · face travel like a dash**: preserve your authored leg poses and face them toward travel, with the upper body retaining aim. On a dash template, hold a movement direction at release to dash that way (including diagonals); no direction uses aim. Direction is committed for that dash.

The mode is saved per move and applies to its entire combo. Paired killing animations always use their authored poses. The studio preview shows the authored poses; movement modes take effect during gameplay.

## Reuse edited attacks in a combo

**Repeat this edited move** appends an independent copy of the entire current timeline after a short transition. To combine different edits, save each attack first, select it under **Append a saved attack**, then press **Append selected attack**. Attacks must belong to the same element. The original **Duplicate** button still creates a separate library entry.

Copies include attacker and target poses, position keys, effects, and hit times. Scrub into the appended part to edit its poses. Each numbered hit has its own time and damage controls. Orange timeline markers show every hit. A transition gap blends the last pose into the next attack's first pose. Undo reverses an append.

One input runs the whole combat combo. Every numbered hit releases its source gameplay behavior, including projectile, melee, dash, and channel templates. One-shot chi costs are added and paid up front; channels also drain chi while active. Channel portions of a combo run automatically without holding the attack button. Their template's time/resource limits and the next hit can end them. Interruption, death, or a successful cancel stops the remaining attacks. No additional invulnerability is granted. The combo ends at its timeline duration, so keep enough time after a final channel/dash for the action you want.

Limits: 10 seconds, 16 attacks, 200 pose keys and 12 effects per combo. Combinations above 100 chi cannot be enabled. Finishers have one scripted execution contact and cannot be appended into a combat combo.
