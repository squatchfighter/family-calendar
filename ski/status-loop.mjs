// Rechecks the resort's bulletin every 5 minutes during ski hours and publishes a small
// status.json on the ski-status branch, which the map reads. Nothing personal is in it.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { parseBulletin } from './parse-bulletin.mjs';
import { fileURLToPath } from 'node:url';

const URL_ = 'https://bulletin.lumiplan.pro/displayAll.php?lang=fr&region=alpes&pays=france&station=grand-massif';
const LAST_DAY = '2027-01-03';            // stops by itself after this date
const OPEN = 7 * 60 + 40, CLOSE = 17 * 60 + 40; // Paris time, minutes after midnight
const EVERY = 5 * 60e3, MAX_RUN = 5.4 * 3600e3;
const dir = process.argv[2] || 'status-branch';
const started = Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'inherit'] }).toString();
const paris = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
};
const read = f => { try { return JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')); } catch { return null; } };

export async function check(prev, log) {
  const now = new Date().toISOString();
  try {
    const r = await fetch(URL_, { headers: { 'User-Agent': 'ski-map-status/1.0' }, signal: AbortSignal.timeout(40e3) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const b = parseBulletin(await r.text());
    if (b.lifts.length < 40 || b.trails.length < 100) throw new Error(`page looks incomplete (${b.lifts.length} lifts, ${b.trails.length} trails)`);
    const key = x => x.sector + '|' + x.type + '|' + x.name;
    const old = new Map([...(prev?.lifts || []), ...(prev?.trails || [])].map(x => [key(x), x.state]));
    const changes = [...b.lifts, ...b.trails].filter(x => old.size && old.has(key(x)) && old.get(key(x)) !== x.state).map(x => `${x.name} ${old.get(key(x))}>${x.state}`);
    log.push({ t: now, resort: b.resort, changes });
    return { read_at: now, ok: true, ...b };
  } catch (e) {
    console.log(now, 'failed:', e.message);
    log.push({ t: now, error: e.message });
    return prev ? { ...prev, ok: false, tried_at: now } : null;
  }
}

function publish(status, log) {
  writeFileSync(`${dir}/status.json`, JSON.stringify(status));
  // GitHub may serve a file up to 5 minutes old under the same name, so every 5-minute slot
  // also gets a name of its own (s/<slot>.json) that phones can ask for the moment it exists.
  mkdirSync(`${dir}/s`, { recursive: true });
  const slot = Math.floor(Date.now() / EVERY);
  writeFileSync(`${dir}/s/${slot}.json`, JSON.stringify(status));
  for (const f of readdirSync(`${dir}/s`)) if (parseInt(f) < slot - 5) unlinkSync(`${dir}/s/${f}`);
  writeFileSync(`${dir}/log.json`, JSON.stringify(log.slice(-600)));
  git('add', '-A');
  git('commit', '-q', '--amend', '-m', 'Latest lift and trail status', '--date=now');
  git('push', '-q', '-f', 'origin', 'HEAD:ski-status');
}

async function main() {
  let { day, min } = paris();
  if (day > LAST_DAY) return console.log('season over, nothing to do');
  if (min > CLOSE) return console.log('lifts are closed for today');
  while ((min = paris().min) < OPEN) {
    if (Date.now() - started > MAX_RUN) return console.log('handing over before opening');
    await sleep(60e3);
  }
  let status = read('status.json');
  const log = read('log.json') || [];
  while (paris().min <= CLOSE && Date.now() - started < MAX_RUN) {
    const next = await check(status, log);
    if (next) {
      status = next;
      try { publish(status, log); } catch (e) { console.log('publish failed', e.message); }
      const l = log.at(-1);
      console.log(l.t, 'resort', l.resort, (l.changes || []).join(', '));
    }
    await sleep(EVERY - (Date.now() % EVERY) || EVERY);
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
