/**
 * Which look the town is drawn in: 'a' (World.js, the site's own) or 'b'
 * (styleb/WorldB.js: hand-painted, on trial). Chosen by main.js before app.js
 * loads, which builds `World`. Visitors see A; B only with ?style=b in the
 * address (this visit only: nothing is kept, so the plain address always
 * shows what visitors see); the debug panel has the switch too.
 */
export const STYLE = { id: 'a', World: null };

export const STYLE_KEY = 'youxizhi-style';

/** The look asked for in the address. */
export function pickStyle() {
  try {
    localStorage.removeItem(STYLE_KEY); // (B used to be remembered on the device: no longer)
  } catch {
    /* storage unavailable */
  }
  return new URLSearchParams(location.search).get('style') === 'b' ? 'b' : 'a';
}

/** Load the site again in the other look (the address carries it). */
export function switchStyle(id) {
  const url = new URL(location.href);
  if (id === 'b') url.searchParams.set('style', 'b');
  else url.searchParams.delete('style');
  location.replace(url.href);
}
