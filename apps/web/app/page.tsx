"use client";

import { useEffect, useState } from "react";

type ScanResult = {
  repo?: string;
  branch?: string;
  files_selected?: number;
  files_fetched?: number;
  score?: number | null;
  scan_incomplete?: boolean;
  incomplete_reason?: string | null;
  findings?: Finding[];
};

type Finding = {
  check_id?: string;
  title?: string;
  severity?: string;
  confidence?: string;
  risk_summary?: string;
  fix_prompt?: string;
  evidence?: unknown[];
};

type TrackEventName =
  | "repo_scanned"
  | "second_repo_scanned"
  | "finding_expanded"
  | "fix_prompt_copied"
  | "deployed_url_added"
  | "report_shared";

type TrackPayload = Record<string, string | number | boolean | null>;

type TrackingStore = {
  counters: Partial<Record<TrackEventName, number>>;
  history: Array<{
    event: TrackEventName;
    payload: TrackPayload;
    timestamp: string;
  }>;
};

const TRACKING_KEY = "shipcheck_tracking_v1";
const SCANNED_REPOS_KEY = "shipcheck_scanned_repos_v1";
const SECOND_REPO_TRACKED_KEY = "shipcheck_second_repo_tracked_v1";
const REPORT_HASH_PREFIX = "#report=";

function isScanResult(value: unknown): value is ScanResult {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const stored = window.localStorage.getItem(key);
    return stored ? (JSON.parse(stored) as T) : fallback;
  } catch {
    return fallback;
  }
}

function trackEvent(event: TrackEventName, payload: TrackPayload = {}) {
  const entry = {
    event,
    payload,
    timestamp: new Date().toISOString(),
  };

  console.log("[shipcheck:event]", entry);

  try {
    const store = readJson<TrackingStore>(TRACKING_KEY, {
      counters: {},
      history: [],
    });

    const nextStore: TrackingStore = {
      counters: {
        ...store.counters,
        [event]: (store.counters[event] ?? 0) + 1,
      },
      history: [...store.history, entry].slice(-50),
    };

    window.localStorage.setItem(TRACKING_KEY, JSON.stringify(nextStore));
  } catch {
    // Tracking should never interrupt the scan flow.
  }
}

function trackSuccessfulScan(repoUrl: string, deployedUrl: string) {
  const normalizedRepoUrl = repoUrl.trim();
  const normalizedDeployedUrl = deployedUrl.trim();

  trackEvent("repo_scanned", { repo_url: normalizedRepoUrl });

  if (normalizedDeployedUrl) {
    trackEvent("deployed_url_added", { deployed_url: normalizedDeployedUrl });
  }

  try {
    const scannedRepos = readJson<string[]>(SCANNED_REPOS_KEY, []);
    const uniqueRepos = Array.from(new Set([...scannedRepos, normalizedRepoUrl]));
    window.localStorage.setItem(SCANNED_REPOS_KEY, JSON.stringify(uniqueRepos));

    if (
      uniqueRepos.length >= 2 &&
      window.localStorage.getItem(SECOND_REPO_TRACKED_KEY) !== "true"
    ) {
      trackEvent("second_repo_scanned", { repo_count: uniqueRepos.length });
      window.localStorage.setItem(SECOND_REPO_TRACKED_KEY, "true");
    }
  } catch {
    // Tracking should never interrupt the scan flow.
  }
}

function encodeReport(report: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(report));
  let binary = "";

  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });

  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/u, "");
}

function decodeReport(encodedReport: string) {
  const base64 = encodedReport.replace(/-/g, "+").replace(/_/g, "/");
  const paddedBase64 = base64.padEnd(
    base64.length + ((4 - (base64.length % 4)) % 4),
    "=",
  );
  const binary = window.atob(paddedBase64);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));

  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}

function shareUrlForReport(report: unknown) {
  const pageUrl = new URL(window.location.href);
  pageUrl.hash = "";

  return `${pageUrl.toString()}${REPORT_HASH_PREFIX}${encodeReport(report)}`;
}

function reportFromHash() {
  if (!window.location.hash.startsWith(REPORT_HASH_PREFIX)) {
    return null;
  }

  const encodedReport = window.location.hash.slice(REPORT_HASH_PREFIX.length);
  if (!encodedReport) {
    throw new Error("Missing shared report");
  }

  return decodeReport(encodedReport);
}

function displayValue(value: unknown) {
  if (value === null || value === undefined || value === "") {
    return "not provided";
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  return String(value);
}

function ScanSummary({ result }: { result: ScanResult }) {
  const scoreText =
    result.score === null || result.score === undefined
      ? "Calibration score: not assigned"
      : `Score: ${result.score}/100`;

  return (
    <section className="scan-summary" aria-labelledby="scan-summary-title">
      <h2 id="scan-summary-title">{scoreText}</h2>
      <p className="summary-note">
        Shipcheck V0 checks a limited set of launch-readiness signals. This
        does not mean the app is production-ready.
      </p>
      <dl className="summary-grid">
        <div>
          <dt>repo</dt>
          <dd>{displayValue(result.repo)}</dd>
        </div>
        <div>
          <dt>branch</dt>
          <dd>{displayValue(result.branch)}</dd>
        </div>
        <div>
          <dt>files_selected</dt>
          <dd>{displayValue(result.files_selected)}</dd>
        </div>
        <div>
          <dt>files_fetched</dt>
          <dd>{displayValue(result.files_fetched)}</dd>
        </div>
        <div>
          <dt>scan_incomplete</dt>
          <dd>{displayValue(result.scan_incomplete)}</dd>
        </div>
        {result.incomplete_reason ? (
          <div>
            <dt>incomplete_reason</dt>
            <dd>{result.incomplete_reason}</dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}

function FindingsList({ findings }: { findings: Finding[] }) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [copyErrorIndex, setCopyErrorIndex] = useState<number | null>(null);

  if (findings.length === 0) {
    return (
      <section className="findings-section" aria-labelledby="findings-title">
        <h2 id="findings-title">Findings</h2>
        <p className="empty-findings">
          Shipcheck V0 did not find evidence of the launch blockers it checks
          for. This does not mean the app is production-ready.
        </p>
      </section>
    );
  }

  async function copyFixPrompt(finding: Finding, index: number) {
    setCopyErrorIndex(null);
    setCopiedIndex(null);

    if (!finding.fix_prompt) {
      setCopyErrorIndex(index);
      return;
    }

    try {
      await navigator.clipboard.writeText(finding.fix_prompt);
      trackEvent("fix_prompt_copied", {
        check_id: finding.check_id ?? null,
        severity: finding.severity ?? null,
      });
      setCopiedIndex(index);
      window.setTimeout(() => {
        setCopiedIndex((current) => (current === index ? null : current));
      }, 1800);
    } catch {
      setCopyErrorIndex(index);
    }
  }

  return (
    <section className="findings-section" aria-labelledby="findings-title">
      <h2 id="findings-title">Findings</h2>
      <div className="findings-list">
        {findings.map((finding, index) => (
          <article className="finding-card" key={`${finding.title}-${index}`}>
            <h3>{displayValue(finding.title)}</h3>
            <dl className="finding-meta">
              <div>
                <dt>severity</dt>
                <dd>{displayValue(finding.severity)}</dd>
              </div>
              <div>
                <dt>confidence</dt>
                <dd>{displayValue(finding.confidence)}</dd>
              </div>
            </dl>
            <p>{displayValue(finding.risk_summary)}</p>
            <button
              className="copy-button"
              type="button"
              onClick={() => copyFixPrompt(finding, index)}
            >
              {copiedIndex === index ? "Copied" : "Copy fix prompt"}
            </button>
            {copyErrorIndex === index ? (
              <p className="copy-error">Could not copy the fix prompt.</p>
            ) : null}
            <details
              className="evidence-details"
              onToggle={(event) => {
                if (event.currentTarget.open) {
                  trackEvent("finding_expanded", {
                    check_id: finding.check_id ?? null,
                  });
                }
              }}
            >
              <summary>Evidence snippets</summary>
              <pre className="evidence-preview">
                {JSON.stringify(finding.evidence ?? [], null, 2)}
              </pre>
            </details>
          </article>
        ))}
      </div>
    </section>
  );
}

export default function HomePage() {
  const [repoUrl, setRepoUrl] = useState("");
  const [deployedUrl, setDeployedUrl] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [scanResponse, setScanResponse] = useState<unknown>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareError, setShareError] = useState("");

  useEffect(() => {
    try {
      const sharedReport = reportFromHash();
      if (sharedReport) {
        setScanResponse(sharedReport);
      }
    } catch {
      setErrorMessage(
        "This shared report link appears incomplete or invalid. Please run the scan again.",
      );
    }
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsScanning(true);
    setErrorMessage("");
    setShareError("");
    setShareCopied(false);
    setScanResponse(null);

    try {
      const response = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          repo_url: repoUrl,
          deployed_url: deployedUrl || null,
        }),
      });
      const responseBody: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const message =
          responseBody &&
          typeof responseBody === "object" &&
          "detail" in responseBody &&
          responseBody.detail &&
          typeof responseBody.detail === "object" &&
          "message" in responseBody.detail &&
          typeof responseBody.detail.message === "string"
            ? responseBody.detail.message
            : "Scan request failed.";
        setErrorMessage(message);
        return;
      }

      setScanResponse(responseBody);
      window.history.replaceState(null, "", shareUrlForReport(responseBody));
      trackSuccessfulScan(repoUrl, deployedUrl);
    } catch {
      setErrorMessage("Scan request failed.");
    } finally {
      setIsScanning(false);
    }
  }

  async function copyShareLink() {
    if (!scanResponse) {
      return;
    }

    setShareError("");
    setShareCopied(false);

    try {
      const shareUrl = shareUrlForReport(scanResponse);
      await navigator.clipboard.writeText(shareUrl);
      trackEvent("report_shared");
      setShareCopied(true);
      window.setTimeout(() => {
        setShareCopied(false);
      }, 1800);
    } catch {
      setShareError("Could not copy the share link.");
    }
  }

  return (
    <main>
      <h1>Paste your repo. Find launch blockers before deploy.</h1>
      <p className="subtitle">
        Shipcheck scans public GitHub repos for evidence of common AI-built app
        launch risks before users, payments, or client data touch the app.
      </p>
      <section className="checks-section" aria-labelledby="checks-title">
        <h2 id="checks-title">What it checks</h2>
        <ul>
          <li>Stripe webhook verification evidence</li>
          <li>Supabase RLS/policy evidence</li>
          <li>env drift</li>
          <li>permissive CORS</li>
          <li>missing security headers</li>
          <li>secret-like strings</li>
          <li>hallucinated imports</li>
          <li>optional deployed URL HTTPS/security headers</li>
        </ul>
        <p>
          Shipcheck V0 does not certify your app as secure. It checks a small
          set of launch-readiness signals and shows evidence when something
          looks risky.
        </p>
      </section>
      <form className="scan-form" onSubmit={handleSubmit}>
        <label className="field" htmlFor="repo-url">
          <span className="field-label">GitHub repo URL</span>
          <input
            id="repo-url"
            name="repoUrl"
            type="url"
            placeholder="https://github.com/owner/repo"
            value={repoUrl}
            onChange={(event) => setRepoUrl(event.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="field" htmlFor="deployed-url">
          <span className="field-label">Deployed URL (optional)</span>
          <input
            id="deployed-url"
            name="deployedUrl"
            type="url"
            placeholder="https://your-app.com optional"
            value={deployedUrl}
            onChange={(event) => setDeployedUrl(event.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <button
          type="submit"
          className="scan-button"
          disabled={!repoUrl.trim() || isScanning}
        >
          {isScanning ? "Scanning..." : "Run Scan"}
        </button>
      </form>
      {errorMessage ? <p className="error-message">{errorMessage}</p> : null}
      {scanResponse ? (
        <>
          <div className="share-actions">
            <button className="copy-button" type="button" onClick={copyShareLink}>
              {shareCopied ? "Copied" : "Copy share link"}
            </button>
            {shareError ? <p className="copy-error">{shareError}</p> : null}
          </div>
          {isScanResult(scanResponse) ? (
            <>
              <ScanSummary result={scanResponse} />
              <FindingsList findings={scanResponse.findings ?? []} />
            </>
          ) : null}
          <details className="debug-details">
            <summary>Raw JSON</summary>
            <pre className="json-preview">
              {JSON.stringify(scanResponse, null, 2)}
            </pre>
          </details>
        </>
      ) : null}
    </main>
  );
}
