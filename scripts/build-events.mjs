// Builds site/events.json for the wall display:
//   - every calendar feed in config/calendars.json (repeating events expanded)
//   - trash pickup days, DoDEA no-school days, Notre Dame + FCK games
//   - German weather service (DWD) warnings for home
//   - drive times from home for "leave by"
// Run with TZ=Europe/Berlin so "floating" (no time zone) events land correctly.

import fs from 'node:fs/promises';
import IcalExpander from 'ical-expander';
import { createHash } from 'node:crypto';
import { lock, unlock } from './lock.mjs';

const CONFIG_PATH = process.env.CONFIG_PATH || 'config/calendars.json';
const SCHOOL_PATH = process.env.SCHOOL_PATH || 'config/school.json';
const OUT_PATH = process.env.OUT_PATH || 'site/events.json';
const UA = { 'User-Agent': 'family-wall-calendar (github.com)' };

const cfg = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
const now = new Date();
const rangeStart = new Date(now.getTime() - (cfg.daysBack || 31) * 864e5);   // past month too, for the calendar view
const rangeEnd = new Date(now.getTime() + (cfg.daysAhead || 90) * 864e5);
const people = cfg.people;
// Private settings: the CALENDAR_LINKS secret holds a full copy of config/calendars.json from before
// the links and the exact home position were taken out of this public repo.
let privateCfg = {};
if (process.env.CALENDAR_LINKS) {
  try {
    privateCfg = JSON.parse(process.env.CALENDAR_LINKS);
    console.log('OK   CALENDAR_LINKS secret read');
  } catch { console.log('FAIL CALENDAR_LINKS secret: not a complete copy of the file'); }
}
const privateLinks = Object.fromEntries((privateCfg.calendars || []).filter(c => c.url).map(c => [c.name, c.url]));
const home = privateCfg.home || cfg.home || { lat: 49.5158, lon: 7.5844 };

const pad = n => String(n).padStart(2, '0');
const normTitle = s => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];

async function getText(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}
async function getJSON(url) { return JSON.parse(await getText(url)); }

async function fetchPrevious() {
  if (!cfg.siteUrl) return null;
  try {
    const p = await getJSON(cfg.siteUrl.replace(/\/?$/, '/') + 'events.json?ts=' + Date.now());
    return p.locked ? unlock(p, process.env.WALL_PASSCODE) : p;
  } catch { console.log('WARN could not read the last published data'); return null; }
}
const previous = await fetchPrevious();

// ---------- people ----------
function detectPeople(title, defaultPerson) {
  const t = ' ' + (title || '').toLowerCase() + ' ';
  const found = [];
  for (const p of people) {
    for (const kw of p.keywords || []) {
      if (new RegExp('(^|[^a-z])' + reEsc(kw) + '([^a-z]|$)').test(t)) { found.push(p.id); break; }
    }
  }
  return found.length ? found : [defaultPerson || 'family'];
}

// ---------- calendar feeds ----------
function icalTimeOut(t) {
  if (t.isDate) return `${t.year}-${pad(t.month)}-${pad(t.day)}`;
  return t.toJSDate().toISOString();
}
function feedColor(ics) {
  const m = /X-APPLE-CALENDAR-COLOR:\s*(#[0-9a-fA-F]{6})/.exec(ics);
  return m ? m[1].toUpperCase() : null;
}
// Map coordinates Apple attaches to events picked from Maps
function eventGeo(comp) {
  const sl = comp.getFirstProperty('x-apple-structured-location');
  if (sl) {
    const m = /geo:\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)/.exec(String(sl.getFirstValue()));
    if (m) return { lat: +m[1], lon: +m[2] };
  }
  const g = comp.getFirstPropertyValue('geo');
  if (Array.isArray(g) && g.length === 2) return { lat: +g[0], lon: +g[1] };
  return null;
}

function readEvents(ics, cal) {
  const expander = new IcalExpander({ ics, maxIterations: 2000 });
  const { events, occurrences } = expander.between(rangeStart, rangeEnd);
  const out = [];
  const push = (item, startDate, endDate) => {
    const status = (item.component.getFirstPropertyValue('status') || '').toUpperCase();
    if (status === 'CANCELLED') return;
    const allDay = !!startDate.isDate;
    let end = endDate;
    if (!end) { end = startDate.clone(); if (allDay) end.day += 1; }
    const ev = {
      title: item.summary || '(No title)',
      location: item.location || '',
      allDay,
      start: icalTimeOut(startDate),
      end: icalTimeOut(end),
      calendars: [cal.name],
      people: detectPeople(item.summary, cal.person),
      trip: !!cal.trip
    };
    // Trash feed: all-day items are pickups; timed ones (hazardous-waste truck) are normal events
    if (cal.trash) {
      ev.title = ev.title.replace(/\s*\n\s*/g, ' \u00b7 ');
      if (allDay) ev.trash = true; else ev.people = ['family'];
    }
    const geo = eventGeo(item.component);
    if (geo) ev.geo = geo;
    out.push(ev);
  };
  for (const e of events) push(e, e.startDate, e.endDate);
  for (const o of occurrences) push(o.item, o.startDate, o.endDate);
  return out;
}

async function loadIcs(url) {
  if (/^(https?|webcals?):/i.test(url)) return getText(url.replace(/^webcals?:\/\//i, 'https://'));
  // anything else is a file in the repo, e.g. "config/trash.ics"
  return fs.readFile(url.startsWith('file:') ? new URL(url) : url, 'utf8');
}

let all = [];
const calColors = {};
// Calendars without a link yet are simply left out until one is added
// Links come from the CALENDAR_LINKS secret; the config is only the fallback
const activeCals = cfg.calendars
  .map(c => ({ ...c, url: (c.trash ? c.url : privateLinks[c.name] || c.url || '').trim() }))
  .filter(c => !c.url.startsWith('PASTE_'));
console.log(`     ${activeCals.filter(c => !c.trash && privateLinks[c.name]).length} of ${activeCals.filter(c => !c.trash).length} calendar links are from the secret`);
// Private "Flights" Google calendar (secret iCal link kept in the FLIGHTS_CAL_URL repo secret).
// Its events only feed the flight tracker; they are not listed on the day lists.
if (process.env.FLIGHTS_CAL_URL) activeCals.push({ name: 'Flights', url: process.env.FLIGHTS_CAL_URL.trim(), person: 'family', flightsOnly: true, color: '#4F7DF3' });
for (const cal of activeCals) {
  try {
    if (!cal.url) throw new Error('no link in the CALENDAR_LINKS secret');
    const ics = await loadIcs(cal.url).catch(err => {
      // This log is public: never let a link reach it
      throw new Error(/^HTTP \d+$/.test(err.message) ? err.message : 'could not load the feed');
    });
    if (!ics.includes('BEGIN:VCALENDAR')) throw new Error('Not a calendar feed');
    calColors[cal.name] = cal.color || feedColor(ics);
    const evs = readEvents(ics, cal);
    all = all.concat(evs);
    console.log(`OK   ${cal.name}: ${evs.length} events`);
  } catch (err) {
    console.log(`FAIL ${cal.name}: ${err.message}`);
    errors.push({ calendar: cal.name, error: err.message });
    if (previous && Array.isArray(previous.events)) {
      const kept = previous.events.filter(e => e.calendars.includes(cal.name));
      all = all.concat(kept.map(e => ({ ...e, calendars: [cal.name], stale: true })));
    }
  }
}
const usable = activeCals.length;
if (usable > 0 && errors.length === usable) {
  console.error('Every calendar failed; not publishing an empty display.');
  process.exit(1);
}

// ---------- DoDEA no-school days ----------
const extraCalendars = [];
try {
  const school = JSON.parse(await fs.readFile(SCHOOL_PATH, 'utf8'));
  let n = 0;
  for (const d of school.days) {
    const endDay = new Date(d.until || d.date);
    endDay.setDate(endDay.getDate() + 1);
    const end = `${endDay.getFullYear()}-${pad(endDay.getMonth() + 1)}-${pad(endDay.getDate())}`;
    if (new Date(end) < rangeStart || new Date(d.date) > rangeEnd) continue;
    all.push({
      title: d.title, location: '', allDay: true, start: d.date, end,
      calendars: [school.calendarName], people: ['family'], trip: false,
      school: true, countdown: !!d.countdown
    });
    n++;
  }
  extraCalendars.push({ name: school.calendarName, color: school.color });
  console.log(`OK   School days: ${n}`);
} catch (err) {
  console.log('SKIP School days: ' + err.message);
}

// ---------- sports (ESPN public schedule data) ----------
for (const team of cfg.sports || []) {
  let n = 0;
  try {
    const seen = new Set();
    let okCount = 0;
    // Optional: current AP rank and record for our team (e.g. "#12 Marquette (8-4)")
    let ourRank = null, ourRecord = null;
    if (team.info) {
      try {
        const t = (await getJSON(team.info)).team || {};
        if (team.showRank && t.rank >= 1 && t.rank <= 25) ourRank = t.rank;
        const tot = ((t.record && t.record.items) || []).find(x => x.type === 'total') || ((t.record && t.record.items) || [])[0];
        const parts = [];
        // Soccer: league position ("3rd") and W-D-L; college: W-L
        if (team.showStanding && t.standingSummary) { const m = /^(\d+(?:st|nd|rd|th))/.exec(t.standingSummary); if (m) parts.push(m[1]); }
        if (team.showRecord && tot && tot.summary) {
          if (team.recordStyle === 'wdl') { const [w, d, l] = tot.summary.split('-'); parts.push(`${w}W ${d}D ${l}L`); }
          else parts.push(tot.summary);
        }
        if (parts.length) ourRecord = parts.join(' · ');
      } catch (err) { console.log(`WARN ${team.name} record: ${err.message}`); }
    }
    // Current poll (AP for basketball; the Playoff Committee ranking for football in season)
    if (team.showRank && team.rankings) {
      try {
        const rk = await getJSON(team.rankings);
        const poll = (rk.rankings || [])[0];
        const hit = poll && poll.ranks.find(x => String(x.team.id) === String(team.espnId));
        ourRank = hit && hit.current >= 1 && hit.current <= 25 ? hit.current : null;
      } catch (err) { console.log(`WARN ${team.name} rankings: ${err.message}`); }
    }
    if (ourRank || ourRecord) console.log(`OK   ${team.name}: ${ourRank ? '#' + ourRank + ' ' : ''}${ourRecord || ''}`);
    const rankOf = comp => { const r = comp && comp.curatedRank && comp.curatedRank.current; return r >= 1 && r <= 25 ? r : null; };
    for (const url of team.schedules) {
      let d;
      try { d = await getJSON(url); okCount++; } catch { continue; }   // e.g. no cup games scheduled
      for (const e of d.events || []) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        const c = e.competitions[0];
        const start = new Date(e.date);
        if (start < rangeStart || start > rangeEnd) continue;
        const state = c.status && c.status.type && c.status.type.state;   // pre / in / post
        const us = c.competitors.find(x => String(x.team.id) === String(team.espnId));
        const them = c.competitors.find(x => x !== us);
        let oppName = them ? (them.team.shortDisplayName || them.team.displayName).trim() : 'TBD';
        const vs = us && us.homeAway === 'home' ? ' vs ' : ' at ';
        let usName = team.short;
        if (team.showRank) {
          const rUs = state === 'pre' ? ourRank : rankOf(us);   // upcoming games use this week's poll
          const rThem = rankOf(them);
          if (rUs) usName = '#' + rUs + ' ' + usName;
          if (rThem) oppName = '#' + rThem + ' ' + oppName;
        }
        if (ourRecord && state !== 'post') usName += ' (' + ourRecord + ')';
        let title = usName + vs + oppName;
        if (state === 'post' && us && them && us.score != null) {
          title += ` (${us.score.displayValue ?? us.score}–${them.score.displayValue ?? them.score})`;
        }
        const tv = (c.broadcasts || []).map(b => b.media && b.media.shortName).filter(Boolean).slice(0, 2);
        // Team logos, resized by ESPN's image service so the iPad downloads small files
        const logoOf = comp => {
          const href = comp && comp.team && ((comp.team.logos && comp.team.logos[0] && comp.team.logos[0].href) || comp.team.logo);
          if (!href) return null;
          const path = href.replace(/^https?:\/\/a\.espncdn\.com/, '');
          return path.startsWith('/i/') ? `https://a.espncdn.com/combiner/i?img=${path}&h=96&w=96` : href;
        };
        const timeKnown = c.timeValid !== false && !c.status?.type?.detail?.includes('TBD');
        const ev = {
          title, allDay: !timeKnown,
          location: [c.venue && c.venue.fullName, tv.join('/')].filter(Boolean).join(' · '),
          calendars: [team.name], people: ['family'], trip: false,
          sport: team.icon || '🏟',
          logoUs: logoOf(us), logoThem: logoOf(them),
          away: !(us && us.homeAway === 'home')
        };
        if (timeKnown) {
          ev.start = start.toISOString();
          ev.end = new Date(start.getTime() + (team.durationHours || 2) * 3600e3).toISOString();
        } else {
          const ds = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
          const de = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
          ev.start = ds; ev.end = `${de.getFullYear()}-${pad(de.getMonth() + 1)}-${pad(de.getDate())}`;
          ev.title += ' (time TBA)';
        }
        all.push(ev); n++;
      }
    }
    if (!okCount) throw new Error('schedule unavailable');
    extraCalendars.push({ name: team.name, color: team.color });
    console.log(`OK   ${team.name}: ${n} games`);
  } catch (err) {
    console.log(`FAIL ${team.name}: ${err.message}`);
    errors.push({ calendar: team.name, error: err.message });
    extraCalendars.push({ name: team.name, color: team.color });
    if (previous && Array.isArray(previous.events)) {
      all = all.concat(previous.events.filter(e => e.calendars.includes(team.name)));
    }
  }
}

// ---------- Ramstein High varsity (hand-entered schedule) ----------
let rhsName = null;
try {
  const rhs = JSON.parse(await fs.readFile(process.env.RHS_PATH || 'config/rhs.json', 'utf8'));
  rhsName = rhs.team;
  const addDay = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  let n = 0;
  for (const season of rhs.seasons || []) {
    const base = { calendars: [rhs.team], people: ['family'], trip: false, sport: season.icon || '🏟', sportName: season.sport,
      badgeUs: rhs.abbr, badgeUsColor: rhs.color, location: '' };
    for (const g of season.games || []) {
      const ev = { ...base, title: rhs.short + (season.record ? ' (' + season.record + ')' : '') + (g.home ? ' vs ' : ' at ') + g.opp, away: !g.home,
        badgeThem: (rhs.opponents || {})[g.opp] || g.opp.slice(0, 3).toUpperCase(),
        logoUs: rhs.logo || null, logoThem: (rhs.logos || {})[g.opp] || null };
      if (g.time) {
        const st = new Date(`${g.date}T${g.time}:00`);
        ev.allDay = false; ev.start = st.toISOString(); ev.end = new Date(st.getTime() + 2 * 3600e3).toISOString();
      } else { ev.allDay = true; ev.start = g.date; ev.end = addDay(g.date, 1); }
      if (new Date(ev.end) < rangeStart || new Date(ev.start) > rangeEnd) continue;
      all.push(ev); n++;
    }
    for (const t of season.events || []) {
      const ev = { ...base, title: rhs.short + ': ' + t.title, allDay: true, start: t.start, end: addDay(t.end || t.start, 1), logoUs: rhs.logo || null };
      if (new Date(ev.end) < rangeStart || new Date(ev.start) > rangeEnd) continue;
      all.push(ev); n++;
    }
  }
  extraCalendars.push({ name: rhs.team, color: rhs.color });
  console.log(`OK   ${rhs.team}: ${n} games/events`);
} catch (err) { console.log('SKIP Ramstein High: ' + err.message); }

// ---------- merge duplicates across calendars ----------
all.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
const merged = [];
const byStart = new Map();
for (const ev of all) {
  const key = ev.start + '|' + ev.allDay;
  const bucket = byStart.get(key) || [];
  const nt = normTitle(ev.title);
  const dup = bucket.find(m => {
    const mt = normTitle(m.title);
    return mt === nt || (nt.length >= 4 && mt.includes(nt)) || (mt.length >= 4 && nt.includes(mt));
  });
  if (dup) {
    for (const c of ev.calendars) if (!dup.calendars.includes(c)) dup.calendars.push(c);
    for (const p of ev.people) if (!dup.people.includes(p)) dup.people.push(p);
    dup.trip = dup.trip || ev.trip;
    if (!dup.location && ev.location) dup.location = ev.location;
    if (!dup.geo && ev.geo) dup.geo = ev.geo;
    if (ev.title.length > dup.title.length) dup.title = ev.title;
  } else {
    const copy = { ...ev, calendars: [...ev.calendars], people: [...ev.people] };
    bucket.push(copy); byStart.set(key, bucket); merged.push(copy);
  }
}
for (const ev of merged) {
  if (ev.people.length > 1) ev.people = ev.people.filter(p => p !== 'family');
}
// ---------- privacy: the kitchen screen (and the public events file) is visible to guests ----------
const priv = cfg.privacy || {};
const privateCals = new Set(cfg.calendars.filter(c => c.private).map(c => c.name));
// Whole words only ("dr" must not match "Drop off dogs"); a trailing * allows any ending ("dermatolog*")
const kwRe = list => new RegExp('(^|[^a-z])(' + list.map(k => k.endsWith('*') ? reEsc(k.slice(0, -1)) + '[a-z]*' : reEsc(k) + 's?').join('|') + ')([^a-z]|$)', 'i');
const privRe = (priv.keywords || []).length ? kwRe(priv.keywords) : null;
// Label masked items by type (Dentist, Doctor, ...) when it's a routine kind of visit
const privTypes = (priv.types || []).map(t => ({ label: t.label, re: kwRe(t.keywords) }));
for (const ev of merged) {
  if (ev.sport || ev.trash || ev.school) continue;
  const isPrivate = ev.calendars.some(c => privateCals.has(c)) || (privRe && privRe.test(ev.title));
  if (isPrivate) {
    const type = privTypes.find(t => t.re.test(ev.title));
    ev.private = true; ev.title = type ? type.label : (priv.label || 'Appointment');
  }
}

const boardingRe = new RegExp((cfg.boardingKeywords || []).map(reEsc).join('|') || '$^', 'i');
for (const ev of merged) ev.boarding = boardingRe.test(ev.title);

// ---------- drive times for "leave by" ----------
// Geocoding: OpenStreetMap Nominatim (max 1 request/second, results cached).
// Routing: OSRM public server. Both cached between runs inside events.json.
const prevCache = (previous && previous.travelCache) || {};
const homeKey = home.lat.toFixed(4) + ',' + home.lon.toFixed(4);
const cache = {
  home: homeKey,
  // keep only hashed keys (older plain-text address keys are dropped)
  places: Object.fromEntries(Object.entries(prevCache.places || {}).filter(([k]) => /^[0-9a-f]{16}$/.test(k))),
  // drive times are from home, so start over if home moved
  routes: prevCache.home === homeKey ? { ...(prevCache.routes || {}) } : {}
};
const lb = cfg.leaveBy || {};
const skipLoc = new RegExp((lb.skipWords || ['zoom', 'teams', 'webex', 'online', 'virtual', 'phone', 'call', 'facetime', 'http', 'home']).map(reEsc).join('|'), 'i');
let geocodes = 0, routesLooked = 0;

async function geocode(loc) {
  // Hashed so the public events file doesn't list addresses
  const key = createHash('sha1').update(loc.toLowerCase().trim()).digest('hex').slice(0, 16);
  if (key in cache.places) return cache.places[key];
  if (geocodes >= (lb.maxNewLookups || 15)) return undefined;   // try again next run
  geocodes++;
  await sleep(1100);
  const box = [home.lon - 1.2, home.lat + 0.8, home.lon + 1.2, home.lat - 0.8].join(',');
  // Try the full text, then just the first line (often a place name)
  const tries = [...new Set([loc.replace(/\n/g, ', '), loc.split('\n')[0]])];
  let hit = null;
  for (let i = 0; i < tries.length && !hit; i++) {
    if (i > 0) await sleep(1100);
    try {
      const r = await getJSON('https://nominatim.openstreetmap.org/search?format=json&limit=1&bounded=1&viewbox=' + box + '&q=' + encodeURIComponent(tries[i]));
      if (r[0]) hit = { lat: +r[0].lat, lon: +r[0].lon };
    } catch { return undefined; }
  }
  cache.places[key] = hit;   // null = couldn't place it; don't keep asking
  return hit;
}

async function driveMinutes(to) {
  const key = to.lat.toFixed(4) + ',' + to.lon.toFixed(4);
  if (key in cache.routes) return cache.routes[key];
  if (routesLooked >= 40) return undefined;
  routesLooked++;
  try {
    const r = await getJSON(`https://router.project-osrm.org/route/v1/driving/${home.lon},${home.lat};${to.lon},${to.lat}?overview=false`);
    const min = r.routes && r.routes[0] ? Math.round(r.routes[0].duration / 60) : null;
    cache.routes[key] = min;
    return min;
  } catch { return undefined; }
}

const lookAhead = new Date(now.getTime() + 2 * 864e5);
for (const ev of merged) {
  if (ev.allDay || ev.trash || ev.school || ev.sport) continue;
  const s = new Date(ev.start);
  if (s < new Date(now.getTime() - 3600e3) || s > lookAhead) continue;
  if (!ev.geo && (!ev.location || skipLoc.test(ev.location))) continue;
  const where = ev.geo || await geocode(ev.location);
  if (!where) continue;
  let min = await driveMinutes(where);
  if (min == null) continue;
  min = Math.round(min * (lb.trafficFactor || 1.15));
  if (min < (lb.minMinutes || 5) || min > (lb.maxMinutes || 180)) continue;
  ev.driveMin = min;
  ev.leaveBy = new Date(s.getTime() - (min + (lb.bufferMinutes || 5)) * 60000).toISOString();
}
// keep the cache from growing forever
for (const t of ['places', 'routes']) {
  const keys = Object.keys(cache[t]);
  if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete cache[t][k];
}

for (const ev of merged) { if (ev.private) { delete ev.location; delete ev.geo; } }

// ---------- DWD weather warnings (Bright Sky) ----------
let alerts = [];
try {
  const r = await getJSON(`https://api.brightsky.dev/alerts?lat=${home.lat}&lon=${home.lon}`);
  const rank = { minor: 1, moderate: 2, severe: 3, extreme: 4 };
  const min = rank[cfg.alertMinSeverity || 'moderate'];
  alerts = (r.alerts || [])
    .filter(a => a.status !== 'test' && (rank[a.severity] || 0) >= min)
    .filter(a => !a.expires || new Date(a.expires) > now)
    .map(a => ({
      event: a.event_en || a.event_de || 'Weather warning',
      watch: /vorabinformation|watch/i.test((a.headline_en || '') + (a.event_de || '')),
      severity: a.severity, onset: a.onset, expires: a.expires,
      headline: a.headline_en || a.headline_de
    }));
  console.log(`OK   Weather warnings: ${alerts.length}`);
} catch (err) {
  console.log('FAIL Weather warnings: ' + err.message);
  alerts = (previous && previous.alerts) || [];
}

// ---------- family flights (positions from adsb.lol, a free community ADS-B feed) ----------
const AIRLINE_ICAO = { AA:'AAL', UA:'UAL', DL:'DAL', LH:'DLH', LG:'LGL', LX:'SWR', OS:'AUA', SN:'BEL', EW:'EWG',
  BA:'BAW', AF:'AFR', KL:'KLM', TP:'TAP', IB:'IBE', FR:'RYR', U2:'EZY', DE:'CFG', '4Y':'OCN', AC:'ACA', TK:'THY',
  EK:'UAE', QR:'QTR', SK:'SAS', AY:'FIN', LO:'LOT', AZ:'ITY', EI:'EIN', WN:'SWA', AS:'ASA', B6:'JBU' };
let flightsOut = [];
// Airport coordinates for the map (small built-in list; anything else looked up once per run)
const AIRPORT_POS = { FRA:[50.033,8.571], LUX:[49.626,6.211], HHN:[49.949,7.264], SCN:[49.215,7.110], DFW:[32.897,-97.038],
  IAD:[38.953,-77.456], DCA:[38.852,-77.038], BWI:[39.177,-76.668], ORD:[41.974,-87.907], SBN:[41.708,-86.317] };
let airportDb = null;
async function airportPos(code) {
  if (!code) return null;
  if (AIRPORT_POS[code]) return AIRPORT_POS[code];
  try {
    if (!airportDb) {
      const all = await getJSON('https://raw.githubusercontent.com/mwgg/Airports/master/airports.json');
      airportDb = {};
      for (const k in all) if (all[k].iata) airportDb[all[k].iata] = [+all[k].lat.toFixed(3), +all[k].lon.toFixed(3)];
    }
    return airportDb[code] || null;
  } catch { airportDb = airportDb || {}; return null; }
}
// Hard budget stop: FlightAware's free allowance is $5/month. Check this month's spend (the usage
// lookup itself is free) and stop paid lookups at $4, so the bill stays at $0.
const FA_BUDGET = 4.0;
let faBudget = null;
async function faBudgetOk(key) {
  if (faBudget !== null) return faBudget;
  try {
    const r = await fetch('https://aeroapi.flightaware.com/aeroapi/account/usage', { headers: { 'x-apikey': key } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const u = await r.json();
    const cost = typeof u.total_cost === 'number' ? u.total_cost : null;
    console.log('FlightAware usage this month: ' + (cost === null ? 'unknown' : '$' + cost.toFixed(2)) + ' (' + (u.total_calls || 0) + ' calls)');
    faBudget = cost === null ? false : cost < FA_BUDGET;   // unknown spend -> don't risk it
    if (!faBudget) console.log('FlightAware paused: monthly budget reached or usage unknown');
  } catch (err) { console.log('FlightAware usage check failed: ' + err.message); faBudget = false; }
  return faBudget;
}
const FLIGHT_RE = /\b([A-Z][A-Z0-9]|[0-9][A-Z])\s?0*(\d{1,4})\b/g;
const ROUTE_RE = /\b([A-Z]{3})\s*(?:-|–|—|→|->|>|\/|to)\s*([A-Z]{3})\b/;
function findFlights(title) {
  // "LH 418", "UA961" etc. Only known airline codes count, so "B5" or "A1" in a title is ignored.
  const out = []; let m; FLIGHT_RE.lastIndex = 0;
  while ((m = FLIGHT_RE.exec(title || ''))) if (AIRLINE_ICAO[m[1]]) out.push(m[1] + ' ' + m[2]);
  return out;
}
try {
  const fcfg = JSON.parse(await fs.readFile(process.env.FLIGHTS_PATH || 'config/flights.json', 'utf8'));
  const prevFlights = Object.fromEntries(((previous && previous.flights) || []).map(f => [f.flight + '|' + f.depart, f]));
  const nameOf = id => (people.find(p => p.id === id) || {}).name || 'Family';
  // Private list from the FLIGHTS_JSON repo secret (kept out of the public repo; only shown in its 24 h window)
  let privateFlights = [];
  if (process.env.FLIGHTS_JSON) {
    try { const pj = JSON.parse(process.env.FLIGHTS_JSON); privateFlights = Array.isArray(pj) ? pj : (pj.flights || []); }
    catch (err) { console.log('FAIL FLIGHTS_JSON secret: not valid JSON'); }
  }
  // Free usage check every run when a key is set: confirms the key works and shows this month's spend in the log
  if (process.env.FLIGHTAWARE_API_KEY) await faBudgetOk(process.env.FLIGHTAWARE_API_KEY);
  const candidates = (fcfg.flights || []).concat(privateFlights).map(f => Object.assign({ source: 'list' }, f, { ref: undefined }));
  // Flights written into calendar events, e.g. "✈ LH 418 FRA–IAD" (start = departure, end = arrival)
  for (const ev of merged) {
    if (ev.private || ev.allDay || !ev.end || ev.sport || ev.trash) continue;
    const nums = findFlights(ev.title);
    if (nums.length !== 1) continue;
    const r = ROUTE_RE.exec(ev.title);
    const who = (ev.people || []).filter(x => x !== 'family').map(nameOf);
    const named = (ev.title.split('✈')[0] || '').replace(/[-–:|]+\s*$/, '').trim();   // "Tom & Linda ✈ AA 70 ..." keeps guest names
    candidates.push({ source: 'calendar', who: ev.title.indexOf('✈') > 0 && named ? named : (who.length ? who.join(' & ') : 'Family'), flight: nums[0],
      from: r ? r[1] : null, to: r ? r[2] : null, depart: ev.start, arrive: ev.end });
  }
  // One entry per flight per day (calendar and email can both have it)
  const seen = new Set(), list = [];
  for (const f of candidates) {
    const key = f.flight.replace(/\s+/g, '').toUpperCase() + '|' + new Date(f.depart).toISOString().slice(0, 10);
    if (seen.has(key)) continue; seen.add(key); list.push(f);
  }
  for (const f of list) {
    const dep = new Date(f.depart), arr = new Date(f.arrive);
    if (now < new Date(dep.getTime() - 24 * 3600e3) || now > new Date(arr.getTime() + 3 * 3600e3)) continue;
    const m = /^([A-Z0-9]{2})\s*0*(\d{1,4})$/i.exec(f.flight.trim());
    const callsign = f.callsign || (m && AIRLINE_ICAO[m[1].toUpperCase()] ? AIRLINE_ICAO[m[1].toUpperCase()] + m[2] : null);
    const out = { who: f.who, flight: f.flight, from: f.from, to: f.to, depart: dep.toISOString(), arrive: arr.toISOString() };
    const prev = prevFlights[f.flight + '|' + out.depart];
    if (prev && prev.pos) out.pos = prev.pos;
    if (callsign && now > new Date(dep.getTime() - 2 * 3600e3)) {
      try {
        const r = await getJSON('https://api.adsb.lol/v2/callsign/' + callsign);
        const ac = (r.ac || []).find(a => a.lat != null);
        if (ac) out.pos = { lat: ac.lat, lon: ac.lon, gs: ac.gs, alt: ac.alt_baro, at: new Date((r.now || Date.now()) - (ac.seen_pos || 0) * 1000).toISOString() };
      } catch (err) { console.log('FAIL flight position: ' + err.message); }
    }
    // Status and estimated times from FlightAware AeroAPI (optional; needs FLIGHTAWARE_API_KEY secret)
    const faKey = process.env.FLIGHTAWARE_API_KEY;
    // Keep FlightAware costs inside the free allowance: only from 6 h before departure to 1 h after
    // the scheduled landing, and at most every 20 minutes (otherwise reuse the last answer)
    const faWindow = now > new Date(dep.getTime() - 6 * 3600e3) && now < new Date(arr.getTime() + 3600e3);
    const faFresh = prev && prev.fa && prev.fa.at && (now - new Date(prev.fa.at)) < 20 * 60e3;
    if (faKey && callsign && faWindow && !faFresh && await faBudgetOk(faKey)) {
      try {
        const q = new URLSearchParams({ ident_type: 'designator',
          start: new Date(dep.getTime() - 12 * 3600e3).toISOString().slice(0, 19) + 'Z',
          end: new Date(dep.getTime() + 12 * 3600e3).toISOString().slice(0, 19) + 'Z' });
        const r = await fetch(`https://aeroapi.flightaware.com/aeroapi/flights/${callsign}?${q}`, { headers: { 'x-apikey': faKey } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const fj = await r.json();
        // the leg whose scheduled departure is closest to ours
        const leg = (fj.flights || []).filter(x => x.scheduled_out || x.scheduled_off)
          .sort((a, b) => Math.abs(new Date(a.scheduled_out || a.scheduled_off) - dep) - Math.abs(new Date(b.scheduled_out || b.scheduled_off) - dep))[0];
        if (leg) {
          if (!out.from && leg.origin) out.from = leg.origin.code_iata || null;
          if (!out.to && leg.destination) out.to = leg.destination.code_iata || null;
          out.fa = {
            status: leg.status || '', cancelled: !!leg.cancelled, diverted: !!leg.diverted,
            estOut: leg.actual_out || leg.estimated_out || leg.scheduled_out || null,
            departed: !!(leg.actual_out || leg.actual_off),
            estIn: leg.actual_in || leg.estimated_in || leg.estimated_on || leg.scheduled_in || null,
            landed: !!(leg.actual_in || leg.actual_on),
            depDelayMin: Math.round((leg.departure_delay || 0) / 60),
            arrDelayMin: Math.round((leg.arrival_delay || 0) / 60),
            gateOrigin: leg.gate_origin || null, gateDest: leg.gate_destination || null,
            terminalDest: leg.terminal_destination || null, baggage: leg.baggage_claim || null,
            progress: leg.progress_percent != null ? leg.progress_percent : null,
            at: now.toISOString()
          };
          // FlightAware also tracks over the ocean; use its position while en route
          if (out.fa.departed && !out.fa.landed && leg.fa_flight_id) {
            const pr = await fetch(`https://aeroapi.flightaware.com/aeroapi/flights/${encodeURIComponent(leg.fa_flight_id)}/position`, { headers: { 'x-apikey': faKey } });
            if (pr.ok) {
              const pj = await pr.json(); const lp = pj.last_position;
              if (lp && lp.latitude != null) out.pos = { lat: lp.latitude, lon: lp.longitude, gs: lp.groundspeed, alt: (lp.altitude || 0) * 100, heading: lp.heading, at: lp.timestamp, src: 'FlightAware' };
            }
          }
        }
      } catch (err) { console.log('FAIL FlightAware: ' + err.message); if (prev && prev.fa) out.fa = prev.fa; }
    } else if (prev && prev.fa) out.fa = prev.fa;
    if (!out.from || !out.to) { console.log('SKIP a flight: no route (add e.g. FRA–IAD to the event title)'); continue; }
    out.fromPos = await airportPos(out.from); out.toPos = await airportPos(out.to);
    out.source = f.source;
    flightsOut.push(out);
  }
  // Flights-calendar events have done their job; keep them off the day lists
  for (let i = merged.length - 1; i >= 0; i--) if (merged[i].calendars.length === 1 && merged[i].calendars[0] === 'Flights') merged.splice(i, 1);
  console.log(`OK   Flights: ${flightsOut.length} active` + (process.env.FLIGHTAWARE_API_KEY ? ' (with FlightAware status)' : ''));
} catch (err) { console.log('SKIP Flights: ' + err.message); }

// ---------- calendar colors ----------
const FALLBACK = ['#1BADF8', '#63DA38', '#FF9500', '#CC73E1', '#FF2968', '#A2845E', '#FFCC00', '#5856D6'];
const prevCals = {};
for (const c of (previous && previous.calendars) || []) prevCals[c.name] = c.color;
const calendarsOut = activeCals
  .filter(c => !c.trash)
  .map(c => ({ name: c.name, color: calColors[c.name] || c.color || prevCals[c.name] || null }));
for (const c of calendarsOut) {
  if (c.color) continue;
  const used = calendarsOut.map(x => x.color);
  c.color = FALLBACK.find(f => !used.includes(f)) || '#8A96A8';
}

const output = {
  teamPriority: (rhsName ? [rhsName] : []).concat((cfg.sports || []).map(t => t.name)),
  generated: now.toISOString(),
  pageVersion: (process.env.GITHUB_SHA || '').slice(0, 12),
  calendars: calendarsOut.concat(extraCalendars),
  people: people.map(({ id, name, color }) => ({ id, name, color })),
  alerts,
  flights: flightsOut,
  errors,
  events: merged,
  travelCache: cache
};
await fs.mkdir(OUT_PATH.replace(/\/[^/]+$/, ''), { recursive: true });
// "lock" in the config turns the lock on. With it on, a missing or short passcode stops the build
// (the last published data stays up) instead of publishing the calendar in the open.
const locked = lock(output, process.env.WALL_PASSCODE, !cfg.lock);
await fs.writeFile(OUT_PATH, JSON.stringify(cfg.lock ? locked : output));
console.log(cfg.lock ? 'OK   Data file locked' : `     Lock is off; WALL_PASSCODE is ${locked ? 'ready' : 'missing or too short'}`);
console.log(`Wrote ${merged.length} events (${all.length - merged.length} duplicates merged), ` +
  `${merged.filter(e => e.leaveBy).length} with leave-by times, to ${OUT_PATH}`);
