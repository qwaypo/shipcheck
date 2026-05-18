import Stripe from "stripe";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function listActiveProducts() {
  return stripe.products.list({ active: true, limit: 10 });
}
