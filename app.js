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
  rink: 'ec-hockey-rink',
  cal: 'ec-hockey-cal'
};

const GROUPS = {
  'youth-17': { group: 'youth', ageMin: 13, ageMax: 17, ageLabel: '13–17', program: 'Youth Shinny' },
  'youth-18': { group: 'youth', ageMin: 13, ageMax: 18, ageLabel: '13–18', program: 'Youth Shinny' },
  'child-6': { group: 'child', ageMin: 6, ageMax: 12, ageLabel: '6–12', program: 'Child Shinny' },
  'child-1': { group: 'child', ageMin: 1, ageMax: 12, ageLabel: '1–12', program: 'Child Shinny' },
  allages: { group: 'allages', ageMin: 6, ageMax: 99, ageLabel: '6+', program: 'Shinny' },
  leisure: { group: 'leisure', ageMin: 0, ageMax: 99, ageLabel: 'All ages', program: 'Leisure Skate' }
};

const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const FEED_ERROR = 'Couldn’t reach that calendar from the app. Download the calendar file from TeamSnap or Apple Calendar, then tap “Import a downloaded calendar file instead.”';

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
  cal: { teamsnap: '', apple: '', ...loadJSON(KEYS.cal, {}) },
  odrDate: L.todayISO(),
  odrFilter: 'youth',
  weekDate: L.todayISO()
};

let rinkApi = null;
let rinkStarting = null;
let timerId = null;
let timer = { running: false, left: 0, total: 45 };
let odrEditing = null;
let justFinishedPush = false;
let justChecked = null;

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
  toast._t = setTimeout(() => el.classList.remove('show'), 1600);
}

function events() {
  return L.allEvents(state.schedule, state.ics, state.manual);
}

function isShown(event) {
  if (!['game', 'playoff', 'practice'].includes(event.type)) return false;
  if (event.source === 'team') return L.isOwnNorthern(event);
  return true;
}

function byWhen(a, b) {
  return a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || (a.opponent || '').localeCompare(b.opponent || '');
}

function shortRink(name) {
  if (!name) return '';
  if (name.startsWith('Ramsden')) return 'Ramsden';
  if (name.startsWith('North')) return 'North Toronto';
  if (name.startsWith('Hodgson')) return 'Hodgson';
  return name;
}

function rinkTitle(rink) {
  if (rink.id === 'ramsden') return 'Ramsden Park';
  if (rink.id === 'north-toronto') return 'North Toronto Memorial CC';
  if (rink.id === 'hodgson') return 'Hodgson Public School';
  return rink.aka || rink.name;
}

function rinkPlace(rink) {
  if (rink.id === 'hodgson') return [rink.name, rink.address].filter(Boolean).join(' · ');
  return [rink.aka, rink.address].filter(Boolean).join(' · ');
}

function slotsFor(iso, pred) {
  if (!state.odr) return [];
  return state.odr.rinks.flatMap((rink) => L.resolveRinkSlots(rink, iso, state.odrStore).filter(pred));
}

function sourceDate(iso) {
  return L.parseISODate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatTodayHead(iso) {
  const date = L.parseISODate(iso);
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
  const month = date.toLocaleDateString('en-US', { month: 'short' });
  return `${weekday}, ${month} ${date.getDate()}`;
}

function formatChip(iso) {
  const date = L.parseISODate(iso);
  const weekday = date.toLocaleDateString('en-US', { weekday: 'short' });
  const month = date.toLocaleDateString('en-US', { month: 'short' });
  return `${weekday} ${month} ${date.getDate()}`;
}

function mondayOf(iso) {
  const day = L.weekday(iso);
  const delta = day === 0 ? -6 : 1 - day;
  return L.addDays(iso, delta);
}

function clockMinutes(hhmm) {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return h * 60 + (m || 0);
}

function nowMinutes() {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

function ringSVG(done, total) {
  const radius = 22;
  const circ = 2 * Math.PI * radius;
  const dash = total ? (done / total) * circ : 0;
  return `<svg class="ring" viewBox="0 0 56 56" aria-hidden="true">
    <circle class="ring-track" cx="28" cy="28" r="${radius}"></circle>
    <circle class="ring-value" cx="28" cy="28" r="${radius}" stroke-dasharray="${dash.toFixed(2)} ${circ.toFixed(2)}"></circle>
  </svg>`;
}

function renderHeader() {
  const profile = state.profile;
  const northern = profile.northernNumber || '14';
  const leaside = profile.leasideNumber || '10';
  const club = profile.club || 'Leaside';
  document.getElementById('jersey-badge').textContent = northern;
  document.getElementById('profile-name-label').textContent = profile.name || L.DEFAULT_PROFILE.name;
  document.getElementById('profile-sub-label').textContent = `Northern #${northern} · ${club} #${leaside}`;
}

function dayRecord(iso) {
  return { pushups: false, office: false, odr: false, pushReps: 0, ...(state.checklist[iso] || {}) };
}

function saveDay(iso, day) {
  state.checklist[iso] = day;
  save(KEYS.checklist, state.checklist);
}

function youthWindows(iso) {
  return slotsFor(iso, L.isCoedYouth).sort((a, b) => a.start.localeCompare(b.start) || a.rinkName.localeCompare(b.rinkName));
}

function slotLive(slot, iso) {
  if (iso !== L.todayISO()) return '';
  const now = nowMinutes();
  const start = clockMinutes(slot.start);
  const end = clockMinutes(slot.end);
  if (now >= start && now < end) return 'open';
  if (now < start) return 'next';
  return 'past';
}

function renderToday() {
  const today = L.todayISO();
  const plan = L.planFor(today);
  const checks = dayRecord(today);
  const done = ['pushups', 'office', 'odr'].filter((key) => checks[key]).length;
  const todayEvents = events().filter((event) => isShown(event) && L.overlapsDay(event, today)).sort(byWhen);
  const upcoming = events().filter((event) => isShown(event) && (event.endDate || event.date) >= today && !L.overlapsDay(event, today)).sort(byWhen);
  const next = upcoming[0];
  const windows = youthWindows(today);
  const girls = slotsFor(today, L.isGirlsYouth);
  const reps = Math.max(0, Number(checks.pushReps) || 0);
  const streak = L.streakCount(state.checklist, today);
  const root = document.getElementById('today-root');
  root.removeAttribute('aria-busy');
  root.classList.remove('loading-skel');

  const streakHTML = state.extras.streak && streak > 0
    ? `<span class="pill">${streak}-day streak</span>`
    : '';

  let scheduleHTML = '';
  if (todayEvents.length) {
    scheduleHTML = todayEvents.map((event) => {
      const kind = event.type === 'playoff' ? "Today's Playoff" : event.type === 'practice' ? "Today's Practice" : "Today's Game";
      const when = event.type === 'game' ? `Puck drop ${L.timeLabel(event)}` : L.timeLabel(event);
      const dismiss = event.dismiss ? `<p>Leave school ${esc(L.formatTime(event.dismiss))}</p>` : '';
      const ready = state.extras.gameDayBanner && event.type !== 'practice'
        ? '<p class="ready-line">Readiness: short off-ice — save the legs.</p>'
        : '';
      return `<article class="game-hero">
        <div class="spread"><p class="kicker">${kind}</p>${streakHTML}</div>
        <h2>${esc(L.eventTitle(event))}</h2>
        <p>${esc(L.arenaLabel(event))}</p>
        <p class="num">${esc(when)}</p>
        ${dismiss}
        ${ready}
      </article>`;
    }).join('');
  } else if (next) {
    const label = next.type === 'playoff'
      ? `Next Playoff: ${formatChip(next.date)} · ${next.round || 'TBA'}`
      : next.type === 'practice'
        ? `Next Practice: ${formatChip(next.date)} · ${next.opponent || 'Practice'}`
        : `Next Game: ${formatChip(next.date)} vs ${next.opponent && next.opponent !== 'TBA' ? next.opponent : 'TBA'}`;
    scheduleHTML = `<button type="button" class="next-game" data-jump="${esc(next.date)}">${esc(label)}</button>`;
  } else {
    scheduleHTML = '<p class="muted" style="margin-bottom:12px">No game on the schedule.</p>';
  }

  const timerButtons = state.extras.restTimer
    ? `<div class="timer-row">
        <button type="button" class="btn" data-rest="45">Rest 0:45</button>
        <button type="button" class="btn" data-rest="60">Rest 1:00</button>
      </div>`
    : '';

  const cueList = (drill) => drill.cues.map((cue) => `<li>${esc(cue)}</li>`).join('');
  const drillCard = (key, drill, pill, preset) => {
    const presetBtn = preset
      ? `<button type="button" class="text-link" data-open-preset="${esc(preset)}">Show on the rink</button>`
      : '';
    return `<article class="drill-card ${checks[key] ? 'is-done' : ''}">
      <button type="button" class="check ${justChecked === key ? 'just-done' : ''}" id="check-${key}" aria-pressed="${checks[key] ? 'true' : 'false'}">
        <span class="box" aria-hidden="true"></span>
        <span class="check-body">
          <span class="check-title">${esc(drill.name)}</span>
          <span class="pill">${esc(pill)}</span>
        </span>
      </button>
      <details class="cues">
        <summary>Cues</summary>
        <ul>${cueList(drill)}</ul>
      </details>
      ${presetBtn}
      ${timerButtons}
    </article>`;
  };

  let nextMarked = false;
  const iceHTML = windows.length
    ? windows.map((slot) => {
      const live = slotLive(slot, today);
      let badge = '';
      if (live === 'open') badge = '<span class="pill pill-open">Open Now</span>';
      else if (live === 'next' && !nextMarked) {
        nextMarked = true;
        badge = '<span class="pill pill-next">Next</span>';
      }
      return `<div class="ice-row">
        <div>
          <strong>${esc(shortRink(slot.rinkName))}</strong>
          <span class="muted">${esc(slot.ageLabel)}</span>
        </div>
        <div style="text-align:right">
          <span class="when num">${esc(L.formatTimeRange(slot.start, slot.end))}</span>
          ${badge ? `<div style="margin-top:4px">${badge}</div>` : ''}
        </div>
      </div>`;
    }).join('')
    : '<p class="muted">No youth drop-in posted today.</p>';

  const girlsNote = girls.length
    ? '<p class="girls-note">Girls-only ice is posted today. It’s marked on the ODR tab.</p>'
    : '';

  root.innerHTML = `
    <div class="today-head">
      <div>
        <p class="kicker">Today's Plan</p>
        <h1 class="date-display" id="today-date">${esc(formatTodayHead(today))}</h1>
      </div>
      <div class="ring-wrap" aria-label="${done} of 3 done">
        ${ringSVG(done, 3)}
        <span class="ring-label">${done}/3</span>
      </div>
    </div>
    ${todayEvents.length ? '' : streakHTML ? `<div style="margin:-6px 0 10px">${streakHTML}</div>` : ''}
    ${scheduleHTML}
    <article class="card push-card ${checks.pushups ? 'is-done' : ''} ${justFinishedPush ? 'just-done' : ''}">
      <div class="push-top">
        <div>
          <p class="kicker">Daily anchor</p>
          <h2>20 Push-Ups</h2>
        </div>
        <div class="rep-readout num"><b id="push-count">${reps}</b><span>/20</span></div>
      </div>
      <p class="cue-hero">Elbows tucked at 45°</p>
      <p class="cue-row">Chest to fist-height · Tight core · Full lockout</p>
      <div class="rep-row">
        <button type="button" id="push-dec" aria-label="Remove one rep">−</button>
        <button type="button" id="push-inc" aria-label="Add one rep">+1</button>
        <button type="button" id="push-plus5" aria-label="Add five reps">+5</button>
      </div>
      <button type="button" class="check ${justFinishedPush ? 'just-done' : ''}" id="check-pushups" aria-pressed="${checks.pushups ? 'true' : 'false'}">
        <span class="box" aria-hidden="true"></span>
        <span>${checks.pushups ? 'Push-ups done' : 'Mark 20 done'}</span>
      </button>
      ${timerButtons}
    </article>
    <p class="section-label section-gap">Today's Workout</p>
    ${drillCard('office', plan.office, plan.sets)}
    ${drillCard('odr', plan.odr, plan.odr.dose, plan.odr.preset)}
    <p class="section-label section-gap">Today's Youth ODR</p>
    <article class="card">
      <div class="ice-list">${iceHTML}</div>
      ${girlsNote}
    </article>
    <button type="button" class="text-link" data-tab="odr">All outdoor rinks</button>`;
  justFinishedPush = false;
  justChecked = null;
}

function renderWeek() {
  const today = L.todayISO();
  const selected = state.weekDate || today;
  const monday = mondayOf(selected);
  const days = Array.from({ length: 7 }, (_, i) => L.addDays(monday, i));
  const sunday = days[6];
  const upcoming = events()
    .filter((event) => isShown(event) && (event.type === 'game' || event.type === 'playoff') && (event.endDate || event.date) >= today)
    .sort(byWhen);

  const rail = days.map((iso) => {
    const hasGame = events().some((event) => isShown(event) && L.overlapsDay(event, iso));
    const hasOdr = youthWindows(iso).length > 0;
    const done = L.checklistComplete(state.checklist[iso]);
    const dots = [
      '<i class="dot dot-work"></i>',
      hasGame ? '<i class="dot dot-game"></i>' : '',
      hasOdr ? '<i class="dot dot-odr"></i>' : '',
      done ? '<i class="dot dot-done"></i>' : ''
    ].join('');
    const labelBits = [L.formatPretty(iso)];
    if (hasGame) labelBits.push('game');
    if (hasOdr) labelBits.push('youth ice');
    return `<button type="button" class="day-pill ${iso === selected ? 'is-selected' : ''} ${iso === today ? 'is-today' : ''}" data-jump="${iso}" aria-label="${esc(labelBits.join(', '))}" aria-pressed="${iso === selected ? 'true' : 'false'}">
      <span class="dow">${DOW[L.weekday(iso)]}</span>
      <span class="dom">${iso.slice(8)}</span>
      <span class="dots">${dots}</span>
    </button>`;
  }).join('');

  const plan = L.planFor(selected);
  const dayEvents = events().filter((event) => isShown(event) && L.overlapsDay(event, selected)).sort(byWhen);
  const windows = youthWindows(selected);
  const girls = slotsFor(selected, L.isGirlsYouth);
  const gameHTML = dayEvents.length
    ? dayEvents.map((event) => {
      const dismiss = event.dismiss ? `<p>Leave school ${esc(L.formatTime(event.dismiss))}</p>` : '';
      const when = event.type === 'game' ? `Puck drop ${L.timeLabel(event)}` : L.timeLabel(event);
      return `<div class="detail-line"><strong>${esc(L.eventTitle(event))}</strong></div>
        <p class="muted">${esc(L.arenaLabel(event))} · ${esc(when)}</p>${dismiss}`;
    }).join('')
    : '<p class="muted">No game or practice.</p>';
  const iceHTML = windows.length
    ? windows.map((slot) => `<p>${esc(shortRink(slot.rinkName))} · ${esc(L.formatTimeRange(slot.start, slot.end))} · ${esc(slot.ageLabel)}</p>`).join('')
    : '<p class="muted">No youth drop-in.</p>';

  const timeline = upcoming.length
    ? `<ol class="timeline">${upcoming.map((event) => {
      const isToday = L.overlapsDay(event, today);
      const dismiss = event.dismiss ? `<p>Leave school ${esc(L.formatTime(event.dismiss))}</p>` : '';
      const when = event.type === 'game' ? `Puck drop ${L.timeLabel(event)}` : L.timeLabel(event);
      const badge = isToday ? '<span class="pill pill-today">Today</span>' : '';
      return `<li class="tl-item">
        <div class="tl-when"><strong>${esc(formatChip(event.date).split(' ').slice(1).join(' '))}</strong><span>${esc(event.time ? L.formatTime(event.time) : 'TBA')}</span></div>
        <article class="tl-card ${isToday ? 'is-today' : ''}">
          <div class="spread"><p class="kicker">${esc(event.type === 'playoff' ? (event.round || 'Playoffs') : 'Northern Red Knights')}</p>${badge}</div>
          <h3>${esc(L.eventTitle(event))}</h3>
          <p>${esc(L.arenaLabel(event))}</p>
          <p class="muted">${esc(when)}</p>
          ${dismiss}
        </article>
      </li>`;
    }).join('')}</ol>`
    : '<p class="muted">No upcoming games.</p>';

  const saved = [...state.ics.map((event) => ({ ...event, source: 'ics' })), ...state.manual.map((event) => ({ ...event, source: 'manual' }))];
  const feedName = (feed) => (feed === 'teamsnap' ? 'TeamSnap' : feed === 'apple' ? 'Apple Calendar' : feed === 'file' ? 'Calendar file' : 'Calendar');
  const savedHTML = saved.length
    ? saved.map((event) => `<div class="slot">
        <div class="slot-main">
          <strong>${esc(event.opponent || event.summary)}</strong>
          <p class="muted">${esc(L.formatPretty(event.date))}${event.time ? ` · ${esc(L.formatTime(event.time))}` : ''}${event.location ? ` · ${esc(event.location)}` : ''}</p>
          <p class="muted">${esc(event.source === 'manual' ? 'Added here' : feedName(event.feed))}</p>
        </div>
        <button type="button" class="edit-btn" data-remove-event="${esc(event.id)}" data-source="${esc(event.source)}">Remove</button>
      </div>`).join('')
    : '<p class="muted">Nothing added yet.</p>';

  const connected = [state.cal.teamsnap ? 'TeamSnap' : '', state.cal.apple ? 'Apple Calendar' : ''].filter(Boolean);
  const back = monday !== mondayOf(today)
    ? '<button type="button" class="text-link" id="week-today">Back to today</button>'
    : '';

  document.getElementById('week-root').innerHTML = `
    <p class="kicker">Week</p>
    <div class="week-nav">
      <button type="button" id="week-prev" aria-label="Previous week">‹</button>
      <p class="week-range">${esc(formatChip(monday))} – ${esc(formatChip(sunday))}</p>
      <button type="button" id="week-next" aria-label="Next week">›</button>
    </div>
    <div class="day-rail">${rail}</div>
    ${back}
    <article class="card day-detail">
      <div class="spread">
        <h2>${esc(formatTodayHead(selected))}</h2>
        ${selected === today ? '<span class="pill pill-today">Today</span>' : ''}
      </div>
      <div class="detail-block">
        <p class="kicker">Game / practice</p>
        ${gameHTML}
      </div>
      <div class="detail-block">
        <p class="kicker">Workout · ${esc(plan.focus)}</p>
        <div class="detail-line"><span>${esc(plan.office.name)}</span><span class="pill">${esc(plan.sets)}</span></div>
        <div class="detail-line"><span>${esc(plan.odr.name)}</span><span class="pill">${esc(plan.odr.dose)}</span></div>
      </div>
      <div class="detail-block">
        <p class="kicker">Youth ODR</p>
        ${iceHTML}
        ${girls.length ? '<p class="girls-note">Girls-only ice is posted. See ODR.</p>' : ''}
      </div>
    </article>
    <p class="section-label section-gap">Upcoming games</p>
    <p class="muted" style="margin:-4px 0 10px">Northern Red Knights · 2026–27</p>
    ${timeline}
    <p class="section-label section-gap">Schedule</p>
    <button type="button" class="btn btn-primary" id="connect-cal">Connect TeamSnap or Apple Calendar</button>
    <button type="button" class="btn" id="add-event-btn" style="width:100%;margin-top:8px">+ Add Game or Practice</button>
    ${connected.length ? `<p class="muted" style="margin-top:8px">${esc(connected.join(' and '))} connected.</p><button type="button" class="text-link" id="week-refresh">Refresh</button>` : ''}
    <p class="section-label section-gap">On this phone</p>
    <article class="card" id="saved-events">${savedHTML}</article>`;
}

function rinkStatus(rink, iso) {
  if (iso !== L.todayISO()) return '';
  const slots = L.resolveRinkSlots(rink, iso, state.odrStore).filter(L.isCoedYouth).sort((a, b) => a.start.localeCompare(b.start));
  const now = nowMinutes();
  const open = slots.find((slot) => now >= clockMinutes(slot.start) && now < clockMinutes(slot.end));
  if (open) return '<span class="pill pill-open">Open Now</span>';
  const next = slots.find((slot) => clockMinutes(slot.start) > now);
  if (next) return '<span class="pill pill-next">Next Youth Slot</span>';
  return '';
}

function renderOdr() {
  const odr = state.odr;
  if (!odr) return;
  const iso = state.odrDate;
  const cov = odr.coverage;
  const outside = iso < cov.start || iso > cov.end;
  const filters = [
    ['youth', 'Youth'],
    ['child', 'Child'],
    ['all', 'Skate']
  ].map(([id, label]) => `<button type="button" data-filter="${id}" aria-pressed="${state.odrFilter === id ? 'true' : 'false'}">${label}</button>`).join('');

  const cards = odr.rinks.map((rink) => {
    const slots = L.resolveRinkSlots(rink, iso, state.odrStore).filter((slot) => L.matchesFilter(slot, state.odrFilter));
    const unconfirmed = rink.youthUnconfirmedFrom && iso >= rink.youthUnconfirmedFrom;
    const body = slots.map((slot) => {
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
        <div class="slot-main">
          <div class="slot-top"><strong class="num">${esc(L.formatTimeRange(slot.start, slot.end))}</strong><span>${badge} ${source}</span></div>
          <p>${esc(slot.program)} · ${esc(slot.ageLabel)}</p>
          ${girls ? '<p class="girls-warn">Not your session</p>' : ''}
          ${slot.note ? `<p class="muted">${esc(slot.note)}</p>` : ''}
        </div>
        <button type="button" class="edit-btn" data-edit-slot="${esc(slot.id)}" data-rink="${esc(slot.rinkId)}">Edit</button>
      </div>`;
    }).join('');
    const unconfirmedRow = unconfirmed
      ? `<div class="slot is-unconfirmed">
          <div class="slot-main">
            <div class="slot-top"><strong>Youth Shinny 13–17</strong><span class="badge badge-unconfirmed">Unconfirmed</span></div>
            <p class="muted">Jan 4+ Hodgson youth times are not posted yet.</p>
          </div>
        </div>`
      : '';
    const empty = !body && !unconfirmedRow ? '<p class="muted">Nothing in this filter.</p>' : '';
    return `<article class="card">
      <div class="card-head">
        <h2>${esc(rinkTitle(rink))}</h2>
        ${rinkStatus(rink, iso)}
      </div>
      <p class="muted">${esc(rinkPlace(rink))}</p>
      ${unconfirmedRow}
      ${body || empty}
    </article>`;
  }).join('');

  const links = odr.rinks.map((rink) => `<a href="${esc(rink.url)}" target="_blank" rel="noopener noreferrer">${esc(rinkTitle(rink))}</a>`).join(' · ');
  const pretty = L.parseISODate(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

  document.getElementById('odr-root').innerHTML = `
    <p class="kicker">Toronto outdoor rinks</p>
    <h2 style="margin-bottom:10px">${esc(pretty)}</h2>
    <div class="segment" role="group" aria-label="Session filter">${filters}</div>
    <p class="muted">Youth is the co-ed drop-in Today uses. Girls-only slots are marked so you can skip them.</p>
    <div class="date-bar">
      <button type="button" id="odr-prev" aria-label="Previous day">‹</button>
      <input type="date" id="odr-date" value="${esc(iso)}">
      <button type="button" id="odr-next" aria-label="Next day">›</button>
    </div>
    ${outside ? `<p class="flag">Outside the posted City window (${esc(sourceDate(cov.start))} – ${esc(sourceDate(cov.end))}). Add a time if you have one.</p>` : ''}
    <button type="button" class="btn btn-primary" id="odr-add" style="margin:4px 0 12px">Edit or add a time</button>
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
  const fill = Math.max(8, ((target - 20) / 10) * 100);
  const days = Array.from({ length: 14 }, (_, i) => L.addDays(today, i - 13));
  const chart = days.map((iso) => {
    const reps = Number(push.logs?.[iso] || 0);
    const height = reps ? Math.max(8, Math.round((Math.min(reps, 30) / 30) * 100)) : 6;
    return `<div class="bar-col" title="${esc(iso)}"><div class="bar" style="height:${height}%"></div><span>${iso.slice(8)}</span></div>`;
  }).join('');
  const raise = logged && logged >= target && target < 30
    ? `<button type="button" class="btn" id="raise-target" style="margin-top:8px;width:100%">Raise target to ${Math.min(30, logged)}</button>`
    : '';
  const streak = L.streakCount(state.checklist, today);
  const sessions = L.sessionCount(state.checklist);
  const profile = state.profile;
  const monday = mondayOf(today);
  const week = Array.from({ length: 7 }, (_, i) => {
    const iso = L.addDays(monday, i);
    const complete = L.checklistComplete(state.checklist[iso]);
    return `<span>${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'][i]}<i class="${complete ? 'on' : ''} ${iso === today ? 'today' : ''}"></i></span>`;
  }).join('');
  const streakCard = state.extras.streak
    ? `<article class="card" id="streak-card"><p class="kicker">Streak</p><div class="stat-num" id="streak-count">${streak}</div><p class="muted">${streak === 1 ? 'day' : 'days'} in a row</p></article>`
    : '<article class="card"><p class="kicker">Streak</p><p class="muted">Turn on the daily streak in Settings.</p></article>';

  document.getElementById('progress-root').innerHTML = `
    <p class="kicker">Progress</p>
    <h2 style="margin-bottom:12px">How it’s going</h2>
    <div class="bento">
      ${streakCard}
      <article class="card">
        <p class="kicker">Sessions</p>
        <div class="stat-num" id="session-count">${sessions}</div>
        <p class="muted">Full days checked off.</p>
      </article>
      <article class="card span-2">
        <p class="kicker">Push-up progression</p>
        <p>Target <strong id="target-label">${target}</strong> · goal 30</p>
        <div class="meter-labels"><span>20</span><span>30</span></div>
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
      <article class="card span-2">
        <p class="kicker">This week</p>
        <p class="muted">A day fills in when push-ups, off-ice, and the drill are done.</p>
        <div class="week-dots">${week}</div>
      </article>
    </div>
    <article class="card">
      <p class="section-label">Athlete profile</p>
      <div class="profile-grid">
        <label class="field wide">Name <input id="profile-name" data-field="name" value="${esc(profile.name)}"></label>
        <label class="field">Northern # <input id="profile-northern" data-field="northernNumber" value="${esc(profile.northernNumber)}"></label>
        <label class="field">Leaside # <input id="profile-leaside" data-field="leasideNumber" value="${esc(profile.leasideNumber)}"></label>
        <label class="field wide">School <input id="profile-school" data-field="school" value="${esc(profile.school)}"></label>
        <label class="field wide">Club <input id="profile-club" data-field="club" value="${esc(profile.club)}"></label>
        <label class="field">Height <input id="profile-height" data-field="height" value="${esc(profile.height)}"></label>
        <label class="field">Body fat % <input id="profile-bf" data-field="bodyFat" inputmode="decimal" value="${esc(profile.bodyFat)}"></label>
      </div>
    </article>
    <article class="card">
      <p class="section-label">Optional extras</p>
      <label class="switch"><input type="checkbox" id="extra-streak" data-extra="streak" ${state.extras.streak ? 'checked' : ''}><span class="switch-ui" aria-hidden="true"></span><span>Daily streak</span></label>
      <label class="switch"><input type="checkbox" id="extra-timer" data-extra="restTimer" ${state.extras.restTimer ? 'checked' : ''}><span class="switch-ui" aria-hidden="true"></span><span>45s / 60s rest timer</span></label>
      <label class="switch"><input type="checkbox" id="extra-banner" data-extra="gameDayBanner" ${state.extras.gameDayBanner ? 'checked' : ''}><span class="switch-ui" aria-hidden="true"></span><span>Game-day readiness banner</span></label>
    </article>`;
}

function renderCues() {
  const groups = ['Off-Ice', 'On-Ice'];
  document.getElementById('rink-cues').innerHTML = `<p class="section-label section-gap">Drill cue cards</p>` + groups.map((group) => {
    const cards = L.DRILLS.filter((drill) => drill.group === group).map((drill) => `
      <article class="card cue-card">
        <div class="spread"><h3>${esc(drill.name)}</h3><span class="pill">${esc(drill.dose)}</span></div>
        <ul>${drill.cues.map((cue) => `<li>${esc(cue)}</li>`).join('')}</ul>
        ${drill.preset ? `<button type="button" class="text-link" data-open-preset="${esc(drill.preset)}">Show on the rink</button>` : ''}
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
    : 'Drag to look around. Pinch to zoom. Drag a cone or puck to move it.';
}

function paintTools() {
  document.getElementById('tool-cone').setAttribute('aria-pressed', state.tool === 'cone' ? 'true' : 'false');
  document.getElementById('tool-puck').setAttribute('aria-pressed', state.tool === 'puck' ? 'true' : 'false');
}

async function ensureRink() {
  if (rinkApi) {
    if (state.tab === 'rink') rinkApi.resume();
    return rinkApi;
  }
  if (rinkStarting) {
    await rinkStarting;
    if (state.tab === 'rink') rinkApi?.resume();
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
    ? 'Flat ice — 3D isn’t available on this phone.'
    : '';
  paintRink(rinkApi.getLayout());
  paintCamera(rinkApi.getCamera());
  rinkApi.setTool(state.tool);
  if (state.tab === 'rink') rinkApi.resume();
  else rinkApi.pause();
  return rinkApi;
}

function showRink() {
  state.rinkView = 'ice';
  const ice = document.getElementById('rink-ice');
  const cues = document.getElementById('rink-cues');
  if (ice) ice.hidden = false;
  if (cues) cues.hidden = false;
  ensureRink();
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
  if (name === 'rink') showRink();
  else rinkApi?.pause();
  window.scrollTo(0, 0);
}

function toggleCheck(key) {
  const iso = L.todayISO();
  const day = dayRecord(iso);
  if (key === 'pushups') {
    const on = !day.pushups;
    day.pushups = on;
    if (on) {
      day.pushReps = Math.max(20, Number(day.pushReps) || 0);
      justFinishedPush = true;
    } else {
      day.pushReps = 0;
    }
  } else if (key === 'office' || key === 'odr') {
    day[key] = !day[key];
    if (day[key]) justChecked = key;
  } else {
    return;
  }
  saveDay(iso, day);
  renderToday();
}

function adjustPush(delta) {
  const iso = L.todayISO();
  const day = dayRecord(iso);
  const prev = Number(day.pushReps) || 0;
  const reps = Math.max(0, Math.min(40, prev + delta));
  day.pushReps = reps;
  const done = reps >= 20;
  if (done && !day.pushups) justFinishedPush = true;
  day.pushups = done;
  saveDay(iso, day);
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
      document.querySelector('.push-card')?.classList.add('just-done');
      setTimeout(() => document.querySelector('.push-card')?.classList.remove('just-done'), 700);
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
  const count = document.getElementById('rest-count');
  if (!display || !count) return;
  display.hidden = !timer.running;
  if (!timer.running) return;
  const minutes = Math.floor(timer.left / 60);
  const seconds = timer.left % 60;
  count.textContent = `${minutes}:${String(seconds).padStart(2, '0')}`;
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
  select.innerHTML = state.odr.rinks.map((rink) => `<option value="${esc(rink.id)}">${esc(rinkTitle(rink))}</option>`).join('');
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
    note.textContent = 'Manual times stay on this phone and show next to the City times.';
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
    note.textContent = 'This manual time is stored on this phone.';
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
  toast('ODR time saved');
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
  toast(odrEditing.origin === 'added' ? 'Time deleted' : 'City time hidden on this phone');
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

function normalizeFeedUrl(raw) {
  let url = String(raw || '').trim().replace(/^['"]|['"]$/g, '');
  if (!url) return '';
  if (/^webcal:\/\//i.test(url)) url = `https://${url.slice(url.indexOf('://') + 3)}`;
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    return new URL(url).toString();
  } catch (err) {
    return '';
  }
}

function paintCalStatus() {
  const status = document.getElementById('cal-status');
  const refresh = document.getElementById('cal-refresh');
  const bits = [];
  if (state.cal.teamsnap) bits.push('TeamSnap');
  if (state.cal.apple) bits.push('Apple Calendar');
  if (status) status.textContent = bits.length ? `${bits.join(' and ')} connected. Tap Refresh anytime.` : '';
  if (refresh) refresh.hidden = bits.length === 0;
}

function openCalDialog() {
  document.getElementById('cal-teamsnap').value = state.cal.teamsnap || '';
  document.getElementById('cal-apple').value = state.cal.apple || '';
  document.getElementById('err-teamsnap').textContent = '';
  document.getElementById('err-apple').textContent = '';
  paintCalStatus();
  document.getElementById('cal-dialog').showModal();
}

async function syncFeed(which, urlOverride) {
  const button = document.getElementById(`sync-${which}`);
  const input = document.getElementById(`cal-${which}`);
  const err = document.getElementById(`err-${which}`);
  const url = normalizeFeedUrl(urlOverride || input?.value);
  if (err) err.textContent = '';
  if (!url) {
    if (err) err.textContent = 'Paste the full link from TeamSnap or Apple Calendar.';
    return false;
  }
  if (button) {
    button.disabled = true;
    button.textContent = 'Syncing…';
  }
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('status');
    const text = await response.text();
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('format');
    const parsed = L.parseICS(text).map((event) => ({ ...event, feed: which }));
    if (!parsed.length) throw new Error('empty');
    state.ics = state.ics.filter((event) => event.feed !== which);
    state.ics = L.mergeICS(state.ics, parsed);
    state.cal[which] = url;
    save(KEYS.ics, state.ics);
    save(KEYS.cal, state.cal);
    if (input) input.value = url;
    paintCalStatus();
    if (urlOverride === undefined) toast('Schedule synced');
    if (!document.getElementById('panel-week').hidden) renderWeek();
    if (!document.getElementById('panel-today').hidden) renderToday();
    return true;
  } catch (err) {
    if (document.getElementById(`err-${which}`)) document.getElementById(`err-${which}`).textContent = FEED_ERROR;
    return false;
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Sync Schedule';
    }
  }
}

async function refreshFeeds() {
  const jobs = [];
  if (state.cal.teamsnap) jobs.push(syncFeed('teamsnap', state.cal.teamsnap));
  if (state.cal.apple) jobs.push(syncFeed('apple', state.cal.apple));
  if (!jobs.length) {
    openCalDialog();
    return;
  }
  const results = await Promise.all(jobs);
  if (results.every(Boolean)) toast('Schedule refreshed');
  else toast('Couldn’t refresh. Open Connect to see what to do.');
  if (!document.getElementById('panel-week').hidden) renderWeek();
}

function exportCalendar() {
  if (!state.schedule) return;
  const ics = L.exportTeamICS(state.schedule);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Northern-Red-Knights.ics';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast('Saved — open it to add to Calendar');
}

async function importIcs(file) {
  const text = await file.text();
  const parsed = L.parseICS(text).map((event) => ({ ...event, feed: 'file' }));
  if (!parsed.length) {
    toast('No games found in that file');
    return;
  }
  state.ics = L.mergeICS(state.ics, parsed);
  save(KEYS.ics, state.ics);
  toast(`Added ${parsed.length} event${parsed.length === 1 ? '' : 's'}`);
  if (!document.getElementById('panel-week').hidden) renderWeek();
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
  document.querySelectorAll('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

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
    if (event.target.closest('#gear-done')) {
      document.getElementById('gear-dialog').close();
      return;
    }
    if (event.target.closest('#push-dec')) { adjustPush(-1); return; }
    if (event.target.closest('#push-inc')) { adjustPush(1); return; }
    if (event.target.closest('#push-plus5')) { adjustPush(5); return; }
    const check = event.target.closest('.check');
    if (check) { toggleCheck(check.id.replace('check-', '')); return; }
    const rest = event.target.closest('[data-rest]');
    if (rest) { startRest(Number(rest.dataset.rest)); return; }
    if (event.target.closest('#rest-stop')) { stopRest(); return; }
    const preset = event.target.closest('[data-open-preset]');
    if (preset) {
      setTab('rink');
      await ensureRink();
      rinkApi?.loadPreset(preset.dataset.openPreset);
      return;
    }
    const presetBtn = event.target.closest('[data-preset]');
    if (presetBtn) {
      await ensureRink();
      rinkApi?.loadPreset(presetBtn.dataset.preset);
      return;
    }
    const tool = event.target.closest('[data-tool]');
    if (tool) {
      state.tool = state.tool === tool.dataset.tool ? 'move' : tool.dataset.tool;
      paintTools();
      rinkApi?.setTool(state.tool);
      return;
    }
    if (event.target.closest('#tool-delete')) { rinkApi?.deleteSelected(); return; }
    if (event.target.closest('#tool-save')) {
      if (rinkApi) save(KEYS.rink, rinkApi.getLayout());
      toast('Saved');
      return;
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
          if (clear.dataset.armed === 'true') {
            clear.dataset.armed = 'false';
            clear.textContent = 'Clear';
          }
        }, 1600);
      }
      return;
    }
    const camera = event.target.closest('[data-camera]');
    if (camera) {
      await ensureRink();
      rinkApi?.setCamera(camera.dataset.camera);
      return;
    }
    if (event.target.closest('#week-prev')) {
      state.weekDate = L.addDays(state.weekDate || L.todayISO(), -7);
      renderWeek();
      return;
    }
    if (event.target.closest('#week-next')) {
      state.weekDate = L.addDays(state.weekDate || L.todayISO(), 7);
      renderWeek();
      return;
    }
    if (event.target.closest('#week-today')) {
      state.weekDate = L.todayISO();
      renderWeek();
      return;
    }
    const jump = event.target.closest('[data-jump]');
    if (jump) {
      state.weekDate = jump.dataset.jump;
      setTab('week');
      return;
    }
    if (event.target.closest('#connect-cal')) { openCalDialog(); return; }
    if (event.target.closest('#cal-done')) { document.getElementById('cal-dialog').close(); return; }
    if (event.target.closest('#sync-teamsnap')) { syncFeed('teamsnap'); return; }
    if (event.target.closest('#sync-apple')) { syncFeed('apple'); return; }
    if (event.target.closest('#cal-refresh') || event.target.closest('#week-refresh')) { refreshFeeds(); return; }
    if (event.target.closest('#cal-file-btn')) { document.getElementById('ics-file').click(); return; }
    if (event.target.closest('#cal-export')) { exportCalendar(); return; }
    if (event.target.closest('#add-event-btn')) { openEventDialog(); return; }
    if (event.target.closest('#event-cancel')) { document.getElementById('event-dialog').close(); return; }
    const remove = event.target.closest('[data-remove-event]');
    if (remove) { removeEvent(remove.dataset.removeEvent, remove.dataset.source); return; }
    const filter = event.target.closest('[data-filter]');
    if (filter) {
      state.odrFilter = filter.dataset.filter;
      renderOdr();
      return;
    }
    if (event.target.closest('#odr-prev')) {
      state.odrDate = L.addDays(state.odrDate, -1);
      renderOdr();
      return;
    }
    if (event.target.closest('#odr-next')) {
      state.odrDate = L.addDays(state.odrDate, 1);
      renderOdr();
      return;
    }
    if (event.target.closest('#odr-add')) { openOdrDialog(null, state.odr.rinks[0].id); return; }
    const edit = event.target.closest('[data-edit-slot]');
    if (edit) {
      const rink = state.odr.rinks.find((item) => item.id === edit.dataset.rink);
      const slots = L.resolveRinkSlots(rink, state.odrDate, state.odrStore);
      const slot = slots.find((item) => item.id === edit.dataset.editSlot) || state.odrStore.added.find((item) => item.id === edit.dataset.editSlot);
      if (slot) openOdrDialog(slot, edit.dataset.rink);
      return;
    }
    if (event.target.closest('#odr-cancel')) { document.getElementById('odr-dialog').close(); return; }
    if (event.target.closest('#odr-hide')) { hideOdrSlot(); return; }
    if (event.target.closest('#log-reps')) { logReps(); return; }
    if (event.target.closest('#target-down')) { setTarget((Number(state.pushups.target) || 20) - 1); return; }
    if (event.target.closest('#target-up')) { setTarget((Number(state.pushups.target) || 20) + 1); return; }
    if (event.target.closest('#raise-target')) {
      const logged = Number(state.pushups.logs?.[L.todayISO()] || 0);
      setTarget(Math.min(30, logged));
    }
  });

  document.body.addEventListener('change', (event) => {
    const extra = event.target.dataset?.extra;
    if (extra && event.target.type === 'checkbox' && event.target.id !== 'odr-girls') setExtra(extra, event.target.checked);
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
      const program = document.getElementById('odr-program');
      if (spec && program && !program.value) program.value = spec.program;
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
  paintCalStatus();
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
    const root = document.getElementById('today-root');
    root.classList.remove('loading-skel');
    root.removeAttribute('aria-busy');
    root.innerHTML = '<article class="card"><h2>Can’t load the schedule</h2><p class="muted">Check your connection and reload.</p></article>';
    return;
  }
  renderToday();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

boot();
