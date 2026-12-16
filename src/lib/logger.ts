// All app logging goes through these helpers. They print only when developer
// mode is on (Settings → Dev Tools), so a normal user's console never
// shows event contents, keys, URLs or server answers.
const isDevMode = () => {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('devMode') === 'true';
  } catch {
    // Storage can be blocked (privacy settings) or missing (workers).
    return false;
  }
};

export const logInfo = (...rest: any[]) => {
  if (!isDevMode()) return;

  console.log(...rest);
};

export const logWarning = (...rest: any[]) => {
  if (!isDevMode()) return;

  console.warn(...rest);
};

export const logError = (...rest: any[]) => {
  if (!isDevMode()) return;

  console.error(...rest);
};
