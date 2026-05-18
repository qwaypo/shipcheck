import { chromium, type Browser, type Page } from "playwright";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Severity = "fix-first" | "check-soon";
type Confidence = "high" | "medium" | "low";
type Platform =
  | "Lovable"
  | "Replit"
  | "Vercel"
  | "Netlify"
  | "Cloudflare Pages"
  | "custom/unknown";

type Finding = {
  id: string;
  title: string;
  severity: Severity;
  plainSummary: string;
  whyItMatters: string;
  whatShipcheckFound: string;
  confidence: Confidence;
  estimatedFixTime: string;
  fixPrompt: string;
  developerDetails: string[];
};

type AppPreview = {
  title: string;
  faviconUrl: string | null;
  ogImageUrl: string | null;
  screenshotDataUrl: string | null;
};

type LaunchSnapshot = {
  homepageLoaded: boolean;
  clearAboveFold: boolean;
  primaryActionVisible: boolean;
  primaryActionLooksUsable: boolean;
  mobileUsable: boolean;
  linkPreviewReady: boolean;
};

type VisibleLink = {
  text: string;
  href: string;
};

type PageSignals = {
  title: string;
  description: string;
  ogImageUrl: string | null;
  faviconUrl: string | null;
  bodyText: string;
  hasClearHeadline: boolean;
  headlineText: string;
  hasVisibleCta: boolean;
  ctaText: string;
  ctaLooksActionable: boolean;
  ctaIssue: string;
  placeholderMatches: string[];
  errorMatches: string[];
  visibleLinks: VisibleLink[];
  brokenButtonLabels: string[];
};

const PLATFORM_HOSTS: Array<{
  platform: Platform;
  matches: (hostname: string) => boolean;
}> = [
  {
    platform: "Lovable",
    matches: (hostname) => hostname.endsWith("lovable.app"),
  },
  {
    platform: "Replit",
    matches: (hostname) =>
      hostname.endsWith("replit.app") || hostname.endsWith("repl.co"),
  },
  { platform: "Vercel", matches: (hostname) => hostname.endsWith("vercel.app") },
  {
    platform: "Netlify",
    matches: (hostname) => hostname.endsWith("netlify.app"),
  },
  {
    platform: "Cloudflare Pages",
    matches: (hostname) => hostname.endsWith("pages.dev"),
  },
];

const PLACEHOLDER_PATTERNS = [
  "Lorem ipsum",
  "TODO",
  "Your app name",
  "Coming soon",
];

const ERROR_PATTERNS = [
  "Application error",
  "Runtime error",
  "Something went wrong",
  "Stack trace",
];

function parseLiveUrl(input: unknown) {
  if (!input || typeof input !== "string") {
    throw new Error("Enter a live app URL that starts with http:// or https://.");
  }

  let url: URL;

  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("Enter a valid live app URL.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Enter a live app URL that starts with http:// or https://.");
  }

  return url;
}

function detectPlatform(url: URL, headers: Headers): Platform {
  const hostname = url.hostname.toLowerCase();
  const hostMatch = PLATFORM_HOSTS.find(({ matches }) => matches(hostname));

  if (hostMatch) {
    return hostMatch.platform;
  }

  if (headers.has("x-vercel-id")) {
    return "Vercel";
  }

  if (headers.has("x-nf-request-id")) {
    return "Netlify";
  }

  return "custom/unknown";
}

function getVerdict(score: number) {
  if (score >= 85) return "Ready to share";
  if (score >= 65) return "Almost ready";
  return "Fix before launch";
}

function calculateScore(findings: Finding[]) {
  const fixFirstCount = findings.filter(
    (finding) => finding.severity === "fix-first"
  ).length;
  const checkSoonCount = findings.filter(
    (finding) => finding.severity === "check-soon"
  ).length;

  let score = 100 - fixFirstCount * 20 - checkSoonCount * 7;

  if (fixFirstCount === 1) {
    score = Math.min(score, 79);
  }

  if (fixFirstCount >= 2) {
    score = Math.min(score, 64);
  }

  return Math.max(score, 0);
}

function absoluteUrl(value: string | null, baseUrl: string) {
  if (!value) {
    return null;
  }

  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return null;
  }
}

async function captureScreenshot(page: Page) {
  try {
    const image = await page.screenshot({
      type: "jpeg",
      quality: 72,
      fullPage: false,
    });

    return `data:image/jpeg;base64,${image.toString("base64")}`;
  } catch {
    return null;
  }
}

async function readPageSignals(page: Page): Promise<PageSignals> {
  return page.evaluate(
    ({ placeholderPatterns, errorPatterns }) => {
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;

      function isVisible(element: Element) {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);

        return (
          rect.width > 0 &&
          rect.height > 0 &&
          rect.bottom > 0 &&
          rect.right > 0 &&
          rect.top < viewportHeight &&
          rect.left < viewportWidth &&
          style.visibility !== "hidden" &&
          style.display !== "none" &&
          Number(style.opacity) > 0
        );
      }

      function textFor(element: Element) {
        if (element instanceof HTMLInputElement) {
          return element.value || element.placeholder || element.ariaLabel || "";
        }

        return (
          element.textContent ||
          element.getAttribute("aria-label") ||
          element.getAttribute("title") ||
          ""
        )
          .replace(/\s+/g, " ")
          .trim();
      }

      const title = document.title.replace(/\s+/g, " ").trim();
      const description =
        document
          .querySelector('meta[name="description"]')
          ?.getAttribute("content")
          ?.replace(/\s+/g, " ")
          .trim() || "";
      const ogImage =
        document
        .querySelector('meta[property="og:image"]')
          ?.getAttribute("content") || null;
      const icon =
        document
          .querySelector(
            'link[rel~="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]'
          )
          ?.getAttribute("href") || "/favicon.ico";
      const bodyText = document.body.innerText.replace(/\s+/g, " ").trim();

      const headings = Array.from(
        document.querySelectorAll("h1, h2, [role='heading']")
      )
        .filter(isVisible)
        .map(textFor)
        .filter((text) => text.length >= 8);
      const aboveFoldTextBlocks = Array.from(
        document.querySelectorAll("h1, h2, p, [role='heading']")
      )
        .filter(isVisible)
        .map(textFor)
        .filter((text) => text.length >= 32);
      const headlineText = headings[0] || aboveFoldTextBlocks[0] || "";

      const actionElements = Array.from(
        document.querySelectorAll(
          "button, a[href], [role='button'], input[type='button'], input[type='submit']"
        )
      ).filter(isVisible);
      const cta = actionElements
        .map((element) => {
          const label = textFor(element);
          const href =
            element instanceof HTMLAnchorElement ? element.href : "";
          const ariaDisabled = element.getAttribute("aria-disabled") === "true";
          const disabled =
            (element instanceof HTMLButtonElement ||
              element instanceof HTMLInputElement) &&
            element.disabled;
          const emptyOrFakeHref =
            element instanceof HTMLAnchorElement &&
            (!href ||
              href.endsWith("#") ||
              href.startsWith("javascript:") ||
              href === window.location.href);

          return {
            label,
            href,
            actionable:
              label.length > 0 && !disabled && !ariaDisabled && !emptyOrFakeHref,
            issue: disabled
              ? `${label || "A visible button"} appears disabled.`
              : emptyOrFakeHref
                ? `${label || "A visible link"} does not appear to go anywhere.`
                : "",
          };
        })
        .find((item) => item.label.length > 0);

      const lowerBodyText = bodyText.toLowerCase();
      const placeholderMatches = placeholderPatterns.filter((pattern) =>
        lowerBodyText.includes(pattern.toLowerCase())
      );
      const errorMatches = errorPatterns.filter((pattern) =>
        lowerBodyText.includes(pattern.toLowerCase())
      );
      const visibleLinks = Array.from(document.querySelectorAll("a[href]"))
        .filter(isVisible)
        .map((element) => ({
          text: textFor(element).slice(0, 80) || "Link",
          href: (element as HTMLAnchorElement).href,
        }))
        .filter(
          (link) =>
            link.href &&
            !link.href.startsWith("mailto:") &&
            !link.href.startsWith("tel:") &&
            !link.href.startsWith("javascript:") &&
            !link.href.endsWith("#")
        )
        .slice(0, 12);
      const brokenButtonLabels = actionElements
        .map((element) => {
          const label = textFor(element);
          const ariaDisabled = element.getAttribute("aria-disabled") === "true";
          const disabled =
            (element instanceof HTMLButtonElement ||
              element instanceof HTMLInputElement) &&
            element.disabled;

          if (!label || (!disabled && !ariaDisabled)) {
            return "";
          }

          return label;
        })
        .filter(Boolean)
        .slice(0, 4);

      return {
        title,
        description,
        ogImageUrl: ogImage,
        faviconUrl: icon,
        bodyText,
        hasClearHeadline: Boolean(headlineText),
        headlineText,
        hasVisibleCta: Boolean(cta),
        ctaText: cta?.label || "",
        ctaLooksActionable: Boolean(cta?.actionable),
        ctaIssue: cta?.issue || "",
        placeholderMatches,
        errorMatches,
        visibleLinks,
        brokenButtonLabels,
      };
    },
    {
      placeholderPatterns: PLACEHOLDER_PATTERNS,
      errorPatterns: ERROR_PATTERNS,
    }
  );
}

async function checkBrokenLinks(links: VisibleLink[]) {
  const uniqueLinks = Array.from(
    new Map(links.map((link) => [link.href, link])).values()
  ).slice(0, 8);
  const results = await Promise.all(
    uniqueLinks.map(async (link) => {
      try {
        let res = await fetch(link.href, {
          method: "HEAD",
          redirect: "follow",
          signal: AbortSignal.timeout(5000),
        });

        if (res.status === 405 || res.status === 403) {
          res = await fetch(link.href, {
            method: "GET",
            redirect: "follow",
            signal: AbortSignal.timeout(5000),
          });
        }

        return res.status >= 400 ? { ...link, status: res.status } : null;
      } catch {
        return { ...link, status: 0 };
      }
    })
  );

  return results.filter((result): result is VisibleLink & { status: number } =>
    Boolean(result)
  );
}

async function checkMobileUsability(browser: Browser, url: string) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
  });
  const page = await context.newPage();

  try {
    await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});

    return await page.evaluate(({ errorPatterns }) => {
      const bodyText = document.body.innerText.replace(/\s+/g, " ").trim();
      const lowerBodyText = bodyText.toLowerCase();
      const hasVisibleText = bodyText.length >= 40;
      const hasHorizontalOverflow =
        document.documentElement.scrollWidth > window.innerWidth + 12;
      const hasPublicError = errorPatterns.some((pattern) =>
        lowerBodyText.includes(pattern.toLowerCase())
      );

      return {
        usable: hasVisibleText && !hasHorizontalOverflow && !hasPublicError,
        hasHorizontalOverflow,
        hasVisibleText,
        hasPublicError,
      };
    }, { errorPatterns: ERROR_PATTERNS });
  } catch {
    return {
      usable: false,
      hasHorizontalOverflow: false,
      hasVisibleText: false,
      hasPublicError: false,
    };
  } finally {
    await context.close();
  }
}

function makeFinding(finding: Finding) {
  return finding;
}

function topThree(findings: Finding[]) {
  const severityRank = { "fix-first": 0, "check-soon": 1 };

  return findings
    .sort(
      (a, b) =>
        severityRank[a.severity] - severityRank[b.severity] ||
        issuePriority(a.id) - issuePriority(b.id)
    )
    .slice(0, 3);
}

function issuePriority(id: string) {
  const order = [
    "homepage-load",
    "public-error-text",
    "mobile-usability",
    "missing-headline",
    "missing-cta",
    "cta-not-actionable",
    "broken-interactions",
    "placeholder-text",
    "link-preview-basics",
  ];

  const index = order.indexOf(id);
  return index === -1 ? order.length : index;
}

function emptyPreview(): AppPreview {
  return {
    title: "",
    faviconUrl: null,
    ogImageUrl: null,
    screenshotDataUrl: null,
  };
}

function emptySnapshot(): LaunchSnapshot {
  return {
    homepageLoaded: false,
    clearAboveFold: false,
    primaryActionVisible: false,
    primaryActionLooksUsable: false,
    mobileUsable: false,
    linkPreviewReady: false,
  };
}

export async function POST(request: Request) {
  let browser: Browser | null = null;

  try {
    const body = await request.json();
    const targetUrl = parseLiveUrl(body.url);
    const findings: Finding[] = [];
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    let responseStatus = 0;
    let responseHeaders = new Headers();
    let finalUrl = targetUrl;
    let pageSignals: PageSignals | null = null;
    let screenshotDataUrl: string | null = null;

    try {
      const response = await page.goto(targetUrl.toString(), {
        waitUntil: "domcontentloaded",
        timeout: 20000,
      });
      await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
      responseStatus = response?.status() ?? 0;
      responseHeaders = new Headers(response?.headers() ?? {});
      finalUrl = new URL(page.url() || targetUrl.toString());
      pageSignals = await readPageSignals(page);
      screenshotDataUrl = await captureScreenshot(page);
    } catch {
      findings.push(
        makeFinding({
          id: "homepage-load",
          title: "A first visitor may not see the app",
          severity: "fix-first",
          plainSummary:
            "Shipcheck tried to open the homepage like a visitor, but it did not visibly load.",
          whyItMatters:
            "People may leave before they ever get a chance to understand what you built.",
          whatShipcheckFound:
            "The homepage did not finish loading in the first-user review.",
          confidence: "high",
          estimatedFixTime: "20-60 min",
          fixPrompt:
            "Open this live app URL and fix why the homepage does not load for a public visitor. Check the deployment status, domain, redirects, route errors, and any access controls, then make the homepage visibly load.",
          developerDetails: [`Requested URL: ${targetUrl.toString()}`],
        })
      );
    } finally {
      await context.close();
    }

    const platform = detectPlatform(finalUrl, responseHeaders);

    if (!pageSignals) {
      const score = calculateScore(findings);

      return NextResponse.json({
        url: finalUrl.toString(),
        score,
        verdict: getVerdict(score),
        platform,
        checksRun: 10,
        appPreview: emptyPreview(),
        launchSnapshot: emptySnapshot(),
        findings: topThree(findings),
      });
    }

    const homepageLoaded = responseStatus >= 200 && responseStatus < 400;

    if (!homepageLoaded || pageSignals.bodyText.length < 40) {
      findings.push(
        makeFinding({
          id: "homepage-load",
          title: "A first visitor may not see the app",
          severity: "fix-first",
          plainSummary:
            "The homepage should visibly load and show enough content to understand the app.",
          whyItMatters:
            "A quiet, empty, or error-like first screen can make people bounce immediately.",
          whatShipcheckFound:
            responseStatus > 0
              ? `Shipcheck opened the homepage and saw HTTP ${responseStatus} with limited visible content.`
              : "Shipcheck could not confirm a normal visitor-ready homepage response.",
          confidence: "high",
          estimatedFixTime: "20-60 min",
          fixPrompt:
            "Make the homepage visibly load for a first-time visitor. Check the live route, deployment logs, client errors, redirects, and loading states, then ensure the first screen shows meaningful app content.",
          developerDetails: [
            `Final URL: ${finalUrl.toString()}`,
            `HTTP status: ${responseStatus || "unknown"}`,
            `Visible text length: ${pageSignals.bodyText.length}`,
          ],
        })
      );
    }

    if (pageSignals.errorMatches.length > 0) {
      findings.push(
        makeFinding({
          id: "public-error-text",
          title: "Visitors may see raw error text",
          severity: "fix-first",
          plainSummary:
            "Shipcheck detected text that looks like a public runtime error.",
          whyItMatters:
            "Raw error text can make people lose confidence and leave before trying again.",
          whatShipcheckFound: `Visible error-like text: ${pageSignals.errorMatches.join(", ")}.`,
          confidence: "medium",
          estimatedFixTime: "20-60 min",
          fixPrompt:
            "Open the live homepage and remove any raw error text visible to visitors. Fix the underlying runtime issue or replace the public state with a calm, helpful message.",
          developerDetails: pageSignals.errorMatches.map(
            (pattern) => `Matched visible text: ${pattern}`
          ),
        })
      );
    }

    const mobileResult = await checkMobileUsability(
      browser,
      finalUrl.toString()
    );

    if (!mobileResult.usable) {
      const reasons = [
        mobileResult.hasHorizontalOverflow ? "horizontal overflow" : "",
        !mobileResult.hasVisibleText ? "limited visible text" : "",
        mobileResult.hasPublicError ? "error-like text" : "",
      ].filter(Boolean);

      findings.push(
        makeFinding({
          id: "mobile-usability",
          title: "Mobile visitors may struggle with the first screen",
          severity: "fix-first",
          plainSummary:
            "Shipcheck checked the homepage at a phone-sized viewport.",
          whyItMatters:
            "Many first users will open the link on their phone, so the first screen needs to feel usable there.",
          whatShipcheckFound:
            reasons.length > 0
              ? `Shipcheck saw ${reasons.join(", ")} on mobile.`
              : "Shipcheck could not confirm a usable mobile first screen.",
          confidence: "medium",
          estimatedFixTime: "20-60 min",
          fixPrompt:
            "Review the homepage at a mobile viewport around 390px wide. Fix any horizontal overflow, hidden important content, or mobile-only error states so the first screen is readable and usable.",
          developerDetails: [
            `Horizontal overflow: ${mobileResult.hasHorizontalOverflow}`,
            `Visible text: ${mobileResult.hasVisibleText}`,
            `Error-like text: ${mobileResult.hasPublicError}`,
          ],
        })
      );
    }

    if (!pageSignals.hasClearHeadline) {
      findings.push(
        makeFinding({
          id: "missing-headline",
          title: "Visitors may not understand what the app does",
          severity: "fix-first",
          plainSummary:
            "Shipcheck could not find a clear headline or explanation above the fold.",
          whyItMatters:
            "People decide quickly whether to keep going, especially with a new app.",
          whatShipcheckFound:
            "The first screen did not show a clear headline or short explanation.",
          confidence: "medium",
          estimatedFixTime: "10-20 min",
          fixPrompt:
            "Add a clear headline or short explanation above the fold. Say what the app does, who it is for, and why someone should continue in plain language.",
          developerDetails: ["No visible h1, h2, or clear text block found above the fold."],
        })
      );
    }

    if (!pageSignals.hasVisibleCta) {
      findings.push(
        makeFinding({
          id: "missing-cta",
          title: "Visitors may not know what to do next",
          severity: "fix-first",
          plainSummary:
            "Shipcheck could not find a visible primary action on the first screen.",
          whyItMatters:
            "A launch page needs one obvious next step so curious visitors can try the app.",
          whatShipcheckFound:
            "No visible button or primary link was found above the fold.",
          confidence: "medium",
          estimatedFixTime: "10-20 min",
          fixPrompt:
            "Add one clear primary button or link above the fold. Use action-oriented copy like Get started, Try it, Create, Upload, or Continue, and connect it to the main app flow.",
          developerDetails: ["No visible button, link, or role=button found above the fold."],
        })
      );
    } else if (!pageSignals.ctaLooksActionable) {
      findings.push(
        makeFinding({
          id: "cta-not-actionable",
          title: "The main action may not feel clickable",
          severity: "fix-first",
          plainSummary:
            "Shipcheck saw a primary action, but it did not appear ready to use.",
          whyItMatters:
            "If the first button looks disabled or goes nowhere, visitors may assume the app is not ready.",
          whatShipcheckFound:
            pageSignals.ctaIssue ||
            `The visible action "${pageSignals.ctaText}" did not appear actionable.`,
          confidence: "medium",
          estimatedFixTime: "10-30 min",
          fixPrompt:
            "Make the main homepage action clearly clickable and connected to the app's first step. Remove disabled states, empty links, placeholder hrefs, or unclear button behavior.",
          developerDetails: [
            `CTA text: ${pageSignals.ctaText}`,
            `CTA issue: ${pageSignals.ctaIssue || "unknown"}`,
          ],
        })
      );
    }

    const brokenLinks = await checkBrokenLinks(pageSignals.visibleLinks);
    const brokenInteractionCount =
      brokenLinks.length + pageSignals.brokenButtonLabels.length;

    if (brokenInteractionCount > 0) {
      findings.push(
        makeFinding({
          id: "broken-interactions",
          title: "Some homepage actions may disappoint visitors",
          severity: "fix-first",
          plainSummary:
            "Shipcheck checked visible homepage links and obvious button states.",
          whyItMatters:
            "A dead link or disabled-looking button can stop a first user right when they are interested.",
          whatShipcheckFound: [
            brokenLinks.length > 0
              ? `${brokenLinks.length} visible link${brokenLinks.length === 1 ? "" : "s"} did not respond cleanly`
              : "",
            pageSignals.brokenButtonLabels.length > 0
              ? `${pageSignals.brokenButtonLabels.length} visible button${pageSignals.brokenButtonLabels.length === 1 ? "" : "s"} appeared disabled`
              : "",
          ]
            .filter(Boolean)
            .join("; "),
          confidence: "medium",
          estimatedFixTime: "10-45 min",
          fixPrompt:
            "Review the homepage's visible links and buttons. Fix any links returning errors, remove disabled-looking actions from launch, or connect them to a real next step.",
          developerDetails: [
            ...brokenLinks.map(
              (link) => `${link.text}: ${link.href} returned ${link.status || "no response"}`
            ),
            ...pageSignals.brokenButtonLabels.map(
              (label) => `Disabled-looking button: ${label}`
            ),
          ],
        })
      );
    }

    if (pageSignals.placeholderMatches.length > 0) {
      findings.push(
        makeFinding({
          id: "placeholder-text",
          title: "The app may still show draft text",
          severity: "check-soon",
          plainSummary:
            "Shipcheck detected text that often appears before an app is launch-ready.",
          whyItMatters:
            "Placeholder text can make the experience feel unfinished, even if the app works.",
          whatShipcheckFound: `Visible draft-like text: ${pageSignals.placeholderMatches.join(", ")}.`,
          confidence: "medium",
          estimatedFixTime: "5-15 min",
          fixPrompt:
            "Search the homepage for placeholder or draft text such as Lorem ipsum, TODO, Your app name, or Coming soon. Replace it with real launch copy for this app.",
          developerDetails: pageSignals.placeholderMatches.map(
            (pattern) => `Matched visible text: ${pattern}`
          ),
        })
      );
    }

    const missingPreviewBasics = [
      pageSignals.title ? "" : "title",
      pageSignals.description ? "" : "description",
      pageSignals.ogImageUrl ? "" : "preview image",
    ].filter(Boolean);

    if (missingPreviewBasics.length > 0) {
      findings.push(
        makeFinding({
          id: "link-preview-basics",
          title: "The app may not share well in messages",
          severity: "check-soon",
          plainSummary:
            "Shipcheck checked the basics people see when the link is pasted into chats or social posts.",
          whyItMatters:
            "A plain or empty preview can make people less likely to click.",
          whatShipcheckFound: `Shipcheck could not find evidence of: ${missingPreviewBasics.join(", ")}.`,
          confidence: "high",
          estimatedFixTime: "10-20 min",
          fixPrompt:
            "Add complete link preview basics to the homepage: a clear title, a short description, and an og:image that represents the app.",
          developerDetails: [
            `Title present: ${Boolean(pageSignals.title)}`,
            `Description present: ${Boolean(pageSignals.description)}`,
            `og:image present: ${Boolean(pageSignals.ogImageUrl)}`,
          ],
        })
      );
    }

    const score = calculateScore(findings);
    const topFindings = topThree(findings);
    const linkPreviewReady = missingPreviewBasics.length === 0;

    return NextResponse.json({
      url: finalUrl.toString(),
      score,
      verdict: getVerdict(score),
      platform,
      checksRun: 10,
      appPreview: {
        title: pageSignals.title,
        faviconUrl: absoluteUrl(pageSignals.faviconUrl, finalUrl.toString()),
        ogImageUrl: absoluteUrl(pageSignals.ogImageUrl, finalUrl.toString()),
        screenshotDataUrl,
      },
      launchSnapshot: {
        homepageLoaded,
        clearAboveFold: pageSignals.hasClearHeadline,
        primaryActionVisible: pageSignals.hasVisibleCta,
        primaryActionLooksUsable: pageSignals.ctaLooksActionable,
        mobileUsable: mobileResult.usable,
        linkPreviewReady,
      },
      findings: topFindings,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Shipcheck could not scan that URL.";

    return NextResponse.json({ error: message }, { status: 400 });
  } finally {
    await browser?.close();
  }
}
