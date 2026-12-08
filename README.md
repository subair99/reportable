# Reportable

**Every incident starts more clocks than your SLA. Reportable tracks the ones regulators and customers hold you to.**

Reportable is an Atlassian Forge app for Jira Service Management. When an incident opens at a regulated financial-services firm, it works out which notification obligations apply, who must be told, and by when. It then runs those deadlines as live clocks.

> Built for [Atlassian Codegeist 2026](https://codegeist2026.devpost.com) — Apps for Specialized Industries (financial services).

## Demo video

▶️ **[Watch the demo on YouTube](https://youtu.be/VIDEO_ID_PLACEHOLDER)**

## What it does

- **Sense** — builds the incident's context from the Teamwork Graph (service, data inventory, licences, owner, recent work). Every fact is linked to its source.
- **Verdict card** — *Reportable / Not reportable / Needs a human call* per obligation, with the deciding trigger and the missing evidence named and assigned.
- **Assumption-backed decisions** — each verdict stores the facts it relied on; when one changes, the verdict re-opens.
- **Chained clocks** — anchored to awareness time; the earliest limit wins; follow-up reports re-time from the actual filing.
- **What-if pre-flight** — see which clocks a failure would start before you ship a change.
- **Precedent** — past calls on the same service or data, by whom and why.
- **Filing packs** — Confluence drafts per recipient. Never auto-filed.
- **Rovo agent + MCP tools** — read-only actions: get-verdict, get-clocks, what-if, find-precedents, list-due.

## Principles

- Code decides and computes deadlines; Rovo only explains and drafts.
- Runs entirely on Atlassian (Forge). No data egress.
- A human confirms every verdict and every filing.

## Status

🚧 In active development (December 2026).

## Getting started (development)

Requirements: Node.js 20+, the Forge CLI and an Atlassian developer site.

```bash
npm install -g @forge/cli
forge login
forge deploy
forge install
```

## Disclaimer

The obligation rules shipped with Reportable (e.g. DORA, NDPA, GDPR) are informational samples with citations. They are not legal advice. Verify every obligation with qualified counsel.

## License

[MIT](LICENSE) © 2026 AbdulKabir Subair

## Rovo agent and MCP tools

Reportable ships a Rovo agent and five read-only actions, also exposed as an MCP server:

| Tool | What it returns |
|---|---|
| `get-verdict` | Each obligation's verdict for an incident, the deciding facts, missing evidence and drift |
| `get-clocks` | Every notification deadline for an incident, with status and time remaining |
| `list-due` | All running or overdue deadlines across incidents within N hours, with owners |
| `what-if` | Verdicts and deadlines for a hypothetical incident (nothing saved) |
| `explain-obligation` | When a rule applies, who to notify, deadlines and citation |

Verdicts and deadlines always come from the rules engine; the agent is told never to compute them itself.
External agents can use the tools through `https://mcp.atlassian.com/forge/<appId>` (admin-enabled);
see [`skills/reportable/SKILL.md`](skills/reportable/SKILL.md).
