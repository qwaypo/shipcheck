# Shipcheck Agent Rules

You are building Shipcheck V0.

Shipcheck is a launch-readiness preflight scanner for AI-built web apps.

Hard V0 constraints:
- Public GitHub repos only.
- No auth.
- No DB.
- No billing.
- No private repos.
- No PDF.
- No PR auto-fix.
- No dashboard beyond a simple report UI.
- Max 30 priority files per scan.
- Stateless engine: repo in, optional deployed URL in, report out.

Tone rule:
Use careful evidence language.
Say: "Shipcheck could not find evidence of..."
Do not say: "Your app is insecure."

Do not add:
- OAuth
- database
- accounts
- billing
- private repo support
- LLM-generated reports
- PDF reports
- GitHub Actions
- enterprise features

Working rules:
1. Work only on the first unchecked task in TASKS.md from top to bottom.
2. Make the smallest useful change.
3. Run relevant tests or provide the exact command.
4. If tests fail, fix only the cause.
5. Update DECISIONS.md with what changed and why.
6. Mark the completed task in TASKS.md.
7. Do not invent new scope.
8. Stop after completing one task.
