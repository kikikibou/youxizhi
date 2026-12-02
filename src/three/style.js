/**
 * Which look the town is drawn in: 'a' (World.js, the site's own) or 'b'
 * (styleb/WorldB.js: hand-painted, on trial). Chosen by main.js before app.js
 * loads, which builds `World`. Visitors see A; ?style=b switches this device
 * to B (remembered), ?style=a back; the debug panel has the switch too.
 */
export const STYLE = { id: 'a', World: null };

export const STYLE_KEY = 'youxizhi-style';

/** The look asked for: the address first (and remembered), else what this device keeps. */
export function pickStyle() {
  const q = new URLSearchParams(location.search).get('style');
  try {
    if (q === 'a') localStorage.removeItem(STYLE_KEY);
    else if (q === 'b') localStorage.setItem(STYLE_KEY, 'b');
    return localStorage.getItem(STYLE_KEY) === 'b' ? 'b' : 'a';
  } catch {
    return q === 'b' ? 'b' : 'a';
  }
}

/** Switch this device to a look and load the site again in it. */
export function switchStyle(id) {
  try {
    if (id === 'b') localStorage.setItem(STYLE_KEY, 'b');
    else localStorage.removeItem(STYLE_KEY);
  } catch {
    /* storage unavailable: the address carries it */
  }
  const url = new URL(location.href);
  url.searchParams.set('style', id);
  location.replace(url.href);
}
