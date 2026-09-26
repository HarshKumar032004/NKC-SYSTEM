# NKC IMS — Agent Instructions

Before starting ANY task, read:
- docs/brain.md — project model, non-negotiable rules, vocabulary (always read this)
- docs/known-issues.md — known bugs and intentionally incomplete features (never "fix" these silently)

Then read only what the task needs:
- Working on DB/Prisma schema → docs/schema.md
- Working on a page, API endpoint, or business logic → docs/docs.md
- Local setup, env vars, migrations, deployment → docs/runbook.md
- Adding new code, unsure of pattern/naming → docs/conventions.md
- Considering changing an existing architectural choice → docs/decisions.md first, don't assume it's a mistake

## Safety
- Never change payment/auth logic, DB schema, or branch-isolation (CASL) rules without explicit human confirmation.
- Never remove or weaken multi-tenancy checks (branchId scoping).
- Flag anything that touches money handling, auth secrets, or migrations for human review before applying.

## After finishing any task
Before ending your turn, check if your changes affect the docs pack — if so, update the relevant file(s) yourself:
- Added/changed a DB table, column, or enum → update docs/schema.md
- Added/changed a page, API endpoint, or business logic/calculation → update docs/docs.md
- Fixed a bug listed in docs/known-issues.md → remove it from that file
- Found a NEW bug or incomplete feature while working → add it to docs/known-issues.md
- Changed how the project is run/deployed, or added a new env variable → update docs/runbook.md
- Introduced a new pattern/convention, or made an architectural decision → update docs/conventions.md or docs/decisions.md
- Update the "Last verified against codebase" date at the top of any file you touch.

If a change is small and doesn't affect any of the above, no doc update is needed — don't touch docs files unnecessarily.