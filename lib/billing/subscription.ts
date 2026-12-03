import type Stripe from "stripe";
import { BillingError } from "./config";

export const PRO_PRICE = {
  amount: 499,
  currency: "eur",
  interval: "month"
} as const;
export const BILLING_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.expired",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.created",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.payment_action_required",
  "invoice.finalization_failed",
  "charge.dispute.created",
  "charge.dispute.closed",
  "charge.refunded",
  "radar.early_fraud_warning.created"
]);

export type SubscriptionState = {
  active: boolean;
  status: string;
  endsAt: number | null;
  cancelAtPeriodEnd: boolean;
  renewalScheduled?: boolean;
  renewalGraceUntil?: number;
  renewalPaymentRequired?: boolean;
};
export const BASIC_STATE: SubscriptionState = {
  active: false,
  status: "not_subscribed",
  endsAt: null,
  cancelAtPeriodEnd: false
};

export function validateProPrice(price: Stripe.Price, live: boolean) {
  if (
    price.livemode !== live ||
    !price.active ||
    price.type !== "recurring" ||
    price.unit_amount !== PRO_PRICE.amount ||
    price.currency !== PRO_PRICE.currency ||
    price.recurring?.interval !== "month" ||
    price.recurring.interval_count !== 1 ||
    price.recurring.usage_type !== "licensed"
  ) {
    throw new BillingError("BILLING_PRICE_INVALID");
  }
}

function proInvoiceLines(
  invoice: Stripe.Invoice | null,
  subscriptionId: string,
  price: string,
  live: boolean
) {
  const owner = invoice?.parent?.subscription_details?.subscription;
  if (
    (typeof owner === "string" ? owner : owner?.id) !== subscriptionId ||
    invoice?.currency !== PRO_PRICE.currency ||
    invoice.livemode !== live ||
    !invoice.lines ||
    invoice.lines.has_more
  )
    return [];
  return invoice.lines.data.filter(line => {
    const linePrice = line.pricing?.price_details?.price;
    return (
      (typeof linePrice === "string" ? linePrice : linePrice?.id) === price &&
      line.amount > 0
    );
  });
}

const RENEWAL_GRACE_SECONDS = 2 * 60 * 60;

export function subscriptionSnapshot(
  list: Stripe.ApiList<Stripe.Subscription>,
  price: string,
  live: boolean,
  now = Date.now()
): {
  state: SubscriptionState;
  invoiceId?: string;
  renewal?: {
    subscriptionId: string;
    invoiceId: string;
    periodStart: number;
    graceUntil: number;
  };
} {
  if (list.has_more || list.data.some(sub => sub.livemode !== live))
    throw new BillingError("BILLING_REVIEW_REQUIRED");
  const matching = list.data.filter(sub =>
    sub.items.data.some(item => item.price.id === price)
  );
  if (
    matching.filter(
      sub => !["canceled", "incomplete_expired"].includes(sub.status)
    ).length > 1
  )
    throw new BillingError("BILLING_REVIEW_REQUIRED");
  const current =
    matching.find(
      sub => !["canceled", "incomplete_expired"].includes(sub.status)
    ) ?? matching[0];
  if (!current) return { state: { ...BASIC_STATE } };
  const item = current.items.data.find(item => item.price.id === price)!;
  const invoice =
    typeof current.latest_invoice === "object" ? current.latest_invoice : null;
  const invoiceId = invoice?.id;
  const lines = proInvoiceLines(invoice, current.id, price, live);
  const eligible =
    current.status === "active" &&
    !current.pause_collection &&
    current.items.data.length === 1 &&
    item.quantity === 1 &&
    Number.isSafeInteger(item.current_period_end);
  const paid =
    eligible &&
    invoice?.status === "paid" &&
    invoice.amount_paid > 0 &&
    lines.some(
      line =>
        line.period.start * 1000 <= now &&
        line.period.end >= item.current_period_end
    );
  const state: SubscriptionState = {
    active: paid && item.current_period_end * 1000 > now,
    status: current.status,
    endsAt: Number.isSafeInteger(item.current_period_end)
      ? item.current_period_end
      : null,
    // The portal may schedule the same cancellation using cancel_at instead.
    cancelAtPeriodEnd:
      current.cancel_at_period_end ||
      (Number.isSafeInteger(current.cancel_at) &&
        current.cancel_at! > 0 &&
        current.cancel_at === item.current_period_end)
  };
  const nonRenewing = state.cancelAtPeriodEnd || (current.cancel_at ?? 0) > 0;
  if (
    paid &&
    current.collection_method === "charge_automatically" &&
    !nonRenewing
  ) {
    const graceUntil = item.current_period_end + RENEWAL_GRACE_SECONDS;
    // Cover the time between the end of the last paid period and the next
    // provider snapshot, including when Stripe hasn't advanced the cycle yet.
    if (state.active) state.renewalScheduled = true;
    else if (graceUntil * 1000 > now) state.renewalGraceUntil = graceUntil;
  }
  const start = item.current_period_start;
  if (
    !eligible ||
    state.active ||
    item.current_period_end * 1000 <= now ||
    nonRenewing ||
    !invoiceId ||
    invoice?.billing_reason !== "subscription_cycle" ||
    invoice.collection_method !== "charge_automatically" ||
    !Number.isSafeInteger(start) ||
    start * 1000 > now ||
    !lines.some(
      line =>
        line.period.start === start &&
        line.period.end >= item.current_period_end
    )
  )
    return { state, invoiceId };
  if (
    invoice.status === "open" &&
    (invoice.attempted || invoice.attempt_count > 0)
  )
    state.renewalPaymentRequired = true;
  const graceUntil = start + RENEWAL_GRACE_SECONDS;
  if (
    graceUntil * 1000 <= now ||
    (invoice.status !== "draft" && invoice.status !== "open") ||
    invoice.auto_advance !== true ||
    invoice.attempted !== false ||
    invoice.attempt_count !== 0 ||
    invoice.last_finalization_error ||
    invoice.amount_due <= 0 ||
    invoice.amount_paid !== 0
  )
    return { state, invoiceId };
  return {
    state,
    invoiceId,
    renewal: {
      subscriptionId: current.id,
      invoiceId: invoice.id,
      periodStart: start,
      graceUntil
    }
  };
}

export function subscriptionState(
  list: Stripe.ApiList<Stripe.Subscription>,
  price: string,
  live: boolean,
  now = Date.now()
): SubscriptionState {
  return subscriptionSnapshot(list, price, live, now).state;
}

export function paidThroughRenewal(
  invoices: Stripe.ApiList<Stripe.Invoice>,
  customerId: string,
  subscriptionId: string,
  periodStart: number,
  price: string,
  live: boolean
) {
  return invoices.data.some(invoice => {
    const customer = invoice.customer;
    return (
      (typeof customer === "string" ? customer : customer?.id) === customerId &&
      invoice.status === "paid" &&
      invoice.amount_paid > 0 &&
      proInvoiceLines(invoice, subscriptionId, price, live).some(
        line =>
          line.period.end === periodStart && line.period.start < periodStart
      )
    );
  });
}

export function stripeDestination(value: string | null, origin: string) {
  try {
    const url = new URL(value!);
    if (url.origin === origin && !url.username && !url.password) return value!;
  } catch {
    /* fail closed */
  }
  throw new BillingError("BILLING_REDIRECT_INVALID", 502);
}
