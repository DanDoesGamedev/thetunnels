// Player speed rules, read from data. Run: node scripts/check-balance.mjs
// 1) Sprinting must beat every monster (with a margin). 2) Walking must beat most monsters.
// 3) Swimming (no sprint) must still beat the amphibious monsters.
import { readFileSync } from 'node:fs';
const T = JSON.parse(readFileSync('data/tunables.json', 'utf8'));
const C = JSON.parse(readFileSync('data/creatures.json', 'utf8'));
const walk = T.playerSpeed, sprint = walk * T.sprintMult, swim = walk * T.swimMult, margin = 0.9;
const errors = [];
for (const c of C) {
  if (c.speed >= sprint * margin) errors.push(`${c.name} (${c.speed}) is not clearly slower than sprint (${sprint.toFixed(2)})`);
  if (c.traits?.includes('amphibious') && c.speed >= swim) errors.push(`${c.name} (${c.speed}) is not slower than swimming (${swim.toFixed(2)})`);
}
const faster = C.filter(c => c.speed > walk);
if (faster.length >= C.length / 2) errors.push(`${faster.length}/${C.length} monsters outrun walking; "most" must be slower`);
if (errors.length) { errors.forEach(e => console.error('balance: ' + e)); process.exit(1); }
console.log(`balance OK: walk ${walk}, sprint ${sprint.toFixed(2)}, swim ${swim.toFixed(2)}; faster than walking: ${faster.map(c => c.name).join(', ') || 'none'}`);
