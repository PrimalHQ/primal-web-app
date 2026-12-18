import { batch, Component, For, Show, createSignal, createEffect, createMemo } from 'solid-js';
import { SetStoreFunction } from 'solid-js/store';
import { EmojiReaction, PrimalNote, ReactionSummary } from '../../types/primal';
import {
  aggregateReactions,
  isValidEmojiUrl,
  normalizeReactionEmoji,
} from '../../lib/reactions';
import { fetchEventReactionsFromCache } from '../../lib/notes';
import { getCachedReactions, setCachedReactions } from '../../lib/reactionCache';
import { readSecFromStorage } from '../../lib/localStore';
import {
  accountStore,
  addReaction,
  getUserReactionForNote,
  hasPublicKey,
  removeReaction,
  setShowPin,
  showGetStarted,
  syncUserReactionFromEvent,
} from '../../stores/accountStore';
import { NoteReactionsState } from '../Note/Note';
import styles from './NoteReactions.module.scss';
import { hookForDev } from '../../lib/devTools';

export type NoteReactionsProps = {
  note: PrimalNote;
  state: NoteReactionsState;
  updateState?: SetStoreFunction<NoteReactionsState>;
  compact?: boolean;
};

const NoteReactions: Component<NoteReactionsProps> = (props) => {
  const [reactionSummary, setReactionSummary] = createSignal<ReactionSummary | null>(null);
  const [isLoading, setIsLoading] = createSignal(true);
  let lastFetchedId = '';

  const noteId = () => props.note.post.id;

  // Load cached reactions immediately, then refresh from Primal's cache
  createEffect(() => {
    const id = noteId();
    const pubkey = accountStore.publicKey;
    if (!id || id === lastFetchedId) return;
    lastFetchedId = id;

    const cached = getCachedReactions(id, pubkey);
    if (cached) {
      setReactionSummary(cached);
      setIsLoading(false);
    }

    fetchEventReactionsFromCache(id, 100)
      .then((events) => {
        if (noteId() !== id) return;

        // Cross-device hydration: sync current user's kind 7 reaction into accountStore
        if (pubkey) {
          const myEvent = events.find(ev => ev.pubkey === pubkey);
          if (myEvent) {
            syncUserReactionFromEvent(id, myEvent);
          }
        }

        const summary = aggregateReactions(events, pubkey);
        setReactionSummary(summary);
        setCachedReactions(id, summary, pubkey);
      })
      .finally(() => {
        if (noteId() === id) {
          setIsLoading(false);
        }
      });
  });

  // Merge Primal cache summary with optimistic local user reaction state
  const sortedReactions = createMemo<EmojiReaction[]>(() => {
    const summary = reactionSummary();
    const pubkey = accountStore.publicKey;
    const localReaction = getUserReactionForNote(noteId());

    const merged = new Map<string, EmojiReaction>();

    if (summary) {
      for (const [key, item] of summary.reactions.entries()) {
        const users = [...item.users];
        let count = item.count;
        let userReacted = item.userReacted;

        // If the user undid their reaction locally, reflect that immediately
        if (pubkey && userReacted && (!localReaction || localReaction.emoji !== key)) {
          if (!props.state.liked) {
            userReacted = false;
            count = Math.max(0, count - 1);
          }
        }

        if (count > 0) {
          merged.set(key, {
            ...item,
            users,
            count,
            userReacted,
          });
        }
      }
    }

    // If the user reacted locally and cache hasn't reflected it yet, add/increment optimistically
    if (localReaction && props.state.liked) {
      const existing = merged.get(localReaction.emoji);
      if (existing) {
        if (!existing.userReacted) {
          merged.set(localReaction.emoji, {
            ...existing,
            count: existing.count + 1,
            userReacted: true,
            imageUrl: existing.imageUrl || localReaction.imageUrl,
            isCustom: existing.isCustom || !!localReaction.imageUrl,
            shortcode: existing.shortcode || localReaction.shortcode,
          });
        }
      } else {
        const validUrl = isValidEmojiUrl(localReaction.imageUrl);
        merged.set(localReaction.emoji, {
          emoji: localReaction.emoji,
          rawEmoji: localReaction.rawEmoji,
          count: 1,
          users: pubkey ? [pubkey] : [],
          isCustom: !!validUrl,
          imageUrl: validUrl,
          shortcode: localReaction.shortcode,
          userReacted: true,
          userEventId: localReaction.eventId,
        });
      }
    }

    return Array.from(merged.values()).sort((a, b) => b.count - a.count);
  });

  const handleChipClick = async (e: MouseEvent, reaction: EmojiReaction) => {
    e.preventDefault();
    e.stopPropagation();

    if (!hasPublicKey()) {
      showGetStarted();
      return;
    }

    if (!accountStore.sec || accountStore.sec.length === 0) {
      const sec = readSecFromStorage();
      if (sec) {
        setShowPin(sec);
        return;
      }
    }

    // Clicking your own reaction chip removes/undoes it (NIP-09)
    if (reaction.userReacted) {
      const removed = await removeReaction(props.note, reaction.emoji);
      if (removed && props.updateState) {
        batch(() => {
          props.updateState && props.updateState('liked', () => false);
          props.updateState && props.updateState('likes', (l) => Math.max(0, l - 1));
        });
      }
      return;
    }

    // If user hasn't reacted yet, react with this chip's emoji
    if (props.state.liked) return;

    const customMeta = (reaction.isCustom && reaction.shortcode && reaction.imageUrl)
      ? { shortcode: reaction.shortcode, imageUrl: reaction.imageUrl }
      : undefined;

    const success = await addReaction(
      props.note,
      reaction.rawEmoji || reaction.emoji,
      customMeta,
      () => {
        batch(() => {
          props.updateState && props.updateState('likes', (l) => Math.max(0, l - 1));
          props.updateState && props.updateState('liked', () => false);
        });
      },
    );

    if (success && props.updateState) {
      batch(() => {
        props.updateState && props.updateState('likes', (l) => l + 1);
        props.updateState && props.updateState('liked', () => true);
      });
    }
  };

  return (
    <Show when={!isLoading() && sortedReactions().length > 0}>
      <div class={props.compact ? styles.reactionsCompact : styles.reactions}>
        <For each={sortedReactions()}>
          {(reaction) => (
            <button
              type="button"
              class={`${styles.reactionItem} ${reaction.userReacted ? styles.userReacted : ''}`}
              onClick={(e) => handleChipClick(e, reaction)}
              title={
                reaction.userReacted
                  ? `Click to remove your ${normalizeReactionEmoji(reaction.emoji)} reaction`
                  : `${reaction.count} ${normalizeReactionEmoji(reaction.emoji)}`
              }
            >
              <Show
                when={reaction.isCustom && reaction.imageUrl}
                fallback={<span class={styles.emoji}>{normalizeReactionEmoji(reaction.emoji)}</span>}
              >
                <img
                  src={reaction.imageUrl}
                  alt={reaction.emoji}
                  class={styles.customEmoji}
                  loading="lazy"
                />
              </Show>
              <span class={styles.count}>{reaction.count}</span>
            </button>
          )}
        </For>
      </div>
    </Show>
  );
};

export default hookForDev(NoteReactions);
