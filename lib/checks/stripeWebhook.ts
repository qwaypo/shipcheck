import type { Finding, ScanContext } from "../types";

type RepoFile = {
  path: string;
  content: string;
};

export function checkStripeWebhook(
  files: RepoFile[],
  context: ScanContext
): Finding[] {
  if (!context.hasStripe) {
    return [];
  }

  const apiFiles = files.filter((file) =>
    /(^app\/api\/|^pages\/api\/|^server\/|webhook|stripe)/i.test(file.path)
  );

  const combinedApiContent = apiFiles
    .map((file) => file.content)
    .join("\n");

  const hasConstructEvent = /stripe\.webhooks\.constructEvent/.test(
    combinedApiContent
  );

  const hasWebhookSecret = /STRIPE_WEBHOOK_SECRET/.test(combinedApiContent);

  if (hasConstructEvent && hasWebhookSecret) {
    return [];
  }

  return [
    {
      id: "stripe-webhook-verification",
      title: "Stripe webhook verification",
      severity: "critical",
      summary:
        "Shipcheck detected Stripe in your dependencies but could not find evidence of webhook signature verification. Without it, forged webhook events may be accepted by your endpoint.",
      evidence: [
        "Stripe dependency detected in package.json",
        "Could not find evidence of stripe.webhooks.constructEvent and STRIPE_WEBHOOK_SECRET in fetched API/server files",
      ],
      confidence: "high",
      fixPrompt:
        context.framework === "nextjs"
          ? "Add Stripe webhook signature verification to my Next.js API route using stripe.webhooks.constructEvent and the STRIPE_WEBHOOK_SECRET environment variable. Return a 400 response if verification fails. Do not parse or mutate the request body before verification."
          : "Add Stripe webhook signature verification to my server webhook route using stripe.webhooks.constructEvent and the STRIPE_WEBHOOK_SECRET environment variable. Return a 400 response if verification fails. Do not process the event body before verification.",
    },
  ];
}