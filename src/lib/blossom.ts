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

// ---------- uploads ----------

const SHA256_RE = /^[0-9a-f]{64}$/;

// The value of an upload auth's `server` tag: the server's hostname, so a signature made for one
// server can't be used on another.
export const blossomServerTag = (server: string) => new URL(server).hostname.toLowerCase();

export type CheckedBlob = {
  url: string,
  sha256: string,
  size?: number,
  type?: string,
};

// The media server's answer to an upload, or undefined when it can't be used: the address must be a
// public https URL whose file name starts with the file's sha256 (Blossom addresses files by hash),
// so the server can't point the note at some other file or site.
export const checkUploadResponse = (response: unknown): CheckedBlob | undefined => {
  if (!response || typeof response !== 'object') return undefined;

  const { url, sha256, size, type } = response as Record<string, unknown>;

  if (!isPublicHttpsUrl(url) || typeof sha256 !== 'string') return undefined;

  const sha = sha256.toLowerCase();
  if (!SHA256_RE.test(sha)) return undefined;

  const fileName = new URL(url).pathname.split('/').pop()?.toLowerCase() || '';
  if (!fileName.startsWith(sha)) return undefined;

  return {
    url,
    sha256: sha,
    size: typeof size === 'number' ? size : undefined,
    type: typeof type === 'string' ? type : undefined,
  };
};

const sha256Hex = async (data: ArrayBuffer) => {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
};

// True if the file the server stored has the hash it claims. When the server kept the file we sent
// (same hash) that is already known; otherwise (it resized or converted it) the stored file is
// downloaded and hashed. Mirror signatures are made only for a hash checked this way.
export const isBlobHashVerified = async (blob: CheckedBlob, sentSha: string) => {
  if (blob.sha256 === sentSha) return true;

  try {
    const response = await fetch(blob.url);
    if (!response.ok) return false;

    return (await sha256Hex(await response.arrayBuffer())) === blob.sha256;
  } catch {
    return false;
  }
};
