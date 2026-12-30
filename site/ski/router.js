// Finds the quickest way back to the gondola using only lifts and trails the resort lists as open.
// Works in the browser and in Node (for the tests).
(function (make) { globalThis.SkiRouter = make(); })(function () {
  'use strict';
  const COS = Math.cos(46.04 * Math.PI / 180);
  const dist = (a, b) => Math.hypot((a[1] - b[1]) * 111320 * COS, (a[0] - b[0]) * 110570);
  const RANK = { V: 1, B: 2, R: 3, N: 4, F: 9, '': 2 };
  // Metres per second, on the careful side for a family.
  const SPEED = { V: 3.5, B: 4.5, R: 4.5, N: 3.5, '': 3, F: 2 };
  const LIFT_SPEED = { gondola: 5, chair_lift: 3.5, platter: 2.8, drag_lift: 2.8, magic_carpet: 0.7 };
  const WAIT = 240;                      // seconds in line at each lift (holiday week guess)
  const RUSH = 60;                       // the same with hardly any line, seconds
  const SWITCH = 75;                     // what changing to another named trail counts for, seconds
  const TIGHT = 10;                      // a lift this close to its last ride, minutes, loses to one beside it that runs longer
  const UNLISTED_MAX = 420;              // longest unnamed link the route may use, metres

  // --- status ---------------------------------------------------------------
  // o open, c closed, p partly open or with conditions, r reserved, s opening expected, u not in the resort's list
  const stripAcc = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const keyOf = x => stripAcc(x.sector + '|' + x.type + '|' + x.name);
  function index(status) { const m = new Map(); if (status) for (const x of [...status.lifts, ...status.trails]) m.set(keyOf(x), x); return m; }
  function one(x) {
    if (!x) return 'u';
    if (x.state === 'P') return 's';
    if (x.state !== 'O') return 'c';
    if (x.msg && /r[ée]serv/i.test(x.msg)) return 'r';
    if (x.msg && /jusqu/i.test(x.msg)) return 'p';
    return 'o';
  }
  function stateOf(keys, idx) {
    if (!keys || !keys.length) return 'u';
    const s = [...new Set(keys.map(k => one(idx.get(k))))];
    if (s.length === 1) return s[0];
    if (s.includes('o') || s.includes('p')) return 'p';
    return s.includes('s') ? 's' : s[0];
  }
  const mins = t => { const m = /^(\d\d):(\d\d)$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };

  // --- network --------------------------------------------------------------
  function build(map) {
    const nodes = [], id = new Map(), edges = [];
    const node = (p, own) => { const k = p[0] + ',' + p[1]; let i = id.get(k); if (i === undefined) { i = nodes.length; id.set(k, i); nodes.push({ p, ways: new Set() }); edges.push([]); } if (own) nodes[i].ways.add(own); return i; };
    map.ways.forEach((w, wi) => {
      const n = w.c.map(p => node(p, 'w' + wi));
      for (let i = 1; i < n.length; i++) {
        const L = dist(w.c[i - 1], w.c[i]), e = { t: 'ski', w: wi, L };
        edges[n[i - 1]].push({ to: n[i], ...e });
        if (w.w2) edges[n[i]].push({ to: n[i - 1], ...e, back: true });
      }
    });
    const trailNodes = nodes.map((_, i) => i);
    map.lifts.forEach((l, li) => {
      const a = nodes.length; nodes.push({ p: l.c[0], ways: new Set(), lift: li, end: 'bottom' }); edges.push([]);
      const b = nodes.length; nodes.push({ p: l.c[l.c.length - 1], ways: new Set(), lift: li, end: 'top' }); edges.push([]);
      l.a = a; l.b = b;
      edges[a].push({ to: b, t: 'lift', l: li, L: l.L });
      if (l.dn) edges[b].push({ to: a, t: 'down', l: li, L: l.L });
    });
    // Short walks or slides between things that nearly touch on the map.
    const near = (p, r) => trailNodes.filter(i => Math.abs(nodes[i].p[0] - p[0]) < r / 1e5 && dist(nodes[i].p, p) <= r);
    const climb = (a, b) => (b[2] ?? 0) - (a[2] ?? 0);
    const link = (i, j) => { const L = dist(nodes[i].p, nodes[j].p); if (climb(nodes[i].p, nodes[j].p) <= Math.max(5, L * 0.08)) edges[i].push({ to: j, t: 'walk', L }); };
    map.lifts.forEach(l => {
      for (const i of near(l.c[0], 110)) { link(i, l.a); }
      for (const i of near(l.c[l.c.length - 1], 110)) { link(l.b, i); link(i, l.b); }
      for (const m of map.lifts) if (m !== l) for (const [x, y] of [[l.a, m.a], [l.b, m.a], [l.b, m.b]]) if (dist(nodes[x].p, nodes[y].p) < 160) link(x, y);
    });
    map.ways.forEach((w, wi) => {
      const e = id.get(w.c[w.c.length - 1][0] + ',' + w.c[w.c.length - 1][1]);
      for (const j of near(nodes[e].p, 45)) if (!nodes[j].ways.has('w' + wi)) link(e, j);
      const s = id.get(w.c[0][0] + ',' + w.c[0][1]);
      for (const j of near(nodes[s].p, 45)) if (!nodes[j].ways.has('w' + wi)) link(j, s);
    });
    return { nodes, edges, trailNodes };
  }

  // Nearest point of any line; used to say where a phone is.
  function nearest(map, p, filter) {
    let best = null;
    const scan = (arr, kind) => arr.forEach((w, wi) => {
      if (filter && !filter(w, kind)) return;
      for (let i = 1; i < w.c.length; i++) {
        const a = w.c[i - 1], b = w.c[i], ax = (a[1] - p[1]) * 111320 * COS, ay = (a[0] - p[0]) * 110570, bx = (b[1] - p[1]) * 111320 * COS, by = (b[0] - p[0]) * 110570;
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (!best || d < best.d) best = { d, kind, i: wi, seg: i, t, z: a[2] != null && b[2] != null ? a[2] + t * (b[2] - a[2]) : null };
      }
    });
    scan(map.ways, 'way'); scan(map.lifts, 'lift');
    return best;
  }

  // opts: { from:[lat,lon], idx, goal: lift index, minutes: minutes after midnight, max: 1..4, ignoreHours, rush: hardly any line at the lifts, for when time is nearly up }
  function route(map, net, opts) {
    if (opts.all || opts.toLifts) opts = { ...opts, plain: true };
    const { nodes, edges } = net, N = nodes.length, idx = opts.idx, max = opts.max || 4;
    const wState = map.ways.map(w => stateOf(w.k, idx)), lState = map.lifts.map(l => stateOf(l.k, idx));
    const lInfo = map.lifts.map(l => l.k.map(k => idx.get(k)).find(Boolean));
    // "shut" draws the usual way as if today's lifts still ran, counting those that already stopped for the day.
    if (opts.shut) lInfo.forEach((x, i) => { if (x && lState[i] === 'c' && mins(x.to) != null && opts.minutes >= mins(x.to) - 5) lState[i] = 'o'; });
    const goal = opts.all || opts.toLifts ? -1 : opts.bottom ? map.lifts[opts.goal].a : map.lifts[opts.goal].b;
    const cost = new Float64Array(N).fill(Infinity), time = new Float64Array(N).fill(Infinity), prev = new Array(N).fill(null), done = new Uint8Array(N), on = new Array(N).fill(''), far = new Float64Array(N);
    const near = nearest(map, opts.from), fromZ = opts.z ?? (near && near.d < 60 ? near.z : null);
    const reach = Math.max(120, Math.min(600, (near ? near.d : 1e9) + 80));
    const starts = [];
    for (let i = 0; i < N; i++) {
      const d = dist(nodes[i].p, opts.from); if (d > reach) continue;
      const up = fromZ != null && nodes[i].p[2] != null ? nodes[i].p[2] - fromZ : 0;
      if (up > Math.max(8, d * 0.1)) continue;
      const t = d / 0.9 + Math.max(0, up) * 12;
      cost[i] = t * 1.5; time[i] = t; starts.push(i); prev[i] = { from: -1, e: { t: 'start', L: d } };
    }
    if (!starts.length) return { ok: false, why: 'far', near };
    // Where a phone sits between two trail points, the next point downhill is the natural start.
    if (near && near.kind === 'way' && near.d < 45) {
      const w = map.ways[near.i], j = nodes.findIndex(n => n.p === w.c[near.seg] || (n.p[0] === w.c[near.seg][0] && n.p[1] === w.c[near.seg][1]));
      if (j >= 0) { const L = dist(w.c[near.seg], opts.from), t = L / SPEED[w.d]; if (t < cost[j]) { cost[j] = t; time[j] = t; prev[j] = { from: -1, e: { t: 'ski', w: near.i, L, first: true } }; on[j] = w.n || ''; far[j] = 100; } }
    }
    let late = false;
    const heap = []; // [cost, node], smallest on top; outdated entries are skipped when they come up
    const push = (c, n) => { let i = heap.push([c, n]) - 1; while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } };
    const pop = () => { const top = heap[0], end = heap.pop(); if (heap.length) { heap[0] = end; for (let i = 0; ;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[i][0] <= heap[k][0]) break; [heap[k], heap[i]] = [heap[i], heap[k]]; i = k; } } return top; };
    for (let i = 0; i < N; i++) if (cost[i] < Infinity) push(cost[i], i);
    while (heap.length) {
      const [, u] = pop(); if (done[u]) continue;
      if (u === goal) break;
      done[u] = 1;
      for (const e of edges[u]) {
        let dt, dc, nm = e.t === 'ski' ? map.ways[e.w].n || on[u] : e.t === 'walk' ? on[u] : '';
        if (e.t === 'ski') {
          const w = map.ways[e.w], s = wState[e.w], r = RANK[w.d];
          if (s === 'u') { if (w.L > UNLISTED_MAX || w.d === 'F' || r > max) continue; } else if (s !== 'o' || r > max) continue;
          dt = e.L / (e.back ? 1 : SPEED[w.d]); dc = dt * (s === 'u' ? 1.6 : r === 4 ? 2.2 : r === 3 ? 1.25 : 1) * (opts.favor && w.n === opts.favor ? 0.45 : 1);
          if (!opts.plain && on[u] && nm !== on[u] && far[u] > 60) dc += SWITCH; // the first metres off a lift don't count
        } else if (e.t === 'walk') { dt = e.L / 0.9; dc = dt * 1.6 + (!opts.plain && e.L > 40 ? SWITCH : 0); }
        else {
          if (e.t === 'down' && (e.l !== opts.goal || opts.bottom) && !opts.downloads) continue;
          if (lState[e.l] !== 'o' || (opts.noDrag && /^(platter|drag_lift)$/.test(map.lifts[e.l].t))) continue;
          const inf = lInfo[e.l], arrive = opts.minutes + time[u] / 60;
          const line = opts.rush ? RUSH : WAIT; let wait = line, tight = 0;
          if (!opts.ignoreHours && inf) { const to = mins(inf.to), fr = mins(inf.from); if (to != null && arrive > to - (opts.rush ? 0 : 2)) { late = true; continue; } if (to != null && !opts.plain && arrive > to - TIGHT && e.l !== opts.goal) tight = 240; if (fr != null && arrive < fr) wait = Math.max(line, (fr - arrive) * 60); }
          dt = wait + e.L / LIFT_SPEED[map.lifts[e.l].t]; dc = dt + 60 + tight + (e.l === opts.shy ? 300 : 0); // a lift they'd rather skip, still used when nothing else goes
        }
        const c = cost[u] + dc; if (c < cost[e.to]) { push(c, e.to); cost[e.to] = c; time[e.to] = time[u] + dt; on[e.to] = nm; far[e.to] = nm && nm === on[u] ? far[u] + (e.t === 'ski' ? e.L : 0) : e.L; prev[e.to] = { from: u, e }; }
      }
    }
    if (opts.toLifts) return { ok: true, lifts: map.lifts.map((l, i) => ({ i, minutes: time[l.a] / 60, cost: cost[l.a] })).filter(x => x.cost < Infinity && lState[x.i] === 'o').sort((a, b) => a.cost - b.cost) };
    // The way to a place beside the trails, such as a restaurant: the best point close by, then a short walk.
    const to = p => { let b = null; for (let i = 0; i < N; i++) if (cost[i] < Infinity) { const d = dist(nodes[i].p, p); if (d < 160 && (!b || cost[i] + d * 2 < b.c)) b = { i, d, c: cost[i] + d * 2 }; } if (!b) return null; const t = trace(b.i); return { ...t, node: b.i, walk: b.d, minutes: t.minutes + b.d / 54, line: [...t.line, p], m: t.line.reduce((a, q, i, l) => i ? a + dist(l[i - 1], q) : 0, 0) + b.d }; };
    // The way to a spot on the slopes, such as where someone was last seen: the reachable trail point closest to it.
    const closest = p => { let b = null; for (let i = 0; i < N; i++) if (cost[i] < Infinity) { const d = dist(nodes[i].p, p); if (!b || d < b.d) b = { i, d }; } return b; };
    const toSpot = (p, slack) => { const n = closest(p); if (!n) return null; let b = n, c = Infinity; for (let i = 0; i < N; i++) if (cost[i] < Infinity) { const d = dist(nodes[i].p, p), v = cost[i] + d * 5; if (d <= n.d + slack && v < c) { c = v; b = { i, d }; } } const t = trace(b.i); return { ...t, node: b.i, end: nodes[b.i].p, d: b.d, m: t.line.reduce((a, q, i, l) => i ? a + dist(l[i - 1], q) : 0, 0) }; };
    if (opts.all) return { ok: true, near, late, to, closest, toSpot, trails: reachable(map, net, wState, near, cost, time, prev, trace) };
    if (cost[goal] === Infinity) return { ok: false, why: late ? 'late' : 'none', near };
    return { ok: true, ...trace(goal), near };

    function trace(end) {
    const path = []; for (let i = end; i >= 0;) { const p = prev[i]; path.push({ node: i, ...p }); i = p.from; }
    path.reverse();
    const steps = [], line = [[opts.from[0], opts.from[1]]];
    let hardest = 0;
    for (const { node, e } of path) {
      const p = nodes[node].p, last = steps[steps.length - 1];
      if (e.t === 'lift' || e.t === 'down') {
        const l = map.lifts[e.l], c = e.t === 'lift' ? l.c : [...l.c].reverse();
        steps.push({ t: e.t, l: e.l, n: l.n, L: e.L, to: lInfo[e.l] && lInfo[e.l].to, at: opts.minutes + time[prev[node].from] / 60, line: c }); line.push(...c);
      } else if (e.t === 'ski') {
        const w = map.ways[e.w]; hardest = Math.max(hardest, RANK[w.d]);
        if (last && last.t === 'ski' && last.n === w.n && last.d === w.d) { last.L += e.L; last.line.push(p); }
        else steps.push({ t: 'ski', w: e.w, n: w.n, d: w.d, unlisted: wState[e.w] === 'u', L: e.L, line: [line[line.length - 1], p] });
        line.push(p);
      } else { if (last && last.t === 'walk') { last.L += e.L; last.line.push(p); } else steps.push({ t: 'walk', L: e.L, line: [line[line.length - 1], p] }); line.push(p); }
    }
    return { steps: tidy(steps), line, minutes: time[end] / 60, hardest };
    }
  }

  // Fewer changes of trail are easier to follow than the last minute saved.
  function simple(map, net, opts) {
    const quick = route(map, net, { ...opts, plain: true }); if (!quick.ok) return quick; // the quickest way can still make a last ride
    // Changing trail costs about two minutes of patience, a walk one, and a last ride with little time left counts as well.
    const turns = r => { let c = 0, l = ''; for (const s of r.steps) { if (s.t === 'lift') l = ''; else if (s.t === 'walk') c += 0.5; else if (s.n) { if (l && l !== s.n) c++; l = s.n; } } return c; };
    const tight = r => r.steps.some(s => s.t === 'lift' && s.to && s.l !== opts.goal && s.at > mins(s.to) - TIGHT) ? 4 : 0;
    const score = r => r.minutes + 2 * turns(r) + 3 * r.hardest + tight(r) + (r.steps.some(s => s.t === 'lift' && s.l === opts.shy) ? 6 : 0) - (r.favor && r.favor === opts.keep ? 2 : 0), here = quick.near && quick.near.kind === 'way' && map.ways[quick.near.i].n;
    let best = quick; const take = r => { if (r.ok && r.hardest <= quick.hardest && score(r) < score(best)) best = r; }; const calm = route(map, net, opts); take(calm);
    for (const n of new Set([opts.keep, here, ...[...quick.steps, ...(calm.steps || [])].filter(x => x.t === 'ski').map(x => x.n)])) if (n) { const r = route(map, net, { ...opts, favor: n }); r.favor = n; take(r); }
    return best;
  }
  // Which points still have an open way to the top of a gondola down. Walks the network backwards from there.
  function homeward(map, net, idx, goal, noDrag) {
    const { nodes, edges } = net, back = nodes.map(() => []), ok = new Uint8Array(nodes.length);
    const w = map.ways.map(x => stateOf(x.k, idx)), l = map.lifts.map(x => stateOf(x.k, idx) === 'o' && !(noDrag && /^(platter|drag_lift)$/.test(x.t)));
    edges.forEach((es, u) => { for (const e of es) {
      if (e.t === 'ski') { const x = map.ways[e.w], s = w[e.w]; if (s === 'u' ? x.L > UNLISTED_MAX || x.d === 'F' : s !== 'o') continue; } else if (e.t === 'down') continue; else if (e.t === 'lift' && !l[e.l]) continue;
      back[e.to].push(u);
    } });
    const q = [map.lifts[goal].b]; ok[q[0]] = 1; while (q.length) for (const u of back[q.pop()]) if (!ok[u]) { ok[u] = 1; q.push(u); }
    return ok;
  }
  const endOf = (map, ways) => ways.map(i => map.ways[i].c.at(-1)).sort((a, b) => (a[2] ?? 0) - (b[2] ?? 0))[0];
  const nodeAt = (net, p) => net.nodes.findIndex(n => n.lift === undefined && n.p[0] === p[0] && n.p[1] === p[1]);

  // Every open named trail that can be reached on open lifts and trails, quickest first.
  // The way in is the quickest point in the upper third of the trail.
  function reachable(map, net, wState, near, cost, time, prev, trace) {
    const g = new Map(), at = new Map(); net.nodes.forEach((n, i) => { if (n.lift === undefined) at.set(n.p[0] + ',' + n.p[1], i); });
    map.ways.forEach((w, i) => { if (w.n && RANK[w.d] <= 4 && w.d && w.k.length && wState[i] === 'o') { const k = w.k[0]; g.has(k) ? g.get(k).push(i) : g.set(k, [i]); } });
    const out = [], on = near && near.kind === 'way' && near.d < 45 ? map.ways[near.i].k[0] : null;
    for (const [key, ways] of g) {
      const z = ways.flatMap(i => map.ways[i].c.map(p => p[2] ?? 0)), hi = Math.max(...z), cut = hi - Math.max(8, (hi - Math.min(...z)) / 3);
      let best = -1; for (const i of ways) for (const p of map.ways[i].c) { if ((p[2] ?? 0) < cut) continue; const j = at.get(p[0] + ',' + p[1]); if (j !== undefined && cost[j] < Infinity && (best < 0 || cost[j] < cost[best])) best = j; }
      if (best < 0) continue;
      const w = map.ways[ways[0]], t = trace(best);
      // The last bit of the way in can already be the trail itself.
      while (t.steps.length > 1 && t.steps.at(-1).t === 'ski' && t.steps.at(-1).n === w.n) t.steps.pop();
      out.push({ key, ways, n: w.n, d: w.d, on: key === on, minutes: t.minutes, m: t.line.reduce((a, p, i, l) => i ? a + dist(l[i - 1], p) : 0, 0), steps: t.steps, line: t.line, hardest: t.hardest, L: ways.reduce((a, i) => a + map.ways[i].L, 0) });
    }
    return out.sort((a, b) => a.minutes - b.minutes);
  }
  // Drop tiny steps nobody would notice and join trails that a tiny step split in two.
  function tidy(steps) {
    const out = [];
    for (const s of steps) {
      const small = (s.t === 'walk' && s.L < 60) || (s.t === 'ski' && s.L < (s.n ? 80 : 90) && out.length);
      const last = out[out.length - 1];
      if (small) { if (last && last.t !== 'lift' && last.t !== 'down') last.L += s.L; continue; }
      if (last && s.t === 'ski' && last.t === 'ski' && last.n === s.n && last.d === s.d) { last.L += s.L; last.line = last.line.concat(s.line); continue; }
      out.push(s);
    }
    if (out.length > 1 && out[0].t === 'ski' && out[1].t === 'ski' && out[0].L < 60) out.shift();
    return out;
  }
  return { build, simple, homeward, endOf, nodeAt, route, nearest, stateOf, index, keyOf, dist, RANK, mins };
});
