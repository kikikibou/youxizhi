/**
 * Which look the town is drawn in: 'b' (styleb/WorldB.js: hand-painted, the
 * site's look since 2026-12-05) or 'a' (World.js: the earlier flat poster
 * look, kept for comparison). Chosen by main.js before app.js loads, which
 * builds `World`. Visitors see B; A only with ?style=a in the address (this
 * visit only: nothing is kept, so the plain address always shows what
 * visitors see); the debug panel has the switch too.
 */
export const STYLE = { id: 'b', World: null };

export const STYLE_KEY = 'youxizhi-style';

/** The look asked for in the address (B unless it asks for A). */
export function pickStyle() {
  try {
    localStorage.removeItem(STYLE_KEY); // (a look used to be remembered on the device: no longer)
  } catch {
    /* storage unavailable */
  }
  return new URLSearchParams(location.search).get('style') === 'a' ? 'a' : 'b';
}

/** Load the site again in the other look (the address carries it). */
export function switchStyle(id) {
  const url = new URL(location.href);
  if (id === 'a') url.searchParams.set('style', 'a');
  else url.searchParams.delete('style');
  location.replace(url.href);
}
