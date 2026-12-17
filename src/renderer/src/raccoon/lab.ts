// The raccoon lab (raccoon-lab.html): ?sheet=1 shows every pose and expression (sheet.ts); otherwise
// the raccoon lives in a fake hall, room or triage room with buttons for everything (stage.ts).
if (new URLSearchParams(location.search).get('sheet')) void import('./sheet')
else void import('./stage')
export {}
