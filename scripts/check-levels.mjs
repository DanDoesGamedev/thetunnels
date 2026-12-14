// Every walkable tile must sit inside a fully clear 2x2 block, so player and monster can always squeeze past.
// Spikes (^), sharp rock (v) and solid rock (#) count as blocked. Run: node scripts/check-levels.mjs
import { readFileSync } from 'node:fs';
const levels = JSON.parse(readFileSync('data/levels.json', 'utf8'));
const blocked = new Set(['#', 'v', '^']);
const errors = [];
function check(name, rows) {
  const H = rows.length, W = rows[0].length, ok = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !blocked.has(rows[y][x]);
  for (let y = 0; y < H; y++) {
    if (rows[y].length !== W) errors.push(`${name}: row ${y} has length ${rows[y].length}, expected ${W}`);
    for (let x = 0; x < W; x++) {
      if (!ok(x, y)) continue;
      let clear = false;
      for (const [ox, oy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) if (ok(x + ox, y + oy) && ok(x + ox + 1, y + oy) && ok(x + ox, y + oy + 1) && ok(x + ox + 1, y + oy + 1)) clear = true;
      if (!clear) errors.push(`${name}: tile (${x},${y}) '${rows[y][x]}' is in a gap narrower than 2 tiles`);
    }
  }
}
for (const l of levels) { check(l.name, l.map); if (l.under) check(l.name + ' (under)', l.under); }
if (errors.length) { console.error(errors.slice(0, 25).join('\n')); if (errors.length > 25) console.error(`...and ${errors.length - 25} more`); process.exit(1); }
console.log(`levels OK: ${levels.length} levels, all passages at least 2 tiles wide`);
