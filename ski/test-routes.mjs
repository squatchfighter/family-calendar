// node ski/test-routes.mjs <status.json> : tries the way home from places all over the resort.
import { readFileSync } from 'node:fs';
import '../site/ski/router.js';
const R = globalThis.SkiRouter;
const map = JSON.parse(readFileSync(new URL('../site/ski/map.json', import.meta.url))), st = JSON.parse(readFileSync(process.argv[2]));
const net = R.build(map), idx = R.index(st), goal = map.lifts.findIndex(l => l.n === 'Grand Massif Express');
const T = { 'Tête des Saix top': [46.0307, 6.6965], 'Grandes Platières top': [45.9846, 6.7226], 'Flaine forum': [46.0059, 6.6925], 'Les Carroz Kédeuze bottom': null, 'Morillon Sairon top': [46.0403, 6.6680], 'Morillon Esserts': [46.0655, 6.6728], 'Dahu middle': [46.0400, 6.7035], 'Molliets': [46.0222, 6.6717], 'Lac de Vernant': [46.0215, 6.6995], 'Samoëns 1600': [46.0540, 6.6990], 'Aup de Véran top': [45.9835, 6.6920], 'Gers': [46.0200, 6.7300], 'Chariande bottom': [46.0503, 6.7003], 'village': [46.083, 6.726] };
T['Les Carroz Kédeuze bottom'] = map.lifts.find(l => l.n === 'Kédeuze' && l.t === 'gondola').c[0].slice(0, 2);
for (const max of [2, 4]) for (const [n, from] of Object.entries(T)) {
  const t0 = performance.now(), r = R.route(map, net, { from, idx, goal, minutes: 13 * 60, max });
  console.log(`${n} (max ${max}):`, r.ok ? `${Math.round(r.minutes)} min, hardest ${r.hardest}: ` + r.steps.map(s => s.t === 'ski' ? `${s.d}:${s.n || '(unnamed)'} ${Math.round(s.L)}m` : s.t === 'walk' ? `walk ${Math.round(s.L)}m` : `[${s.n}${s.t === 'down' ? ' down' : ''}]`).join(' > ') : 'NO: ' + r.why, Math.round(performance.now() - t0) + 'ms');
}
