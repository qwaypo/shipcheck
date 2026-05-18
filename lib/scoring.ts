import type { Finding } from "./types";

export function calculateScore(findings: Finding[]) {
  const criticalCount = findings.filter(
    (finding) => finding.severity === "critical"
  ).length;

  const warningCount = findings.filter(
    (finding) => finding.severity === "warning"
  ).length;

  let score = 100 - criticalCount * 25 - warningCount * 8;

  if (criticalCount === 1) {
    score = Math.min(score, 74);
  }

  if (criticalCount === 2) {
    score = Math.min(score, 59);
  }

  if (criticalCount >= 3) {
    score = Math.min(score, 49);
  }

  return Math.max(score, 0);
}