import SafeFor from '../components/SafeFor/SafeFor';
import { isHexId } from '../lib/url';
import { A, useNavigate } from "@solidjs/router";
import { batch, Component, createEffect, createSignal, For, Match, on, Show, Switch } from "solid-js";
import { createStore } from "solid-js/store";
import { APP_ID } from "../App";
import { Kind, eventAddresRegex } from "../constants";
import { decodeIdentifier } from "../lib/keys";
import { getHighlights, parseLinkPreviews, sendEvent } from "../lib/notes";
import { subsTo } from "../sockets";

import styles from './Longform.module.scss';
import { FeedPage, NostrEventContent, NostrMentionContent, NostrNoteActionsContent, NostrNoteContent, NostrStatsContent, NostrUserContent, NoteActions, PrimalArticle, PrimalNote, PrimalUser, PrimalUserPoll, SendNoteResult, TopZap, ZapOption } from "../types/primal";
import { getUserProfiles } from "../lib/profile";
import { convertToUser, nip05Verification, userName } from "../stores/profile";
import Avatar from "../components/Avatar/Avatar";
import { shortDate } from "../lib/dates";


import PrimalMarkdown from "../components/PrimalMarkdown/PrimalMarkdown";
import NoteTopZaps from "../components/Note/NoteTopZaps";
import { isPhone, parseBolt11, uuidv4 } from "../utils";
import Note, { NoteReactionsState } from "../components/Note/Note";
import { getAuthorSubscriptionTiers } from "../lib/feed";
import PhotoSwipeLightbox from "photoswipe/lightbox";
import NoteImage from "../components/NoteImage/NoteImage";
import { nip19 } from "../lib/nTools";
import { sortByRecency, convertToNotes, convertToArticles } from "../stores/note";
import VerificationCheck from "../components/VerificationCheck/VerificationCheck";
import BookmarkArticle from "../components/BookmarkNote/BookmarkArticle";
import NoteContextTrigger from "../components/Note/NoteContextTrigger";
import { CustomZapInfo, useAppContext } from "../contexts/AppContext";
import ArticleFooter from "../components/Note/NoteFooter/ArticleFooter";
import Wormhole from "../components/Wormhole/Wormhole";
import Search from "../components/Search/Search";
import ArticleSidebar from "../components/HomeSidebar/ArticleSidebar";
import ReplyToNote from "../components/ReplyToNote/ReplyToNote";
import { fetchNotes } from "../handleNotes";
import { buildPostedNote } from "../stores/megaFeed";
import { Tier, TierCost } from "../components/SubscribeToAuthorModal/SubscribeToAuthorModal";

// Mention refs the editor collects and hands to the reply success callback.
type ReplyMeta = {
  userRefs: Record<string, PrimalUser>,
  noteRefs: Record<string, PrimalNote>,
  articleRefs: Record<string, PrimalArticle>,
  highlightRefs: Record<string, any>,
  relayHints: Record<string, string>,
};
import { zapSubscription } from "../lib/zap";
import ArticleHighlightComments from "../components/ArticleHighlight/ArticleHighlightComments";
import ReplyToHighlight from "../components/ReplyToNote/ReplyToHighlight";
import PageCaption from "../components/PageCaption/PageCaption";
import ArticleSkeleton from "../components/Skeleton/ArticleSkeleton";
import { useMediaContext } from "../contexts/MediaContext";
import { Transition } from "solid-transition-group";
import { fetchReadThread } from "../megaFeeds";
import { useToastContext } from "../components/Toaster/Toaster";
import { accountStore } from "../stores/accountStore";
import UserPoll from "../components/UserPoll/UserPoll";
import ZapPoll from "../components/UserPoll/ZapPoll";

export type LongFormData = {
  title: string,
  summary: string,
  image: string,
  tags: string[],
  published: number,
  content: string,
  author: string,
  topZaps: TopZap[],
  id: string,
  client: string,
};

export type LongformThreadStore = {
  article: PrimalArticle | undefined,
  page: FeedPage,
  replies: (PrimalNote | PrimalUserPoll)[],
  users: PrimalUser[],
  isFetching: boolean,
  lastReply: PrimalNote | PrimalUserPoll | undefined,
  hasTiers: boolean,
  highlights: any[],
  selectedHighlight: any,
  heightlightReplies: (PrimalNote | PrimalUserPoll)[],
  heighlightsPage: FeedPage,
  replyToHighlight: any,
  noContent: boolean,
}

const emptyArticle = {
  title: '',
  summary: '',
  image: '',
  tags: [],
  published: 0,
  content: '',
  author: '',
  topZaps: [],
  id: '',
  client: '',
};

const emptyStore: LongformThreadStore = {
  article: undefined,
  replies: [],
  page: {
    messages: [],
    users: {},
    postStats: {},
    mentions: {},
    noteActions: {},
    topZaps: {},
    wordCount: {},
    pollResults: {},
  },
  users: [],
  isFetching: false,
  lastReply: undefined,
  hasTiers: false,
  highlights: [],
  heighlightsPage: {
    messages: [],
    users: {},
    postStats: {},
    mentions: {},
    noteActions: {},
    topZaps: {},
    wordCount: {},
    pollResults: {},
  },
  heightlightReplies: [],
  selectedHighlight: undefined,
  replyToHighlight: undefined,
  noContent: false,
}

const Longform: Component< { naddr: string } > = (props) => {
  const app = useAppContext();
  const media = useMediaContext();
  const toast = useToastContext();
  const navigate = useNavigate();

  // const [article, setArticle] = createStore<LongFormData>({...emptyArticle});
  const [store, updateStore] = createStore<LongformThreadStore>({ ...emptyStore })

  // const [pubkey, setPubkey] = createSignal<string>('');

  // @ts-ignore
  const [author, setAuthor] = createStore<PrimalUser>();

  const [naddr, setNaddr] = createSignal<string>();

  createEffect(() => {
    setNaddr(() => props.naddr);
  })

  let latestTopZap: string = '';
  let latestTopZapFeed: string = '';
  let articleContextMenu: HTMLDivElement | undefined;

  createEffect(() => {
    const article = store.article;

    if (!article) return;

    const {
      likes,
      reposts,
      replies,
      zaps,
      satszapped,
    } = article;

    updateReactionsState(() => ({ likes, reposts, replies, zapCount: zaps, satsZapped: satszapped }));
  })

  const initReactionState = () => ({
    likes: store.article?.likes || 0,
    liked: false,
    reposts: store.article?.reposts || 0,
    reposted: false,
    replies: store.article?.replies || 0,
    replied: false,
    zapCount: store.article?.zaps || 0,
    satsZapped: store.article?.satszapped || 0,
    zapped: false,
    zappedAmount: 0,
    zappedNow: false,
    isZapping: false,
    showZapAnim: false,
    hideZapIcon: false,
    moreZapsAvailable: false,
    isRepostMenuVisible: false,
    topZaps: [],
    topZapsFeed: [],
    quoteCount: 0,
  });

  const [reactionsState, updateReactionsState] = createStore<NoteReactionsState>(
    initReactionState()
  );

  createEffect(on(() => accountStore.resetReactionStates, (reset) => {
    if (!reset) return;

    updateReactionsState({
      liked: false,
      reposted: false,
      replied: false,
      zapped: false,
    });
  }))

  createEffect(on(naddr, () => {
    clearArticle();
    fetchArticle();
    fetchHighlights();
  }));

  createEffect(() => {
    if (store.article) {

      const lightbox = new PhotoSwipeLightbox({
        gallery: `#read_${naddr()}`,
        children: `a.hero_image_${naddr()}`,
        showHideAnimationType: 'zoom',
        initialZoomLevel: 'fit',
        secondaryZoomLevel: 2,
        maxZoomLevel: 3,
        thumbSelector: `a.hero_image_${naddr()}`,
        pswpModule: () => import('photoswipe')
      });

      lightbox.init();
    }
  })

  createEffect(() => {
    if (store.article?.user) {
      getTiers(store.article.user);
    }
  });

  createEffect(() => {
    updateReactionsState('topZaps', () =>  [ ...(store.article?.topZaps || []) ]);
  });

  const articleMediaImage = () => {
    if (!store.article?.image) return undefined

    return media?.actions.getMedia(store.article.image, 'o');
  }

  const articleMediaThumb = () => {
    if (!store.article?.image) return undefined

    return media?.actions.getMedia(store.article.image, 'm') || media?.actions.getMedia(store.article.image, 'o') || store.article.image;
  }

  const getTiers = (author: PrimalUser) => {
    if (!author) return;

    const subId = `article_tiers_${APP_ID}`;

    const unsub = subsTo(subId, {
      onEvent: (_, content) => {
        if (content.kind === Kind.TierList) {
          return;
        }

        if (content.kind === Kind.Tier) {
          updateStore('hasTiers', () => true);

          return;
        }
      },
      onEose: () => {
        unsub();
      },
    })

    getAuthorSubscriptionTiers(author.pubkey, subId)
  }

  const doSubscription = async (tier: Tier, cost: TierCost, exchangeRate?: Record<string, Record<string, number>>) => {
    const a = store.article?.user;

    if (!a || !cost) return;

    const subEvent = {
      kind: Kind.Subscribe,
      content: '',
      created_at: Math.floor((new Date()).getTime() / 1_000),
      tags: [
        ['p', a.pubkey],
        ['e', tier.id],
        ['amount', cost.amount, cost.unit, cost.cadence],
        ['event', JSON.stringify(tier.event)],
        // Copy any zap splits
        ...(tier.event.tags?.filter(t => t[0] === 'zap') || []),
      ],
    }

    const { success, note } = await sendEvent(subEvent);

    if (success && note) {
      const isZapped = await zapSubscription(
        note,
        a,
        accountStore.publicKey,
        accountStore.activeRelays,
        exchangeRate,
        accountStore.activeNWC,
      );

      if (!isZapped) {
        unsubscribe(note.id);
      }
    }
  }

  const unsubscribe = async (eventId: string) => {
    const a = store.article?.user;

    if (!a) return;

    const unsubEvent = {
      kind: Kind.Unsubscribe,
      content: '',
      created_at: Math.floor((new Date()).getTime() / 1_000),

      tags: [
        ['p', a.pubkey],
        ['e', eventId],
      ],
    };

    await sendEvent(unsubEvent);

  }

  const openSubscribe = () => {
    app?.actions.openAuthorSubscribeModal(store.article?.user, doSubscription);
  };

  const onConfirmZap = (zapOption: ZapOption) => {
    app?.actions.closeCustomZapModal();
    batch(() => {
      updateReactionsState('zappedAmount', () => zapOption.amount || 0);
      updateReactionsState('satsZapped', (z) => z + (zapOption.amount || 0));
      updateReactionsState('zapped', () => true);
      updateReactionsState('showZapAnim', () => true)
    });

    addTopZap(zapOption);
    addTopZapFeed(zapOption)
  };

  const onSuccessZap = (zapOption: ZapOption) => {
    app?.actions.closeCustomZapModal();
    app?.actions.resetCustomZap();

    const pubkey = accountStore.publicKey;

    if (!pubkey) return;

    batch(() => {
      updateReactionsState('zapCount', (z) => z + 1);
      updateReactionsState('isZapping', () => false);
      updateReactionsState('showZapAnim', () => false);
      updateReactionsState('hideZapIcon', () => false);
      updateReactionsState('zapped', () => true);
    });
  };

  const onFailZap = (zapOption: ZapOption) => {
    app?.actions.closeCustomZapModal();
    app?.actions.resetCustomZap();
    batch(() => {
      updateReactionsState('zappedAmount', () => -(zapOption.amount || 0));
      updateReactionsState('satsZapped', (z) => z - (zapOption.amount || 0));
      updateReactionsState('isZapping', () => false);
      updateReactionsState('showZapAnim', () => false);
      updateReactionsState('hideZapIcon', () => false);
      updateReactionsState('zapped', () => store.article ? store.article.noteActions.zapped : false);
    });

    removeTopZap(zapOption);
    removeTopZapFeed(zapOption);
  };

  const onCancelZap = (zapOption: ZapOption) => {
    app?.actions.closeCustomZapModal();
    app?.actions.resetCustomZap();
    batch(() => {
      updateReactionsState('zappedAmount', () => -(zapOption.amount || 0));
      updateReactionsState('satsZapped', (z) => z - (zapOption.amount || 0));
      updateReactionsState('isZapping', () => false);
      updateReactionsState('showZapAnim', () => false);
      updateReactionsState('hideZapIcon', () => false);
      updateReactionsState('zapped', () => store.article ? store.article.noteActions.zapped : false);
    });

    removeTopZap(zapOption);
    removeTopZapFeed(zapOption);
  };

  const addTopZap = (zapOption: ZapOption) => {
    const pubkey = accountStore.publicKey;

    if (!pubkey || !store.article) return;

    const oldZaps = [ ...reactionsState.topZaps ];

    latestTopZap = uuidv4() as string;

    const newZap = {
      amount: zapOption.amount || 0,
      message: zapOption.message || '',
      pubkey,
      eventId: store.article.id,
      id: latestTopZap,
    };

    if (!store.users.find((u) => u.pubkey === pubkey)) {
      const subId = `article_pk_${APP_ID}`;

      const unsub = subsTo(subId, {
        onEvent: (_, content) => {
          content && updatePage(content);
        },
        onEose: () => {
          unsub();
          savePage(store.page);
        },
      });

      getUserProfiles([pubkey], subId);
    }

    const zaps = [ ...oldZaps, { ...newZap }].sort((a, b) => b.amount - a.amount);
    updateReactionsState('topZaps', () => [...zaps]);
  };

  const removeTopZap = (zapOption: ZapOption) => {
    const zaps = reactionsState.topZaps.filter(z => z.id !== latestTopZap);
    updateReactionsState('topZaps', () => [...zaps]);
  };


  const addTopZapFeed = (zapOption: ZapOption) => {
    const pubkey = accountStore.publicKey;

    if (!pubkey || !store.article) return;

    const oldZaps = [ ...reactionsState.topZapsFeed ];

    latestTopZapFeed = uuidv4() as string;

    const newZap = {
      amount: zapOption.amount || 0,
      message: zapOption.message || '',
      pubkey,
      eventId: store.article.id,
      id: latestTopZapFeed,
    };

    const zaps = [ ...oldZaps, { ...newZap }].sort((a, b) => b.amount - a.amount).slice(0, 4);
    updateReactionsState('topZapsFeed', () => [...zaps]);
  }

  const removeTopZapFeed = (zapOption: ZapOption) => {
    const zaps = reactionsState.topZapsFeed.filter(z => z.id !== latestTopZapFeed);
    updateReactionsState('topZapsFeed', () => [...zaps]);
  };

  const customZapInfo: () => CustomZapInfo = () => ({
    note: store.article,
    onConfirm: onConfirmZap,
    onSuccess: onSuccessZap,
    onFail: onFailZap,
    onCancel: onCancelZap,
  });

  const clearArticle = () => {
    // setArticle(() => ({ ...emptyArticle }));
    updateStore(() => ({ ...emptyStore }));
  };

  const fetchArticle = async () => {
    const addr = naddr();

    if (!addr) return;

    updateStore('isFetching', () => true);

    const { users, notes, reads } = await fetchReadThread(
      accountStore.publicKey,
      addr,
      `thread_read_${naddr()}_${APP_ID}`,
    );

    const article = reads.find(a => {
      if (a.noteId === addr) return true;

      const decode1 = decodeIdentifier(addr) as nip19.DecodedNaddr;
      const decode2 = decodeIdentifier(a.naddr) as nip19.DecodedNaddr;

      const a1 = `${decode1.data.kind}_${decode1.data.pubkey}_${decode1.data.identifier}`;
      const a2 = `${decode2.data.kind}_${decode2.data.pubkey}_${decode2.data.identifier}`;

      return a1 === a2;
    });


    batch(() => {
      updateStore('users', () => [ ...users ]);
      updateStore('replies', () => [ ...notes ]);
      updateStore('article', () => ({ ...article }));
    });

    updateStore('isFetching', () => false);
  }

  const updatePage = (content: NostrEventContent) => {
    if (content.kind === Kind.Metadata) {
      const user = content as NostrUserContent;

      updateStore('page', 'users',
        (usrs) => ({ ...usrs, [user.pubkey]: { ...user } })
      );

      return;
    }

    if ([Kind.LongForm, Kind.LongFormShell, Kind.Text, Kind.Repost].includes(content.kind)) {
      const message = content as NostrNoteContent;

      if (store.lastReply?.id !== message.id) {
        updateStore('page', 'messages',
          (msgs) => [ ...msgs, { ...message }]
        );
      }

      return;
    }

    if (content.kind === Kind.NoteStats) {
      const statistic = content as NostrStatsContent;
      const stat = JSON.parse(statistic.content);

      updateStore('page', 'postStats',
        (stats) => ({ ...stats, [stat.event_id]: { ...stat } })
      );
      return;
    }

    if (content.kind === Kind.Mentions) {
      const mentionContent = content as NostrMentionContent;
      const mention = JSON.parse(mentionContent.content);

      let id = mention.id;

      updateStore('page', 'mentions',
        (mentions) => ({ ...mentions, [id]: { ...mention } })
      );

      if ([Kind.LongForm, Kind.LongFormShell].includes(mention.kind)) {
        id = nip19.naddrEncode({
          identifier: (mention.tags.find((t: string[]) => t[0] === 'd') || [])[1],
          pubkey: mention.pubkey,
          kind: mention.kind,
        });

        updateStore('page', 'mentions',
        (mentions) => ({ ...mentions, [id]: { ...mention } })
      );
      }
      return;
    }

    if (content.kind === Kind.NoteActions) {
      const noteActionContent = content as NostrNoteActionsContent;
      const noteActions = JSON.parse(noteActionContent.content) as NoteActions;

      updateStore('page', 'noteActions',
        (actions) => ({ ...actions, [noteActions.event_id]: { ...noteActions } })
      );
      return;
    }

    if (content.kind === Kind.LinkMetadata) {
      parseLinkPreviews(JSON.parse(content.content));
      return;
    }

    if (content.kind === Kind.RelayHint) {
      const hints = JSON.parse(content.content);
      updateStore('page', 'relayHints', (rh) => ({ ...rh, ...hints }));
    }

    if (content?.kind === Kind.Zap) {
      const zapTag = content.tags.find(t => t[0] === 'description');

      if (!zapTag) return;

      const zapInfo = JSON.parse(zapTag[1] || '{}');

      let amount = '0';

      let bolt11Tag = content?.tags?.find(t => t[0] === 'bolt11');

      if (bolt11Tag) {
        try {
          amount = `${parseBolt11(bolt11Tag[1]) || 0}`;
        } catch (e) {
          const amountTag = zapInfo.tags.find((t: string[]) => t[0] === 'amount');

          amount = amountTag ? amountTag[1] : '0';
        }
      }

      const coorTag = zapInfo.tags.find((t: string[]) => t[0] === 'a');

      let eventId = (zapInfo.tags.find((t: string[]) => t[0] === 'e') || [])[1]

      if (coorTag) {
        try {
          const coor = coorTag[1];
          const [kind, pubkey, identifier] = coor.split(':');
          eventId = nip19.naddrEncode({ kind, pubkey, identifier})
        } catch (e) {
          // Malformed coordinate (e.g. a pubkey that is not hex): ignore this zap.
          return;
        }
      }

      // Tag values are arbitrary strings: a key like __proto__ would break the lookups below.
      if (!isHexId(eventId) && !`${eventId || ''}`.startsWith('naddr1')) return;

      const zap: TopZap = {
        id: zapInfo.id,
        amount: parseInt(amount || '0'),
        pubkey: zapInfo.pubkey,
        message: zapInfo.content,
        eventId,
      };

      // if (article.id === zap.eventId && !article.topZaps.find(i => i.id === zap.id)) {
      //   const newZaps = [ ...article.topZaps, { ...zap }].sort((a, b) => b.amount - a.amount);
      //   setArticle('topZaps', (zaps) => [ ...newZaps ]);
      // }

      const oldZaps = store.page.topZaps[eventId];

      if (oldZaps === undefined) {
        updateStore('page', 'topZaps', () => ({ [eventId]: [{ ...zap }]}));
        return;
      }

      if (oldZaps.find(i => i.id === zap.id)) {
        return;
      }

      const newZaps = [ ...oldZaps, { ...zap }].sort((a, b) => b.amount - a.amount);

      updateStore('page', 'topZaps', eventId, () => [ ...newZaps ]);

      return;
    }
  };

  const savePage = (page: FeedPage) => {
    const pageWithNotes = {
      ...page,
      messages: page.messages.filter(m => m.kind === Kind.Text)
    }
    const users = Object.values(page.users).map(u => convertToUser(u, u.pubkey));

    const replies = sortByRecency(convertToNotes(pageWithNotes, pageWithNotes.topZaps));
    const articles = convertToArticles(page, page.topZaps);

    const article = articles.find(a => {
      const addr = naddr();

      if (!addr) return false;
      if (a.noteId === addr) return true;

      const decode1 = decodeIdentifier(addr) as nip19.DecodedNaddr;
      const decode2 = decodeIdentifier(a.naddr) as nip19.DecodedNaddr;

      const a1 = `${decode1.data.kind}_${decode1.data.pubkey}_${decode1.data.identifier}`;
      const a2 = `${decode2.data.kind}_${decode2.data.pubkey}_${decode2.data.identifier}`;

      return a1 === a2;
    });

    updateStore('users', () => [ ...users ]);

    updateStore('replies', (notes) => [ ...notes, ...replies ]);

    updateStore('article', () => ({ ...article }));

    updateStore('isFetching', () => false);

    // saveNotes(replies);

    // const a = users.find(u => u.pubkey === article.author);

    // if (a) {
    //   setAuthor(() => ({ ...a }));
    // }
  };

  // const saveNotes = (newNotes: PrimalNote[], scope?: 'future') => {
  // };

  const openReactionModal = (openOn = 'likes') =>  {
    if (!store.article) return;

    app?.actions.openReactionModal(store.article.naddr, {
      likes: reactionsState.likes,
      zaps: reactionsState.zapCount,
      reposts: reactionsState.reposts,
      quotes: reactionsState.quoteCount,
      openOn,
    });
  };

  const onContextMenuTrigger = () => {
    if (!store.article) return;

    app?.actions.openContextMenu(
      store.article,
      articleContextMenu?.getBoundingClientRect(),
      () => {
        app?.actions.openCustomZapModal(customZapInfo());
      },
      openReactionModal,
      () => {
        toast?.sendSuccess('Delete request sent');
        navigate('/reads');
      },
    );
  }

  const onReplyPosted = async (result: SendNoteResult, meta?: ReplyMeta) => {
    const { success, note } = result;

    if (!success || !note || !accountStore.activeUser) return;

    // Polls carry server-side data (options, vote tallies) we can't synthesize
    // locally, so they still need a cache round-trip.
    if (note.kind === Kind.UserPoll || note.kind === Kind.ZapPoll) {
      const replies = await fetchNotes(accountStore.publicKey, [note.id], `reads_reply_${APP_ID}`);
      updateStore('replies', (reps) => [ ...replies, ...reps]);
      return;
    }

    // A plain text reply can be built from data already in hand (signed event,
    // current user as author, and the mention refs the editor collected), so it
    // renders immediately without depending on the cache import/fetch round-trip.
    const article = store.article;

    const reply = buildPostedNote(note, accountStore.activeUser, {
      noteRefs: meta?.noteRefs,
      userRefs: meta?.userRefs,
      articleRefs: article ? { ...meta?.articleRefs, [article.id]: { ...article } } : meta?.articleRefs,
      highlightRefs: meta?.highlightRefs,
      relayHints: meta?.relayHints,
    });

    updateStore('replies', (reps) => [ reply, ...reps]);
  };

  const onHighlightPosted = async (result: SendNoteResult, meta?: ReplyMeta) => {
    const { success, note } = result;

    if (!success || !note || !accountStore.activeUser) return;

    scrollToHighlight(store.replyToHighlight.id);

    if (note.kind === Kind.UserPoll || note.kind === Kind.ZapPoll) {
      const replies = await fetchNotes(accountStore.publicKey, [note.id], `reads_reply_${APP_ID}`);
      updateStore('heightlightReplies' , (reps) => [ ...replies, ...reps]);
    }
    else {
      const reply = buildPostedNote(note, accountStore.activeUser, {
        noteRefs: meta?.noteRefs,
        userRefs: meta?.userRefs,
        articleRefs: meta?.articleRefs,
        highlightRefs: meta?.highlightRefs,
        relayHints: meta?.relayHints,
      });
      updateStore('heightlightReplies' , (reps) => [ reply, ...reps]);
    }

    updateStore('replyToHighlight', () => undefined);
  };

  const scrollToHighlight = (id: string) => {
    const hl = document.querySelector(`a[data-highlight="${id}"]`);

    if (hl) {
      // @ts-ignore
      const top = hl.offsetTop;
      window.scrollTo({ top, behavior: 'smooth' });
    }
  }

  const fetchHighlights = () => {
    const addr = naddr();
    if (!addr) return;

    const decoded = decodeIdentifier(addr) as nip19.DecodedNaddr;

    const { pubkey, identifier, kind } = decoded.data;

    if (![Kind.LongForm, Kind.LongFormShell].includes(kind)) return;

    const subId = `lf_highlights_${naddr()}`;

    const unsub = subsTo(subId, {
      onEvent: (_, content) => {
        // @ts-ignore
        if (content.kind === Kind.Highlight) {
          // @ts-ignore
          updateStore('highlights', store.highlights.length, () => content);
        }


        if (content.kind === Kind.Metadata) {
          const user = content as NostrUserContent;

          updateStore('heighlightsPage', 'users',
            (usrs) => ({ ...usrs, [user.pubkey]: { ...user } })
          );

          return;
        }

        if ([Kind.LongForm, Kind.LongFormShell, Kind.Text, Kind.Repost].includes(content.kind)) {
          const message = content as NostrNoteContent;

          if (store.lastReply?.id !== message.id) {
            updateStore('heighlightsPage', 'messages',
              (msgs) => [ ...msgs, { ...message }]
            );
          }

          return;
        }

        if (content.kind === Kind.NoteStats) {
          const statistic = content as NostrStatsContent;
          const stat = JSON.parse(statistic.content);

          updateStore('heighlightsPage', 'postStats',
            (stats) => ({ ...stats, [stat.event_id]: { ...stat } })
          );
          return;
        }

        if (content.kind === Kind.Mentions) {
          const mentionContent = content as NostrMentionContent;
          const mention = JSON.parse(mentionContent.content);

          let id = mention.id;

          updateStore('heighlightsPage', 'mentions',
            (mentions) => ({ ...mentions, [id]: { ...mention } })
          );

          if ([Kind.LongForm, Kind.LongFormShell].includes(mention.kind)) {
            id = nip19.naddrEncode({
              identifier: (mention.tags.find((t: string[]) => t[0] === 'd') || [])[1],
              pubkey: mention.pubkey,
              kind: mention.kind,
            });

            updateStore('heighlightsPage', 'mentions',
            (mentions) => ({ ...mentions, [id]: { ...mention } })
          );
          }
          return;
        }

        if (content.kind === Kind.NoteActions) {
          const noteActionContent = content as NostrNoteActionsContent;
          const noteActions = JSON.parse(noteActionContent.content) as NoteActions;

          updateStore('heighlightsPage', 'noteActions',
            (actions) => ({ ...actions, [noteActions.event_id]: { ...noteActions } })
          );
          return;
        }

        if (content.kind === Kind.LinkMetadata) {
          parseLinkPreviews(JSON.parse(content.content));
          return;
        }

        if (content.kind === Kind.RelayHint) {
          const hints = JSON.parse(content.content);
          updateStore('heighlightsPage', 'relayHints', (rh) => ({ ...rh, ...hints }));
        }

        if (content?.kind === Kind.Zap) {
          const zapTag = content.tags.find(t => t[0] === 'description');

          if (!zapTag) return;

          const zapInfo = JSON.parse(zapTag[1] || '{}');

          let amount = '0';

          let bolt11Tag = content?.tags?.find(t => t[0] === 'bolt11');

          if (bolt11Tag) {
            try {
              amount = `${parseBolt11(bolt11Tag[1]) || 0}`;
            } catch (e) {
              const amountTag = zapInfo.tags.find((t: string[]) => t[0] === 'amount');

              amount = amountTag ? amountTag[1] : '0';
            }
          }

          const eventId = (zapInfo.tags.find((t: string[]) => t[0] === 'e') || [])[1];
          // Tag values are arbitrary strings: a key like __proto__ would break the lookups below.
          if (!isHexId(eventId)) return;

          const zap: TopZap = {
            id: zapInfo.id,
            amount: parseInt(amount || '0'),
            pubkey: zapInfo.pubkey,
            message: zapInfo.content,
            eventId,
          };

          const oldZaps = store.page.topZaps[eventId];

          if (oldZaps === undefined) {
            updateStore('heighlightsPage', 'topZaps', () => ({ [eventId]: [{ ...zap }]}));
            return;
          }

          if (oldZaps.find(i => i.id === zap.id)) {
            return;
          }

          const newZaps = [ ...oldZaps, { ...zap }].sort((a, b) => b.amount - a.amount);

          updateStore('heighlightsPage', 'topZaps', eventId, () => [ ...newZaps ]);

          return;
        }
      },
      onEose: () => {
        unsub();
        saveHighlightsPage(store.heighlightsPage)
      }
    });

    getHighlights(pubkey, identifier, kind, subId, accountStore.publicKey);
  }


  const saveHighlightsPage = (page: FeedPage) => {

    const users = Object.values(page.users).map(u => convertToUser(u, u.pubkey));

    const replies = sortByRecency(convertToNotes(page, page.topZaps));

    const knownUsers = store.users.map(u => u.pubkey);
    const newUsers = users.filter(u => !knownUsers.includes(u.pubkey));
    updateStore('users', (usrs) => [ ...usrs, ...newUsers ]);

    updateStore('heightlightReplies', (rpls) => [ ...rpls, ...replies ]);

  };

  const selectedHighlightCoAuthors = (highlight: any) => {
    if (!highlight) return [];

    const id = highlight.id;
    const content = highlight.content;
    const context = (highlight.tags.find((t: string[]) => t[0] === 'context') || [])[1];

    const pubkeys = store.highlights.filter(hl => {
      const ctx = (hl.tags.find((t: string[]) => t[0] === 'context') || [])[1];

      return hl.content === content && ctx === context && hl.id !== id;
    }).reduce((acc: string[], hl) => acc.includes(hl.pubkey) || hl.pubkey === highlight.pubkey ? [ ...acc] : [...acc, hl.pubkey], []);

    return store.users.filter(u => pubkeys.includes(u.pubkey));
  }

  const isProperArticleOrigin = (origin: string | undefined) => {
    // TODO DECODE EVENT ADDRESS TO GET TO THE CLIENT NAME
    return origin && !eventAddresRegex.test(origin.trim());
  }

  return (
    <>
      <Show when={!isPhone()}>
        <Wormhole
          to="search_section"
        >
          <Search />
        </Wormhole>
        <Wormhole to='right_sidebar'>
            <ArticleSidebar
              user={store.article?.user}
              article={store.article}
            />
            <ArticleHighlightComments
              highlight={store.selectedHighlight}
              comments={store.heightlightReplies}
              author={store.users.find(u => u.pubkey === store.selectedHighlight.pubkey)}
              getCoAuthors={selectedHighlightCoAuthors}
            />
        </Wormhole>
      </Show>
      <Transition name="slide-fade">
        <Show
          when={store.article}
          fallback={<ArticleSkeleton />}
        >
          <Show
            when={!store.noContent}
            fallback={
              <>
                <PageCaption title="Read not found" />
              </>
            }
          >
          <div>
            <div class={styles.header}>
              <Show when={store.article?.user}>
                <A href={app?.actions.profileLink(store.article?.user.npub) || ''}>
                  <div class={styles.author}>
                    <Avatar user={store.article?.user} size="sm" />

                    <div class={styles.userInfo}>
                      <div class={styles.userName}>
                        {userName(store.article?.user)}
                        <VerificationCheck user={store.article?.user} />
                      </div>
                      <Show when={store.article?.user.nip05}>
                        <div class={styles.nip05}>
                          {nip05Verification(store.article?.user)}
                        </div>
                      </Show>
                    </div>
                  </div>
                </A>
              </Show>

              {/* <Show when={store.hasTiers}>
                <ButtonPrimary
                  onClick={openSubscribe}
                >
                  subscribe
                </ButtonPrimary>
              </Show> */}
            </div>

            <div class={`${styles.topBar}`}>
              <div class={styles.left}>
                <div class={styles.time}>
                  {shortDate(store.article?.published)}
                </div>
                <Show when={isProperArticleOrigin(store.article?.client)}>
                  <div class={styles.client}>
                    via {store.article?.client}
                  </div>
                </Show>
              </div>

              <div class={styles.right}>
                <BookmarkArticle note={store.article} />
                <NoteContextTrigger
                  ref={articleContextMenu}
                  onClick={onContextMenuTrigger}
                />
              </div>
            </div>

            <div id={`read_${naddr()}`} class={`${styles.longform}`}>
              <Show
                when={store.article}
              >
                <div class={styles.title}>
                  {store.article?.title}
                </div>

                <Show when={(store.article?.image || '').length > 0}>
                  <NoteImage
                    class={`${styles.image} hero_image_${naddr()}`}
                    src={store.article?.image}
                    altSrc={store.article?.image}
                    media={articleMediaImage()}
                    mediaThumb={articleMediaThumb()}
                    width={640}
                    authorPk={store.article?.pubkey}
                    ignoreRatio={true}
                  />
                </Show>

                <div class={styles.summary}>
                  <div class={styles.border}></div>
                  <div class={styles.text}>
                    {store.article?.summary}
                  </div>
                </div>

                <NoteTopZaps
                  topZaps={reactionsState.topZaps}
                  zapCount={reactionsState.zapCount}
                  users={store.users}
                  action={() => openReactionModal('zaps')}
                  doZap={() => app?.actions.openCustomZapModal(customZapInfo())}
                />

                <PrimalMarkdown
                  noteId={naddr() || ''}
                  content={store.article?.content || ''}
                  readonly={true}
                  article={store.article}
                  highlights={store.highlights}
                  onHighlightSelected={(hl: any) => {
                    if (!hl) {
                      updateStore('selectedHighlight', () => undefined);
                      return;
                    }
                    updateStore('selectedHighlight', () => ({...hl}));
                  }}
                  onHighlightDeselected={() => {
                    updateStore('selectedHighlight', () => undefined);
                  }}
                  onHighlightCreated={(hl: any, replaceId?: string) => {
                    updateStore('highlights', store.highlights.length, () => ({...hl}));
                    updateStore('selectedHighlight', () => undefined);

                    if (replaceId && store.highlights.find(h => h.id === replaceId)) {
                      updateStore('highlights', (hs) => hs.filter(h => h.id !== replaceId));
                    }
                  }}
                  onHighlightRemoved={(id: string) => {
                    updateStore('highlights', (hs) => hs.filter(h => h.id !== id));
                  }}
                  onHighlightReply={(hl: any) => {
                    const highlight = store.highlights.find(h => h.id === hl.id);

                    if (!highlight) {
                      updateStore('highlights', store.highlights.length, () => ({...hl}));
                    }

                    updateStore('replyToHighlight', () => ({ ...hl }));
                    setTimeout(() => {
                      const trigger = document.querySelector(`#trigger_reply_${hl.id}`) as HTMLButtonElement;

                      trigger.click();
                      updateStore('selectedHighlight', () => undefined);
                    }, 10);
                  }}
                  onHighlightQuoted={(hl: any) => {
                    const highlight = store.highlights.find(h => h.id === hl.id);

                    if (!highlight) {
                      updateStore('highlights', store.highlights.length, () => ({...hl}));
                    }

                    updateStore('selectedHighlight', () => undefined);
                  }}
                />

                <div class={styles.tags}>
                  <For each={store.article?.tags}>
                    {tag => (
                      <A href={`/reads/${tag}`} class={styles.tag}>
                        {tag}
                      </A>
                    )}
                  </For>
                </div>
                {/* <div class={styles.content} innerHTML={inner()}>
                  <SolidMarkdown
                    children={note.content || ''}
                  />
                </div> */}

                <div class={styles.footer}>
                  <ArticleFooter
                    note={store.article}
                    state={reactionsState}
                    updateState={updateReactionsState}
                    customZapInfo={customZapInfo()}
                    onZapAnim={addTopZapFeed}
                    size="xwide"
                  />
                </div>
              </Show>
            </div>

            <Switch>
              <Match when={store.replyToHighlight}>
                <ReplyToHighlight
                  id={`reply_${store.replyToHighlight.id}`}
                  highlight={store.replyToHighlight}
                  author={store.users.find(u => u.pubkey === store.replyToHighlight.pubkey)}
                  onNotePosted={onHighlightPosted}
                  onCancel={() => {
                    scrollToHighlight(store.replyToHighlight.id);
                    updateStore('replyToHighlight', () => undefined);
                  }}
                />
              </Match>
              <Match when={store.article}>
                <ReplyToNote
                  note={store.article}
                  onNotePosted={onReplyPosted}
                />
              </Match>
            </Switch>

            <div>
              <SafeFor each={store.replies}>
                {reply => (
                  <Switch>
                    <Match when={reply?.msg.kind === Kind.Text || reply?.msg.kind === Kind.Comment}>
                      <Note
                        note={reply}
                        noteType='thread'
                        shorten={true}
                        size="xwide"
                        defaultParentAuthor={store.article?.user}
                        onRemove={(id: string) => {
                          updateStore('replies', (rs) => rs.filter(r => r.noteId !== id));
                        }}
                      />
                    </Match>
                    <Match  when={reply?.msg.kind === Kind.UserPoll}>
                      <UserPoll
                        poll={reply}
                      />
                    </Match>
                    <Match  when={reply?.msg.kind === Kind.ZapPoll}>
                      <ZapPoll
                        poll={reply}
                      />
                    </Match>
                  </Switch>
                )}
              </SafeFor>
            </div>
          </div>
          </Show>
        </Show>
      </Transition>
    </>
  );
}

export default Longform;
