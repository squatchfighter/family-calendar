# Family Wall Calendar

Kitchen-iPad display: clock, date, Kollweiler weather (now, next 6 hours, 5 days),
today's and tomorrow's events (swipe to scroll; the lists slide back to "now" after
2 minutes untouched) with each calendar's own Apple color and a name tag per person, countdowns to trips and dog
boarding, and no night dimming.

GitHub rebuilds the calendar data about every 10 minutes (GitHub sometimes runs
late, so a change can take up to about an hour to appear).

Also: German weather service (DWD) warnings, a "tonight: put out the yellow bags"
trash reminder, "leave by" times with drive estimates, Mya's time in DC, DoDEA
no-school days and breaks, and the next Notre Dame, FCK and USWNT games.

## Setup (about 15 minutes)

1. **Create the repo.** On GitHub: New repository → name `family-calendar` → Public → Create.
2. **Upload the files.** Unzip, then on the repo page choose *Add file → Upload files* and
   drag in everything. On a Mac, press **Cmd+Shift+.** in Finder first so the hidden
   `.github` folder shows up and gets uploaded with the rest.
3. **Add the private settings.** Settings → Secrets and variables → Actions → New repository secret:
   `CALENDAR_LINKS` (a copy of `config/calendars.json` with each calendar's link filled in) and
   `WALL_PASSCODE` (at least 16 letters and numbers; each device asks for it once).
   `"lock": true` in `config/calendars.json` turns the lock on.
4. **Turn on Pages.** Settings → Pages → Source: **GitHub Actions**.
5. **Run it once.** Actions → *Update wall calendar* → Run workflow. When it's green, the
   page is at `https://squatchfighter.github.io/family-calendar/`.
6. **iPad.** Open that URL in Safari → Share → Add to Home Screen, and open it from the
   new icon (full screen). Settings → Display & Brightness → Auto-Lock → **Never**.
   Optional: Accessibility → Guided Access to lock the iPad to the display.

7. **Home location (for drive times).** The exact `home` position goes in the `CALENDAR_LINKS` copy.
8. **Trash calendar.** In the county's *Abfallratgeber KL Land* app, choose your street and
   use its ICS export. If it gives you a link, paste it into the `Trash` entry. If it gives
   you a file, upload it to the repo as `config/trash.ics` and set the Trash `url` to
   `config/trash.ics`. Redo this each January when the new year's schedule comes out.

## Changing things

- **Colors:** bars use each calendar's color from Apple automatically. To override one,
  add `"color": "#FF2968"` to that calendar in `config/calendars.json`. To color by person
  instead, set `colorBy: 'person'` in `site/index.html`.
- **Person name tags and keywords:** `people` in `config/calendars.json`.
  An event is assigned to a person when their name appears in the title
  ("Liv soccer"); otherwise it gets the calendar's default person.
- **Which calendars count as trips** (for countdowns): `"trip": true`.
- **Dog boarding words:** `boardingKeywords`.
- **12/24-hour clock, dimming hours, how many events show:** `SETTINGS` at the top of the
  script in `site/index.html`.
- **Leave-by times:** taken from the event's map pin when it was picked in Apple Maps,
  otherwise looked up from its address text (OpenStreetMap). Drive time is a no-traffic
  estimate plus 15%, then 5 minutes of buffer: tune in `leaveBy`. Events with no address,
  or with "Zoom", "Teams", "call", etc., get no leave-by.
- **Weather warnings:** `alertMinSeverity` (`minor`, `moderate`, `severe`). Moderate hides
  the routine frost notices.
- **School days:** `config/school.json`, from the DoDEA Europe 2026-27 standard calendar.
  Add next year's dates each summer.
- **Teams:** `sports` in `config/calendars.json` (ESPN schedule links, color, icon).
- **Second clock:** `secondClock` in `site/index.html`.
- The bottom-left line shows when the calendar last synced and names any calendar
  whose link is failing.

## Files

- `site/index.html`: the display (older-style JavaScript, so it runs on old iPads)
- `site/sjcl.js`: Stanford JavaScript Crypto Library 1.0.8 (BSD), unlocks the data on old iPads
- `scripts/lock.mjs`: locks the data file with the passcode
- `scripts/build-events.mjs`: fetches the feeds, games, warnings and drive times, merges duplicates
- `config/school.json`: no-school days
- `.github/workflows/update.yml`: runs every 10 minutes and publishes to GitHub Pages
- `.github/workflows/keepalive.yml`: a monthly commit so GitHub doesn't pause the schedule after 60 days without activity

## Ski map (`site/ski/`)

**Closed since 2026-12-31.** `/family-calendar/ski/` only says the map is closed, and clears the copy phones saved.
The location sharing service (Cloudflare Worker `ski-family`) has its public address switched off; nothing in it was deleted.

To reopen: replace `site/ski/` with `ski/app/`, set the version to 38 or higher in all four places
(`version.txt`, `app.js`, `index.html`, `sw.js`), and turn the Worker's workers.dev address back on.
The build scripts in `ski/` expect the map in `site/ski/`.

- `ski/app/`: the map (page, routes, trail lines, background tiles). It works offline after the first visit.
- `.github/workflows/ski-status.yml` + `ski/status-loop.mjs`: rechecks the resort's bulletin every 5 minutes
  during ski hours and writes it to the `ski-status` branch. Stops by itself after `LAST_DAY`.
- `ski/fetch-map.mjs`, `ski/build-map.mjs`, `ski/make-tiles.py`: rebuild the trail lines and background.
- Trails and lifts © OpenStreetMap contributors (ODbL). Background © IGN (open licence).
- Nothing personal belongs in this folder: positions and names stay out of the repository.
