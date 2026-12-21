import Stripe from "stripe";
import { appUrl, missingStripe, secret } from "../../config";
import { nowIso, randomId, randomLetters } from "../../crypto";
import type { Plan, User } from "../../types";

export function stripeClient(env: Env): Stripe | null {
  const key = secret(env, "STRIPE_SECRET_KEY");
  if (!key) return null;
  return new Stripe(key, {
    apiVersion: "2026-12-16.endive",
    httpClient: Stripe.createFetchHttpClient(),
  });
}

export function canProvision(user: User): boolean {
  return user.subscription_status === "active" || user.subscription_status === "manual";
}

export async function createCheckout(
  env: Env,
  request: Request,
  user: User,
  plan: Plan,
): Promise<string> {
  const stripe = stripeClient(env);
  if (!stripe) {
    throw new Error("Stripe is not configured. Set STRIPE_SECRET_KEY.");
  }
  if (!plan.stripe_price_id) {
    throw new Error(`Plan ${plan.name} has no Stripe price ID. An operator must add one under Admin → Plans.`);
  }

  let customerId = user.stripe_customer_id;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      name: `${user.first_name} ${user.last_name}`.trim(),
      metadata: { user_id: user.id },
    });
    customerId = customer.id;
    await env.DB.prepare("UPDATE users SET stripe_customer_id = ?, updated_at = ? WHERE id = ?")
      .bind(customerId, nowIso(), user.id)
      .run();
  }

  const base = appUrl(env, request);
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price: plan.stripe_price_id, quantity: 1 }],
    success_url: `${base}/portal/billing?ok=${encodeURIComponent("Checkout finished. Subscription status updates when Stripe confirms the payment.")}`,
    cancel_url: `${base}/portal/billing?err=${encodeURIComponent("Checkout was canceled.")}`,
    client_reference_id: user.id,
    metadata: { user_id: user.id, plan_id: plan.id },
    subscription_data: { metadata: { user_id: user.id, plan_id: plan.id } },
    integration_identifier: `virtual_phone_checkout_${randomLetters(8)}`,
  });
  if (!session.url) throw new Error("Stripe did not return a Checkout URL.");
  return session.url;
}

export async function createBillingPortal(env: Env, request: Request, user: User): Promise<string> {
  const stripe = stripeClient(env);
  if (!stripe) throw new Error("Stripe is not configured. Set STRIPE_SECRET_KEY.");
  if (!user.stripe_customer_id) throw new Error("No Stripe customer is attached to this account yet.");
  const session = await stripe.billingPortal.sessions.create({
    customer: user.stripe_customer_id,
    return_url: `${appUrl(env, request)}/portal/billing`,
  });
  return session.url;
}

async function userIdFromCustomer(env: Env, customerId: string | null | undefined): Promise<string | null> {
  if (!customerId) return null;
  const row = await env.DB.prepare("SELECT id FROM users WHERE stripe_customer_id = ?")
    .bind(customerId)
    .first<{ id: string }>();
  return row?.id ?? null;
}

async function setSubscription(
  env: Env,
  userId: string,
  status: string,
  planId: string | null,
  subscriptionId: string | null,
): Promise<void> {
  await env.DB.prepare(
    `UPDATE users SET subscription_status = ?, plan_id = COALESCE(?, plan_id),
     stripe_subscription_id = COALESCE(?, stripe_subscription_id), updated_at = ? WHERE id = ?`,
  )
    .bind(status, planId, subscriptionId, nowIso(), userId)
    .run();
}

export async function handleStripeWebhook(env: Env, request: Request): Promise<Response> {
  const stripe = stripeClient(env);
  const webhookSecret = secret(env, "STRIPE_WEBHOOK_SECRET");
  if (!stripe || !webhookSecret) {
    return new Response("Stripe webhook secrets are not configured.", { status: 503 });
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing Stripe signature.", { status: 400 });
  const payload = await request.text();

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(payload, signature, webhookSecret);
  } catch {
    return new Response("Invalid Stripe signature.", { status: 400 });
  }

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status === "unpaid") break;
      const userId = session.client_reference_id || session.metadata?.user_id;
      const planId = session.metadata?.plan_id ?? null;
      if (userId) {
        await setSubscription(
          env,
          userId,
          "active",
          planId,
          typeof session.subscription === "string" ? session.subscription : session.subscription?.id ?? null,
        );
      }
      break;
    }
    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.client_reference_id || session.metadata?.user_id;
      if (userId) await setSubscription(env, userId, "past_due", null, null);
      break;
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;
      const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
      const userId = subscription.metadata?.user_id || (await userIdFromCustomer(env, customerId));
      if (!userId) break;
      const status =
        subscription.status === "active" || subscription.status === "trialing"
          ? "active"
          : subscription.status === "past_due" || subscription.status === "unpaid"
            ? "past_due"
            : "canceled";
      await setSubscription(env, userId, status, subscription.metadata?.plan_id ?? null, subscription.id);
      break;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
      const userId = await userIdFromCustomer(env, customerId);
      if (!userId) break;
      await env.DB.prepare(
        `INSERT INTO invoices (id, user_id, stripe_invoice_id, amount_cents, currency, status, hosted_invoice_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          randomId(),
          userId,
          invoice.id,
          invoice.amount_paid || invoice.amount_due || 0,
          invoice.currency || "usd",
          event.type === "invoice.paid" ? "paid" : "payment_failed",
          invoice.hosted_invoice_url ?? null,
          nowIso(),
        )
        .run();
      if (event.type === "invoice.payment_failed") {
        await setSubscription(env, userId, "past_due", null, null);
      } else {
        await setSubscription(env, userId, "active", null, null);
      }
      break;
    }
    case "charge.refunded":
    case "charge.dispute.created": {
      console.log(JSON.stringify({ message: "stripe risk event", type: event.type, id: event.id }));
      break;
    }
    default:
      break;
  }

  return new Response("ok");
}

export function stripeReady(env: Env): boolean {
  return missingStripe(env).length === 0;
}
