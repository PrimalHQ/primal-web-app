import { useIntl } from '@cookbook/solid-intl';
import { Component, createEffect, createSignal, Show } from 'solid-js';
import { APP_ID } from '../../App';
import { Kind } from '../../constants';
import { useAppContext } from '../../contexts/AppContext';
import { logWarning } from '../../lib/logger';
import { getBookmarks, sendBookmarks } from '../../lib/profile';
import { subsTo } from '../../sockets';
import { PrimalNote } from '../../types/primal';
import ButtonGhost from '../Buttons/ButtonGhost';
import { bookmarks as tBookmarks } from '../../translations';

import styles from './BookmarkNote.module.scss';
import { readSecFromStorage, saveBookmarks } from '../../lib/localStore';
import { accountStore, hasPublicKey, setShowPin, showGetStarted, updateBookmarks, verifyOwnEvent } from '../../stores/accountStore';

const BookmarkNote: Component<{ note: PrimalNote, large?: boolean, right?: boolean }> = (props) => {
  const app = useAppContext();
  const intl = useIntl();

  const [isBookmarked, setIsBookmarked] = createSignal(false);
  const [bookmarkInProgress, setBookmarkInProgress] = createSignal(false);

  createEffect(() => {
    setIsBookmarked(() => accountStore.bookmarks.includes(props.note.id) || false);
  })

  const updateTheBookmarks = (bookmarkTags: string[][], temp?: boolean, onAbort?: () => void) => {

    const bookmarks = bookmarkTags.reduce((acc, t) =>
      t[0] === 'e' ? [...acc, t[1]] : [...acc]
    , []);

    const date = Math.floor((new Date()).getTime() / 1000);

    updateBookmarks(bookmarks);

    if (temp) return;

    saveBookmarks(accountStore.publicKey, bookmarks);
    sendBookmarks([...bookmarkTags], date, '', { onAbort });
  };

  const addBookmark = (bookmarkTags: string[][], temp?: boolean, onAbort?: () => void) => {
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

    if (!bookmarkTags.find(b => b[0] === 'e' && b[1] === props.note.id)) {
      const bookmarksToAdd = [...bookmarkTags, ['e', props.note.id]];

      if (bookmarksToAdd.length < 2) {
        logWarning('BOOKMARK ISSUE: ', `before_bookmark_${APP_ID}`);

        app?.actions.openConfirmModal({
          title: intl.formatMessage(tBookmarks.confirm.title),
          description: intl.formatMessage(tBookmarks.confirm.description),
          confirmLabel: intl.formatMessage(tBookmarks.confirm.confirm),
          abortLabel: intl.formatMessage(tBookmarks.confirm.abort),
          onConfirm: () => {
            updateTheBookmarks(bookmarksToAdd, temp, onAbort);
            app.actions.closeConfirmModal();
          },
          onAbort: app.actions.closeConfirmModal,
        })

        return;
      }

      updateTheBookmarks(bookmarksToAdd, temp, onAbort);
    }
  }

  const removeBookmark = async (bookmarks: string[][], temp?: boolean, onAbort?: () => void) => {
    if (bookmarks.find(b => b[0] === 'e' && b[1] === props.note.id)) {
      const bookmarksToAdd = bookmarks.filter(b => b[0] !== 'e' || b[1] !== props.note.id);

      if (bookmarksToAdd.length < 1) {
        logWarning('BOOKMARK ISSUE: ', `before_bookmark_${APP_ID}`);

        app?.actions.openConfirmModal({
          title: intl.formatMessage(tBookmarks.confirm.titleZero),
          description: intl.formatMessage(tBookmarks.confirm.descriptionZero),
          confirmLabel: intl.formatMessage(tBookmarks.confirm.confirmZero),
          abortLabel: intl.formatMessage(tBookmarks.confirm.abortZero),
          onConfirm: () => {
            updateTheBookmarks(bookmarksToAdd, temp, onAbort);
            app.actions.closeConfirmModal();
          },
          onAbort: app.actions.closeConfirmModal,
        })

        return;
      }

      updateTheBookmarks(bookmarksToAdd, temp, onAbort);
    }
  }

  const doBookmark = (remove: boolean, then?: () => void) => {
    let bookmarks: string[][] = [];

    // Undo just this note's optimistic toggle if the signing is aborted. Targeted
    // (not a full-list snapshot) so it stays correct when several bookmark toggles
    // are aborted at once.
    const revertBookmark = () => {
      const noteId = props.note.id;
      const reverted = remove
        ? (accountStore.bookmarks.includes(noteId) ? accountStore.bookmarks : [ ...accountStore.bookmarks, noteId ])
        : accountStore.bookmarks.filter(id => id !== noteId);

      updateBookmarks(reverted);
      saveBookmarks(accountStore.publicKey, reverted);
    };

    const unsub = subsTo(`before_bookmark_${APP_ID}`, {
      onEvent: (_, content) => {
        // Only the user's own signed bookmark list may be the base of the new one.
        if (!content || content.kind !== Kind.Bookmarks || !verifyOwnEvent(content, Kind.Bookmarks)) return;

        bookmarks = content.tags;
      },
      onEose: () => {
        if (remove) {
          removeBookmark(bookmarks, false, revertBookmark);
        }
        else {
          addBookmark(bookmarks, false, revertBookmark);
        }

        then && then();
        setBookmarkInProgress(() => false);
        unsub();
      },
    });

    const taggedBookmarks = accountStore.bookmarks.map(b => {
      if (b.split(':').length === 3) {
        return ['a', b];
      }

      return ['e', b];
    })

    if (remove) {
      removeBookmark(taggedBookmarks, true);
    }
    else {
      addBookmark(taggedBookmarks, true);
    }

    setBookmarkInProgress(() => true);
    getBookmarks(accountStore.publicKey, `before_bookmark_${APP_ID}`);
  }

  return (
    <div class={styles.bookmark}>
      <ButtonGhost
        class={`${props.right ? styles.right : ''} ${props.large ? styles.rightL : ''}`}
        onClick={(e: MouseEvent) => {
          e.preventDefault();

          doBookmark(isBookmarked());

        }}
        disabled={bookmarkInProgress()}
      >
        <Show
          when={isBookmarked()}
          fallback={
            <div class={`${styles.emptyBookmark} ${props.large ? styles.large : ''}`}></div>
          }
          >
            <div class={`${styles.fullBookmark} ${props.large ? styles.large : ''}`}></div>
        </Show>
      </ButtonGhost>
    </div>
  )
}

export default BookmarkNote;
