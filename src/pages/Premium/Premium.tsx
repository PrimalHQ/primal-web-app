import { useIntl } from '@cookbook/solid-intl';
import { Component, createEffect, createSignal, Match, on, onCleanup, onMount, Show, Switch } from 'solid-js';
import PageCaption from '../../components/PageCaption/PageCaption';
import PageTitle from '../../components/PageTitle/PageTitle';
import Wormhole from '../../components/Wormhole/Wormhole';

import { premium as t, toast as tToast } from '../../translations';

import styles from './Premium.module.scss';
import Search from '../../components/Search/Search';
import { useNavigate, useParams, useSearchParams } from '@solidjs/router';
import TextInput from '../../components/TextInput/TextInput';
import { createStore } from 'solid-js/store';
import { NostrEOSE, NostrEvent, NostrEventContent, NostrEventType, PrimalUser } from '../../types/primal';
import { APP_ID } from '../../App';
import { changePremiumName, getPremiumQRCode, getPremiumStatus, startListeningForPremiumPurchase, stopListeningForPremiumPurchase, isPremiumNameAvailable, fetchExchangeRate, stopListeningForLegendPurchase, startListeningForLegendPurchase, getLegendQRCode, getOrderListHistory, LegendCustomizationConfig, setLegendCutumization } from '../../lib/premium';
import ButtonPremium from '../../components/Buttons/ButtonPremium';
import PremiumSummary from './PremiumSummary';
import PremiumSubscriptionOptions, { PremiumOption } from './PremiumSubscriptionOptions';
import PremiumProfile from './PremiumProfile';
import PremiumSubscribeModal from './PremiumSubscribeModal';
import PremiumHighlights from './PremiumHighlights';
import { fetchSignedMetadata, sendProfile } from '../../lib/profile';
import PremiumSuccessModal from './PremiumSuccessModal';
import Loader from '../../components/Loader/Loader';
import PremiumStatusOverview from './PremiumStatusOverview';
import StickySidebar from '../../components/StickySidebar/StickySidebar';
import ButtonSecondary from '../../components/Buttons/ButtonSecondary';
import Avatar from '../../components/Avatar/Avatar';
import { hexToNpub } from '../../lib/keys';
import { truncateNpub } from '../../stores/profile';
import { logError, logInfo } from '../../lib/logger';
import PremiumFeaturesDialog from './PremiumFeaturedDialog';
import ButtonLink from '../../components/Buttons/ButtonLink';
import { fetchUserProfile } from '../../handleNotes';
import PremiumChangeRecipientDialog from './PremiumChangeRecipientDialog';
import PremiumPromoCodeDialog from './PremiumPromoCodeDialog';
import PremiumSidebarInactve from './PremiumSidebarInactive';
import PremiumSidebarActive from './PremiumSidebarActive';
import PremiumRenameDialog from './PremiumRenameDialog';
import PremiumRenewModal from './PremiumRenewModal';
import PremiumSupport from './PremiumSupport';
import { Kind } from '../../constants';
import PremiumLegendModal from './PremiumLegendModal';
import PremiumRelay from './PremiumRelay';
import PremiumMediaManagment from './PremiumMediaManagment';
import PremiumContactBackup from './PremiumContactBackup';
import PremiumContentBackup from './PremiumContentBackup';
import PremiumCustomLegend from './PremiumCustomLegend';
import PremiumOrderHistoryModal from './PremiumOrderHistoryModal';
import { emptyPaging, PaginationInfo } from '../../megaFeeds';
import { useToastContext } from '../../components/Toaster/Toaster';
import { useAppContext } from '../../contexts/AppContext';
import { isPhone } from '../../utils';
import PremiumManageModal from './PremiumManageModal';
import PremiumLegendLeaderBoard from './PremiumLegendLeaderboard';
import PremiumStripeModal from './PremiumStripeModal';
import PrimalProInfoDialog from './PrimalProInfoDialog';
import {loadStripe, Stripe} from '@stripe/stripe-js';
import PremiumFailModal from './PremiumFailModal';
import { accountStore, clearPremiumRemider, hasPublicKey, showGetStarted, updateAccountProfile } from '../../stores/accountStore';

export const satsInBTC = 100_000_000;

export type OrderHistoryItem = {
  purchased_at: number,
  product_id: string,
  product_label: string,
  amount_btc: string,
  amount_usd: string,
  currency: string,
}

export type PrimalPremiumSubscription = {
  lnUrl: string,
  membershipId: string,
  amounts: {
    usd: number,
    sats: number,
  },
};

export type PremiumStore = {
  name: string,
  rename: string,
  nameAvailable: boolean,
  errorMessage: string,
  subOptions: PremiumOption[],
  selectedSubOption: PremiumOption,
  openSubscribe: boolean,
  openSuccess: boolean,
  openFail: boolean,
  successMessage: string,
  openAssignPubkey: boolean,
  openPromoCode: boolean,
  openRename: boolean,
  openRenew: boolean,
  openManage: boolean,
  openStripe: boolean,
  openOrderHistory: boolean,
  openFeatures: 'features' | 'faq' | undefined,
  openLegend: boolean,
  openDonation: [number, 'lightning' | 'onchain'] | undefined,
  subscriptions: Record<string, PrimalPremiumSubscription>,
  membershipStatus: PremiumStatus,
  recipientPubkey: string | undefined,
  recipient: PrimalUser | undefined,
  promoCode: string,
  isSocketOpen: boolean,
  exchangeRateUSD: number,
  legendAmount: number,
  legendSupscription: PrimalPremiumSubscription,
  orderHistory: OrderHistoryItem[],
  pagingOrderHistory: PaginationInfo,
  productGroup: string,
  paymentMethod: string,
  openPremiumProInfo: boolean,
}

export type PremiumStatus = {
  pubkey?: string,
  tier?: string,
  name?: string,
  rename?: string,
  nostr_address?: string,
  lightning_address?: string,
  primal_vip_profile?: string,
  used_storage?: number,
  expires_on?: number,
  cohort_1?: string,
  cohort_2?: string,
  recurring?: boolean,
  renews_on?: number | null,
  edited_shoutout?: string,
  donated_btc?: string,
};

const availablePremiumOptions: PremiumOption[] = [
  { id: '1-month-premium', price: 'm7', duration: 'm1' },
  { id: '12-months-premium', price: 'm6', duration: 'y1' },
];

const availableProOptions: PremiumOption[] = [
  { id: '1-month-legend', price: 'm70', duration: 'm1' },
  { id: '12-months-legend', price: 'y750', duration: 'y1' },
];

const premiumOptions = (group?: string, paymentMethod?: string) => {
  let options = [...availablePremiumOptions];

  if (group === 'pro') {
    options = [...availableProOptions];
  }

  if (paymentMethod === 'btc') {
    options = options.filter(o => o.duration !== 'm1');
  }

  return options;
}

const Premium: Component = () => {
  const intl = useIntl();
  const params = useParams();
  const navigate = useNavigate();
  const toast = useToastContext();
  const app = useAppContext();

  const [queryParams, setQueryParams] = useSearchParams();

  let nameInput: HTMLInputElement | undefined;
  let renameInput: HTMLInputElement | undefined;

  let premiumSocket: WebSocket | undefined;

  const [stripe, setStripe] = createSignal<Stripe>();

  const initStripe = async () => {
    const stripe = await loadStripe('pk_live_51RVHYpFwkeNa1BHGECLthTjCyKDMtxQKCvIELbfjm1eE5yMMSwkJB44zcbioVWDCLhpKpkbL3wVhfWGvp6NTyHjf00TSUW1RVL');
    // @ts-ignore
    setStripe(stripe);
  }

  onMount(() => {
    initStripe();
  });


  const [premiumData, setPremiumData] = createStore<PremiumStore>({
    name: '',
    rename: '',
    nameAvailable: true,
    errorMessage: '',
    subOptions: [ ...availablePremiumOptions ],
    selectedSubOption: { ...availablePremiumOptions[0] },
    openSubscribe: false,
    openSuccess: false,
    openFail: false,
    successMessage: '',
    openAssignPubkey: false,
    openPromoCode: false,
    openRename: false,
    openRenew: false,
    openManage: false,
    openLegend: false,
    openStripe: false,
    openOrderHistory: false,
    openFeatures: undefined,
    openDonation: undefined,
    subscriptions: {},
    membershipStatus: {},
    productGroup: 'premium',
    recipientPubkey: undefined,
    recipient: undefined,
    promoCode: '',
    isSocketOpen: false,
    exchangeRateUSD: 0,
    legendAmount: 0,
    legendSupscription: {
      lnUrl: '',
      membershipId: '',
      amounts: {
        usd: 0,
        sats: 0,
      },
    },
    orderHistory: [],
    pagingOrderHistory: { ...emptyPaging() },
    paymentMethod: 'btc',
    openPremiumProInfo: false,
  });

  // const setPremiumStatus = async () => {
  //   const isVerified = await isVerifiedByPrimal(account?.activeUser);

  //   setIsPremium(() => isVerified);
  // }

  const getRecipientUser = async (pubkey: string) => {
    const subId = `recipient_${APP_ID}`;

    const user = await fetchUserProfile(accountStore.publicKey, premiumData.recipientPubkey, subId);

    if (user) {
      setPremiumData('recipient', () => ({ ...user }));
    }
  }

  const subOptionCaption = () => {
    return premiumData.selectedSubOption.id.split('-')[0] || '0';
  }

  createEffect(() => {
    const method = premiumData.paymentMethod;
    const product = premiumData.productGroup;

    setPremiumData('subOptions', premiumOptions(product, method));
    setPremiumData('selectedSubOption', premiumOptions(product, method)[0]);
  })

  const onStartAction = (product: string) => {
    setPremiumData('productGroup', () => product);
    setPremiumData('subOptions', premiumOptions(product, premiumData.paymentMethod));
    setPremiumData('selectedSubOption', premiumOptions(product, premiumData.paymentMethod)[0]);

    if (!accountStore.publicKey) {
      showGetStarted();
      return;
    }
    if (!accountStore.activeUser) {
      navigate('/settings/profile');
      return;
    }

    navigate('/premium/name');
  };


  const onBecomeLegendAction = () => {
    if (!accountStore.publicKey) {
      showGetStarted()
      return;
    }
    if (!accountStore.activeUser) {
      navigate('/settings/profile');
      return;
    }

    if (premiumData.membershipStatus.tier !== 'premium') {
      navigate('/premium/name?og=legend');
      return;
    }

    navigate('/premium/legendary');
  };

  const setName = (name: string) => {
    setPremiumData('errorMessage', () => '');
    setPremiumData('name', () => name);
  };

  // True when the membership is bought for the logged-in account itself (not as a gift).
  const isForSelf = () => !!accountStore.publicKey && premiumData.recipientPubkey === accountStore.publicKey;

  // Sets the user's own nip05/lud16 to the new Primal name. Never runs for a gift: the profile is
  // signed with the buyer's key, so it must be built from the buyer's own signed kind 0 and nothing
  // else (premiumData.recipient may be another account, or a copy the cache server altered).
  const updateUserMetadata = async (option?: 'nip05' | 'lud16', force?: boolean) => {
    const pubkey = accountStore.publicKey;

    if (!pubkey || !isForSelf()) return;

    const metadataEvent = await fetchSignedMetadata(pubkey);

    let profile: Record<string, any> = {};

    try {
      const parsed = metadataEvent ? JSON.parse(metadataEvent.content) : undefined;

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw('no-profile');

      profile = parsed;
    } catch (e) {
      logError('Premium: no signed profile to update: ', e);
      toast?.sendWarning(intl.formatMessage(tToast.updateProfileFail));
      return;
    }

    const currentNip05 = typeof profile.nip05 === 'string' ? profile.nip05 : '';
    const currentLud16 = typeof profile.lud16 === 'string' ? profile.lud16 : '';

    const shouldUpdateNip05 = force || currentNip05.endsWith('@primal.net');
    const shouldUpdateLud16 = force || currentLud16.endsWith('@primal.net');

    if (!shouldUpdateLud16 && !shouldUpdateNip05) return;

    const primalAddress = `${premiumData.name}@primal.net`;

    const metaUpdate: { nip05?: string, lud16?: string } = {};

    if (shouldUpdateNip05 && (!option || option === 'nip05') && currentNip05 !== primalAddress) {
      metaUpdate.nip05 = primalAddress;
    }

    if (shouldUpdateLud16 && (!option || option === 'lud16') && currentLud16 !== primalAddress) {
      metaUpdate.lud16 = primalAddress;
    }

    if (Object.keys(metaUpdate).length === 0) return;

    // Only nip05/lud16 change; every other field is kept exactly as in the signed profile.
    // Runs when the purchase completes (or from the apply buttons): the user's action was the
    // purchase itself, which may be minutes earlier, so it is marked as user-initiated.
    const { success, note } = await sendProfile({ ...profile, ...metaUpdate }, { userInitiated: true });

    if (success && note && isForSelf()) {
      const prof = JSON.parse(note.content)
      updateAccountProfile(pubkey);
      setPremiumData('recipient', (r) => ({ ...r, ...prof }));
      toast?.sendSuccess(intl.formatMessage(tToast.updateProfileSuccess));
      return;
    }
  }

  // Success text for a completed purchase; a gift also tells the buyer what the recipient has to do.
  const purchaseSuccessMessage = (message: string) => {
    if (isForSelf()) return message;

    return `${message} ${intl.formatMessage(t.giftAddressNote, { address: `${premiumData.name}@primal.net` })}`;
  };

  const checkName = async () => {
    if (!premiumSocket) return;

    if (premiumData.name.length < 3) {
      setPremiumData('errorMessage', () => intl.formatMessage(t.errors.nameTooShort));
      return;
    }

    const subId = `name_check_${APP_ID}`;

    let isAvailable = false;

    try {
      isAvailable = await isPremiumNameAvailable(premiumData.name, accountStore.publicKey, premiumSocket, subId);
    } catch (e: any) {
      isAvailable = false;
      logError('ERROR while checking premium name availability: ', e);
    }

    setPremiumData('nameAvailable', () => isAvailable);

    if (isAvailable) {
      navigate(`/premium/overview${isOG() === 'legend' ? '?og=legend' : ''}`);
    } else {
      setPremiumData('errorMessage', () => intl.formatMessage(t.errors.nameUnavailable));
    }
  };

  const changePrimalName = (newName: string) => {
    if (!premiumSocket) return;

    const subid = `rename_${APP_ID}`;

    if (newName.length < 3) {
      setPremiumData('errorMessage', () => intl.formatMessage(t.errors.nameTooShort));
      return;
    }

    const unsub = subTo(premiumSocket, subid, (type, _, content) => {
      if (type === 'EVENT') {
        const response: { available: boolean } = JSON.parse(content?.content || '{ "available": false}');

        if (!response.available) {
          unsub();
          setPremiumData('errorMessage', () => intl.formatMessage(t.errors.nameUnavailable));
        } else {
          setPremiumData('name', () => newName);
          updateUserMetadata();
        }
      }

      if (type === 'NOTICE') {
        unsub();
        setPremiumData('errorMessage', () => intl.formatMessage(t.errors.nameNotChanged));
      }

      if (type === 'EOSE') {
        unsub();
      }
    });

    changePremiumName(newName, subid, premiumSocket);
  };

  let purchuseMonitorUnsub: () => void = () => {};
  const purchuseSubId = `pay_${APP_ID}`;
  const purchuseLegendSubId = (mId: string) => `pay_legend_${mId}_${APP_ID}`;

  const listenForPayement = () => {
    if (!premiumSocket) return;

    purchuseMonitorUnsub = subTo(premiumSocket, purchuseSubId, (type, _, content) => {
      if (type === 'EVENT') {
        const cont: {
          completed_at: number | null,
        } = JSON.parse(content?.content || '{ "completed_at": null }');

        if (!premiumSocket) return;

        if (cont.completed_at !== null) {
          stopListeningForPremiumPurchase(purchuseSubId, premiumSocket);
          purchuseMonitorUnsub();
          updateUserMetadata();
          setPremiumData('openSubscribe', () => false);
          setPremiumData('openSuccess', () => true);
          // @ts-ignore
          setPremiumData('successMessage', () => purchaseSuccessMessage(intl.formatMessage(t.subOptions.success[premiumData.selectedSubOption.duration])));
        }
      }

      if (type === 'EOSE') {
      }
    });

    const membershipId = premiumData.subscriptions[premiumData.selectedSubOption.id].membershipId;

    startListeningForPremiumPurchase(membershipId, purchuseSubId, premiumSocket);
  }

  const listenForLegendPayement = () => {
    const membershipId = premiumData.legendSupscription.membershipId;
    if (!premiumSocket || membershipId.length === 0) return;

    purchuseMonitorUnsub = subTo(premiumSocket, purchuseLegendSubId(membershipId), (type, _, content) => {

      if (type === 'EVENT') {
        const cont: {
          completed_at: number | null,
        } = JSON.parse(content?.content || '{ "completed_at": null }');

        if (!premiumSocket) return;

        if (cont.completed_at !== null) {
          stopListeningForLegendPurchase(purchuseLegendSubId(membershipId), premiumSocket);
          purchuseMonitorUnsub();
          updateUserMetadata();
          updateLegendConfig({
            style: 'GOLD',
            custom_badge: true,
            avatar_glow: true,
            in_leaderboard: true,
          })
          setPremiumData('openLegend', () => false);
          setPremiumData('openSuccess', () => true);
          setPremiumData('successMessage', () => purchaseSuccessMessage(intl.formatMessage(t.subOptions.success.legend)));
        }
      }

      if (type === 'EOSE') {
      }
    });


    startListeningForLegendPurchase(membershipId, purchuseLegendSubId(membershipId), premiumSocket);
  }

  const listenForLegendDonation = () => {
    const membershipId = premiumData.legendSupscription.membershipId;
    if (!premiumSocket || membershipId.length === 0) return;

    purchuseMonitorUnsub = subTo(premiumSocket, purchuseLegendSubId(membershipId), (type, _, content) => {

      if (type === 'EVENT') {
        const cont: {
          completed_at: number | null,
        } = JSON.parse(content?.content || '{ "completed_at": null }');

        if (!premiumSocket) return;

        if (cont.completed_at !== null) {
          stopListeningForLegendPurchase(purchuseLegendSubId(membershipId), premiumSocket);
          purchuseMonitorUnsub();
          setPremiumData('openDonation', () => undefined);
          setPremiumData('openSuccess', () => true);
          setPremiumData('successMessage', () => intl.formatMessage(t.subOptions.success.donation));
        }
      }

      if (type === 'EOSE') {
      }
    });


    startListeningForLegendPurchase(membershipId, purchuseLegendSubId(membershipId), premiumSocket);
  }

  const getSubscriptionInfo = () => {
    return new Promise((resolve) => {
      premiumOptions(premiumData.productGroup).forEach(option => {
        if (!premiumSocket) return;

        const subId = `qr__${option.id}_${APP_ID}`;
        const unsub = subTo(premiumSocket, subId, (type, _, content) => {
          if (type === 'EVENT') {
            const cont: {
              qr_code?: string,
              membership_quote_id?: string,
              amount_usd?: string,
              amount_btc?: string,
            } = JSON.parse(content?.content || '{}');

            const usd = parseFloat(cont.amount_usd || '0');
            const btc = parseFloat(cont.amount_btc || '0');

            setPremiumData('subscriptions', option.id, () => ({
              lnUrl:  cont.qr_code || '',
              membershipId: cont.membership_quote_id || '',
              amounts: {
                usd: isNaN(usd) ? 0 : usd,
                sats: isNaN(btc) ? 0 : btc * 100_000_000,
              },
            }));
          }

          if (type === 'EOSE') {
            unsub();
            resolve(true);
          }
        });

        getPremiumQRCode(premiumData.recipientPubkey, premiumData.name, option.id, subId, premiumSocket)

      });
    });
  };

  const getLegendInfo = () => {
    if (!premiumSocket) return;

    const subId = `qr__legend_${APP_ID}`;
    const unsub = subTo(premiumSocket, subId, (type, _, content) => {
      if (type === 'EVENT') {
        const cont: {
          qr_code?: string,
          membership_quote_id?: string,
          amount_usd?: string,
          amount_btc?: string,
        } = JSON.parse(content?.content || '{}');

        const usd = parseFloat(cont.amount_usd || '0');
        const btc = parseFloat(cont.amount_btc || '0');

        setPremiumData('legendSupscription', () => ({
          lnUrl:  cont.qr_code || '',
          membershipId: cont.membership_quote_id || '',
          amounts: {
            usd: isNaN(usd) ? 0 : usd,
            sats: isNaN(btc) ? 0 : btc * 100_000_000,
          },
        }))
      }

      if (type === 'EOSE') {
        unsub();
      }
    });

    getLegendQRCode(premiumData.recipientPubkey, premiumData.name, premiumData.legendAmount, subId, premiumSocket)
  };


  const getLegendDonationInfo = (donation: [number, 'lightning' | 'onchain']) => {
    if (!premiumSocket) return;

    const amount_usd = premiumData.exchangeRateUSD * donation[0] / 100_000_000;

    const subId = `qr__donation_${APP_ID}`;
    const unsub = subTo(premiumSocket, subId, (type, _, content) => {
      if (type === 'EVENT') {
        const cont: {
          qr_code?: string,
          membership_quote_id?: string,
          amount_usd?: string,
          amount_btc?: string,
        } = JSON.parse(content?.content || '{}');

        const usd = parseFloat(cont.amount_usd || '0');
        const btc = parseFloat(cont.amount_btc || '0');

        setPremiumData('legendSupscription', () => ({
          lnUrl:  cont.qr_code || '',
          membershipId: cont.membership_quote_id || '',
          amounts: {
            usd: isNaN(usd) ? 0 : usd,
            sats: isNaN(btc) ? 0 : btc * 100_000_000,
          },
        }))
      }

      if (type === 'EOSE') {
        unsub();
      }
    });

    getLegendQRCode(premiumData.recipientPubkey, '', amount_usd, subId, premiumSocket, donation[1] === 'onchain')
  };


  const checkPremiumStatus = () => {
    if (!premiumSocket || premiumSocket.readyState !== WebSocket.OPEN) return;

    const subId = `ps_${APP_ID}`;

    let gotEvent = false;

    const unsub = subTo(premiumSocket, subId, (type, _, content) => {
      if (type === 'EVENT') {
        const status: PremiumStatus = JSON.parse(content?.content || '{}');

        gotEvent = true;
        setPremiumData('membershipStatus', () => ({ ...status }));
        status.name && setPremiumData('name', status.name)
      }

      if (type === 'EOSE') {
        unsub();

        if (!gotEvent) {
          setPremiumData('membershipStatus', () => ({ tier: 'free' }));
        }
      }
    });
    getPremiumStatus(premiumData.recipientPubkey, subId, premiumSocket)
  };

  const subTo = (socket: WebSocket, subId: string, cb: (type: NostrEventType, subId: string, content?: NostrEventContent) => void ) => {
    const listener = (event: MessageEvent) => {
      const message: NostrEvent | NostrEOSE = JSON.parse(event.data);
      const [type, subscriptionId, content] = message;

      if (subId === subscriptionId) {
        cb(type, subscriptionId, content);
      }

    };

    socket.addEventListener('message', listener);

    return () => {
      socket.removeEventListener('message', listener);
    };
  };

  let keepSoceketOpen = false;

  const openSocket = () => {
    premiumSocket = new WebSocket('wss://wallet.primal.net/v1');

    premiumSocket.addEventListener('close', () => {
      logInfo('PREMIUM SOCKET CLOSED');
      setPremiumData('isSocketOpen', () => false);
      if (keepSoceketOpen) {
        openSocket();
      }
    });

    premiumSocket.addEventListener('open', () => {
      logInfo('PREMIUM SOCKET OPENED');
      setPremiumData('isSocketOpen', () => true);
      checkPremiumStatus();
    });
  }

  const getExchangeRate = async () => {
    if (!premiumSocket) return;

    const subId = `premium_exchange_rate_${APP_ID}`;

    const unsub = subTo(premiumSocket, subId, (type, _, content) => {

      if (type === 'EVENT' && content?.kind === Kind.ExchangeRate) {
        const ex = JSON.parse(content.content)
        setPremiumData('exchangeRateUSD', ex.rate);
      }

      if (type === 'EOSE') {
        unsub();
      }
    });

    fetchExchangeRate(subId, premiumSocket);
  }


  const getOrderHistory = (until = 0, offset = 0) => {
    if (!premiumSocket) return;

    const subId = `premium_order_history_${APP_ID}`;

    const unsub = subTo(premiumSocket, subId, (type, _, content) => {
      if (type === 'EVENT') {
        if (content?.kind === Kind.OrderHistory) {
          const history = JSON.parse(content.content) as OrderHistoryItem[];
          setPremiumData('orderHistory', (hs) => [...hs, ...history])
        }

        if (content?.kind === Kind.FeedRange) {
          const feedRange: PaginationInfo = JSON.parse(content.content || '{}');
          setPremiumData('pagingOrderHistory', () => ({ ...feedRange}))
        }
      }

      if (type === 'EOSE') {
        unsub();
      }
    });

    getOrderListHistory(accountStore.publicKey, until, offset, subId, premiumSocket)
  }

  const getOrderHistoryNextPage = () => {
    if (premiumData.orderHistory.length === 0 && premiumData.pagingOrderHistory.since === 0) return;

    getOrderHistory(
      premiumData.pagingOrderHistory.since,
      1,
    );
  };

  const updateLegendConfig = async (config: LegendCustomizationConfig) => {
    if (!premiumSocket || !accountStore.publicKey) return;

    const subId = `premium_legend_config_${APP_ID}`;

    let error = false;

    const unsub = subTo(premiumSocket, subId, (type, _, content) => {
      if (type === 'NOTICE') {
        error = true;
      }

      if (type === 'EOSE') {
        if (error) {
          toast?.sendWarning('Failed to save changes');
        } else {
          toast?.sendSuccess('Changes have been saved');
        }

        unsub();
      }
    })

    const configToSend: LegendCustomizationConfig = {
      style: config.style,
      custom_badge: config.custom_badge,
      avatar_glow: config.avatar_glow,
      in_leaderboard: config.in_leaderboard,
      edited_shoutout: config.edited_shoutout || '',
    };

    await setLegendCutumization(accountStore.publicKey, configToSend, subId, premiumSocket);

    app?.actions.setLegendCustomization(accountStore.publicKey, config);
  }

  onMount(() => {
    keepSoceketOpen = true;
    openSocket();
    clearPremiumRemider();
  });

  onCleanup(() => {
    keepSoceketOpen = false;
    premiumSocket?.close();
  });

  createEffect(() => {
    if (accountStore.isKeyLookupDone && hasPublicKey()) {
      checkPremiumStatus();
    }
  })

  createEffect(() => {
    if (premiumData.openLegend) {
      getLegendInfo();
    }
  })

  createEffect(() => {
      if (premiumData.openDonation) {
        getLegendDonationInfo(premiumData.openDonation);
      }
    })

  createEffect(() => {
    if (premiumStep() === 'name') {
      nameInput?.focus();
      setPremiumData('name', () => accountStore.activeUser?.name || '');
    }
    else if (premiumStep() === 'rename') {
      renameInput?.focus();
      setPremiumData('rename', () => premiumData.name);
    }
    else if (premiumStep() === 'overview') {
      if (premiumData.name.length === 0) {
        navigate('/premium');
        return;
      }
      // getSubscriptionInfo();
    }
    else if (premiumStep() === 'confirm') {
      if (premiumData.name.length === 0) {
        navigate('/premium');
        return;
      }
      getSubscriptionInfo();
    }
    // else if (premiumStep() === 'legendary') {
    //   getLegendInfo();
    // }
  });

  createEffect(() => {
    if (!params.step) {
      checkPremiumStatus();
    }
  });

  createEffect(() => {
    if (accountStore.isKeyLookupDone && accountStore.activeUser !== undefined) {
      const pubkey = accountStore.publicKey;
      pubkey && setPremiumData('recipientPubkey', () => pubkey);
    }
  });

  createEffect(on(() => premiumData.recipientPubkey, (pubkey, old) => {

    if (!pubkey || pubkey === old) return;

    if (pubkey) {
      // getSubscriptionInfo();

      if (pubkey === accountStore.publicKey) {
        const recipient = accountStore.activeUser;
        checkPremiumStatus();
        recipient && setPremiumData('recipient', () => ({ ...recipient }));
      }

      getRecipientUser(pubkey);
    }
  }));

  const premiumStep = () => {
    if (
      params.step === 'customize' &&
      premiumData.membershipStatus.tier &&
      premiumData.membershipStatus.tier !== 'premium-legend'
    ) {
      return '';
    }

    return params.step;
  }

  const handlePremiumAction = async (action: string) => {
    switch (action) {
      case 'changeName':
        setPremiumData('openRename', () => true);
        break;
      case 'extendSubscription':
        await getSubscriptionInfo();
        setPremiumData('openRenew', () => true);
        break;
        case 'managePremium':
        setPremiumData('openManage', () => true);
        break;
      case 'orderHistory':
        setPremiumData('openOrderHistory', () => true);
        break;
      case 'premiumRelay':
        navigate('/premium/relay');
        break;
      case 'mediaManagment':
        navigate('/premium/media');
        break;
      case 'contactBackup':
        navigate('/premium/contacts');
        break;
      case 'contentBackup':
        navigate('/premium/content');
        break;
      case 'customLegend':
        navigate('/premium/customize');
        break;
      case 'becomeLegend':
        navigate('/premium/legend');
        break;
    }
  }

  const isOG = () => {
    return queryParams.og;
  }

  return (
    <div>
      <PageTitle title={
        intl.formatMessage(t.title.general, { productGroup: premiumData.productGroup })}
      />

      <Show when={!isPhone()}>
        <Wormhole
          to="search_section"
        >
          <Search />
        </Wormhole>
      </Show>

      <Show when={premiumStep()}>
        <PageCaption>
          <Switch
            fallback={
              <div class={styles.centerPageTitle}>{intl.formatMessage(t.title.general, { productGroup: premiumData.productGroup })}</div>
            }
          >
            <Match when={premiumStep() === 'legends'}>
              <div class={styles.pageTitle}>{intl.formatMessage(t.title.legends)}</div>
            </Match>

            <Match when={premiumStep() === 'premiums'}>
              <div class={styles.pageTitle}>{intl.formatMessage(t.title.premiums)}</div>
            </Match>

            <Match when={premiumStep() === 'support'}>
              <div class={styles.centerPageTitle}>{intl.formatMessage(t.title.support)}</div>
            </Match>

            <Match when={premiumStep() === 'relay'}>
              <div class={styles.centerPageTitle}>{intl.formatMessage(t.title.relay)}</div>
            </Match>

            <Match when={premiumStep() === 'media'}>
              <div class={styles.centerPageTitle}>{intl.formatMessage(t.title.media)}</div>
            </Match>

            <Match when={premiumStep() === 'contacts'}>
              <div class={styles.centerPageTitle}>{intl.formatMessage(t.title.contacts)}</div>
            </Match>

            <Match when={premiumStep() === 'content'}>
              <div class={styles.centerPageTitle}>{intl.formatMessage(t.title.content)}</div>
            </Match>
            <Match when={!!isOG() && isOG() !== 'legend'}>
              <div class={`${styles.centerPageTitle} ${styles.noTransform}`}>{intl.formatMessage(t.title.og)}</div>
            </Match>
            <Match when={!!isOG() && isOG() === 'legend'}>
              <div class={`${styles.centerPageTitle}`}>{intl.formatMessage(t.title.og)}</div>
            </Match>
          </Switch>
        </PageCaption>
      </Show>


      <Show when={!isPhone()}>
        <StickySidebar>
            <Switch>
              <Match when={premiumStep() === 'legends'}>
                <PremiumSidebarInactve
                  altCaption="About Primal Legends"
                  onOpenFAQ={() => setPremiumData('openFeatures', () => 'faq')}
                />
              </Match>
              <Match when={premiumData.membershipStatus.tier === 'free'}>
                <PremiumSidebarInactve
                  onOpenFAQ={() => setPremiumData('openFeatures', () => 'faq')}
                  pro={premiumData.productGroup === 'pro'}
                />
              </Match>
              <Match when={['premium', 'premium-legend'].includes(premiumData.membershipStatus.tier || '')}>
                <PremiumSidebarActive
                  data={premiumData}
                  onSidebarAction={handlePremiumAction}
                  onOpenFAQ={() => setPremiumData('openFeatures', () => 'faq')}
                />
              </Match>
            </Switch>
        </StickySidebar>
      </Show>


      <div class={`${styles.premiumContent} ${['legends', 'premiums'].includes(premiumStep()) ? styles.noPadding : ''} ${premiumStep() === undefined ? styles.introPage : ''}`}>
        <div class={styles.premiumStepContent}>
          <Switch
            fallback={<Loader />}
          >
            <Match when={premiumStep() === 'legends'}>
              <PremiumLegendLeaderBoard
                type="legend"
              />
            </Match>

            <Match when={premiumStep() === 'premiums'}>
              <PremiumLegendLeaderBoard
                type="premium"
              />
            </Match>

            <Match when={premiumStep() === 'name'}>
              <div class={styles.nameStep}>
                <div class={styles.title}>
                  {intl.formatMessage(t.title.name)}
                </div>

                <div class={styles.input}>
                  <TextInput
                    ref={nameInput}
                    value={premiumData.name}
                    onChange={setName}
                    validationState={premiumData.errorMessage.length > 0 ? 'invalid' : 'valid'}
                    errorMessage={premiumData.errorMessage}
                    type="text"
                    inputClass={styles.centralize}
                    descriptionClass={styles.centralize}
                    errorClass={styles.centralError}
                  />
                </div>

                <PremiumSummary
                  data={premiumData}
                  updateUserMetadata={updateUserMetadata}
                  hideApply={true}
                />

                <div class={styles.nameFooter}>
                  <ButtonSecondary
                    onClick={() => navigate('/premium')}
                  >
                    {intl.formatMessage(t.actions.back)}
                  </ButtonSecondary>
                  <ButtonPremium
                    onClick={() => checkName()}
                    pro={premiumData.productGroup === 'pro'}
                  >
                    {intl.formatMessage(t.actions.next)}
                  </ButtonPremium>
                </div>
              </div>
            </Match>

            <Match when={premiumStep() === 'overview'}>
              <div class={styles.congrats}>
                <div>{intl.formatMessage(t.title.subscription)}</div>
                <div>{intl.formatMessage(t.title.subscriptionSubtitle)}</div>
              </div>

              <PremiumProfile data={premiumData} profile={accountStore.activeUser} />

              <PremiumSummary
                data={premiumData}
                updateUserMetadata={updateUserMetadata}
                hideApply={true}
              />

              <div class={styles.overviewFooter}>
                <ButtonSecondary
                  onClick={() => navigate('/premium/name')}
                >
                  {intl.formatMessage(t.actions.back)}
                </ButtonSecondary>
                <ButtonPremium
                  onClick={() => {
                    if (isOG() === 'legend') {
                      navigate('/premium/legendary')
                    } else {
                      navigate('/premium/confirm')
                    }
                  }}
                  pro={premiumData.productGroup === 'pro'}
                >
                  {intl.formatMessage(t.actions.next)}
                </ButtonPremium>
              </div>
            </Match>

            <Match when={premiumStep() === 'confirm'}>
              <div class={styles.confirmStep}>
                <div class={styles.title}>
                  <div>You are Buying:</div>
                  <Show
                    when={premiumData.productGroup === 'pro'}
                    fallback={
                      <div>{subOptionCaption()} Months of Primal Premium</div>
                    }
                  >
                    <div>{subOptionCaption()} Months of Primal Pro</div>
                  </Show>
                </div>

                <div class={styles.premiumProfile}>
                  <Avatar
                    user={premiumData.recipient}
                    size="xl"
                  />

                  <div class={styles.userInfo}>
                    <div class={styles.explainer}>primal name:</div>
                    <div>{premiumData.name}</div>
                    <div class={premiumData.productGroup === 'pro' ? styles.proCheck : styles.purpleCheck}></div>
                  </div>

                  <div class={styles.npub}>
                    {truncateNpub(hexToNpub(premiumData.recipientPubkey))}
                  </div>

                  <div class={styles.changeAccount}>
                    <ButtonLink
                      onClick={() => setPremiumData('openAssignPubkey', () => true)}
                      pro={premiumData.productGroup === 'pro'}
                    >
                      assign to a different nostr account
                    </ButtonLink>
                  </div>
                </div>

                <PremiumSubscriptionOptions
                  options={premiumData.subOptions}
                  selectedOption={premiumData.selectedSubOption}
                  data={premiumData}
                  setData={setPremiumData}
                  onSelect={(option) => {
                    setPremiumData('selectedSubOption', () => ({ ...option }));
                  }}
                  openPromoCode={() => setPremiumData('openPromoCode', () => true)}
                  promoCode={premiumData.promoCode}
                />

                <ButtonPremium
                  onClick={() => {
                    if (!premiumData.selectedSubOption) return;
                    if (premiumData.paymentMethod === 'card') {
                      setPremiumData('openStripe', () => true)
                      return;
                    }

                    setPremiumData('openSubscribe', () => true);
                  }}
                  pro={premiumData.productGroup === 'pro'}
                >
                  {intl.formatMessage(t.actions.subscribe)}
                </ButtonPremium>

                <div class={`${styles.disclaimer} ${premiumData.productGroup === 'pro' ? styles.proVersion : ''}`}>
                  By clicking “Continue to Payment” you acknowledge that<br/>
                  you agree to our <a href="https://primal.net/terms" target="__blank">Terms of Service</a>
                </div>
              </div>
            </Match>

            <Match when={premiumStep() === 'support'}>
              <PremiumSupport
                onExtendPremium={() => handlePremiumAction('extendSubscription')}
              />
            </Match>

            <Match when={premiumStep() === 'relay'}>
              <PremiumRelay
                data={premiumData}
              />
            </Match>

            <Match when={premiumStep() === 'media'}>
              <PremiumMediaManagment
                data={premiumData}
              />
            </Match>

            <Match when={premiumStep() === 'contacts'}>
              <PremiumContactBackup
                data={premiumData}
              />
            </Match>

            <Match when={premiumStep() === 'content'}>
              <PremiumContentBackup
                data={premiumData}
              />
            </Match>

            <Match when={premiumStep() === 'customize'}>
              <PremiumCustomLegend
                data={premiumData}
                onConfigSave={updateLegendConfig}
              />
            </Match>

            <Match when={['premium', 'premium-legend'].includes(premiumData.membershipStatus?.tier || '')}>
              <PremiumStatusOverview
                data={premiumData}
                setData={setPremiumData}
                hideApply={!isForSelf()}
                profile={accountStore.activeUser}
                updateUserMetadata={updateUserMetadata}
                onExtendPremium={() => handlePremiumAction('extendSubscription')}
                onManagePremium={() => handlePremiumAction('managePremium')}
                getExchangeRate={getExchangeRate}
              />
            </Match>

            <Match when={
              premiumData.membershipStatus?.tier === 'free' ||
              (accountStore.isKeyLookupDone && (!accountStore.publicKey || !accountStore.activeUser))
            }>
              <PremiumHighlights
                onStart={onStartAction}
                onMore={() => setPremiumData('openPremiumProInfo', () => true)}
                pubkey={accountStore.publicKey}
                user={accountStore.activeUser}
                isOG={!!isOG()}
              />
            </Match>
          </Switch>

          <PremiumSubscribeModal
            open={premiumData.openSubscribe}
            setOpen={(v: boolean) => setPremiumData('openSubscribe', () => v)}
            onClose={() => {
              if (!premiumData.openSubscribe) return;
              setPremiumData('openSubscribe', () => false);

              premiumSocket && stopListeningForPremiumPurchase(purchuseSubId, premiumSocket);
              purchuseMonitorUnsub();
            }}
            onOpen={() => {
              listenForPayement();
            }}
            subscription={premiumData.subscriptions[premiumData.selectedSubOption.id]}
          />

          <PremiumStripeModal
            open={premiumData.openStripe}
            setOpen={(v: boolean) => setPremiumData('openStripe', () => v)}
            stripe={stripe()}
            getSocket={() => premiumSocket}
            data={premiumData}
            onSuccess={() => {
              setPremiumData('openSuccess', true);
            }}
            onFail={() => {
              setPremiumData('openFail', true);
            }}
            onClose={() => {
              if (!premiumData.openStripe) return;
              setPremiumData('openStripe', () => false);

              // premiumSocket && stopListeningForPremiumPurchase(purchuseSubId, premiumSocket);
              // purchuseMonitorUnsub();
            }}
            onOpen={() => {
              // listenForPayement();
            }}
            subscription={premiumData.subscriptions[premiumData.selectedSubOption.id]}
          />

          <PremiumLegendModal
            open={premiumData.openLegend}
            setOpen={(v: boolean) => setPremiumData('openLegend', () => v)}
            onClose={() => {
              const id = purchuseLegendSubId(premiumData.legendSupscription.membershipId);
              setPremiumData('openLegend', () => false);
              setPremiumData('legendSupscription', () => ({
                lnUrl: '',
                membershipId: '',
                amounts: {
                  usd: 0,
                  sats: 0,
                },
              }))

              premiumSocket && stopListeningForLegendPurchase(id, premiumSocket);
              purchuseMonitorUnsub();
            }}
            onOpen={() => {
              listenForLegendPayement();
            }}
            subscription={premiumData.legendSupscription}
          />


          <PremiumLegendModal
            open={premiumData.openDonation !== undefined}
            setOpen={(v: boolean) => {
              if (v) return;
              setPremiumData('openDonation', () => undefined);
            }}
            onClose={() => {
              const id = purchuseLegendSubId(premiumData.legendSupscription.membershipId);
              setPremiumData('openDonation', () => undefined);
              setPremiumData('legendSupscription', () => ({
                lnUrl: '',
                membershipId: '',
                amounts: {
                  usd: 0,
                  sats: 0,
                },
              }))

              premiumSocket && stopListeningForLegendPurchase(id, premiumSocket);
              purchuseMonitorUnsub();
            }}
            onOpen={() => {
              listenForLegendDonation();
            }}
            subscription={premiumData.legendSupscription}
            caption='Make a donation'
          />

          <PremiumSuccessModal
            open={premiumData.openSuccess}
            profile={premiumData.recipient}
            setOpen={(v: boolean) => setPremiumData('openSuccess', () => v)}
            onClose={() => {
              setPremiumData('openSuccess', () => false);
              checkPremiumStatus();
              navigate('/premium');
            }}
            data={premiumData}
          />

          <PremiumFailModal
            open={premiumData.openFail}
            profile={premiumData.recipient}
            setOpen={(v: boolean) => setPremiumData('openFail', () => v)}
            onClose={() => {
              setPremiumData('openFail', () => false);
            }}
            data={premiumData}
          />

          <PremiumFeaturesDialog
            open={premiumData.openFeatures}
            setOpen={(v: boolean) => setPremiumData('openFeatures', () => v ? 'features' : undefined)}
          />

          <PremiumChangeRecipientDialog
            open={premiumData.openAssignPubkey}
            setOpen={(v: boolean) => setPremiumData('openAssignPubkey', () => v)}
            onApply={(pubkey: string) => {
              if (pubkey.length === 0) return;

              setPremiumData('recipientPubkey', () => pubkey);
              setPremiumData('openAssignPubkey', () => false)
            }}
          />

          <PremiumPromoCodeDialog
            open={premiumData.openPromoCode}
            setOpen={(v: boolean) => setPremiumData('openPromoCode', () => v)}
            onApply={(code: string) => {
              setPremiumData('promoCode', () => code);
              setPremiumData('openPromoCode', () => false)
            }}
          />

          <PremiumRenameDialog
            open={premiumData.openRename}
            setOpen={(v: boolean) => setPremiumData('openRename', () => v)}
            onApply={(newName: string) => {
              changePrimalName(newName)
              setPremiumData('openRename', () => false)
            }}
            name={premiumData.name}
            checkNameAvailability={(name: string) => isPremiumNameAvailable(name, accountStore.publicKey, premiumSocket, `rename_check_${APP_ID}`)}
          />

          <PremiumRenewModal
            open={premiumData.openRenew}
            setOpen={(v: boolean) => setPremiumData('openRenew', () => v)}
            data={premiumData}
            setData={setPremiumData}
          />

          <PremiumManageModal
            open={premiumData.openManage}
            setOpen={(v: boolean) => setPremiumData('openManage', () => v)}
            data={premiumData}
            setData={setPremiumData}
            onSelect={handlePremiumAction}
          />

          <PremiumOrderHistoryModal
            open={premiumData.openOrderHistory}
            setOpen={(v: boolean) => setPremiumData('openOrderHistory', () => v)}
            data={premiumData}
            onOpen={() => {
              premiumData.orderHistory.length === 0 && getOrderHistory();
            }}
            onNextPage={getOrderHistoryNextPage}
          />

          <PrimalProInfoDialog
            open={premiumData.openPremiumProInfo}
            setOpen={(v: boolean) => setPremiumData('openPremiumProInfo', () => v)}
            onBuy={() => onStartAction('pro')}
          />
        </div>
      </div>
    </div>
  );
}

export default Premium;
