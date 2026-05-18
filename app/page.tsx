"use client";

import { useState } from "react";

type Finding = {
  id: string;
  title: string;
  severity: "fix-first" | "check-soon";
  plainSummary: string;
  whyItMatters: string;
  whatShipcheckFound: string;
  confidence: "high" | "medium" | "low";
  estimatedFixTime: string;
  fixPrompt: string;
  developerDetails: string[];
};

type ScanResponse = {
  url: string;
  score: number;
  verdict: string;
  platform: string;
  checksRun: number;
  appPreview: {
    title: string;
    faviconUrl: string | null;
    ogImageUrl: string | null;
    screenshotDataUrl: string | null;
  };
  launchSnapshot: {
    homepageLoaded: boolean;
    clearAboveFold: boolean;
    primaryActionVisible: boolean;
    primaryActionLooksUsable: boolean;
    mobileUsable: boolean;
    linkPreviewReady: boolean;
  };
  findings: Finding[];
};

function sortFindings(findings: Finding[]): Finding[] {
  const order = { "fix-first": 0, "check-soon": 1 };
  return [...findings].sort(
    (a, b) => order[a.severity] - order[b.severity]
  );
}

function getStatusTone(score: number) {
  if (score >= 85) {
    return {
      text: "text-emerald-950",
      softText: "text-emerald-700",
      glow: "from-emerald-200 via-white to-emerald-50",
      ring: "#10b981",
      track: "#d1fae5",
    };
  }

  if (score >= 65) {
    return {
      text: "text-amber-950",
      softText: "text-amber-700",
      glow: "from-amber-200 via-white to-amber-50",
      ring: "#f59e0b",
      track: "#fef3c7",
    };
  }

  return {
    text: "text-rose-950",
    softText: "text-rose-700",
    glow: "from-rose-200 via-white to-rose-50",
    ring: "#f43f5e",
    track: "#ffe4e6",
  };
}

function getResultMessage(result: ScanResponse) {
  if (result.findings.length === 0) {
    return "Shipcheck reviewed the first screen and did not spot obvious first-user launch blockers.";
  }

  if (result.findings.some((finding) => finding.severity === "fix-first")) {
    return "Shipcheck reviewed the first screen and found a few things to fix before real users arrive.";
  }

  return "Shipcheck reviewed the first screen and found a few polish items worth checking.";
}

function getEstimatedFixTime(finding: Finding) {
  if (finding.estimatedFixTime) {
    return finding.estimatedFixTime;
  }

  switch (finding.id) {
    case "page-title":
    case "meta-description":
      return "5 min";
    case "favicon":
    case "robots-txt":
    case "sitemap-xml":
      return "10 min";
    case "visible-preview-urls":
      return "10-30 min";
    case "browser-protection-headers":
      return "20-45 min";
    case "https-used":
    case "site-reachable":
    case "public-error-text":
      return "20-60 min";
    default:
      return finding.severity === "fix-first" ? "20-45 min" : "10-20 min";
  }
}

function sectionTitle(finding: Finding) {
  return finding.severity === "fix-first" ? "Fix these first" : "Worth checking";
}

function displayPlatform(platform: string) {
  if (
    platform === "Lovable" ||
    platform === "Replit" ||
    platform === "Vercel" ||
    platform === "Netlify"
  ) {
    return platform;
  }

  return "Custom";
}

function platformTone(platform: string) {
  switch (displayPlatform(platform)) {
    case "Lovable":
      return "bg-pink-50 text-pink-800 ring-pink-100";
    case "Replit":
      return "bg-orange-50 text-orange-800 ring-orange-100";
    case "Vercel":
      return "bg-stone-950 text-white ring-stone-950";
    case "Netlify":
      return "bg-teal-50 text-teal-800 ring-teal-100";
    default:
      return "bg-stone-100 text-stone-700 ring-stone-200";
  }
}

function hostFromUrl(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function cssImage(url: string | null) {
  if (!url) {
    return undefined;
  }

  return `url("${url.replace(/"/g, "%22")}")`;
}

function SignalBeacon({ score }: { score: number }) {
  const tone = getStatusTone(score);
  const dialDegrees = Math.max(0, Math.min(score, 100)) * 3.6;

  return (
    <div
      aria-hidden="true"
      className={`relative mx-auto grid size-44 place-items-center rounded-full bg-gradient-to-br ${tone.glow} shadow-[0_30px_90px_rgba(120,113,108,0.22)]`}
    >
      <div
        className="absolute inset-3 rounded-full"
        style={{
          background: `conic-gradient(${tone.ring} ${dialDegrees}deg, ${tone.track} 0deg)`,
        }}
      />
      <div className="absolute inset-6 rounded-full bg-[#fffaf3]" />
      <div className="absolute inset-12 rounded-full bg-white shadow-[inset_0_0_18px_rgba(120,113,108,0.12)]" />
      <div className={`relative text-center text-sm font-semibold ${tone.text}`}>
        Launch
        <span className={`block text-xs font-medium ${tone.softText}`}>
          signal
        </span>
      </div>
    </div>
  );
}

function AppPreview({ result }: { result: ScanResponse }) {
  const title = result.appPreview.title || hostFromUrl(result.url);
  const favicon = cssImage(result.appPreview.faviconUrl);
  const previewImage =
    result.appPreview.screenshotDataUrl || result.appPreview.ogImageUrl;

  return (
    <div className="bg-white/80 p-3 shadow-[0_24px_90px_rgba(28,25,23,0.12)] ring-1 ring-white">
      <div className="overflow-hidden bg-[#f3eadf]">
        {previewImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewImage}
            alt={`Preview of ${title}`}
            className="aspect-[16/10] w-full object-cover object-top"
          />
        ) : (
          <div className="flex aspect-[16/10] items-center justify-center px-6 text-center text-sm text-stone-500">
            Shipcheck could not capture a visual preview, but it still reviewed
            the page.
          </div>
        )}
      </div>

      <div className="mt-4 flex min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="grid size-11 shrink-0 place-items-center bg-white bg-cover bg-center text-sm font-semibold text-stone-500 shadow-[0_8px_24px_rgba(28,25,23,0.16)]"
            style={favicon ? { backgroundImage: favicon } : undefined}
          >
            {!favicon && title.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold text-stone-950">{title}</p>
            <p className="truncate text-sm text-stone-500">
              {hostFromUrl(result.url)}
            </p>
          </div>
        </div>
        <span
          className={`shrink-0 px-3 py-1.5 text-sm font-semibold ring-1 ${platformTone(
            result.platform
          )}`}
        >
          {displayPlatform(result.platform)}
        </span>
      </div>
    </div>
  );
}

function SnapshotItem({
  label,
  good,
  goodText,
  needsText,
}: {
  label: string;
  good: boolean;
  goodText: string;
  needsText: string;
}) {
  return (
    <div className="bg-white/70 p-4 ring-1 ring-white">
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={`size-2.5 rounded-full ${
            good ? "bg-emerald-500" : "bg-amber-500"
          }`}
        />
        <p className="text-sm font-semibold text-stone-950">{label}</p>
      </div>
      <p className="mt-2 text-sm leading-6 text-stone-500">
        {good ? goodText : needsText}
      </p>
    </div>
  );
}

function FirstUserSnapshot({ result }: { result: ScanResponse }) {
  return (
    <section className="mx-auto max-w-4xl">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-stone-400">
            First-user snapshot
          </p>
          <h2 className="mt-1 text-3xl font-semibold tracking-tight text-stone-950">
            What Shipcheck checked before launch
          </h2>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <SnapshotItem
          label="Homepage"
          good={result.launchSnapshot.homepageLoaded}
          goodText="Visibly loaded."
          needsText="Needs attention."
        />
        <SnapshotItem
          label="First message"
          good={result.launchSnapshot.clearAboveFold}
          goodText="Clear above fold."
          needsText="Could be clearer."
        />
        <SnapshotItem
          label="Main action"
          good={
            result.launchSnapshot.primaryActionVisible &&
            result.launchSnapshot.primaryActionLooksUsable
          }
          goodText="Ready to click."
          needsText="May need work."
        />
        <SnapshotItem
          label="Mobile"
          good={result.launchSnapshot.mobileUsable}
          goodText="Looks usable."
          needsText="Review on phone."
        />
        <SnapshotItem
          label="Shared link"
          good={result.launchSnapshot.linkPreviewReady}
          goodText="Preview basics found."
          needsText="Preview is light."
        />
      </div>
    </section>
  );
}

function FindingCard({
  finding,
  onCopy,
}: {
  finding: Finding;
  onCopy: (prompt: string) => void;
}) {
  const isFixFirst = finding.severity === "fix-first";

  return (
    <article className="bg-white p-5 shadow-[0_18px_60px_rgba(28,25,23,0.08)] ring-1 ring-stone-200/70 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p
            className={`text-sm font-medium ${
              isFixFirst ? "text-rose-700" : "text-amber-700"
            }`}
          >
            {sectionTitle(finding)}
          </p>
          <h3 className="mt-2 text-2xl font-semibold tracking-tight text-stone-950">
            {finding.title}
          </h3>
        </div>
        <p className="w-fit bg-stone-100 px-3 py-1.5 text-sm font-medium text-stone-600">
          About {getEstimatedFixTime(finding)}
        </p>
      </div>

      <div className="mt-6 grid gap-5 text-base leading-7 text-stone-600 sm:grid-cols-2">
        <div>
          <p className="text-sm font-semibold text-stone-950">
            What could happen
          </p>
          <p className="mt-2 text-stone-600">{finding.whyItMatters}</p>
        </div>
        <div>
          <p className="text-sm font-semibold text-stone-950">
            What Shipcheck saw
          </p>
          <p className="mt-2 text-stone-600">{finding.whatShipcheckFound}</p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onCopy(finding.fixPrompt)}
        className="mt-6 w-full bg-stone-950 px-5 py-4 text-sm font-semibold text-white shadow-[0_14px_35px_rgba(28,25,23,0.18)] transition hover:bg-stone-800 disabled:opacity-50 sm:w-auto"
      >
        Copy fix prompt
      </button>

      <details className="group mt-5">
        <summary className="cursor-pointer list-none text-sm font-medium text-stone-400 transition hover:text-stone-600 [&::-webkit-details-marker]:hidden">
          Developer details
        </summary>

        <div className="mt-3 bg-stone-50 p-4">
          <ul className="space-y-1.5 font-mono text-xs leading-6 text-stone-500">
            <li>Confidence: {finding.confidence}</li>
            {finding.developerDetails.map((item) => (
              <li key={item} className="break-all">
                {item}
              </li>
            ))}
          </ul>
        </div>
      </details>
    </article>
  );
}

export default function HomePage() {
  const [url, setUrl] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [error, setError] = useState("");

  async function handleScan() {
    setIsScanning(true);
    setError("");
    setResult(null);

    try {
      const res = await fetch("/api/scan-url", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          url,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Scan failed");
      }

      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setIsScanning(false);
    }
  }

  async function copyPrompt(prompt: string) {
    await navigator.clipboard.writeText(prompt);
  }

  const sortedFindings = result ? sortFindings(result.findings) : [];
  const visibleFindings = sortedFindings.slice(0, 3);
  const hiddenFindingCount = Math.max(sortedFindings.length - visibleFindings.length, 0);
  const statusTone = result ? getStatusTone(result.score) : null;

  return (
    <main className="min-h-screen bg-[#f8f1e8] text-stone-950">
      <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-5 py-10 sm:px-8 sm:py-14">
        <header className="mx-auto w-full max-w-3xl text-center">
          <p className="mb-5 text-sm font-medium tracking-wide text-stone-400">
            Shipcheck
          </p>

          <h1 className="text-5xl font-semibold leading-[1.02] tracking-tight text-stone-950 sm:text-7xl">
            Can you share this app with real users?
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-stone-600 sm:text-xl sm:leading-9">
            Paste your live app URL. Shipcheck finds launch issues your AI
            builder may have missed.
          </p>
        </header>

        <section className="mx-auto mt-10 w-full max-w-3xl bg-white/85 p-4 shadow-[0_24px_90px_rgba(28,25,23,0.10)] ring-1 ring-white/80 backdrop-blur sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !isScanning &&
                  url.trim().length > 0
                ) {
                  void handleScan();
                }
              }}
              placeholder="https://your-live-app.com"
              autoComplete="url"
              inputMode="url"
              className="min-h-14 flex-1 bg-[#fffaf3] px-4 text-base outline-none ring-1 ring-stone-200 transition placeholder:text-stone-300 focus:ring-stone-400"
            />

            <button
              type="button"
              onClick={() => void handleScan()}
              disabled={isScanning || url.trim().length === 0}
              className="min-h-14 bg-stone-950 px-7 text-sm font-semibold text-white shadow-[0_14px_35px_rgba(28,25,23,0.18)] transition hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isScanning ? "Checking..." : "Run launch check"}
            </button>
          </div>

          <ul className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-center text-sm leading-6 text-stone-500">
            <li>No signup</li>
            <li className="hidden text-stone-300 sm:inline" aria-hidden>
              /
            </li>
            <li>No code stored</li>
            <li className="hidden text-stone-300 sm:inline" aria-hidden>
              /
            </li>
            <li>
              Works with Lovable, Replit, Bolt, v0, Cursor, VS Code, Claude,
              Codex
            </li>
          </ul>

          {error && (
            <div className="mt-5 bg-rose-50 px-4 py-3 text-sm text-rose-800 ring-1 ring-rose-100">
              {error}
            </div>
          )}
        </section>

        {result && statusTone && (
          <div className="mt-14 space-y-10">
            <section className="overflow-hidden bg-[#fffaf3] p-7 shadow-[0_28px_110px_rgba(28,25,23,0.10)] ring-1 ring-white/90 sm:p-10">
              <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)] lg:items-center">
                <AppPreview result={result} />

                <div className="text-center lg:text-left">
                  <p className={`text-sm font-semibold ${statusTone.softText}`}>
                    First-user review
                  </p>
                  <h2
                    className={`mt-3 text-5xl font-semibold tracking-tight ${statusTone.text} sm:text-6xl`}
                  >
                    {result.verdict}
                  </h2>
                  <p className="mt-5 max-w-2xl text-xl leading-8 text-stone-600">
                    {getResultMessage(result)}
                  </p>
                  <div className="mt-7">
                    <SignalBeacon score={result.score} />
                  </div>

                  <details className="mt-6 text-left">
                    <summary className="cursor-pointer list-none text-sm font-medium text-stone-400 transition hover:text-stone-600 [&::-webkit-details-marker]:hidden">
                      Scan notes
                    </summary>
                    <dl className="mt-4 grid gap-3 bg-white/70 p-4 text-sm text-stone-500 sm:grid-cols-3">
                      <div>
                        <dt className="font-medium text-stone-950">Platform</dt>
                        <dd className="mt-1">{result.platform}</dd>
                      </div>
                      <div>
                        <dt className="font-medium text-stone-950">Score</dt>
                        <dd className="mt-1">{result.score}/100</dd>
                      </div>
                      <div>
                        <dt className="font-medium text-stone-950">Checks</dt>
                        <dd className="mt-1">{result.checksRun}</dd>
                      </div>
                      <div className="sm:col-span-3">
                        <dt className="font-medium text-stone-950">
                          Scanned URL
                        </dt>
                        <dd className="mt-1 break-all">{result.url}</dd>
                      </div>
                    </dl>
                  </details>
                </div>
              </div>
            </section>

            <FirstUserSnapshot result={result} />

            {visibleFindings.length > 0 && (
              <section className="mx-auto max-w-4xl">
                <div className="mb-5 flex flex-col gap-2 text-center sm:text-left">
                  <p className="text-sm font-semibold text-stone-400">
                    {visibleFindings[0].severity === "fix-first"
                      ? "Fix these first"
                      : "Worth checking"}
                  </p>
                  <h2 className="text-3xl font-semibold tracking-tight text-stone-950">
                    Top fixes before you share
                  </h2>
                </div>

                <div className="space-y-5">
                  {visibleFindings.map((finding) => (
                    <FindingCard
                      key={finding.id}
                      finding={finding}
                      onCopy={copyPrompt}
                    />
                  ))}
                </div>

                {hiddenFindingCount > 0 && (
                  <p className="mt-5 text-center text-sm text-stone-500">
                    {hiddenFindingCount} more item
                    {hiddenFindingCount === 1 ? "" : "s"} found. Start with
                    these first.
                  </p>
                )}
              </section>
            )}

            {result.findings.length === 0 && (
              <section className="mx-auto max-w-3xl bg-white/80 p-8 text-center shadow-[0_18px_70px_rgba(28,25,23,0.08)] ring-1 ring-white">
                <p className="text-sm font-semibold text-emerald-700">
                  Looks good
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-stone-950">
                  The outside checks look clear.
                </h2>
                <p className="mx-auto mt-3 max-w-xl text-base leading-7 text-stone-600">
                  Shipcheck did not spot common launch blockers from the public
                  URL. A human pass is still a good idea before a wider launch.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setUrl("");
                    setResult(null);
                  }}
                  className="mt-6 bg-stone-950 px-5 py-4 text-sm font-semibold text-white transition hover:bg-stone-800"
                >
                  Check another app
                </button>
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
