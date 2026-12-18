import { batch, Component, createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { MenuItem, PrimalNote, ZapOption } from '../../../types/primal';
import { getMyRepostOfEvent, sendDeleteEvent, sendRepost } from '../../../lib/notes';

import styles from './NoteFooter.module.scss';
import { useToastContext } from '../../Toaster/Toaster';
import { useIntl } from '@cookbook/solid-intl';
import FullEmojiPicker from '../../FullEmojiPicker/FullEmojiPicker';
import EmojiReactionPicker from '../../EmojiReactionPicker/EmojiReactionPicker';

import { truncateNumber } from '../../../lib/notifications';
import { canUserReceiveZaps, lastZapError, zapNote } from '../../../lib/zap';
import { useSettingsContext } from '../../../contexts/SettingsContext';

import zapMD from '../../../assets/lottie/zap_md_2.json';
import { toast as t } from '../../../translations';
import PrimalMenu from '../../PrimalMenu/PrimalMenu';
import { hookForDev } from '../../../lib/devTools';
import { determineOrient, isPhone } from '../../../utils';
import ZapAnimation from '../../ZapAnimation/ZapAnimation';
import { CustomZapInfo, useAppContext } from '../../../contexts/AppContext';
import NoteFooterActionButton from './NoteFooterActionButton';
import { NoteReactionsState } from '../Note';
import { SetStoreFunction } from 'solid-js/store';
import BookmarkNote from '../../BookmarkNote/BookmarkNote';
import { readSecFromStorage } from '../../../lib/localStore';
import { useNavigate } from '@solidjs/router';
import { Kind } from '../../../constants';
import {
  accountStore,
  addReaction,
  getUserReactionForNote,
  hasPublicKey,
  quoteNote,
  removeReaction,
  setShowPin,
  showGetStarted,
  showMissingNWC,
  showNewNoteForm,
} from '../../../stores/accountStore';

export const lottieDuration = () => zapMD.op * 1_000 / zapMD.fr;

const NoteFooter: Component<{
  note: PrimalNote,
  size?: 'xwide' | 'wide' | 'normal' | 'compact' | 'short' | 'very_short' | 'notif',
  id?: string,
  state: NoteReactionsState,
  updateState?: SetStoreFunction<NoteReactionsState>,
  customZapInfo?: CustomZapInfo,
  large?: boolean,
  onZapAnim?: (zapOption: ZapOption) => void,
  onDelete?: (noteId: string, isRepost?: boolean) => void,
  noteType?: 'primary',
}> = (props) => {

  const toast = useToastContext();
  const intl = useIntl();
  const settings = useSettingsContext();
  const app = useAppContext();
  const navigate = useNavigate();


  let medZapAnimation: HTMLElement | undefined;

  let quickZapDelay = 0;
  let footerDiv: HTMLDivElement | undefined;
  let repostMenu: HTMLDivElement | undefined;
  let likeButtonRef: HTMLDivElement | undefined;

  const [showEmojiPicker, setShowEmojiPicker] = createSignal(false);
  const [showQuickPicker, setShowQuickPicker] = createSignal(false);

  // Long-press and hover timers
  let longPressTimer: number | undefined;
  let hoverOpenTimer: number | undefined;
  let hoverCloseTimer: number | undefined;
  let isLongPress = false;

  onCleanup(() => {
    if (longPressTimer) clearTimeout(longPressTimer);
    if (hoverOpenTimer) clearTimeout(hoverOpenTimer);
    if (hoverCloseTimer) clearTimeout(hoverCloseTimer);
  });

  const size = () => props.size ?? 'normal';

  const userReaction = () => props.state.liked ? getUserReactionForNote(props.note.post.id) : undefined;
  const userReactionEmoji = () => userReaction()?.emoji;
  const userReactionImageUrl = () => userReaction()?.imageUrl;

  const repostItem = (): MenuItem => {
    return props.state.reposted ? {
      action: () => {
        app?.actions.openConfirmModal({
          title: "Delete Repost?",
          description: "You are about to delete this repost. Are you sure?",
          confirmLabel: "Yes",
          abortLabel: "Cancel",
          onConfirm: () => {
            doRepostDelete();
            app.actions.closeConfirmModal();
          },
          onAbort: () => {app.actions.closeConfirmModal()},
        })
      },
      warning: true,
      label: 'Delete Repost',
      icon: 'feed_repost',
    } :
    {
      action: () => doRepost(),
      label: 'Repost',
      icon: 'feed_repost',
    };
  }

  const repostMenuItems = (): MenuItem[] => [
    repostItem(),
    {
      action: () => doQuote(),
      label: 'Quote',
      icon: 'quote',
    },
  ];

  const doRepostDelete = async () => {
    const pubkey = accountStore.publicKey;

    let noteToDelete = props.note.repost;

    if (!pubkey) return;

    let id: string | undefined = noteToDelete?.note.id;


    if (!id) {
      id = await getMyRepostOfEvent(props.note.id, pubkey);
    }

    if (!id) {
      return;
    }

    const { success, note: deleteEvent } = await sendDeleteEvent(
      pubkey,
      id,
      Kind.Repost,
    );

    if (!success || !deleteEvent) return;

    // id of the note to remove from UI
    let removeId = props.note.pubkey === accountStore.publicKey ?
      id :
      props.note.noteId;

    props.updateState && props.updateState('reposts', (r) => r - 1);
    props.updateState && props.updateState('reposted', () => false);

    props.onDelete && props.onDelete(removeId, true);
  };

  const onClickOutside = (e: MouseEvent) => {
    if (
      !document?.getElementById(`repost_menu_${props.note.id}`)?.contains(e.target as Node) &&
      props.updateState
    ) {
      props.updateState('isRepostMenuVisible', () => false);
    }
  }

  createEffect(() => {
    if (props.state.isRepostMenuVisible) {
      document.addEventListener('click', onClickOutside);
    }
    else {
      document.removeEventListener('click', onClickOutside);
    }
  });

  const showRepostMenu = (e: MouseEvent) => {
    e.preventDefault();
    props.updateState && props.updateState('isRepostMenuVisible', () => true);
  };

  const doQuote = () => {
    if (!hasPublicKey()) {
      showGetStarted();
      return;
    }
    props.updateState && props.updateState('isRepostMenuVisible', () => false);
    quoteNote(`nostr:${props.note.noteId}`);
    showNewNoteForm();
  };

  const doRepost = async () => {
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

    props.updateState && props.updateState('isRepostMenuVisible', () => false);

    const { success } = await sendRepost(props.note, {
      onAbort: () => {
        batch(() => {
          props.updateState && props.updateState('reposts', (r) => r - 1);
          props.updateState && props.updateState('reposted', () => false);
        });
      },
    });

    if (success) {
      batch(() => {
        props.updateState && props.updateState('reposts', (r) => r + 1);
        props.updateState && props.updateState('reposted', () => true);
      });

      toast?.sendSuccess(
        intl.formatMessage(t.repostSuccess),
      );
    }
    else {
      toast?.sendWarning(
        intl.formatMessage(t.repostFailed),
      );
    }
  };

  const doReply = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    navigate(`/e/${props.note.noteId}`);

  };

  let pointerDownOnLike = false;

  const ensureCanReact = () => {
    if (!hasPublicKey()) {
      showGetStarted();
      return false;
    }

    if (!accountStore.sec || accountStore.sec.length === 0) {
      const sec = readSecFromStorage();
      if (sec) {
        setShowPin(sec);
        return false;
      }
    }

    return true;
  };

  const handleLikeMouseEnter = () => {
    if (isPhone() || props.state.liked || showEmojiPicker()) return;
    if (hoverCloseTimer) {
      clearTimeout(hoverCloseTimer);
      hoverCloseTimer = undefined;
    }
    hoverOpenTimer = window.setTimeout(() => {
      if (!props.state.liked && !showEmojiPicker()) {
        setShowQuickPicker(true);
      }
    }, 220);
  };

  const handleLikeMouseLeave = () => {
    cancelLongPress();
    if (hoverOpenTimer) {
      clearTimeout(hoverOpenTimer);
      hoverOpenTimer = undefined;
    }
    hoverCloseTimer = window.setTimeout(() => {
      setShowQuickPicker(false);
    }, 180);
  };

  const cancelQuickPickerClose = () => {
    if (hoverCloseTimer) {
      clearTimeout(hoverCloseTimer);
      hoverCloseTimer = undefined;
    }
  };

  const handleRemoveReaction = async () => {
    if (!ensureCanReact()) return;

    const removed = await removeReaction(props.note, userReactionEmoji());
    if (removed && props.updateState) {
      batch(() => {
        props.updateState && props.updateState('liked', () => false);
        props.updateState && props.updateState('likes', (l) => Math.max(0, l - 1));
      });
    }
  };

  const startLongPress = (e: MouseEvent | TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();

    pointerDownOnLike = true;

    if (props.state.liked) {
      return;
    }

    if (!ensureCanReact()) {
      pointerDownOnLike = false;
      return;
    }

    const oneClickEnabled = settings?.oneClickReactions || false;

    // If one-click reactions are DISABLED (default), open full picker on click
    if (!oneClickEnabled) {
      pointerDownOnLike = false;
      setShowQuickPicker(false);
      setShowEmojiPicker(true);
      return;
    }

    // If one-click reactions are ENABLED, use long-press detection
    isLongPress = false;
    longPressTimer = window.setTimeout(() => {
      isLongPress = true;
      setShowQuickPicker(false);
      setShowEmojiPicker(true);
    }, 400);
  };

  const endLongPress = async (e: MouseEvent | TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = undefined;
    }

    if (!pointerDownOnLike) {
      isLongPress = false;
      return;
    }
    pointerDownOnLike = false;

    // Clicking an already-reacted button undoes the reaction (NIP-09)
    if (props.state.liked) {
      await handleRemoveReaction();
      isLongPress = false;
      return;
    }

    const oneClickEnabled = settings?.oneClickReactions || false;

    // If one-click reactions are DISABLED, picker was already opened
    if (!oneClickEnabled) {
      isLongPress = false;
      return;
    }

    // If one-click reactions are ENABLED and it wasn't a long press, send default emoji
    if (!isLongPress) {
      setShowQuickPicker(false);
      const defaultEmoji = settings?.defaultReactionEmoji || '❤️';
      await handleEmojiSelect(defaultEmoji);
    }

    isLongPress = false;
  };

  const cancelLongPress = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = undefined;
    }
    pointerDownOnLike = false;
    isLongPress = false;
  };

  const handleEmojiSelect = async (
    emoji: string,
    customEmoji?: { shortcode: string; imageUrl: string },
  ) => {
    setShowQuickPicker(false);
    setShowEmojiPicker(false);

    if (props.state.liked || !ensureCanReact()) return;

    const success = await addReaction(props.note, emoji, customEmoji, () => {
      batch(() => {
        props.updateState && props.updateState('likes', (l) => Math.max(0, l - 1));
        props.updateState && props.updateState('liked', () => false);
      });
    });

    if (success) {
      batch(() => {
        props.updateState && props.updateState('likes', (l) => l + 1);
        props.updateState && props.updateState('liked', () => true);
      });
    }
  };

  const startZap = (e: MouseEvent | TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!hasPublicKey()) {
      showGetStarted();
      props.updateState && props.updateState('isZapping', () => false);
      return;
    }

    if (accountStore.activeNWC.length === 0) {
      showMissingNWC();
      props.updateState && props.updateState('isZapping', () => false);
      return;
    }

    if (!accountStore.sec || accountStore.sec.length === 0) {
      const sec = readSecFromStorage();
      if (sec) {
        setShowPin(sec);
        return;
      }
    }

    if (!canUserReceiveZaps(props.note.user)) {
      toast?.sendWarning(
        intl.formatMessage(t.zapUnavailable),
      );
      props.updateState && props.updateState('isZapping', () => false);
      return;
    }

    quickZapDelay = setTimeout(() => {
      props.customZapInfo && app?.actions.openCustomZapModal(props.customZapInfo);
      props.updateState && props.updateState('isZapping', () => true);
    }, 500);
  };

  const commitZap = (e: MouseEvent | TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();

    clearTimeout(quickZapDelay);

    if (!hasPublicKey()) {
      showGetStarted();
      return;
    }

    if (accountStore.activeNWC.length === 0) {
      showMissingNWC();
      return;
    }

    if (!accountStore.sec || accountStore.sec.length === 0) {
      const sec = readSecFromStorage();
      if (sec) {
        setShowPin(sec);
        return;
      }
    }


    if (!canUserReceiveZaps(props.note.user)) {
      return;
    }

    if (app?.customZap === undefined) {
      doQuickZap();
    }
  };

  const animateZap = () => {
    setTimeout(() => {
      props.updateState && props.updateState('hideZapIcon', () => true);

      if (!medZapAnimation) {
        return;
      }

      let newLeft = 33;
      let newTop = -13;

      if (size() === 'xwide') {
        newLeft = 46;
        newTop = -7;
      }

      if (size() === 'wide' && props.large) {
        newLeft = 4;
        newTop = -15;
      }

      if (size() === 'short' || size() === 'very_short') {
        newLeft = 21;
        newTop = -13;
      }

      if (size() === 'compact') {
        newLeft = 26;
        newTop = -6;
      }

      medZapAnimation.style.left = `${newLeft}px`;
      medZapAnimation.style.top = `${newTop}px`;

      const onAnimDone = () => {
        batch(() => {
          props.updateState && props.updateState('showZapAnim', () => false);
          props.updateState && props.updateState('hideZapIcon', () => false);
          props.updateState && props.updateState('zapped', () => true);
        });
        medZapAnimation?.removeEventListener('complete', onAnimDone);
      }

      medZapAnimation.addEventListener('complete', onAnimDone);

      try {
        // @ts-ignore
        medZapAnimation.seek(0);
        // @ts-ignore
        medZapAnimation.play();
      } catch (e) {
        console.warn('Failed to animte zap:', e);
        onAnimDone();
      }
    }, 10);
  };

  const doQuickZap = async () => {
    if (!hasPublicKey()) {
      showGetStarted();
      return;
    }

    if (accountStore.activeNWC.length === 0) {
      showMissingNWC();
      return;
    }

    const amount = settings?.defaultZap.amount || 10;
    const message = settings?.defaultZap.message || '';
    const emoji = settings?.defaultZap.emoji;

    batch(() => {
      props.updateState && props.updateState('isZapping', () => true);
      props.updateState && props.updateState('satsZapped', (z) => z + amount);
      props.updateState && props.updateState('showZapAnim', () => true);
    });

    props.onZapAnim && props.onZapAnim({ amount, message, emoji })

    setTimeout(async () => {
      const success = await zapNote(
        props.note,
        accountStore.publicKey,
        amount,
        message,
        accountStore.activeRelays,
        accountStore.activeNWC,
      );

      props.updateState && props.updateState('isZapping', () => false);

      if (success) {
        props.customZapInfo &&props.customZapInfo.onSuccess({
          emoji,
          amount,
          message,
        });

        return;
      } else {
        app?.actions.openConfirmModal({
          title: "Failed to zap",
          description: lastZapError || "",
          confirmLabel: "ok",
          onConfirm: app.actions.closeConfirmModal,
          // onAbort: app.actions.closeConfirmModal,
        })
      }

      props.customZapInfo && props.customZapInfo.onFail({
        emoji,
        amount,
        message,
      });
    }, lottieDuration());

  }

  const buttonTypeClasses: Record<string, string> = {
    zap: styles.zapType,
    like: styles.likeType,
    reply: styles.replyType,
    repost: styles.repostType,
  };

  createEffect(() => {
    if (props.state.showZapAnim) {
      animateZap();
    }
  });

  return (
    <div
      id={props.id}
      class={`${styles.footer} ${styles[size()]}`}
      ref={footerDiv}
      onClick={(e) => e.preventDefault() }
    >
      <Show when={props.state.showZapAnim}>
        <ZapAnimation
          id={`note-med-zap-${props.note.id}`}
          src={zapMD}
          class={props.large ? styles.largeZapLottie : styles.mediumZapLottie}
          ref={medZapAnimation}
        />
      </Show>

      <NoteFooterActionButton
        note={props.note}
        onClick={doReply}
        type="reply"
        highlighted={props.state.replied}
        label={props.state.replies === 0 ? '' : truncateNumber(props.state.replies, 2)}
        title={props.state.replies.toLocaleString()}
        large={props.large}
        noteType={props.noteType}
      />

      <NoteFooterActionButton
        note={props.note}
        onClick={(e: MouseEvent) => e.preventDefault()}
        onMouseDown={startZap}
        onMouseUp={commitZap}
        onTouchStart={startZap}
        onTouchEnd={commitZap}
        type="zap"
        highlighted={props.state.zapped || props.state.isZapping}
        label={props.state.satsZapped === 0 ? '' : truncateNumber(props.state.satsZapped, 2)}
        hidden={props.state.hideZapIcon}
        title={props.state.satsZapped.toLocaleString()}
        large={props.large}
        noteType={props.noteType}
      />

      <div
        ref={likeButtonRef}
        onMouseEnter={handleLikeMouseEnter}
        onMouseLeave={handleLikeMouseLeave}
      >
        <NoteFooterActionButton
          note={props.note}
          onClick={(e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onMouseDown={startLongPress}
          onMouseUp={endLongPress}
          onTouchStart={startLongPress}
          onTouchEnd={endLongPress}
          onMouseLeave={cancelLongPress}
          type="like"
          highlighted={props.state.liked}
          label={props.state.likes === 0 ? '' : truncateNumber(props.state.likes, 2)}
          title={props.state.liked ? 'Click to remove reaction' : props.state.likes.toLocaleString()}
          large={props.large}
          noteType={props.noteType}
          reactionEmoji={userReactionEmoji()}
          reactionImageUrl={userReactionImageUrl()}
        />
      </div>

      <button
        id={`btn_repost_${props.note.id}`}
        class={`${styles.stat} ${props.state.reposted ? styles.highlighted : ''}`}
        onClick={showRepostMenu}
      >
        <div
          class={`${buttonTypeClasses.repost}`}
          ref={repostMenu}
        >
          <div
            class={`${styles.icon} ${props.large ? styles.large : ''}`}
            style={'visibility: visible'}
          ></div>
          <Show when={!isPhone() || props.noteType !== 'primary'}>
            <div class={styles.statNumber}>
              {props.state.reposts === 0 ? '' : truncateNumber(props.state.reposts, 2)}
            </div>
          </Show>
          <PrimalMenu
            id={`repost_menu_${props.note.id}`}
            items={repostMenuItems()}
            position="note_footer"
            orientation={determineOrient(repostMenu as HTMLElement)}
            hidden={!props.state.isRepostMenuVisible}
          />
        </div>
      </button>

      <div class={styles.bookmarkFoot}>
        <BookmarkNote
          note={props.note}
          large={props.large}
          right={true}
        />
      </div>

      <EmojiReactionPicker
        isOpen={showQuickPicker()}
        onClose={() => setShowQuickPicker(false)}
        onEmojiSelect={(emoji: string) => handleEmojiSelect(emoji)}
        onOpenFullPicker={() => {
          setShowQuickPicker(false);
          if (ensureCanReact()) {
            setShowEmojiPicker(true);
          }
        }}
        anchorEl={likeButtonRef}
        defaultEmoji={settings?.defaultReactionEmoji || '❤️'}
        onMouseEnter={cancelQuickPickerClose}
        onMouseLeave={handleLikeMouseLeave}
      />

      <Show when={showEmojiPicker()}>
        <FullEmojiPicker
          onSelect={handleEmojiSelect}
          onClose={() => setShowEmojiPicker(false)}
          anchorRef={likeButtonRef}
        />
      </Show>

    </div>
  )
}

export default hookForDev(NoteFooter);
