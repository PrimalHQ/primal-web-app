import { isPublicHttpsUrl } from './url';

// At most this many of an author's Blossom servers are tried for a missing file.
export const MAX_BLOSSOM_FALLBACK_SERVERS = 5;

// The author's Blossom servers (kind 10063 `server` tags) that may be probed for a missing file:
// public https hosts only, one per origin, at most MAX_BLOSSOM_FALLBACK_SERVERS. The list comes from
// the author, so without these limits one broken image could make every viewer send dozens of
// requests to hosts the author picked.
export const usableBlossomServers = (servers: unknown[]) => {
  const origins = new Set<string>();
  const result: string[] = [];

  for (const server of servers) {
    if (!isPublicHttpsUrl(server)) continue;

    const origin = new URL(server).origin;
    if (origins.has(origin)) continue;

    origins.add(origin);
    result.push(server);

    if (result.length >= MAX_BLOSSOM_FALLBACK_SERVERS) break;
  }

  return result;
};

// hash -> mirror URL ('' when no server had it), for this session.
const mirrorCache = new Map<string, Promise<string>>();

// Finds a copy of the file with this sha256 on one of the servers. Probes one server at a time and
// stops at the first hit; the result (hit or miss) is cached, so re-renders don't probe again.
export const findBlossomMirror = async (hash: string, servers: string[]) => {
  const fileHash = hash.split(/[?#]/)[0];
  const sha = fileHash.split('.')[0].toLowerCase();

  // Blossom addresses files by sha256: anything else isn't a Blossom URL.
  if (!/^[0-9a-f]{64}$/.test(sha)) return undefined;

  const usable = usableBlossomServers(servers);
  if (usable.length === 0) return undefined;

  const key = `${fileHash}|${usable.join(' ')}`;
  let pending = mirrorCache.get(key);

  if (!pending) {
    pending = (async () => {
      for (const server of usable) {
        const separator = server.endsWith('/') ? '' : '/';
        const resourceUrl = `${server}${separator}${fileHash}`;

        try {
          const response = await fetch(resourceUrl, { method: 'HEAD' });
          if (response.status === 200) return resourceUrl;
        } catch {
          // try the next server
        }
      }
      return '';
    })();

    mirrorCache.set(key, pending);
  }

  return (await pending) || undefined;
};
