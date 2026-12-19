// Runs in <head>, before the prerendered guide in index.html paints.
// A deep link (#practice, #sim, #lesson-…) hides that guide until main.js draws the asked-for
// view, so it does not flash first; after 5 s it shows anyway, in case main.js never runs.
const html = document.documentElement;
if (/^#(?!guide$)./.test(location.hash)) {
  html.dataset.deep = '';
  setTimeout(() => { delete html.dataset.deep; }, 5000);
}
// The saved "Hide SL 4.7–4.9, 4.12" switch (store.js), so those rows do not vanish mid-list.
try {
  if (JSON.parse(localStorage.getItem('gdc-lab:guide:v1'))?.prefs?.hideDist) html.dataset.hideDist = '';
} catch { /* no storage */ }
