export type Framework =
  | "nextjs"
  | "express"
  | "vite"
  | "unknown";

export interface ScanContext {
  framework: Framework;
  hasStripe: boolean;
  hasSupabase: boolean;
}

export type Severity = "critical" | "warning";

export interface Finding {
  id: string;
  title: string;
  severity: Severity;
  summary: string;
  evidence: string[];
  confidence: "high" | "medium" | "low";
  fixPrompt: string;
}

export interface ScanResult {
  score: number;
  framework: Framework;
  findings: Finding[];
  filesScanned: number;
}