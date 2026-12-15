# Decisions (append-only)

Newest at the bottom. Never edit an old entry; add a new one that supersedes it.

| Date | Decision | Why | Supersedes |
|---|---|---|---|
| YYYY-MM-DD | | | |
| 2026-12-14 | Creatures are rows in data/creatures.json with a `traits` list (freezeWhenLit, hearsNoise, drawnToLight, fleeWhenLit); logic reads traits | New creatures/combos stay data-only (#2) | |
| 2026-12-14 | Torch aims at mouse on desktop (falls back to move direction after 3s idle); touch uses drag-stick + Torch button, aim = move direction | Phone has no pointer to aim with | |
| 2026-12-14 | Desktop-only limitation: none known; touch aim is move direction only | Mobile check at 390x844 done, no sideways scroll | |
| 2026-12-14 | Shipped MVP as v1.0 `live`: 3 hand-made corridors, 4 creatures, diary, battery. Sprint/push/throw (#3), noise trails (#4), procedural corridors (#5), creature combos (#2) stay open | One issue = one thing | |
| 2026-12-14 | Audio is synthesised with WebAudio (audio.js), no files; creature voices are `sound.voice` rows, music is `levels[].music`; settings in localStorage `tunnels.settings` | No downloadable assets from this environment; recorded audio tracked in #14 | |
| 2026-12-14 | Audio can't be heard in headless tests, so it was checked for errors only, not by ear | Needs Dan's ears for balance | |
| 2026-12-14 | Creature look is a `shape` row in creatures.json mapped to a canvas draw function; cave textures are pre-rendered per level with a seeded hash (no image files) | Distinct silhouettes in the dark, zero assets | |
| 2026-12-14 | Added dev flags `?nofog` and `?level=N` | Lets us screenshot and test levels | |
| 2026-12-14 | Noise is a list of timed events (x, y, radius); hearsNoise creatures walk to the nearest audible event. Floors are rows in data/floors.json (noise, speed, snap). Monster alerts emit noise events too | One mechanism for steps, snaps, splashes and calls | |
| 2026-12-14 | Fear rises with nearest-creature proximity; drives breathing and a `knowsWhenScared` trait (creature row comes in phase 5) | Fear meter + fear-only hunter | |
| 2026-12-14 | Sprint = hold Shift (touch: Run button), x1.55 speed, drains stamina, locks until 30%; each step is 2.4x louder | Noise tradeoff for speed | |
| 2026-12-14 | Remapping rebinds an action to a single key (conflicts steal the key), saved in localStorage `tunnels.keys`; touch controls fixed | Simplest model that avoids double-binding | |
| 2026-12-14 | Health is 2 hits (data: healthMax). First creature hit drops "remains" (arm/leg/chunk); every eater within 8 tiles goes to devour them (5s) and ignores the player, so no insta-gank. Second hit kills. Wound resets each new level ("you patch yourself up") | Matches Dan's brief; no heal pickup yet | |
| 2026-12-14 | Hazards are map chars in data/hazards.json: `^` spikes (floor) and `v` sharp rock (solid wall). Touch = one hit, bounce away, loud noise, chat quip, no remains | Environmental damage per brief | |
| 2026-12-14 | Wounded players drip blood; `smellsBlood` creatures (Hound) sense you from 9 tiles. Moth has `eats:false` (drains battery instead of feeding) | Blood detection per brief | |
| 2026-12-14 | New creatures are data rows (traits: drainsTorch, dimsTorch, roamsRandomly, relentless, knowsWhenScared, bloodOnly, amphibious). Timed spawns are `levels[].timed` rows. Added level 4 "The Hollow Dark" to exercise them | Phase 5 enemies, no per-monster code except shapes/voices | |
| 2026-12-14 | Library (Monsters/Environment tabs) is on the title/pause overlay; a monster is "studied" only once seen AND its diary page read; progress in localStorage `tunnels.library` | Matches Dan's brief | |
| 2026-12-14 | Water: deep `w` tiles dive to a second map (`levels[].under`) with an O2 meter; `x` surfaces, `o` refills air; surface things are swapped out and fade. Long levels 5-7 are generated mazes saved as plain level data (3-wide-block cells), two with a rock divider crossed only by the swim | One mechanism, data-driven; generator is not shipped | |
| 2026-12-14 | Version bumped to 1.1 (live) with phases 1-6 | Features since 1.0 | |
| 2026-12-14 | Breathing = inhale/exhale cycles driven by one smoothed `panic` value (fear, sprint, exhaustion, wound, low air); same cycle drives the chest animation. Constants in tunables.json `breath` | Dan: breathing wasn't realistic or synced to panic. Still synthesised and unheard by me; tune by ear | |
| 2026-12-14 | Damage border pulses on each ECG beep (tunables damageBorder*), plus a flash on each hit | Dan: pulsing red border when damaged | |
| 2026-12-14 | Speed rule: sprint (5.27) beats every monster by a 10% margin; walking (3.4) beats most (only Clicker 3.6 and Dread 3.5 are faster); swimming beats amphibious monsters. Enforced by scripts/check-balance.mjs via `npm test` in CI | Dan: player always faster when sprinting, faster than most when walking | |
| 2026-12-14 | Every passage is at least 2 tiles wide (player 0.56 + monster 0.6 fits). Enforced by scripts/check-levels.mjs in `npm test`; hand-made 1-tile gaps were widened | Dan: corridors and entries must let player and monster squeeze past | |
- Mothrit (#30): never stops; reflects heading off walls; chases torch beam, else orbits rare wall lights (`lights` per level, only on Mothrit levels); drain has 1.4s cooldown then bounces away. Checked desktop and 390x844 touch, no sideways scroll.
| 2026-12-14 | Touch: Pause button (top, beside Quit), visible stick ring+knob, one finger steers (extra touches ignored), auto-pause when tab hidden, controls only shown while playing; landscape gets smaller buttons and a compact menu; safe-area insets on DOM buttons | Touch had no way to pause and the stick was invisible; 2nd finger hijacked it | |
- Touch/landscape: checked 390x844 and 844x390. Canvas HUD (meters) ignores safe-area insets, so a notch could clip it in landscape; touch aim is still move direction only.

| 2026-12-15 | Retrying a level restores the battery you entered it with; pickups/diary pages/wall torches get an icon and a close-range label. Checked 390x844 touch, no sideways scroll | Dan: torch should refresh on restart; unlabelled wall torch confused him | |
