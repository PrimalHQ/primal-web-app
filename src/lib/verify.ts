import { verifyEvent } from './nTools';

type SignedEventLike = {
  id?: string,
  pubkey?: string,
  sig?: string,
  kind?: number,
  created_at?: number,
  content?: string,
  tags?: string[][],
};

// True if `ev` is a validly signed event by `pubkey` (and of `kind`, when given). Events that reach
// the client through the cache server, storage or other users are untrusted until this passes.
export const isSignedBy = (ev: SignedEventLike | undefined | null, pubkey: string | undefined, kind?: number) => {
  if (!ev || !pubkey || typeof ev !== 'object') return false;
  if (ev.pubkey !== pubkey || !ev.sig || !ev.id) return false;
  if (kind !== undefined && ev.kind !== kind) return false;
  if (!Array.isArray(ev.tags) || typeof ev.content !== 'string' || typeof ev.created_at !== 'number') return false;

  try {
    // verifyEvent caches its result on the object it is given (a symbol property, which a
    // spread copy would carry over from a locally signed event), so pass a fresh object with
    // only the signed fields.
    const { id, pubkey: pk, sig, kind: k, created_at, content, tags } = ev;
    // @ts-ignore the shape is checked above
    return verifyEvent({ id, pubkey: pk, sig, kind: k, created_at, content, tags });
  } catch {
    return false;
  }
};

// The newest event in `events` that is validly signed by `pubkey` (and of `kind`), or undefined.
export const newestSigned = <T extends SignedEventLike>(events: (T | undefined)[], pubkey: string | undefined, kind?: number) => {
  let newest: T | undefined;

  for (const ev of events) {
    if (!isSignedBy(ev, pubkey, kind)) continue;
    if (!newest || (ev!.created_at || 0) > (newest.created_at || 0)) newest = ev;
  }

  return newest;
};
