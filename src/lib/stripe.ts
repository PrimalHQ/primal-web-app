import type { Stripe } from '@stripe/stripe-js';

// Primal's publishable Stripe key (public by design).
const STRIPE_PUBLISHABLE_KEY = 'pk_live_51RVHYpFwkeNa1BHGECLthTjCyKDMtxQKCvIELbfjm1eE5yMMSwkJB44zcbioVWDCLhpKpkbL3wVhfWGvp6NTyHjf00TSUW1RVL';

let stripePromise: Promise<Stripe | null> | undefined;

// Loads Stripe only when card checkout is actually opened. The `/pure` entry does not inject
// Stripe's script on import (the default entry does), so neither the library nor js.stripe.com
// loads for people who just visit the Premium page.
export const getStripe = () => {
  if (!stripePromise) {
    stripePromise = import('@stripe/stripe-js/pure')
      .then(({ loadStripe }) => loadStripe(STRIPE_PUBLISHABLE_KEY))
      .catch((e) => {
        stripePromise = undefined;
        throw e;
      });
  }

  return stripePromise;
};
