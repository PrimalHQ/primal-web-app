import { isPublicHttpsUrl } from './url';

// Server overrides kept in localStorage. Any script that ever ran on the origin could have set
// them, and they then apply to every later visit, so they are validated on read and always shown
// to the user (ServerOverrideBanner) with a one-click way back to Primal's servers.
export type ServerOverrideKey = 'cacheServer' | 'uploadServer' | 'mediaServer';

export const serverOverrideKeys: ServerOverrideKey[] = ['cacheServer', 'uploadServer', 'mediaServer'];

const isLocalHost = (hostname: string) => ['localhost', '127.0.0.1', '[::1]'].includes(hostname);

// wss://, or ws:// to this machine only (a local development server).
export const isSocketServerUrl = (value: string) => {
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;

    return url.protocol === 'wss:' || (url.protocol === 'ws:' && isLocalHost(url.hostname));
  } catch {
    return false;
  }
};

const isValidOverride = (key: ServerOverrideKey, value: string) =>
  key === 'mediaServer' ? isPublicHttpsUrl(value) : isSocketServerUrl(value);

// The override for `key` if one is set and well-formed. An invalid value is removed.
export const readServerOverride = (key: ServerOverrideKey) => {
  const value = localStorage.getItem(key);

  if (!value) return undefined;

  if (!isValidOverride(key, value)) {
    localStorage.removeItem(key);
    return undefined;
  }

  return value;
};

// One of Primal's own servers (e.g. cache1.primal.net or cache2.primal.net), over an encrypted
// connection. The hostname must be primal.net or end in ".primal.net", so look-alikes such as
// evilprimal.net or primal.net.example.com don't count.
export const isPrimalServerUrl = (value: string) => {
  try {
    const url = new URL(value);
    if (url.protocol !== 'wss:' && url.protocol !== 'https:') return false;

    const host = url.hostname.toLowerCase();
    return host === 'primal.net' || host.endsWith('.primal.net');
  } catch {
    return false;
  }
};

// The overrides that point away from Primal's servers: these are shown in the banner.
// Switching between Primal's own servers is not.
export const activeServerOverrides = () =>
  serverOverrideKeys.reduce<{ key: ServerOverrideKey, url: string }[]>((acc, key) => {
    const url = readServerOverride(key);
    return url && !isPrimalServerUrl(url) ? [ ...acc, { key, url } ] : acc;
  }, []);

export const clearServerOverrides = () => {
  serverOverrideKeys.forEach(key => localStorage.removeItem(key));
};
