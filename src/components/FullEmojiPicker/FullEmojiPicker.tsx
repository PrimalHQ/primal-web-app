import { Component, onMount, onCleanup, createSignal, createEffect } from 'solid-js';
import { Portal } from 'solid-js/web';
import 'emoji-picker-element';
import styles from './FullEmojiPicker.module.scss';
import { accountStore } from '../../stores/accountStore';
import { isValidEmojiUrl } from '../../lib/reactions';

// Extend JSX types for the web component
declare module "solid-js" {
  namespace JSX {
    interface IntrinsicElements {
      "emoji-picker": any;
    }
  }
}

type FullEmojiPickerProps = {
  onSelect: (emoji: string, customEmoji?: { shortcode: string; imageUrl: string }) => void;
  onClose: () => void;
  anchorRef?: HTMLElement;
  allowCustomEmojis?: boolean;
};

const FullEmojiPicker: Component<FullEmojiPickerProps> = (props) => {
  let pickerRef: any;
  let backdropRef: HTMLDivElement | undefined;
  const [position, setPosition] = createSignal({ top: 0, left: 0 });

  const syncCustomEmojis = () => {
    if (!pickerRef) return;
    if (props.allowCustomEmojis === false) {
      pickerRef.customEmoji = [];
      return;
    }

    const customList = (accountStore.customEmojis || [])
      .filter(e => !!isValidEmojiUrl(e.imageUrl))
      .map(e => ({
        name: e.shortcode,
        shortcodes: [e.shortcode],
        url: e.imageUrl,
        category: e.category || 'Custom',
      }));

    pickerRef.customEmoji = customList;
  };

  createEffect(() => {
    // Re-sync when user's NIP-30 custom emojis finish loading
    void accountStore.customEmojis.length;
    syncCustomEmojis();
  });

  onMount(() => {
    // Position the picker relative to anchor
    const pickerWidth = Math.min(436, window.innerWidth - 32);
    const pickerHeight = Math.min(435, window.innerHeight - 100);

    if (props.anchorRef) {
      const rect = props.anchorRef.getBoundingClientRect();

      let top = rect.bottom + 8;
      let left = rect.left;

      // Keep picker on screen
      if (left + pickerWidth > window.innerWidth) {
        left = Math.max(16, window.innerWidth - pickerWidth - 16);
      }
      if (top + pickerHeight > window.innerHeight) {
        top = Math.max(16, rect.top - pickerHeight - 8);
      }

      setPosition({ top, left });
    } else {
      setPosition({
        top: Math.max(16, (window.innerHeight - pickerHeight) / 2),
        left: Math.max(16, (window.innerWidth - pickerWidth) / 2),
      });
    }

    if (pickerRef) {
      syncCustomEmojis();
      pickerRef.addEventListener('emoji-click', handleEmojiClick);
    }

    const handleBackdropClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.target === backdropRef) {
        props.onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        props.onClose();
      }
    };

    backdropRef?.addEventListener('click', handleBackdropClick);
    document.addEventListener('keydown', handleKeyDown);

    onCleanup(() => {
      pickerRef?.removeEventListener('emoji-click', handleEmojiClick);
      backdropRef?.removeEventListener('click', handleBackdropClick);
      document.removeEventListener('keydown', handleKeyDown);
    });
  });

  const handleEmojiClick = (event: any) => {
    const detail = event?.detail;
    if (!detail) return;

    if (detail.unicode) {
      props.onSelect(detail.unicode);
      props.onClose();
      return;
    }

    // NIP-30 custom emoji selection
    const customUrl = isValidEmojiUrl(detail.emoji?.url);
    const shortcode = detail.emoji?.shortcodes?.[0] || detail.name || detail.emoji?.name;

    if (customUrl && shortcode) {
      props.onSelect(`:${shortcode}:`, { shortcode, imageUrl: customUrl });
      props.onClose();
    }
  };

  return (
    <Portal>
      <div ref={backdropRef} class={styles.backdrop} />
      <div
        class={styles.pickerContainer}
        style={`top: ${position().top}px; left: ${position().left}px;`}
        onClick={(e) => e.stopPropagation()}
      >
        <emoji-picker ref={pickerRef} class={styles.picker} />
      </div>
    </Portal>
  );
};

export default FullEmojiPicker;
