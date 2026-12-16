// Tracks when the user last really interacted with the page. Only events the browser marks as
// isTrusted count: clicks or key presses made by a script never do. Signing account-changing
// events requires a recent real interaction (see signEvent in lib/nostrAPI.ts).
//
// A time window is used instead of navigator.userActivation because several flows sign only after
// a network round-trip (e.g. a follow waits for the current follow list), by which time the
// browser's own activation flag may have expired.

let lastTrustedAction = 0;
let installed = false;

const record = (e: Event) => {
  if (e.isTrusted) lastTrustedAction = Date.now();
};

export const installUserActionTracking = () => {
  if (installed) return;
  installed = true;

  ['pointerdown', 'pointerup', 'touchend', 'keydown'].forEach(type =>
    document.addEventListener(type, record, { capture: true, passive: true }),
  );
};

export const hadRecentUserAction = (withinMs = 30_000) =>
  lastTrustedAction > 0 && Date.now() - lastTrustedAction <= withinMs;

// True for an event the user really triggered (not one dispatched by a script).
export const isUserEvent = (e: Event | undefined) => !!e && e.isTrusted;
