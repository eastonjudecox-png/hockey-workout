import * as L from './logic.js';
import { mountRink } from './rink.js';

const KEYS = {
  profile: 'ec-hockey-profile',
  extras: 'ec-hockey-extras',
  checklist: 'ec-hockey-checklist',
  pushups: 'ec-hockey-pushups',
  ics: 'ec-hockey-ics',
  manual: 'ec-hockey-manual',
  odr: 'ec-hockey-odr',
  rink: 'ec-hockey-rink'
};

const GROUPS = {
  'youth-17': { group: 'youth', ageMin: 13, ageMax: 17, ageLabel: '13–17', program: 'Youth Shinny' },
  'youth-18': { group: 'youth', ageMin: 13, ageMax: 18, ageLabel: '13–18', program: 'Youth Shinny' },
  'child-6': { group: 'child', ageMin: 6, ageMax: 12, ageLabel: '6–12', program: 'Child Shinny' },
  'child-1': { group: 'child', ageMin: 1, ageMax: 12, ageLabel: '1–12', program: 'Child Shinny' },
  allages: { group: 'allages', ageMin: 6, ageMax: 99, ageLabel: '6+', program: 'Shinny' },
  leisure: { group: 'leisure', ageMin: 0, ageMax: 99, ageLabel: 'All ages', program: 'Leisure Skate' }
};

const state = {
  tab: 'today',
  rinkView: 'ice',
  tool: 'move',
  schedule: null,
  odr: null,
  profile: { ...L.DEFAULT_PROFILE, ...loadJSON(KEYS.profile, {}) },
  extras: { ...L.DEFAULT_EXTRAS, ...loadJSON(KEYS.extras, {}) },
  checklist: loadJSON(KEYS.checklist, {}),
  pushups: { ...L.clone(L.DEFAULT_PUSHUPS), ...loadJSON(KEYS.pushups, {}) },
  ics: loadJSON(KEYS.ics, []),
  manual: loadJSON(KEYS.manual, []),
  odrStore: {
    hidden: [],
    edits: {},
    added: [],
    ...loadJSON(KEYS.odr, {})
  },
  odrDate: L.todayISO(),
  odrFilter: 'youth'
};

let rinkApi = null;
let rinkStarting = null;
let timerId = null;
let timer = { running: false, left: 0, total: 45 };
let odrEditing = null;

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : fallback;
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch (err) {
    return fallback;
  }
}

function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 1400);
}

function events() {
  return L.allEvents(state.schedule, state.ics, state.manual);
}

function shortRink(name) {
  if (!name) return '';
  if (name.startsWith('Ramsden')) return 'Ramsden';
  if (name.startsWith('North')) return 'North Toronto';
  if (name.startsWith('Hodgson')) return 'Hodgson';
  return name;
}

function slotsFor(iso, pred) {
  if (!state.odr) return [];
  return state.odr.rinks.flatMap((rink) => L.resolveRinkSlots(rink, iso, state.odrStore).filter(pred));
}

function sourceDate(iso) {
  return L.parseISODate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderHeader() {
  const profile = state.profile;
  document.getElementById('profile-name-label').textContent = profile.name || L.DEFAULT_PROFILE.name;
  document.getElementById('profile-sub-label').textContent = `#${profile.northernNumber || '14'} ${profile.school || 'Northern Secondary'} · #${profile.leasideNumber || '10'} ${profile.club || 'Leaside'}`;
  document.getElementById('profile-meta-label').textContent = `${profile.height || "5'6\""} · ${profile.bodyFat || '9'}% body fat`;
}

function dayChecks(iso) {
  return state.checklist[iso] || { pushups: false, office: false, odr: false };
}

function renderToday() {
  const today = L.todayISO();
  const plan = L.planFor(today);
  const checks = dayChecks(today);
  const dayEvents = events().filter((event) => L.overlapsDay(event, today));
  const banners = state.extras.gameDayBanner ? dayEvents.filter(L.isBannerEvent) : [];
  const coed = slotsFor(today, L.isCoedYouth);
  const girls = slotsFor(today, L.isGirlsYouth);
  const streak = L.streakCount(state.checklist, today);
  const root = document.getElementById('today-root');

  const bannerHTML = banners.map((event) => {
    const kind = event.type === 'playoff' ? 'PLAYOFFS' : event.type === 'practice' ? 'PRACTICE DAY' : 'GAME DAY';
    const dismiss = event.dismiss ? ` · Leave school at ${esc(L.formatTime(event.dismiss))}` : '';
    return `<article class="banner">
      <strong>${kind}</strong>
      <div class="title">${esc(L.eventTitle(event))}</div>
      <p>${esc(L.arenaLabel(event))}</p>
      <p>${esc(event.type === 'game' ? `Puck drop ${L.timeLabel(event)}` : L.timeLabel(event))}${dismiss}</p>
    </article>`;
  }).join('');

  const scheduleHTML = dayEvents.length
    ? dayEvents.map((event) => `<p><strong>${esc(L.eventTitle(event))}</strong> · ${esc(L.arenaLabel(event))} · ${esc(L.timeLabel(event))}${event.dismiss ? ` · Dismiss ${esc(L.formatTime(event.dismiss))}` : ''}</p>`).join('')
    : '<p class="muted">No team game or practice today.</p>';

  const iceHTML = coed.length
    ? coed.map((slot) => `<p class="ice-line">${esc(shortRink(slot.rinkName))} · ${esc(L.formatTimeRange(slot.start, slot.end))} · ${esc(slot.ageLabel)}</p>`).join('')
    : '<p class="muted">No co-ed youth shinny posted today.</p>';

  const girlsNote = girls.length
    ? '<p class="skip-line">Girls-only youth ice is also posted. It’s marked in ODR — not your session.</p>'
    : '';

  const streakHTML = state.extras.streak && streak > 0
    ? `<span class="pill">${streak}-day streak</span>`
    : '';

  const timerHTML = state.extras.restTimer
    ? `<div class="timer-row">
        <button type="button" class="btn" id="rest-45">Rest 0:45</button>
        <button type="button" class="btn" id="rest-60">Rest 1:00</button>
      </div>
      <div class="rest-display" id="rest-display" hidden></div>
      <button type="button" class="linkish" id="rest-stop" hidden>Stop timer</button>`
    : '';

  const presetBtn = plan.odr.preset
    ? `<button type="button" class="linkish" data-open-preset="${esc(plan.odr.preset)}">Show this drill on the ice</button>`
    : '';

  root.innerHTML = `
    <div class="spread" style="margin-bottom:10px">
      <div>
        <p class="kicker">Today</p>
        <h2>${esc(L.formatLong(today))}</h2>
      </div>
      ${streakHTML}
    </div>
    ${bannerHTML}
    <article class="card card-feature push-card">
      <div class="spread">
        <div>
          <p class="kicker">Daily set</p>
          <div class="hero-num">20</div>
        </div>
        <div>
          <p class="cue-hero" id="cue-hero">Elbows tucked at 45°</p>
          <p class="cue-row">Chest to fist-height · Tight core · Full lockout</p>
        </div>
      </div>
      <button type="button" class="check" id="check-pushups" aria-pressed="${checks.pushups ? 'true' : 'false'}">
        <span class="box"></span><span>Push-ups done</span>
      </button>
      ${timerHTML}
    </article>
    <article class="card">
      <p class="kicker">${esc(plan.focus)}</p>
      <h3>${esc(plan.office.name)}</h3>
      <p class="muted">${esc(plan.sets)}</p>
      <button type="button" class="check" id="check-office" aria-pressed="${checks.office ? 'true' : 'false'}">
        <span class="box"></span><span>Off-ice done</span>
      </button>
    </article>
    <article class="card">
      <p class="kicker">ODR drill</p>
      <h3>${esc(plan.odr.name)}</h3>
      <p class="muted">${esc(plan.odrDetail)}</p>
      ${presetBtn}
      <button type="button" class="check" id="check-odr" aria-pressed="${checks.odr ? 'true' : 'false'}">
        <span class="box"></span><span>On-ice drill done</span>
      </button>
    </article>
    <section id="odr-today">
      <p class="section-label">ODR ice today</p>
      <article class="card">${iceHTML}${girlsNote}</article>
    </section>
    <section>
      <p class="section-label">Schedule</p>
      <article class="card stack">${scheduleHTML}</article>
    </section>`;
  paintTimer();
}

function renderWeek() {
  const today = L.todayISO();
  const end = L.addDays(today, 6);
  const days = Array.from({ length: 7 }, (_, i) => L.addDays(today, i));
  const upcoming = events()
    .filter((event) => L.isUpcomingGame(event, today))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));

  const strip = upcoming.map((event) => {
    const inWeek = L.overlapsRange(event, today, end);
    const isToday = L.overlapsDay(event, today);
    const cls = isToday ? 'is-today' : inWeek ? 'is-hot' : '';
    const badge = isToday ? '<span class="pill pill-today">Today</span>' : inWeek ? '<span class="pill">This week</span>' : '';
    const dismiss = event.dismiss ? `<p>Dismiss ${esc(L.formatTime(event.dismiss))}</p>` : '';
    const when = event.type === 'game' ? `Puck drop ${L.timeLabel(event)}` : L.timeLabel(event);
    return `<article class="game-card ${cls}">
      <div class="spread"><span class="muted">${esc(L.formatRange(event.date, event.endDate))}</span>${badge}</div>
      <h3>${esc(L.eventTitle(event))}</h3>
      <p>${esc(L.arenaLabel(event))}</p>
      <p>${esc(when)}</p>
      ${dismiss}
      <p class="muted">Junior Red</p>
    </article>`;
  }).join('') || '<p class="muted">No upcoming games on the schedule.</p>';

  const rail = days.map((iso) => {
    const hasGame = events().some((event) => L.isOwnNorthern(event) && (event.type === 'game' || event.type === 'playoff') && L.overlapsDay(event, iso));
    const label = L.parseISODate(iso).toLocaleDateString('en-US', { weekday: 'narrow' });
    return `<button type="button" data-jump="${iso}" class="${iso === today ? 'is-today' : ''} ${hasGame ? 'has-game' : ''}">${label}<br>${iso.slice(8)}</button>`;
  }).join('');

  const cards = days.map((iso) => {
    const plan = L.planFor(iso);
    const dayEvents = events().filter((event) => L.overlapsDay(event, iso));
    const games = dayEvents.filter((event) => event.type === 'game' || event.type === 'playoff' || event.type === 'practice' || event.type === 'event');
    const coed = slotsFor(iso, L.isCoedYouth);
    const girls = slotsFor(iso, L.isGirlsYouth);
    const hasGame = dayEvents.some((event) => L.isOwnNorthern(event) && (event.type === 'game' || event.type === 'playoff'));
    const gameHTML = games.map((event) => {
      const dismiss = event.dismiss ? ` · Dismiss ${esc(L.formatTime(event.dismiss))}` : '';
      return `<p><strong>${esc(L.eventTitle(event))}</strong><br>${esc(L.arenaLabel(event))} · ${esc(L.timeLabel(event))}${dismiss}</p>`;
    }).join('');
    const ice = coed.map((slot) => `${shortRink(slot.rinkName)} ${L.formatTimeRange(slot.start, slot.end)}`).join(' · ');
    return `<article class="card day-card ${iso === today ? 'is-today' : ''} ${hasGame ? 'has-game' : ''}" id="day-${iso}">
      <div class="spread"><h3>${esc(L.formatPretty(iso))}</h3>${iso === today ? '<span class="pill">Today</span>' : ''}</div>
      ${gameHTML}
      ${hasGame ? '<p class="muted">Short off-ice — save the legs.</p>' : ''}
      <p class="muted">${esc(plan.focus)} · ${esc(plan.office.name)}</p>
      <p class="muted">ODR drill · ${esc(plan.odr.name)}</p>
      ${ice ? `<p class="ice-line">${esc(ice)}</p>` : '<p class="muted">No co-ed youth ice.</p>'}
      ${girls.length ? '<p class="skip-line">Girls-only ice posted — see ODR.</p>' : ''}
    </article>`;
  }).join('');

  const saved = [...state.ics.map((event) => ({ ...event, source: 'ics' })), ...state.manual.map((event) => ({ ...event, source: 'manual' }))];
  const savedHTML = saved.length
    ? saved.map((event) => `<div class="spread slot">
        <div><strong>${esc(event.opponent || event.summary)}</strong><p class="muted">${esc(L.formatPretty(event.date))}${event.time ? ` · ${esc(L.formatTime(event.time))}` : ''}${event.location ? ` · ${esc(event.location)}` : ''}</p></div>
        <button type="button" class="linkish" data-remove-event="${esc(event.id)}" data-source="${esc(event.source)}">Remove</button>
      </div>`).join('')
    : '<p class="muted">Nothing imported yet.</p>';

  document.getElementById('week-root').innerHTML = `
    <p class="section-label">Upcoming games</p>
    <p class="muted" style="margin-bottom:8px">Northern Junior Red · 2026–27</p>
    <div class="upcoming" id="upcoming">${strip}</div>
    <p class="section-label">Next 7 days</p>
    <div class="day-rail">${rail}</div>
    <div id="week-days">${cards}</div>
    <p class="section-label">Calendar import</p>
    <article class="card">
      <p class="muted">Export an .ics from Apple Calendar, TeamSnap, or Google Calendar.</p>
      <div class="btn-row" style="margin-top:10px">
        <label class="btn btn-primary" for="ics-file" style="text-align:center">Import .ics</label>
        <button type="button" class="btn" id="add-event-btn">+ Add Game / Practice</button>
      </div>
      <input id="ics-file" type="file" accept=".ics,text/calendar" hidden>
    </article>
    <p class="section-label">Saved on this phone</p>
    <article class="card" id="saved-events">${savedHTML}</article>`;
}

function renderOdr() {
  const odr = state.odr;
  const iso = state.odrDate;
  const cov = odr.coverage;
  const outside = iso < cov.start || iso > cov.end;
  const filters = [
    ['youth', 'Youth 13–17/18'],
    ['child', 'Child 6–12'],
    ['all', 'All Ages / Leisure']
  ].map(([id, label]) => `<button type="button" data-filter="${id}" aria-pressed="${state.odrFilter === id ? 'true' : 'false'}">${label}</button>`).join('');

  const cards = odr.rinks.map((rink) => {
    const slots = L.resolveRinkSlots(rink, iso, state.odrStore).filter((slot) => L.matchesFilter(slot, state.odrFilter));
    const place = [rink.aka, rink.address].filter(Boolean).join(' · ');
    const flag = rink.note ? `<p class="flag">${esc(rink.note)}</p>` : '';
    const body = slots.length
      ? slots.map((slot) => {
        const girls = slot.gender === 'girls';
        const coed = L.isCoedYouth(slot);
        const badge = girls
          ? '<span class="badge badge-girls">Girls only</span>'
          : coed
            ? '<span class="badge badge-coed">Co-ed</span>'
            : '';
        const source = slot.manual || slot.edited
          ? '<span class="badge badge-manual">Manual</span>'
          : '<span class="badge">City</span>';
        return `<div class="slot ${girls ? 'is-girls' : ''} ${coed ? 'is-coed' : ''}">
          <div class="slot-top"><strong>${esc(L.formatTimeRange(slot.start, slot.end))}</strong><span>${badge} ${source}</span></div>
          <p>${esc(slot.program)} · ${esc(slot.ageLabel)}</p>
          ${girls ? '<p class="girls-warn">Not your session</p>' : ''}
          ${slot.note ? `<p class="muted">${esc(slot.note)}</p>` : ''}
          <button type="button" class="linkish" data-edit-slot="${esc(slot.id)}" data-rink="${esc(slot.rinkId)}">Edit</button>
        </div>`;
      }).join('')
      : '<p class="muted">Nothing in this filter.</p>';
    return `<article class="card">
      <h2>${esc(rink.name)}</h2>
      <p class="muted">${esc(place)}</p>
      ${flag}
      ${body}
    </article>`;
  }).join('');

  const links = odr.rinks.map((rink) => `<a href="${esc(rink.url)}" target="_blank" rel="noopener noreferrer">${esc(shortRink(rink.name))}</a>`).join(' · ');

  document.getElementById('odr-root').innerHTML = `
    <p class="section-label">Outdoor rinks</p>
    <div class="filters">${filters}</div>
    <p class="muted">Co-ed youth is what Today and Week use. Girls-only slots are labeled so you can skip them.</p>
    <div class="date-bar">
      <button type="button" id="odr-prev" aria-label="Previous day">‹</button>
      <input type="date" id="odr-date" value="${esc(iso)}">
      <button type="button" id="odr-next" aria-label="Next day">›</button>
    </div>
    ${outside ? `<p class="flag">Outside the posted City window (${esc(sourceDate(cov.start))} – ${esc(sourceDate(cov.end))}). Add a manual slot if you have the time.</p>` : ''}
    <button type="button" class="btn btn-primary" id="odr-add" style="margin:10px 0">Edit / Add ODR Slot</button>
    ${cards}
    <footer class="source">
      <p>Source: ${esc(odr.source)} (refreshed ${esc(sourceDate(odr.refreshed))}; covers through ${esc(sourceDate(cov.end))})</p>
      <p>${links}</p>
    </footer>`;
}

function renderProgress() {
  const today = L.todayISO();
  const push = state.pushups;
  const target = Math.max(20, Math.min(30, Number(push.target) || 20));
  const logged = push.logs?.[today];
  const fill = ((target - 20) / 10) * 100;
  const days = Array.from({ length: 14 }, (_, i) => L.addDays(today, i - 13));
  const chart = days.map((iso) => {
    const reps = Number(push.logs?.[iso] || 0);
    const height = reps ? Math.max(8, Math.round((Math.min(reps, 30) / 30) * 100)) : 6;
    return `<div class="bar-col" title="${esc(iso)}"><div class="bar" style="height:${height}%"></div><span>${iso.slice(8)}</span></div>`;
  }).join('');
  const raise = logged && logged >= target && target < 30
    ? `<button type="button" class="btn" id="raise-target" style="margin-top:8px">Raise target to ${Math.min(30, logged)}</button>`
    : '';
  const streak = L.streakCount(state.checklist, today);
  const sessions = L.sessionCount(state.checklist);
  const profile = state.profile;
  const streakCard = state.extras.streak
    ? `<article class="card" id="streak-card"><p class="kicker">Streak</p><div class="hero-num" id="streak-count">${streak}</div><p class="muted">${streak === 1 ? 'day' : 'days'} in a row</p></article>`
    : '';

  document.getElementById('progress-root').innerHTML = `
    <p class="section-label">Progress</p>
    <article class="card">
      <p class="kicker">Sessions</p>
      <div class="hero-num" id="session-count">${sessions}</div>
      <p class="muted">Days with push-ups, off-ice, and the ODR drill checked.</p>
    </article>
    ${streakCard}
    <article class="card">
      <p class="kicker">Push-up progression</p>
      <p>Working target <strong id="target-label">${target}</strong> · goal 30 clean reps</p>
      <div class="meter" role="progressbar" aria-valuemin="20" aria-valuemax="30" aria-valuenow="${target}"><span style="width:${fill}%"></span></div>
      <div class="stepper">
        <button type="button" id="target-down" aria-label="Lower target">−</button>
        <input id="reps-input" inputmode="numeric" aria-label="Today's max reps" value="${logged ? esc(String(logged)) : ''}" placeholder="Reps">
        <button type="button" id="target-up" aria-label="Raise target">+</button>
      </div>
      <button type="button" class="btn btn-primary" id="log-reps" style="margin-top:8px">Log today’s max</button>
      ${raise}
      <p class="muted" style="margin-top:8px">${logged ? `Today: ${esc(String(logged))} reps` : 'No max logged today.'}</p>
      <div class="chart" id="push-chart">${chart}</div>
    </article>
    <article class="card">
      <p class="section-label">Athlete</p>
      <label class="field">Name <input id="profile-name" data-field="name" value="${esc(profile.name)}"></label>
      <label class="field">Northern number <input id="profile-northern" data-field="northernNumber" value="${esc(profile.northernNumber)}"></label>
      <label class="field">School <input id="profile-school" data-field="school" value="${esc(profile.school)}"></label>
      <label class="field">Leaside number <input id="profile-leaside" data-field="leasideNumber" value="${esc(profile.leasideNumber)}"></label>
      <label class="field">Club <input id="profile-club" data-field="club" value="${esc(profile.club)}"></label>
      <label class="field">Height <input id="profile-height" data-field="height" value="${esc(profile.height)}"></label>
      <label class="field">Body fat % <input id="profile-bf" data-field="bodyFat" inputmode="decimal" value="${esc(profile.bodyFat)}"></label>
    </article>
    <article class="card">
      <p class="section-label">Optional extras</p>
      <label class="toggle"><input type="checkbox" id="extra-streak" data-extra="streak" ${state.extras.streak ? 'checked' : ''}> Daily streak</label>
      <label class="toggle"><input type="checkbox" id="extra-timer" data-extra="restTimer" ${state.extras.restTimer ? 'checked' : ''}> Rest timer</label>
      <label class="toggle"><input type="checkbox" id="extra-banner" data-extra="gameDayBanner" ${state.extras.gameDayBanner ? 'checked' : ''}> Game-day banner</label>
    </article>`;
}

function renderCues() {
  const groups = ['Off-Ice', 'On-Ice'];
  document.getElementById('rink-cues').innerHTML = groups.map((group) => {
    const cards = L.DRILLS.filter((drill) => drill.group === group).map((drill) => `
      <article class="card cue-card">
        <p class="kicker">${esc(drill.dose)}</p>
        <h3>${esc(drill.name)}</h3>
        <ul>${drill.cues.map((cue) => `<li>${esc(cue)}</li>`).join('')}</ul>
        ${drill.preset ? `<button type="button" class="linkish" data-open-preset="${esc(drill.preset)}">Show on the 3D rink</button>` : ''}
      </article>`).join('');
    return `<p class="section-label group-label">${group}</p>${cards}`;
  }).join('') + '<p class="muted">Pain means stop. Soreness is fine.</p>';
}

function paintRink(layout) {
  document.getElementById('rink-stats').textContent = L.layoutSummary(layout);
  const info = layout.preset && L.PRESETS[layout.preset];
  document.getElementById('rink-blurb').textContent = info ? info.blurb : 'Tap the ice to drop cones and pucks.';
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.preset === layout.preset ? 'true' : 'false');
  });
}

function paintCamera(mode) {
  document.getElementById('cam-angled').setAttribute('aria-pressed', mode === 'angled' ? 'true' : 'false');
  document.getElementById('cam-top').setAttribute('aria-pressed', mode === 'top' ? 'true' : 'false');
  const hint = document.getElementById('rink-hint');
  if (rinkApi?.mode === '2d') {
    hint.textContent = 'Drag to pan. Pinch to zoom. Drag a cone or puck to move it.';
    return;
  }
  hint.textContent = mode === 'top'
    ? 'Drag to pan. Pinch to zoom. Drag a cone or puck to move it.'
    : 'One finger orbits. Two fingers pan and zoom. Drag a cone or puck to move it.';
}

function paintTools() {
  document.getElementById('tool-cone').setAttribute('aria-pressed', state.tool === 'cone' ? 'true' : 'false');
  document.getElementById('tool-puck').setAttribute('aria-pressed', state.tool === 'puck' ? 'true' : 'false');
}

async function ensureRink() {
  if (rinkApi) {
    if (state.tab === 'rink' && state.rinkView === 'ice') rinkApi.resume();
    return rinkApi;
  }
  if (rinkStarting) {
    await rinkStarting;
    if (state.tab === 'rink' && state.rinkView === 'ice') rinkApi?.resume();
    return rinkApi;
  }
  const stage = document.getElementById('rink-stage');
  const loading = document.getElementById('rink-loading');
  loading.hidden = false;
  const saved = loadJSON(KEYS.rink, null);
  rinkStarting = mountRink(stage, {
    layout: saved && saved.cones ? saved : L.presetLayout('start-stop'),
    onChange(layout) {
      save(KEYS.rink, layout);
      paintRink(layout);
    },
    onCamera: paintCamera
  });
  try {
    rinkApi = await rinkStarting;
  } finally {
    rinkStarting = null;
  }
  loading.hidden = true;
  stage.dataset.engine = rinkApi.mode;
  document.getElementById('rink-mode-note').textContent = rinkApi.mode === '2d'
    ? '2D ice — 3D isn’t available right now.'
    : '';
  paintRink(rinkApi.getLayout());
  paintCamera(rinkApi.getCamera());
  rinkApi.setTool(state.tool);
  if (state.tab === 'rink' && state.rinkView === 'ice') rinkApi.resume();
  else rinkApi.pause();
  return rinkApi;
}

function setRinkView(view) {
  state.rinkView = view === 'cues' ? 'cues' : 'ice';
  document.getElementById('rink-ice').hidden = state.rinkView !== 'ice';
  document.getElementById('rink-cues').hidden = state.rinkView !== 'cues';
  document.getElementById('view-ice').setAttribute('aria-pressed', state.rinkView === 'ice' ? 'true' : 'false');
  document.getElementById('view-cues').setAttribute('aria-pressed', state.rinkView === 'cues' ? 'true' : 'false');
  if (state.rinkView === 'ice') ensureRink();
  else rinkApi?.pause();
}

function setTab(name) {
  state.tab = name;
  document.querySelectorAll('[data-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.panel !== name;
  });
  document.querySelectorAll('.tabbar [data-tab]').forEach((btn) => {
    const on = btn.dataset.tab === name;
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  if (name === 'today') renderToday();
  if (name === 'week') renderWeek();
  if (name === 'odr') renderOdr();
  if (name === 'progress') renderProgress();
  if (name === 'rink') setRinkView(state.rinkView);
  else rinkApi?.pause();
}

function toggleCheck(key) {
  const iso = L.todayISO();
  const day = { pushups: false, office: false, odr: false, ...dayChecks(iso) };
  day[key] = !day[key];
  state.checklist[iso] = day;
  save(KEYS.checklist, state.checklist);
  renderToday();
}

function setExtra(name, on) {
  state.extras[name] = on;
  save(KEYS.extras, state.extras);
  if (name === 'restTimer' && !on) stopRest();
  syncGear();
  if (!document.getElementById('panel-today').hidden) renderToday();
  if (!document.getElementById('panel-progress').hidden) renderProgress();
}

function syncGear() {
  document.getElementById('sheet-streak').checked = !!state.extras.streak;
  document.getElementById('sheet-timer').checked = !!state.extras.restTimer;
  document.getElementById('sheet-banner').checked = !!state.extras.gameDayBanner;
}

function startRest(seconds) {
  stopRest();
  timer = { running: true, left: seconds, total: seconds };
  paintTimer();
  timerId = setInterval(() => {
    timer.left -= 1;
    if (timer.left <= 0) {
      stopRest();
      toast('Rest done');
      document.querySelector('.push-card')?.classList.add('flash');
      setTimeout(() => document.querySelector('.push-card')?.classList.remove('flash'), 700);
    } else {
      paintTimer();
    }
  }, 1000);
}

function stopRest() {
  timer.running = false;
  if (timerId) clearInterval(timerId);
  timerId = null;
  paintTimer();
}

function paintTimer() {
  const display = document.getElementById('rest-display');
  const stop = document.getElementById('rest-stop');
  if (!display) return;
  display.hidden = !timer.running;
  if (stop) stop.hidden = !timer.running;
  if (!timer.running) return;
  const minutes = Math.floor(timer.left / 60);
  const seconds = timer.left % 60;
  display.textContent = `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function groupKey(slot) {
  if (slot.group === 'youth' && slot.ageMax >= 18) return 'youth-18';
  if (slot.group === 'youth') return 'youth-17';
  if (slot.group === 'child' && slot.ageMin <= 1) return 'child-1';
  if (slot.group === 'child') return 'child-6';
  if (slot.group === 'leisure') return 'leisure';
  return 'allages';
}

function fillRinkSelect() {
  const select = document.getElementById('odr-rink');
  select.innerHTML = state.odr.rinks.map((rink) => `<option value="${esc(rink.id)}">${esc(rink.name)}</option>`).join('');
}

function syncOdrWhen() {
  const once = document.getElementById('odr-repeat').value === 'once';
  document.getElementById('odr-weekday-field').hidden = once;
  document.getElementById('odr-date-field').hidden = !once;
}

function openOdrDialog(slot, rinkId) {
  const form = document.getElementById('odr-form');
  form.reset();
  document.getElementById('odr-error').textContent = '';
  fillRinkSelect();
  const added = state.odrStore.added.find((item) => item.id === slot?.id);
  odrEditing = slot ? { id: slot.id, rinkId, origin: added ? 'added' : 'city' } : null;
  document.getElementById('odr-dialog-title').textContent = slot ? 'Edit ODR slot' : 'Add ODR slot';
  document.getElementById('odr-hide').hidden = !slot;
  document.getElementById('odr-hide').textContent = added || !slot ? 'Delete' : 'Hide';
  const when = document.getElementById('odr-when');
  const note = document.getElementById('odr-schedule-note');
  if (!slot) {
    when.hidden = false;
    note.textContent = 'Manual slots stay on this phone and show next to the City times.';
    document.getElementById('odr-rink').value = rinkId || state.odr.rinks[0].id;
    document.getElementById('odr-group').value = 'youth-17';
    document.getElementById('odr-program').value = GROUPS['youth-17'].program;
    document.getElementById('odr-repeat').value = 'weekly';
    document.getElementById('odr-weekday').value = String(L.weekday(state.odrDate));
    document.getElementById('odr-once-date').value = state.odrDate;
    document.getElementById('odr-rink-field').hidden = false;
    syncOdrWhen();
  } else if (odrEditing.origin === 'city') {
    when.hidden = true;
    const whenText = slot.dates?.length
      ? `Posted dates: ${slot.dates.map((date) => L.formatPretty(date)).join(', ')}`
      : `Posted every ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][Number(slot.weekday)] || 'week'}`;
    note.textContent = `${whenText}. Saving marks this one manual.`;
    document.getElementById('odr-rink').value = rinkId;
    document.getElementById('odr-rink-field').hidden = true;
    document.getElementById('odr-group').value = groupKey(slot);
    document.getElementById('odr-program').value = slot.program;
    document.getElementById('odr-girls').checked = slot.gender === 'girls';
    document.getElementById('odr-start').value = slot.start;
    document.getElementById('odr-end').value = slot.end;
    document.getElementById('odr-note').value = slot.note || '';
  } else {
    when.hidden = false;
    note.textContent = 'This manual slot is stored on this phone.';
    document.getElementById('odr-rink').value = slot.rinkId;
    document.getElementById('odr-rink-field').hidden = false;
    document.getElementById('odr-group').value = groupKey(slot);
    document.getElementById('odr-program').value = slot.program;
    document.getElementById('odr-girls').checked = slot.gender === 'girls';
    document.getElementById('odr-start').value = slot.start;
    document.getElementById('odr-end').value = slot.end;
    document.getElementById('odr-note').value = slot.note || '';
    if (slot.dates?.length) {
      document.getElementById('odr-repeat').value = 'once';
      document.getElementById('odr-once-date').value = slot.dates[0];
    } else {
      document.getElementById('odr-repeat').value = 'weekly';
      document.getElementById('odr-weekday').value = String(slot.weekday ?? 0);
    }
    syncOdrWhen();
  }
  document.getElementById('odr-dialog').showModal();
}

function readOdrFields() {
  const spec = GROUPS[document.getElementById('odr-group').value] || GROUPS['youth-17'];
  const start = document.getElementById('odr-start').value;
  const end = document.getElementById('odr-end').value;
  if (!start || !end || end <= start) return { error: 'End time needs to be after the start.' };
  return {
    program: document.getElementById('odr-program').value.trim() || spec.program,
    group: spec.group,
    ageMin: spec.ageMin,
    ageMax: spec.ageMax,
    ageLabel: spec.ageLabel,
    gender: document.getElementById('odr-girls').checked ? 'girls' : 'coed',
    start,
    end,
    note: document.getElementById('odr-note').value.trim(),
    verified: false,
    manual: true
  };
}

function saveOdrForm(event) {
  event.preventDefault();
  const fields = readOdrFields();
  if (fields.error) {
    document.getElementById('odr-error').textContent = fields.error;
    return;
  }
  if (!odrEditing) {
    const repeat = document.getElementById('odr-repeat').value;
    const slot = {
      ...fields,
      id: `manual-${Date.now().toString(36)}`,
      rinkId: document.getElementById('odr-rink').value,
      weekday: repeat === 'weekly' ? Number(document.getElementById('odr-weekday').value) : null,
      dates: repeat === 'once' ? [document.getElementById('odr-once-date').value] : null
    };
    if (repeat === 'once' && !slot.dates[0]) {
      document.getElementById('odr-error').textContent = 'Pick a date.';
      return;
    }
    state.odrStore.added.push(slot);
  } else if (odrEditing.origin === 'city') {
    state.odrStore.edits[odrEditing.id] = { ...(state.odrStore.edits[odrEditing.id] || {}), ...fields };
  } else {
    const repeat = document.getElementById('odr-repeat').value;
    state.odrStore.added = state.odrStore.added.map((slot) => {
      if (slot.id !== odrEditing.id) return slot;
      return {
        ...slot,
        ...fields,
        rinkId: document.getElementById('odr-rink').value,
        weekday: repeat === 'weekly' ? Number(document.getElementById('odr-weekday').value) : null,
        dates: repeat === 'once' ? [document.getElementById('odr-once-date').value] : null
      };
    });
  }
  save(KEYS.odr, state.odrStore);
  document.getElementById('odr-dialog').close();
  toast('ODR slot saved');
  renderOdr();
  if (!document.getElementById('panel-today').hidden) renderToday();
}

function hideOdrSlot() {
  if (!odrEditing) return;
  if (odrEditing.origin === 'added') {
    state.odrStore.added = state.odrStore.added.filter((slot) => slot.id !== odrEditing.id);
  } else if (!state.odrStore.hidden.includes(odrEditing.id)) {
    state.odrStore.hidden.push(odrEditing.id);
  }
  save(KEYS.odr, state.odrStore);
  document.getElementById('odr-dialog').close();
  toast(odrEditing.origin === 'added' ? 'Slot deleted' : 'City slot hidden on this phone');
  renderOdr();
}

function openEventDialog() {
  const form = document.getElementById('event-form');
  form.reset();
  document.getElementById('event-error').textContent = '';
  document.getElementById('event-date').value = L.todayISO();
  document.getElementById('event-team').value = 'Northern Red Knights (JR R)';
  document.getElementById('event-dialog').showModal();
}

function saveEvent(event) {
  event.preventDefault();
  const date = document.getElementById('event-date').value;
  const opponent = document.getElementById('event-opponent').value.trim();
  if (!date || !opponent) {
    document.getElementById('event-error').textContent = 'Add a date and a name.';
    return;
  }
  const type = document.getElementById('event-type').value;
  const item = L.normalizeEvent({
    id: `manual-${Date.now().toString(36)}`,
    date,
    time: document.getElementById('event-time').value,
    dismiss: document.getElementById('event-dismiss').value,
    opponent,
    location: document.getElementById('event-location').value.trim(),
    team: document.getElementById('event-team').value.trim(),
    type,
    status: document.getElementById('event-time').value ? 'scheduled' : 'tba'
  }, 'manual');
  state.manual.push(item);
  save(KEYS.manual, state.manual);
  document.getElementById('event-dialog').close();
  toast('Saved');
  renderWeek();
  if (!document.getElementById('panel-today').hidden) renderToday();
}

function removeEvent(id, source) {
  if (source === 'ics') state.ics = state.ics.filter((event) => event.id !== id);
  else state.manual = state.manual.filter((event) => event.id !== id);
  save(KEYS.ics, state.ics);
  save(KEYS.manual, state.manual);
  renderWeek();
  toast('Removed');
}

async function importIcs(file) {
  const text = await file.text();
  const parsed = L.parseICS(text);
  if (!parsed.length) {
    toast('No events in that file');
    return;
  }
  state.ics = L.mergeICS(state.ics, parsed);
  save(KEYS.ics, state.ics);
  toast(`Imported ${parsed.length} event${parsed.length === 1 ? '' : 's'}`);
  renderWeek();
  if (!document.getElementById('panel-today').hidden) renderToday();
}

function logReps() {
  const raw = document.getElementById('reps-input').value;
  const reps = Math.round(Number(raw));
  if (!reps || reps < 1) {
    toast('Enter today’s reps');
    return;
  }
  state.pushups.logs = state.pushups.logs || {};
  state.pushups.logs[L.todayISO()] = Math.min(80, reps);
  save(KEYS.pushups, state.pushups);
  renderProgress();
  toast('Push-ups logged');
}

function setTarget(next) {
  state.pushups.target = Math.max(20, Math.min(30, next));
  save(KEYS.pushups, state.pushups);
  renderProgress();
}

function bind() {
  document.body.addEventListener('click', async (event) => {
    const tab = event.target.closest('[data-tab]');
    if (tab) {
      setTab(tab.dataset.tab);
      return;
    }
    if (event.target.closest('#profile-btn')) {
      setTab('progress');
      document.getElementById('profile-name')?.focus();
      return;
    }
    if (event.target.closest('#gear-btn')) {
      syncGear();
      document.getElementById('gear-dialog').showModal();
      return;
    }
    if (event.target.closest('#gear-done')) document.getElementById('gear-dialog').close();
    const check = event.target.closest('.check');
    if (check) toggleCheck(check.id.replace('check-', ''));
    if (event.target.closest('#rest-45')) startRest(45);
    if (event.target.closest('#rest-60')) startRest(60);
    if (event.target.closest('#rest-stop')) stopRest();
    const preset = event.target.closest('[data-open-preset]');
    if (preset) {
      state.rinkView = 'ice';
      setTab('rink');
      await ensureRink();
      rinkApi?.loadPreset(preset.dataset.openPreset);
      return;
    }
    const view = event.target.closest('[data-rinkview]');
    if (view) setRinkView(view.dataset.rinkview);
    const presetBtn = event.target.closest('[data-preset]');
    if (presetBtn) {
      await ensureRink();
      rinkApi?.loadPreset(presetBtn.dataset.preset);
    }
    const tool = event.target.closest('[data-tool]');
    if (tool) {
      state.tool = state.tool === tool.dataset.tool ? 'move' : tool.dataset.tool;
      paintTools();
      rinkApi?.setTool(state.tool);
    }
    if (event.target.closest('#tool-delete')) rinkApi?.deleteSelected();
    if (event.target.closest('#tool-save')) {
      if (rinkApi) save(KEYS.rink, rinkApi.getLayout());
      toast('Saved');
    }
    const clear = event.target.closest('#tool-clear');
    if (clear) {
      if (clear.dataset.armed === 'true') {
        rinkApi?.clear();
        clear.dataset.armed = 'false';
        clear.textContent = 'Clear';
        toast('Ice cleared');
      } else {
        clear.dataset.armed = 'true';
        clear.textContent = 'Sure?';
        setTimeout(() => {
          clear.dataset.armed = 'false';
          clear.textContent = 'Clear';
        }, 1600);
      }
    }
    const camera = event.target.closest('[data-camera]');
    if (camera) {
      await ensureRink();
      rinkApi?.setCamera(camera.dataset.camera);
    }
    const jump = event.target.closest('[data-jump]');
    if (jump) document.getElementById(`day-${jump.dataset.jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (event.target.closest('#add-event-btn')) openEventDialog();
    if (event.target.closest('#event-cancel')) document.getElementById('event-dialog').close();
    const remove = event.target.closest('[data-remove-event]');
    if (remove) removeEvent(remove.dataset.removeEvent, remove.dataset.source);
    const filter = event.target.closest('[data-filter]');
    if (filter) {
      state.odrFilter = filter.dataset.filter;
      renderOdr();
    }
    if (event.target.closest('#odr-prev')) {
      state.odrDate = L.addDays(state.odrDate, -1);
      renderOdr();
    }
    if (event.target.closest('#odr-next')) {
      state.odrDate = L.addDays(state.odrDate, 1);
      renderOdr();
    }
    if (event.target.closest('#odr-add')) openOdrDialog(null, state.odr.rinks[0].id);
    const edit = event.target.closest('[data-edit-slot]');
    if (edit) {
      const rink = state.odr.rinks.find((item) => item.id === edit.dataset.rink);
      const slots = L.resolveRinkSlots(rink, state.odrDate, state.odrStore);
      const slot = slots.find((item) => item.id === edit.dataset.editSlot) || state.odrStore.added.find((item) => item.id === edit.dataset.editSlot);
      if (slot) openOdrDialog(slot, edit.dataset.rink);
    }
    if (event.target.closest('#odr-cancel')) document.getElementById('odr-dialog').close();
    if (event.target.closest('#odr-hide')) hideOdrSlot();
    if (event.target.closest('#log-reps')) logReps();
    if (event.target.closest('#target-down')) setTarget((Number(state.pushups.target) || 20) - 1);
    if (event.target.closest('#target-up')) setTarget((Number(state.pushups.target) || 20) + 1);
    if (event.target.closest('#raise-target')) {
      const logged = Number(state.pushups.logs?.[L.todayISO()] || 0);
      setTarget(Math.min(30, logged));
    }
  });

  document.body.addEventListener('change', (event) => {
    const extra = event.target.dataset?.extra;
    if (extra && event.target.type === 'checkbox') setExtra(extra, event.target.checked);
    if (event.target.id === 'ics-file' && event.target.files?.[0]) {
      importIcs(event.target.files[0]);
      event.target.value = '';
    }
    if (event.target.id === 'odr-date') {
      state.odrDate = event.target.value || L.todayISO();
      renderOdr();
    }
    if (event.target.id === 'odr-repeat') syncOdrWhen();
    if (event.target.id === 'odr-group') {
      const spec = GROUPS[event.target.value];
      if (spec && !document.getElementById('odr-program').value) {
        document.getElementById('odr-program').value = spec.program;
      }
    }
  });

  document.body.addEventListener('input', (event) => {
    const field = event.target.dataset?.field;
    if (!field) return;
    state.profile[field] = event.target.value;
    save(KEYS.profile, state.profile);
    renderHeader();
  });

  document.getElementById('event-form').addEventListener('submit', saveEvent);
  document.getElementById('odr-form').addEventListener('submit', saveOdrForm);
}

async function boot() {
  renderHeader();
  renderCues();
  syncGear();
  bind();
  try {
    const [schedule, odr] = await Promise.all([
      fetch('./schedule.json').then((response) => {
        if (!response.ok) throw new Error('schedule');
        return response.json();
      }),
      fetch('./odr-schedule.json').then((response) => {
        if (!response.ok) throw new Error('odr');
        return response.json();
      })
    ]);
    state.schedule = schedule;
    state.odr = odr;
  } catch (err) {
    document.getElementById('today-root').textContent = 'Couldn’t load the schedule. Reload to try again.';
    return;
  }
  renderToday();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

boot();
