import { Component, For, Show, createMemo } from 'solid-js';
import { Portal } from 'solid-js/web';
import { COMMON_REACTIONS, normalizeReactionEmoji } from '../../lib/reactions';
import styles from './EmojiReactionPicker.module.scss';
import { hookForDev } from '../../lib/devTools';

export type EmojiReactionPickerProps = {
  isOpen: boolean;
  onClose: () => void;
  onEmojiSelect: (emoji: string) => void;
  onOpenFullPicker?: () => void;
  anchorEl?: HTMLElement;
  defaultEmoji?: string;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
};

const EmojiReactionPicker: Component<EmojiReactionPickerProps> = (props) => {
  const quickEmojis = createMemo(() => {
    const first = normalizeReactionEmoji(props.defaultEmoji || '❤️');
    const unique = [first, ...COMMON_REACTIONS.filter(e => e !== first)];
    return unique.slice(0, 6);
  });

  const handleEmojiClick = (e: MouseEvent, emoji: string) => {
    e.preventDefault();
    e.stopPropagation();
    props.onEmojiSelect(emoji);
    props.onClose();
  };

  const handleMoreClick = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    props.onClose();
    props.onOpenFullPicker?.();
  };

  const getPositionStyle = () => {
    if (!props.anchorEl) {
      return 'top: 50%; left: 50%; transform: translate(-50%, -50%);';
    }

    const rect = props.anchorEl.getBoundingClientRect();
    const estimatedWidth = 286;
    const estimatedHeight = 48;

    let left = rect.left + rect.width / 2 - estimatedWidth / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - estimatedWidth - 12));

    const placeAbove = rect.top > estimatedHeight + 16;
    const top = placeAbove ? rect.top - estimatedHeight - 4 : rect.bottom + 4;

    return `top: ${top}px; left: ${left}px;`;
  };

  return (
    <Show when={props.isOpen}>
      <Portal>
        <div
          class={styles.quickBarWrapper}
          style={getPositionStyle()}
          onMouseEnter={() => props.onMouseEnter?.()}
          onMouseLeave={() => props.onMouseLeave?.()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <div class={styles.picker} role="toolbar" aria-label="Quick reactions">
            <For each={quickEmojis()}>
              {(emoji) => (
                <button
                  type="button"
                  class={styles.emojiButton}
                  onClick={(e) => handleEmojiClick(e, emoji)}
                  title={`React with ${emoji}`}
                >
                  {emoji}
                </button>
              )}
            </For>
            <Show when={props.onOpenFullPicker}>
              <div class={styles.divider} />
              <button
                type="button"
                class={styles.moreButton}
                onClick={handleMoreClick}
                title="More emojis"
                aria-label="More emojis"
              >
                +
              </button>
            </Show>
          </div>
        </div>
      </Portal>
    </Show>
  );
};

export default hookForDev(EmojiReactionPicker);
