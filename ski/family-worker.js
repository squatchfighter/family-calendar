import { DurableObject } from 'cloudflare:workers';
// Passes the family's last positions from their phones to a private view-only link.
// Names and positions arrive encrypted by the phones; this service can't read them.
// It keeps one latest entry per phone, clears them all at midnight (Paris), and writes no logs.
const EMOJI = ['\u{1FAC8}', ...'🦌🦊🐻🐼🐯🦁🐸🐵🐧🦄🐙🦖🦈🐺🦅🦉🐶🐱🐰🐨🦝🐲🦋🐝🦔🚀⚡🔥⭐⛄🏂🍕🍩🌮🧀🥐🍫🎸👑🤠😎🥷👻🤖👽'];
const QUIET = 10 * 60e3, enc = new TextEncoder();
const same = async (a, b) => { if (!a || !b) return false; const [x, y] = await Promise.all([a, b].map(s => crypto.subtle.digest('SHA-256', enc.encode(s)))); return crypto.subtle.timingSafeEqual(x, y); };
const paris = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(t);
function nextMidnight(now) { let t = Math.ceil(now / 900e3) * 900e3; const d = paris(now); while (paris(t) === d) t += 900e3; return t; }

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '', cors = { 'Access-Control-Allow-Origin': env.ORIGIN, 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST', 'Access-Control-Max-Age': '86400', 'Cache-Control': 'no-store', Vary: 'Origin' };
    const out = (o, status = 200) => Response.json(o, { status, headers: cors });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (origin && origin !== env.ORIGIN) return out({ error: 'origin' }, 403);
    const key = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    const share = await same(key, env.SHARE_KEY), view = share || await same(key, env.VIEW_KEY);
    if (!view) return out({ error: 'key' }, 401);
    const box = env.FAMILY.get(env.FAMILY.idFromName('family')), path = new URL(req.url).pathname;
    if (req.method === 'GET' && path === '/people') return out(await box.people());
    if (req.method !== 'POST') return out({ error: 'method' }, 405);
    if (!share) return out({ error: 'view only' }, 403);
    const text = await req.text(); if (text.length > 3000) return out({ error: 'size' }, 413);
    let b; try { b = JSON.parse(text); } catch { return out({ error: 'json' }, 400); }
    if (!b || !/^[0-9a-f]{32}$/.test(b.id || '')) return out({ error: 'id' }, 400);
    const r = path === '/emojis' ? await box.emojis(b.id)
      : path === '/claim' ? await box.claim(b.id, String(b.emoji || ''), b.code == null ? null : String(b.code), b.mine === true, b.sure === true)
      : path === '/here' ? await box.here(b.id, String(b.data || ''))
      : path === '/stop' ? await box.stop(b.id) : null;
    return r ? out(r, r.status || 200) : out({ error: 'path' }, 404);
  }
};

export class Family extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // One row per phone. UNIQUE(emoji) is what stops two phones from getting the same one.
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS phone (id TEXT PRIMARY KEY, emoji TEXT NOT NULL UNIQUE, code TEXT NOT NULL, data TEXT, at INTEGER, tries INTEGER NOT NULL DEFAULT 0, tried INTEGER NOT NULL DEFAULT 0)');
  }
  q(s, ...a) { return this.ctx.storage.sql.exec(s, ...a).toArray(); }
  people() {
    const now = Date.now(), today = paris(now);
    return { now, people: this.q('SELECT emoji, data, at FROM phone WHERE data IS NOT NULL ORDER BY at DESC').filter(r => paris(r.at) === today) };
  }
  // free: held by a phone that has been quiet for 10 minutes, so a phone that started over can take it back without the code
  emojis(id) { return { all: EMOJI, free: this.q('SELECT emoji FROM phone WHERE id <> ? AND (at IS NULL OR at < ?)', id, Date.now() - QUIET).map(r => r.emoji), taken: this.q('SELECT emoji FROM phone WHERE id <> ?', id).map(r => r.emoji), mine: this.q('SELECT emoji, code FROM phone WHERE id = ?', id)[0] || null }; }
  // sure: the person saw the name on that spot and said it is theirs, so there is no wait. The other phone is told, and can take it back.
  claim(id, emoji, code, own, sure) {
    if (!EMOJI.includes(emoji)) return { error: 'emoji', status: 400 };
    const now = Date.now(), holder = this.q('SELECT * FROM phone WHERE emoji = ?', emoji)[0], mine = this.q('SELECT * FROM phone WHERE id = ?', id)[0];
    if (holder && holder.id === id) return { emoji, code: holder.code };
    if (holder) {
      const move = () => this.ctx.storage.transactionSync(() => { this.q('DELETE FROM phone WHERE id = ?', id); this.q('UPDATE phone SET id = ?, tries = 0 WHERE emoji = ?', id, emoji); });
      if (own && code == null) { if (!sure && holder.at != null && now - holder.at < QUIET) return { error: 'busy', status: 409 }; move(); return { emoji, code: holder.code }; }
      if (code == null) return { error: 'taken', status: 409 };
      const tries = now - holder.tried > 3600e3 ? 0 : holder.tries;
      if (tries >= 5) return { error: 'wait', status: 429 };
      if (code !== holder.code) { this.q('UPDATE phone SET tries = ?, tried = ? WHERE id = ?', tries + 1, now, holder.id); return { error: 'code', status: 403 }; }
      move();
      return { emoji, code: holder.code };
    }
    if (mine) { this.q('UPDATE phone SET emoji = ? WHERE id = ?', emoji, id); return { emoji, code: mine.code }; }
    if (this.q('SELECT count(*) AS n FROM phone')[0].n >= 40) return { error: 'full', status: 409 };
    const c = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');
    this.q('INSERT INTO phone (id, emoji, code) VALUES (?, ?, ?)', id, emoji, c);
    return { emoji, code: c };
  }
  async here(id, data) {
    if (!/^[A-Za-z0-9_-]{20,1500}$/.test(data)) return { error: 'data', status: 400 };
    const now = Date.now();
    const ok = this.q('UPDATE phone SET data = ?, at = ? WHERE id = ? RETURNING id', data, now, id).length;
    if (!ok) return { error: 'claim first', status: 409 };
    if (await this.ctx.storage.getAlarm() == null) await this.ctx.storage.setAlarm(nextMidnight(now));
    return { ok: true, now };
  }
  stop(id) { this.q('UPDATE phone SET data = NULL, at = NULL WHERE id = ?', id); return { ok: true }; }
  alarm() { this.q('UPDATE phone SET data = NULL, at = NULL'); }
}
