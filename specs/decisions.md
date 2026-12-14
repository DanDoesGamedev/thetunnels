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
