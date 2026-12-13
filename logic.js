export const RINK = { length: 200, width: 85, corner: 28 };

export const DEFAULT_PROFILE = {
  name: 'Easton Cox',
  northernNumber: '14',
  leasideNumber: '10',
  school: 'Northern Secondary',
  club: 'Leaside',
  height: "5'6\"",
  bodyFat: '9'
};

export const DEFAULT_EXTRAS = {
  streak: true,
  restTimer: true,
  gameDayBanner: true
};

export const DEFAULT_PUSHUPS = { target: 20, goal: 30, logs: {} };

export const EMPTY_ODR_STORE = { hidden: [], edits: {}, added: [] };

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function toISO(date) {
  const z = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${z(date.getMonth() + 1)}-${z(date.getDate())}`;
}

export function todayISO(now = new Date()) {
  return toISO(now);
}

export function parseISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function weekday(iso) {
  return parseISODate(iso).getDay();
}

export function addDays(iso, days) {
  const date = parseISODate(iso);
  date.setDate(date.getDate() + days);
  return toISO(date);
}

export function formatPretty(iso) {
  return parseISODate(iso).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
}

export function formatLong(iso) {
  return parseISODate(iso).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  });
}

export function formatRange(start, end) {
  if (!end || end === start) return formatPretty(start);
  return `${formatPretty(start)} – ${formatPretty(end)}`;
}

export function formatTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return '';
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 || 12;
  return `${hr}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function formatTimeRange(start, end) {
  if (!start || !end) return '';
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const sAmp = sh >= 12 ? 'PM' : 'AM';
  const eAmp = eh >= 12 ? 'PM' : 'AM';
  const sHr = sh % 12 || 12;
  const eHr = eh % 12 || 12;
  const sClock = `${sHr}:${String(sm).padStart(2, '0')}`;
  const eClock = `${eHr}:${String(em).padStart(2, '0')}`;
  if (sAmp === eAmp) return `${sClock}–${eClock} ${sAmp}`;
  return `${sClock} ${sAmp}–${eClock} ${eAmp}`;
}

export function insideRink(x, z) {
  const hx = RINK.length / 2;
  const hz = RINK.width / 2;
  const r = RINK.corner;
  const ax = Math.abs(x);
  const az = Math.abs(z);
  if (ax > hx + 0.05 || az > hz + 0.05) return false;
  if (ax <= hx - r || az <= hz - r) return true;
  const dx = ax - (hx - r);
  const dz = az - (hz - r);
  return dx * dx + dz * dz <= r * r + 0.2;
}

function roundPoint(n) {
  return Math.round(n * 100) / 100;
}

function arc(cx, cz, radius, a0, a1, steps) {
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = a0 + ((a1 - a0) * i) / steps;
    points.push([roundPoint(cx + Math.cos(t) * radius), roundPoint(cz + Math.sin(t) * radius)]);
  }
  return points;
}

const PATH = '#ff7a12';

const PRESET_DATA = {
  'start-stop': {
    name: 'Start-Stop Lines',
    blurb: 'Goal line to blue line, across, and hard-stop gates.',
    cones: [-89, -25, 25, 89].flatMap((x) => [[x, -6], [x, 6]]),
    pucks: [[-89, 0]],
    targets: [],
    paths: [{ color: PATH, points: [[-89, 0], [-25, 0], [25, 0], [89, 0]] }]
  },
  crossover: {
    name: 'Crossover Paths',
    blurb: 'Figure-8 around the two end-zone faceoff circles.',
    cones: [
      [69, 35.5], [84, 20.5], [69, 5.5], [54, 20.5],
      [69, -5.5], [84, -20.5], [69, -35.5], [54, -20.5]
    ],
    pucks: [[69, 0]],
    targets: [],
    paths: [{
      color: PATH,
      points: [
        ...arc(69, 20.5, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2, 36),
        [69, 0],
        ...arc(69, -20.5, 15, Math.PI / 2, Math.PI / 2 - Math.PI * 2, 36),
        [69, 0]
      ]
    }]
  },
  shooting: {
    name: 'Shooting Spots',
    blurb: 'High slot, dot, and wing — release to the net.',
    cones: [[58, 5], [64, 24], [73, 34]],
    pucks: [[58, 0], [69, 20.5], [78, 30]],
    targets: [[88, -3.2], [88, 0], [88, 3.2]],
    paths: [
      { color: PATH, points: [[58, 0], [86.5, 0]] },
      { color: PATH, points: [[69, 20.5], [86.5, 0]] },
      { color: PATH, points: [[78, 30], [86.5, 0]] }
    ]
  }
};

export const PRESETS = {
  'start-stop': { name: PRESET_DATA['start-stop'].name, blurb: PRESET_DATA['start-stop'].blurb },
  crossover: { name: PRESET_DATA.crossover.name, blurb: PRESET_DATA.crossover.blurb },
  shooting: { name: PRESET_DATA.shooting.name, blurb: PRESET_DATA.shooting.blurb }
};

export function emptyLayout() {
  return { preset: null, cones: [], pucks: [], targets: [], paths: [] };
}

export function presetLayout(id) {
  const src = PRESET_DATA[id];
  if (!src) return emptyLayout();
  return {
    preset: id,
    cones: src.cones.map((p, i) => ({ id: `${id}-c${i}`, x: p[0], z: p[1] })),
    pucks: src.pucks.map((p, i) => ({ id: `${id}-p${i}`, x: p[0], z: p[1] })),
    targets: src.targets.map((p, i) => ({ id: `${id}-t${i}`, x: p[0], z: p[1] })),
    paths: src.paths.map((p) => ({ color: p.color, points: p.points.map((pt) => [pt[0], pt[1]]) }))
  };
}

export function layoutSummary(layout) {
  const name = layout.preset && PRESETS[layout.preset] ? PRESETS[layout.preset].name : 'Custom';
  const bits = [
    name,
    `${layout.cones.length} cone${layout.cones.length === 1 ? '' : 's'}`,
    `${layout.pucks.length} puck${layout.pucks.length === 1 ? '' : 's'}`,
    `${layout.targets.length} target${layout.targets.length === 1 ? '' : 's'}`,
    `${layout.paths.length} path${layout.paths.length === 1 ? '' : 's'}`
  ];
  return bits.join(' · ');
}

export function presetPointsInside() {
  const bad = [];
  for (const id of Object.keys(PRESET_DATA)) {
    const layout = presetLayout(id);
    const marks = [...layout.cones, ...layout.pucks, ...layout.targets];
    for (const mark of marks) {
      if (!insideRink(mark.x, mark.z)) bad.push(`${id} ${mark.id} ${mark.x},${mark.z}`);
    }
    for (const path of layout.paths) {
      for (const [x, z] of path.points) {
        if (!insideRink(x, z)) bad.push(`${id} path ${x},${z}`);
      }
    }
  }
  return bad;
}

export const DRILLS = [
  {
    group: 'Off-Ice',
    id: 'pushups',
    name: '45° Elbows-Tucked Push-Ups',
    dose: '20 clean reps · build toward 30',
    preset: null,
    cues: [
      'Elbows track back at 45°, tucked, not flared',
      'Chest lowers to fist-height',
      'Ribs down, glutes on, tight core',
      'Full lockout at the top — no shrug'
    ]
  },
  {
    group: 'Off-Ice',
    id: 'bounds',
    name: 'Lateral Skater Bounds',
    dose: '4 × 6 each side',
    preset: null,
    cues: [
      'Load the outside leg, then bound',
      'Stick the landing — quiet foot, knee over toes',
      'Arms oppose, chest stays tall',
      'Hold one second on each landing'
    ]
  },
  {
    group: 'Off-Ice',
    id: 'rfess',
    name: 'Rear-Foot Elevated Split Squats',
    dose: '3 × 8 each leg',
    preset: null,
    cues: [
      'Back foot on a bench, laces down',
      'Long stride, front knee over mid-foot',
      'Drop straight down, slight torso lean',
      'Drive through the front heel'
    ]
  },
  {
    group: 'Off-Ice',
    id: 'chops',
    name: 'Rotational Med-Ball / Band Chops',
    dose: '3 × 8 each side',
    preset: null,
    cues: [
      'Athletic stance — hips start the turn',
      'Chop high to low across the body',
      'Arms follow; don’t yank with the shoulders',
      'Slow return, brace the core'
    ]
  },
  {
    group: 'On-Ice',
    id: 'startstop',
    name: 'Start-Stop Edge Bite',
    dose: '6 hard stops',
    preset: 'start-stop',
    cues: [
      'Sprint blue line to blue line, or goal line to goal line',
      'Chop the feet, then bite the outside edge',
      'Hips low, chest up, snow on the stop',
      'Restart the other way right away'
    ]
  },
  {
    group: 'On-Ice',
    id: 'crossovers',
    name: 'Crossover Acceleration',
    dose: '4 figure-8s',
    preset: 'crossover',
    cues: [
      'Figure-8 around the faceoff circles',
      'Push under with the inside edge and cross over',
      'Stay low coming out of the circle',
      'Accelerate for three strides on the exit'
    ]
  },
  {
    group: 'On-Ice',
    id: 'carves',
    name: 'Inside/Outside Edge Carves',
    dose: '4 laps each edge',
    preset: null,
    cues: [
      'Long C-cuts, one edge at a time',
      'Deep knee bend, quiet ankle',
      'Full extension on the push',
      'Inside, then outside, both directions'
    ]
  },
  {
    group: 'On-Ice',
    id: 'shooting',
    name: 'Quick-Release Slot Shooting',
    dose: '5 shots each spot',
    preset: 'shooting',
    cues: [
      'Pucks at the high slot, the dot, and the wing',
      'Settle it and release — no big wind-up',
      'Weight on the stick, eyes on the net',
      'Pick a corner'
    ]
  }
];

const PLANS = {
  0: {
    focus: 'Rotational core',
    officeId: 'chops',
    sets: '3 × 8 each side',
    odrId: 'carves',
    odrDetail: 'Easy edges, both directions'
  },
  1: {
    focus: 'Plyometrics',
    officeId: 'bounds',
    sets: '4 × 6 each side',
    odrId: 'startstop',
    odrDetail: 'Blue line to blue line, hard stops'
  },
  2: {
    focus: 'Single-leg strength',
    officeId: 'rfess',
    sets: '3 × 8 each leg',
    odrId: 'crossovers',
    odrDetail: 'Figure-8, then sprint the lane'
  },
  3: {
    focus: 'Rotational core',
    officeId: 'chops',
    sets: '3 × 10 each side',
    odrId: 'carves',
    odrDetail: 'Full strides, deep edges'
  },
  4: {
    focus: 'Plyometrics',
    officeId: 'bounds',
    sets: '5 × 5 each side',
    odrId: 'shooting',
    odrDetail: 'High slot, dot, and wing'
  },
  5: {
    focus: 'Single-leg strength',
    officeId: 'rfess',
    sets: '3 × 6 each leg',
    odrId: 'crossovers',
    odrDetail: 'Tight crossovers out of the circle'
  },
  6: {
    focus: 'Plyometrics',
    officeId: 'bounds',
    sets: '3 × 4 each side, stay fresh',
    odrId: 'startstop',
    odrDetail: 'Game-speed stops'
  }
};

export function drillById(id) {
  return DRILLS.find((drill) => drill.id === id) || null;
}

export function planFor(iso) {
  const base = PLANS[weekday(iso)];
  const office = drillById(base.officeId);
  const odr = drillById(base.odrId);
  return {
    focus: base.focus,
    sets: base.sets,
    odrDetail: base.odrDetail,
    office,
    odr
  };
}

export function occursOn(slot, iso) {
  if (Array.isArray(slot.dates) && slot.dates.length) return slot.dates.includes(iso);
  if (slot.weekday == null || slot.weekday === '') return false;
  if (weekday(iso) !== Number(slot.weekday)) return false;
  if (slot.from && iso < slot.from) return false;
  if (slot.to && iso > slot.to) return false;
  for (const pair of slot.except || []) {
    const start = pair[0];
    const end = pair[1] || pair[0];
    if (iso >= start && iso <= end) return false;
  }
  return true;
}

export function resolveRinkSlots(rink, iso, store = EMPTY_ODR_STORE) {
  const hidden = new Set(store.hidden || []);
  const edits = store.edits || {};
  const slots = [];
  for (const raw of rink.slots || []) {
    if (hidden.has(raw.id)) continue;
    const slot = edits[raw.id]
      ? { ...raw, ...edits[raw.id], id: raw.id, verified: false, manual: true, edited: true }
      : raw;
    if (!occursOn(slot, iso)) continue;
    slots.push({ ...slot, rinkId: rink.id, rinkName: rink.name });
  }
  for (const extra of store.added || []) {
    if (extra.rinkId !== rink.id) continue;
    if (!occursOn(extra, iso)) continue;
    slots.push({ ...extra, manual: true, verified: false, rinkId: rink.id, rinkName: rink.name });
  }
  slots.sort((a, b) => a.start.localeCompare(b.start) || a.program.localeCompare(b.program));
  return slots;
}

export function matchesFilter(slot, filter) {
  if (filter === 'youth') return slot.group === 'youth';
  if (filter === 'child') return slot.group === 'child';
  if (filter === 'all') return slot.group === 'allages' || slot.group === 'leisure';
  return true;
}

export function isCoedYouth(slot) {
  return slot.group === 'youth' && slot.gender !== 'girls' && slot.ageMin <= 14 && slot.ageMax >= 14;
}

export function isGirlsYouth(slot) {
  return slot.group === 'youth' && slot.gender === 'girls';
}

function unescapeICS(value) {
  return value
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function guessType(summary) {
  const text = summary.toLowerCase();
  if (/playoff|quarter|semi|championship/.test(text)) return 'playoff';
  if (/practice|prac\b|shinny|skill/.test(text)) return 'practice';
  if (/\bgame\b|\bvs\.?\b|versus/.test(text)) return 'game';
  return 'event';
}

function parseDT(key, value) {
  const match = value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, zulu] = match;
  if (!hour) return { date: `${year}-${month}-${day}`, time: '' };
  if (zulu) {
    const date = new Date(Date.UTC(+year, +month - 1, +day, +hour, +(minute || 0), +(second || 0)));
    return {
      date: toISO(date),
      time: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
    };
  }
  return { date: `${year}-${month}-${day}`, time: `${hour}:${minute || '00'}` };
}

export function parseICS(text) {
  const unfolded = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
  const events = [];
  const blocks = unfolded.split('BEGIN:VEVENT').slice(1);
  for (const block of blocks) {
    const body = block.split('END:VEVENT')[0];
    let summary = '';
    let location = '';
    let when = null;
    for (const line of body.split('\n')) {
      const idx = line.indexOf(':');
      if (idx < 0) continue;
      const key = line.slice(0, idx).toUpperCase();
      const value = line.slice(idx + 1).trim();
      const name = key.split(';')[0];
      if (name === 'SUMMARY') summary = unescapeICS(value);
      else if (name === 'LOCATION') location = unescapeICS(value);
      else if (name === 'DTSTART') when = parseDT(key, value);
    }
    if (!when) continue;
    const type = guessType(summary);
    events.push(normalizeEvent({
      date: when.date,
      time: when.time,
      opponent: summary || 'Calendar event',
      summary: summary || 'Calendar event',
      location,
      team: '',
      type
    }, 'ics'));
  }
  return events;
}

export function normalizeEvent(raw, source) {
  const opponent = String(raw.opponent || raw.summary || '').trim();
  const date = raw.date;
  const endDate = raw.endDate || date;
  const type = raw.type || 'event';
  const id = raw.id || [source, date, endDate, type, raw.round || '', opponent, raw.time || '', raw.location || ''].join('|');
  let status = raw.status || '';
  if (!status) {
    if (type === 'playoff' && !raw.time) status = 'tba';
    else status = 'scheduled';
  }
  return {
    id,
    date,
    endDate,
    time: raw.time || '',
    dismiss: raw.dismiss || '',
    opponent,
    location: raw.location || '',
    team: raw.team || '',
    type,
    round: raw.round || '',
    status,
    source,
    summary: raw.summary || opponent
  };
}

export function teamEvents(schedule) {
  return (schedule?.events || []).map((event) => normalizeEvent(event, 'team'));
}

export function allEvents(schedule, icsEvents, manualEvents) {
  return [
    ...teamEvents(schedule),
    ...(icsEvents || []).map((event) => normalizeEvent(event, 'ics')),
    ...(manualEvents || []).map((event) => normalizeEvent(event, 'manual'))
  ];
}

export function overlapsDay(event, iso) {
  return iso >= event.date && iso <= (event.endDate || event.date);
}

export function overlapsRange(event, start, end) {
  const a = event.date;
  const b = event.endDate || event.date;
  return a <= end && b >= start;
}

export function isOwnNorthern(event) {
  if (event.source === 'team') return true;
  const blob = `${event.team || ''} ${event.summary || ''}`;
  return /northern red|junior red|northern secondary|\bjr r\b/i.test(blob);
}

export function isBannerEvent(event) {
  return isOwnNorthern(event) && ['game', 'playoff', 'practice'].includes(event.type);
}

export function isUpcomingGame(event, today) {
  return isOwnNorthern(event) && (event.type === 'game' || event.type === 'playoff') && (event.endDate || event.date) >= today;
}

export function arenaLabel(event) {
  if (!event.location || event.location === 'TBA') return 'Arena TBA';
  return event.location;
}

export function timeLabel(event) {
  if (!event.time || event.status === 'tba') return 'Time TBA';
  return formatTime(event.time);
}

export function eventTitle(event) {
  if (event.type === 'playoff') return event.round || 'Playoffs';
  if (event.type === 'practice') return event.opponent || 'Practice';
  if (event.opponent && event.opponent !== 'TBA') return `vs ${event.opponent}`;
  return event.opponent || 'Game';
}

export function checklistComplete(day) {
  return !!(day && day.pushups && day.office && day.odr);
}

export function streakCount(checklist, today) {
  let cursor = checklistComplete(checklist[today]) ? today : addDays(today, -1);
  let count = 0;
  while (checklistComplete(checklist[cursor])) {
    count += 1;
    cursor = addDays(cursor, -1);
    if (count > 400) break;
  }
  return count;
}

export function sessionCount(checklist) {
  return Object.values(checklist || {}).filter(checklistComplete).length;
}

export function mergeICS(existing, incoming) {
  const seen = new Set((existing || []).map((event) => event.id));
  const next = [...(existing || [])];
  for (const event of incoming) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    next.push(event);
  }
  return next;
}

function icsEscape(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function icsStamp(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function icsDate(iso) {
  return String(iso || '').replace(/-/g, '');
}

function icsClock(iso, time) {
  const [hour, minute] = String(time || '00:00').split(':');
  return `${icsDate(iso)}T${String(hour).padStart(2, '0')}${String(minute || '00').padStart(2, '0')}00`;
}

export function exportTeamICS(schedule) {
  const stamp = icsStamp(new Date());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Easton Cox//Hockey Workout//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Northern Red Knights'
  ];
  for (const event of teamEvents(schedule)) {
    const uid = String(event.id).replace(/[^\w.-]/g, '-');
    const summary = event.type === 'playoff'
      ? `Northern Red Knights · ${event.round || 'Playoffs'}`
      : event.type === 'practice'
        ? `Northern Red Knights · ${event.opponent || 'Practice'}`
        : `Northern Red Knights vs ${event.opponent || 'TBA'}`;
    const description = [
      event.team,
      event.dismiss ? `Leave school at ${formatTime(event.dismiss)}` : '',
      event.status === 'tba' ? 'Time TBA' : ''
    ].filter(Boolean).join('\\n');
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}@hockey-workout`);
    lines.push(`DTSTAMP:${stamp}`);
    if (!event.time) {
      lines.push(`DTSTART;VALUE=DATE:${icsDate(event.date)}`);
      lines.push(`DTEND;VALUE=DATE:${icsDate(addDays(event.endDate || event.date, 1))}`);
    } else {
      const end = new Date(`${event.date}T${event.time}:00`);
      end.setMinutes(end.getMinutes() + 90);
      const endClock = `${icsDate(toISO(end))}T${String(end.getHours()).padStart(2, '0')}${String(end.getMinutes()).padStart(2, '0')}00`;
      lines.push(`DTSTART:${icsClock(event.date, event.time)}`);
      lines.push(`DTEND:${endClock}`);
    }
    lines.push(`SUMMARY:${icsEscape(summary)}`);
    if (event.location && event.location !== 'TBA') lines.push(`LOCATION:${icsEscape(event.location)}`);
    if (description) lines.push(`DESCRIPTION:${description}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
