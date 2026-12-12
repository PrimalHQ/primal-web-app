// Guards for URLs that come from events, i.e. from anyone on Nostr.
//
// The regexes in constants.ts only find something URL-like *inside* a string, so a match says
// nothing about the scheme or the host: `javascript:...//HTTPs://player.twitch.tv/abc` matches
// both urlRegex and the Twitch one. Never use such a string as an `href` or an iframe `src`
// without going through these.

const parseHttpUrl = (value: string | undefined): URL | undefined => {
  if (!value) return undefined;

  try {
    const url = new URL(value);

    return ['http:', 'https:'].includes(url.protocol) ? url : undefined;
  } catch {
    return undefined;
  }
};

// The URL if it is http(s), otherwise undefined (Solid then leaves the attribute out).
export const safeUrl = (value: string | undefined): string | undefined =>
  parseHttpUrl(value)?.href;

// True if the URL is http(s) and its host is `host` or a subdomain of it.
export const isOnHost = (value: string, ...hosts: string[]): boolean => {
  const hostname = parseHttpUrl(value)?.hostname;

  return !!hostname && hosts.some(h => hostname === h || hostname.endsWith(`.${h}`));
};

// Where the first http(s):// of a token starts (case insensitive, like urlRegex), or -1.
export const httpIndex = (token: string): number => token.search(/https?:\/\//i);

// The URL if it is safe to navigate the whole page to, otherwise undefined. Unlike safeUrl this
// allows custom schemes (OAuth redirect_uri of native apps, e.g. myapp://callback) and only
// refuses schemes that would run or show attacker content in our origin.
const unsafeNavigationSchemes = ['javascript:', 'data:', 'vbscript:', 'blob:', 'file:'];

export const safeRedirectUrl = (value: string | undefined): string | undefined => {
  if (!value) return undefined;

  try {
    const url = new URL(value);

    return unsafeNavigationSchemes.includes(url.protocol) ? undefined : url.href;
  } catch {
    return undefined;
  }
};

// The value unchanged unless it is a script URL (javascript:, vbscript:). For hrefs that must keep
// working with relative, blob: or data: image URLs, e.g. the lightbox links around images.
export const nonScriptUrl = (value: string | undefined): string | undefined => {
  if (!value) return undefined;

  try {
    const url = new URL(value, window.location.href);

    return ['javascript:', 'vbscript:'].includes(url.protocol) ? undefined : value;
  } catch {
    return undefined;
  }
};

// True for a 64 char lowercase hex string: a Nostr event id or pubkey. Tag values are arbitrary
// strings even on signed events, so check before using one as an object key or in a path.
export const isHexId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

// Escapes text for use inside HTML built as a string (element content or a quoted attribute).
export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
