import Stripe from "stripe";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function POST(req: Request) {
  const event = await req.json();

  if (event.type === "checkout.session.completed") {
    console.log("paid");
  }

  return Response.json({ received: true });
}
