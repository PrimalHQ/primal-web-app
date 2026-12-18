import { CustomEmojiMetadata, EmojiReaction, EventCoordinate, ReactionSummary } from '../types/primal';
import { Kind } from '../constants';
import { safeUrl } from './url';

export type { CustomEmojiMetadata, EmojiReaction, ReactionSummary };

export type ReactionEventLike = {
  id?: string;
  pubkey?: string;
  content?: string;
  tags?: string[][];
  created_at?: number;
};

export type ParsedReaction = {
  emoji: string;        // Normalized display emoji ('❤️' for '+', or unicode, or ':shortcode:')
  rawEmoji: string;     // Raw Nostr content
  isCustom: boolean;
  shortcode?: string;
  imageUrl?: string;    // Validated http(s) URL only
  eventId?: string;
  pubkey: string;
};

/**
 * Validate a NIP-30 custom emoji image URL (http/https only).
 */
export function isValidEmojiUrl(url?: string): string | undefined {
  return safeUrl(url);
}

/**
 * Convert legacy '+' or empty reaction content to heart emoji for display and grouping.
 */
export function normalizeReactionEmoji(emoji: string): string {
  const trimmed = (emoji || '').trim();
  if (!trimmed || trimmed === '+') {
    return '❤️';
  }
  return trimmed;
}

/**
 * Check if a reaction content is a NIP-30 custom emoji shortcode (:shortcode:).
 */
export function isCustomEmoji(content: string): boolean {
  return /^:[a-zA-Z0-9_-]+:$/.test(content);
}

/**
 * Extract validated NIP-30 custom emoji data from reaction content and event tags.
 */
export function extractCustomEmojiData(
  content: string,
  tags?: string[][],
): { shortcode: string; imageUrl: string } | null {
  if (!isCustomEmoji(content) || !Array.isArray(tags)) return null;

  const shortcode = content.slice(1, -1);
  const emojiTag = tags.find(t => t[0] === 'emoji' && t[1] === shortcode && t[2]);
  if (!emojiTag) return null;

  const validatedUrl = safeUrl(emojiTag[2]);
  if (!validatedUrl) return null;

  return {
    shortcode,
    imageUrl: validatedUrl,
  };
}

/**
 * Parse a single kind 7 reaction event (NIP-25 + NIP-30).
 */
export function parseReactionEvent(event: ReactionEventLike): ParsedReaction {
  const rawEmoji = event.content || '+';
  const custom = extractCustomEmojiData(rawEmoji, event.tags);
  const emoji = custom ? `:${custom.shortcode}:` : normalizeReactionEmoji(rawEmoji);

  return {
    emoji,
    rawEmoji,
    isCustom: !!custom,
    shortcode: custom?.shortcode,
    imageUrl: custom?.imageUrl,
    eventId: event.id,
    pubkey: event.pubkey || '',
  };
}

/**
 * Aggregate kind 7 reaction events into a grouped summary (NIP-25 & NIP-30).
 */
export function aggregateReactions(
  events: ReactionEventLike[],
  currentUserPubkey?: string,
): ReactionSummary {
  const reactions = new Map<string, EmojiReaction>();
  let totalCount = 0;
  const userReactions: string[] = [];

  for (const event of events) {
    if (!event?.pubkey) continue;

    const parsed = parseReactionEvent(event);
    const key = parsed.emoji;

    if (!reactions.has(key)) {
      reactions.set(key, {
        emoji: parsed.emoji,
        rawEmoji: parsed.rawEmoji,
        count: 0,
        users: [],
        isCustom: parsed.isCustom,
        imageUrl: parsed.imageUrl,
        shortcode: parsed.shortcode,
        userReacted: false,
      });
    }

    const reaction = reactions.get(key)!;

    // Backfill custom emoji image if an earlier event lacked a valid tag
    if (!reaction.imageUrl && parsed.imageUrl) {
      reaction.isCustom = true;
      reaction.imageUrl = parsed.imageUrl;
      reaction.shortcode = parsed.shortcode;
    }

    // Deduplicate per (emoji, pubkey)
    if (!reaction.users.includes(parsed.pubkey)) {
      reaction.users.push(parsed.pubkey);
      reaction.count++;
      totalCount++;

      if (currentUserPubkey && parsed.pubkey === currentUserPubkey) {
        reaction.userReacted = true;
        if (parsed.eventId) {
          reaction.userEventId = parsed.eventId;
        }
        if (!userReactions.includes(key)) {
          userReactions.push(key);
        }
      }
    }
  }

  return {
    reactions,
    totalCount,
    userReactions,
  };
}

/**
 * Parse NIP-30 ['emoji', shortcode, url] tags from kind 10030 or kind 30030 events.
 */
export function parseCustomEmojisFromEvent(
  event: { tags?: string[][] },
  fallbackCategory = 'Custom',
): CustomEmojiMetadata[] {
  if (!Array.isArray(event?.tags)) return [];

  const titleTag = event.tags.find(t => t[0] === 'title' && t[1]);
  const dTag = event.tags.find(t => t[0] === 'd' && t[1]);
  const category = titleTag?.[1] || dTag?.[1] || fallbackCategory;

  const result: CustomEmojiMetadata[] = [];

  for (const tag of event.tags) {
    if (tag[0] !== 'emoji' || !tag[1] || !tag[2]) continue;
    if (!/^[a-zA-Z0-9_-]+$/.test(tag[1])) continue;

    const validatedUrl = safeUrl(tag[2]);
    if (!validatedUrl) continue;

    result.push({
      shortcode: tag[1],
      imageUrl: validatedUrl,
      category,
    });
  }

  return result;
}

/**
 * Extract NIP-30 emoji set coordinates (kind 30030 'a' tags) from a kind 10030 event.
 */
export function extractEmojiSetCoordinates(event: { tags?: string[][] }): EventCoordinate[] {
  if (!Array.isArray(event?.tags)) return [];

  const coords: EventCoordinate[] = [];

  for (const tag of event.tags) {
    if (tag[0] !== 'a' || !tag[1]) continue;
    const parts = tag[1].split(':');
    if (parts.length < 3) continue;

    const kind = parseInt(parts[0], 10);
    const pubkey = parts[1];
    const identifier = parts.slice(2).join(':');

    if (kind === Kind.EmojiSet && pubkey && identifier !== undefined) {
      coords.push({ kind, pubkey, identifier });
    }
  }

  return coords;
}

/**
 * Common emoji reactions for quick access in the floating reaction bar.
 */
export const COMMON_REACTIONS = [
  '❤️',
  '🔥',
  '🤙',
  '👍',
  '😂',
  '🫡',
  '💯',
];
