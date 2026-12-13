# Hockey Workout

Mobile-first workout, schedule, and 3D rink drill app for Easton Cox (#14 Northern Secondary, #10 Leaside).

Open it on GitHub Pages at [eastonjudecox-png.github.io/hockey-workout](https://eastonjudecox-png.github.io/hockey-workout/). Everything is static HTML, CSS, and JavaScript. Paths are relative so the site works under `/hockey-workout/`.

## What’s inside

- **Today** — today’s date, the day’s game or the next Northern game, 20 push-ups (elbows tucked at 45°), the day’s workout checklist, and today’s youth ODR windows.
- **Week** — a Monday–Sunday day picker, upcoming Northern games, TeamSnap or Apple Calendar sync, and manual add.
- **ODR** — Ramsden Park, North Toronto Memorial Community Centre, and Hodgson Skating Rink from City of Toronto Open Data (refreshed Dec 10, 2026, through Jan 21, 2027), plus phone edits saved on the device.
- **Rink** — a Three.js rink (2D canvas if WebGL or the network is unavailable) with cones, pucks, and drill presets. Drill cue cards sit behind **Drill Cues**.
- **Progress** — streak, sessions, push-up log from 20 toward 30, profile, and optional extras.

Team games live in `schedule.json`. ODR times live in `odr-schedule.json`. Checklists, imports, profile, and rink layouts stay in `localStorage`.

## Local preview

```bash
python3 -m http.server 4173
```

Then open `http://127.0.0.1:4173/`.
