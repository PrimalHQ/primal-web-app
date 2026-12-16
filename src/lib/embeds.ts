// Player URLs for embedded media, built only from known parts of the author's link.
//
// Each builder parses the link, requires the provider's exact host, matches the path with an
// anchored pattern, and rebuilds the player URL from a fixed template using only the extracted IDs.
// Anything else (extra path segments, unknown query parameters, other subdomains) gives undefined,
// and the link is shown as a plain link instead of a frame.

export type EmbedProvider =
  'youtube' | 'spotify' | 'twitch' | 'mixcloud' | 'soundcloud' | 'applemusic' | 'tidal' | 'rumble' | 'wavlake';

// For frames of third-party players: scripts and popups (e.g. "watch on YouTube"), but no top-level
// navigation of our page, no forms and no downloads.
export const EMBED_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation';

const parse = (value: string, hosts: string[]) => {
  try {
    const url = new URL(value.trim());

    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    if (url.username || url.password || url.port) return undefined;
    if (!hosts.includes(url.hostname.toLowerCase())) return undefined;

    return url;
  } catch {
    return undefined;
  }
};

const YOUTUBE_ID = /^[\w-]{11}$/;

export const youtubeEmbedUrl = (value: string) => {
  const url = parse(value, ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
  if (!url) return undefined;

  let id: string | null | undefined;

  if (url.hostname === 'youtu.be') {
    id = url.pathname.match(/^\/([\w-]{11})\/?$/)?.[1];
  } else if (url.pathname === '/watch') {
    id = url.searchParams.get('v');
  } else {
    id = url.pathname.match(/^\/(?:shorts|live|embed|v)\/([\w-]{11})\/?$/)?.[1];
  }

  return id && YOUTUBE_ID.test(id) ? `https://www.youtube.com/embed/${id}` : undefined;
};

export const spotifyEmbedUrl = (value: string) => {
  const url = parse(value, ['open.spotify.com']);
  const m = url?.pathname.match(/^\/(?:intl-[a-z]{2}(?:-[a-zA-Z]{2})?\/)?(track|album|playlist|episode|show)\/([A-Za-z0-9]{1,64})\/?$/);

  return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : undefined;
};

export const twitchEmbedUrl = (value: string) => {
  const url = parse(value, ['twitch.tv', 'www.twitch.tv']);
  const m = url?.pathname.match(/^\/([A-Za-z0-9_]{1,25})\/?$/);

  if (!m) return undefined;

  const parent = encodeURIComponent(window.location.hostname);
  return `https://player.twitch.tv/?channel=${encodeURIComponent(m[1])}&parent=${parent}&muted=true`;
};

export const mixcloudEmbedUrl = (value: string) => {
  const url = parse(value, ['mixcloud.com', 'www.mixcloud.com']);
  const m = url?.pathname.match(/^\/([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9_-]{1,128})\/?$/);

  if (!m || m[1].toLowerCase() === 'live') return undefined;

  return `https://www.mixcloud.com/widget/iframe/?hide_cover=1&feed=%2F${encodeURIComponent(m[1])}%2F${encodeURIComponent(m[2])}%2F`;
};

export const soundcloudEmbedUrl = (value: string) => {
  const url = parse(value, ['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com']);
  const m = url?.pathname.match(/^\/([A-Za-z0-9_-]{1,64})\/(sets\/)?([A-Za-z0-9_-]{1,128})\/?$/);

  if (!m || m[1].toLowerCase() === 'live') return undefined;

  const canonical = `https://soundcloud.com/${m[1]}/${m[2] || ''}${m[3]}`;
  return `https://w.soundcloud.com/player/?url=${encodeURIComponent(canonical)}`;
};

export const appleMusicEmbedUrl = (value: string) => {
  const url = parse(value, ['music.apple.com']);
  const m = url?.pathname.match(/^\/(?:([a-z]{2})\/)?(album|playlist)\/([A-Za-z0-9_%.-]{1,200})\/((?:pl\.)?[A-Za-z0-9.-]{1,64})\/?$/i);

  if (!url || !m) return undefined;

  const song = url.searchParams.get('i');
  const songPart = song && /^\d{1,20}$/.test(song) ? `?i=${song}` : '';

  return `https://embed.music.apple.com/${m[1] ? `${m[1].toLowerCase()}/` : ''}${m[2].toLowerCase()}/${m[3]}/${m[4]}${songPart}`;
};

export const isAppleMusicSong = (embedUrl: string) => /\?i=\d+$/.test(embedUrl);

export const tidalEmbedUrl = (value: string) => {
  const url = parse(value, ['embed.tidal.com']);
  const m = url?.pathname.match(/^\/(tracks|albums|playlists|videos)\/([A-Za-z0-9-]{1,64})\/?$/);

  return m ? `https://embed.tidal.com/${m[1]}/${m[2]}` : undefined;
};

export const rumbleEmbedUrl = (value: string) => {
  const url = parse(value, ['rumble.com', 'www.rumble.com']);
  const m = url?.pathname.match(/^\/embed\/([A-Za-z0-9]{1,32})\/?$/);

  return m ? `https://rumble.com/embed/${m[1]}/` : undefined;
};

const WAVLAKE_RESERVED = ['top', 'new', 'artists', 'account', 'activity', 'login', 'preferences', 'feed', 'profile'];
const UUID = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';

export const wavlakeEmbedUrl = (value: string) => {
  const url = parse(value, ['wavlake.com', 'www.wavlake.com', 'player.wavlake.com']);
  if (!url) return undefined;

  const item = url.pathname.match(new RegExp(`^\\/(track|album)\\/(${UUID})\\/?$`, 'i'));
  if (item) return `https://embed.wavlake.com/${item[1].toLowerCase()}/${item[2].toLowerCase()}`;

  const artist = url.pathname.match(/^\/([a-z0-9-]{1,64})\/?$/i);
  if (artist && !WAVLAKE_RESERVED.includes(artist[1].toLowerCase())) {
    return `https://embed.wavlake.com/${artist[1].toLowerCase()}`;
  }

  return undefined;
};

export const embedUrl = (provider: EmbedProvider, value: string) => {
  switch (provider) {
    case 'youtube': return youtubeEmbedUrl(value);
    case 'spotify': return spotifyEmbedUrl(value);
    case 'twitch': return twitchEmbedUrl(value);
    case 'mixcloud': return mixcloudEmbedUrl(value);
    case 'soundcloud': return soundcloudEmbedUrl(value);
    case 'applemusic': return appleMusicEmbedUrl(value);
    case 'tidal': return tidalEmbedUrl(value);
    case 'rumble': return rumbleEmbedUrl(value);
    case 'wavlake': return wavlakeEmbedUrl(value);
  }
};
