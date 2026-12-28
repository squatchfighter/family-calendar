// Turns the Grand Massif bulletin page into a small JSON object.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#039': "'", '#39': "'", nbsp: ' ' };
const text = s => s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&([a-z0-9#]+);/gi, (m, k) => ENT[k] ?? m).replace(/\s+/g, ' ').trim();
const first = (s, re) => { const m = s.match(re); return m ? text(m[1]) : ''; };
const LIFT = /^(TC|TSD|TS|TK|TR|TB|TPH|FUNI)$/;

export function parseBulletin(html) {
  const stamp = html.match(/Mise à jour le (\d\d)\/(\d\d)\/(\d{4}) à (\d\d):(\d\d)/);
  const lifts = [], trails = [], links = [];
  const parts = html.split(/<div class="sector center col-12">/).slice(1);
  for (const part of parts) {
    const sector = text(part.slice(0, part.indexOf('</div>')));
    for (const row of part.split(/<div class="col-lg-6 col-12 prl_group/).slice(1)) {
      const type = (row.match(/image\/type\/([^"]+)\.svg/) || [])[1];
      const state = (row.match(/image\/etats\/([A-Z]+)\.svg/) || [])[1];
      const name = first(row, /<div class="text">([\s\S]*?)<\/div>/);
      if (!type || !name) continue;
      const hours = first(row, /<div class="subtext">([\s\S]*?)<\/div>/).match(/\d\d:\d\d/g) || [];
      const msg = first(row, /prl_message"[^>]*>\s*<div class="text">([\s\S]*?)<\/div>/);
      const it = { sector, type, name, state: state || '?' };
      if (hours.length === 2) { it.from = hours[0]; it.to = hours[1]; }
      if (msg) it.msg = msg;
      (type === 'LIAISON' ? links : LIFT.test(type) ? lifts : trails).push(it);
    }
  }
  const weather = [];
  const seen = new Set();
  for (const w of html.split(/center-meteo-smartphone">/).slice(1)) {
    const place = text(w.slice(0, w.indexOf('</div>')));
    if (seen.has(place) || !/\d/.test(place)) continue;
    seen.add(place);
    const icons = [...w.matchAll(/title="([^"]*)"><div class="text">(Matin|Après-midi)<\/div><div class="subtext"><span class="bold">(-?\d*)<\/span>/g)].slice(0, 2);
    weather.push({
      place, sky: icons.map(i => text(i[1])), temp: icons.map(i => i[3] === '' ? null : +i[3]),
      wind: +(w.match(/subtext_vent"><span class="bold">(\d+)</) || [])[1] || null,
      snow: +(w.match(/image_neige[\s\S]*?<span class="bold">(\d+)</) || [])[1] || null,
      risk: +(w.match(/<span class="bold">(\d)<\/span>\/5/) || [])[1] || null,
    });
  }
  return { resort: stamp ? `${stamp[3]}-${stamp[2]}-${stamp[1]}T${stamp[4]}:${stamp[5]}` : null, lifts, trails, links, weather };
}
