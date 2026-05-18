import { checkStripeWebhook } from "./checks/stripeWebhook";
import { calculateScore } from "./scoring";
import type { ScanContext, ScanResult } from "./types";

type RepoFile = {
  path: string;
  content: string;
};

function parsePackageJson(files: RepoFile[]) {
  const packageFile = files.find((file) => file.path === "package.json");

  if (!packageFile) {
    return null;
  }

  try {
    return JSON.parse(packageFile.content);
  } catch {
    return null;
  }
}

function detectContext(files: RepoFile[]): ScanContext {
  const packageJson = parsePackageJson(files);

  const deps = {
    ...packageJson?.dependencies,
    ...packageJson?.devDependencies,
  };

  const hasNextConfig = files.some((file) =>
    /^next\.config\.(js|ts|mjs)$/.test(file.path)
  );

  const hasStripe = Boolean(deps?.stripe || deps?.["@stripe/stripe-js"]);
  const hasSupabase = Boolean(deps?.["@supabase/supabase-js"]);

  let framework: ScanContext["framework"] = "unknown";

  if (deps?.next || hasNextConfig) {
    framework = "nextjs";
  } else if (deps?.express) {
    framework = "express";
  } else if (deps?.vite) {
    framework = "vite";
  }

  return {
    framework,
    hasStripe,
    hasSupabase,
  };
}

export function scanRepo(files: RepoFile[]): ScanResult {
  const context = detectContext(files);

  const findings = [
    ...checkStripeWebhook(files, context),
  ];

  return {
    score: calculateScore(findings),
    framework: context.framework,
    findings,
    filesScanned: files.length,
  };
}