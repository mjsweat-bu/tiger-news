// Moves an app that has been left open onto a newer version of itself.
//
// The app checks for news on its own, but the page keeps running the code it
// started with, and an iPhone can keep a Home Screen app open for days. So it
// remembers what its own files looked like at the start and compares them again
// at each news check. app.js decides when a reload won't interrupt anything.

const FILES = ['/', '/app.js', '/app.css', '/social.js', '/update.js'];
const MIN_GAP_MS = 10 * 60_000; // never reload over and over, whatever the server says
const KEY = 'tn.updatedAt';

export function watchForUpdate({ get, storage, reload, now = Date.now }) {
  // The files as one string; null if any of them didn't load.
  const snapshot = async () => {
    try {
      return (await Promise.all(FILES.map(get))).join('\0');
    } catch {
      return null;
    }
  };
  const started = snapshot();
  let ready = false;

  return {
    // Looks for a newer version. Never reloads by itself.
    async check() {
      const [before, current] = await Promise.all([started, snapshot()]);
      if (before !== null && current !== null) ready = current !== before;
      return ready;
    },
    // Reloads if a newer version was found. True means a reload is on its way.
    apply() {
      if (!ready || now() - Number(storage.getItem(KEY) ?? 0) < MIN_GAP_MS) return false;
      storage.setItem(KEY, String(now()));
      reload();
      return true;
    },
  };
}
