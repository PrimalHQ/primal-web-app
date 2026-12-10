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
