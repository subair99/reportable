# Reportable

**Every incident starts more clocks than your SLA.** Reportable is an Atlassian Forge app for Jira that tells incident and compliance teams which regulatory and contractual notifications an incident triggers, who must be notified, and the exact deadline for each, then keeps those clocks honest as facts change.

Built for **Codegeist 2026** (Atlassian Forge). Runs entirely on Atlassian: Jira, Confluence, Rovo.

## Demo video

[![Watch the demo](https://img.youtube.com/vi/VIDEO_ID_PLACEHOLDER/hqdefault.jpg)](https://youtu.be/VIDEO_ID_PLACEHOLDER)

<!-- TODO: replace VIDEO_ID_PLACEHOLDER with the YouTube video ID -->

## The problem

A payments outage at a fintech serving Nigeria and the EU can trigger, at the same time:

| Obligation | Notify | Deadline |
|---|---|---|
| EU DORA (major ICT incident) | EU competent authority | 4 h after classification, or 24 h after awareness, whichever is earlier; then 72 h; then 1 month |
| Nigeria NDPA 2023 s.40 | Nigeria Data Protection Commission | 72 h after awareness |
| Nigeria Cybercrimes Act (as amended) | National CERT (ngCERT) | 72 h |
| EU GDPR Art. 33 | EU supervisory authority | 72 h after awareness |
| Merchant contract notice clause | The merchant | 24 h (sample contract) |

These clocks live in spreadsheets and people's heads. They start at different moments, depend on facts that change during the incident, and one missed filing can cost more than the outage.

## What Reportable does

- **Verdicts with reasons.** For each obligation: *reportable*, *not reportable* or *needs a human call*, with the facts that decided it and the evidence still missing. Unknown facts never become a guess.
- **Exact clocks.** Each deadline is computed from the right starting point (awareness, classification or the previous filing). The earliest limit wins, months are clamped, and overdue or late filings are shown, never hidden.
- **Drift detection.** When a fact changes after a person confirmed the verdicts (for example "personal data affected" goes from No to Yes), the affected verdicts reopen and their clocks start.
- **What-if simulation.** Try hypothetical facts without saving anything.
- **Open deadlines overview.** One page with every running or overdue deadline across all incidents, most urgent first, with owner and a Mark filed button.
- **Confluence filing pack.** One click builds a Confluence page per incident: verdicts, deadlines, the facts relied on, precedents considered, draft notices and the full decision history. It is linked from the Jira issue and versioned on every update.
- **Precedent.** Shows earlier similar incidents with confirmed decisions: what was decided then, the reason recorded, and what differs now.
- **Rovo agent and MCP tools.** Ask "What's due in the next 24 hours, and who owns it?" or "Have we seen an incident like this before?". The agent never computes deadlines itself; every answer comes from the same engine as the panel.

A person confirms every verdict. Reportable organises the decision; it does not make it.

## How it works

```
Jira issue ──► Reportable panel (UI Kit) ──► resolvers ──► rules engine (pure JS, 16 tests)
                                               │                │
Apps → Reportable (overview, settings) ────────┤                ├─ verdicts (tri-state rules)
                                               │                ├─ clocks (anchors, earliest limit)
Rovo agent / MCP ──► 6 read-only actions ──────┤                └─ drift (assumptions vs facts)
                                               │
                                     Forge KVS storage ──► Confluence filing pack (REST v2)
```

- **Rules engine** (`src/engine`): obligations are data (`obligations.js`) with conditions and deadline steps. `rules.js` evaluates conditions as true, false or unknown; `clock.js` computes deadlines; `drift.js` compares the facts a decision relied on with today's facts. No network and no AI, so it is fully testable.
- **Panel** (`jira:issuePanel`) and **home page** (`jira:globalPage`), both UI Kit.
- **Rovo** (`rovo:agent`, six GET `action` modules, `rovo:mcp`): `get-verdict`, `get-clocks`, `list-due`, `what-if`, `explain-obligation`, `find-precedents`.
- **Confluence**: pages created and updated with REST v2, linked back to the issue with a remote link.
- **Storage**: Forge KVS, one record per incident plus an index. Nothing leaves Atlassian.

## Rovo agent and MCP tools

| Tool | What it returns |
|---|---|
| `get-verdict` | Each obligation's verdict for an incident, the deciding facts, missing evidence and drift |
| `get-clocks` | Every notification deadline for an incident, with status and time remaining |
| `list-due` | All running or overdue deadlines across incidents within N hours, with owners |
| `what-if` | Verdicts and deadlines for a hypothetical incident (nothing saved) |
| `explain-obligation` | When a rule applies, who to notify, deadlines and citation |
| `find-precedents` | Earlier similar incidents: what was decided, the reason recorded, what differs now |

External agents can use the same tools through `https://mcp.atlassian.com/forge/<appId>` once a site admin enables it. See [`skills/reportable/SKILL.md`](skills/reportable/SKILL.md).

## Try it

**[Install Reportable](https://developer.atlassian.com/console/install/c2dceeac-a790-4696-97fd-345ead7a07c9?signature=AYABeIhCSU69PDNTuzOPH4CPAywAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB8soZmrav9A0%2FWgo56JHevgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDIgScBk3crtPVLh9SQIBEIA7dJTHWVq78b5aKSTlypJG6a%2BNzhkR6T%2BBeGh8zgrxRSvjWWUmmfrUrOVNFsyxSgdLdmANBv5F9psOtfAAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH9%2FMUqlW1Ili8G9aMj%2F4WLAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM5rlz8x34Tp6CXPO%2BAgEQgDtX8UR78rdEXAitJ0zXVoJ0%2BOeFiFxFBWJzSiFpkGJis7x3jXgCQWyVINGdDwOtjsyHwgao2lzK1YwxGQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAedOyrpwa8q0R7bpdxFmZdoAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwMUNN28aV5C9XAIPoCARCAOyFCauSWOSFh11HIfhFs0JK0bJ1M0yOETN30F9rQL3%2FCwz2KwgRi5yrU%2BnqVJZzFxyXSZ7SWnjNQTn5vAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKh224BOdscKvMnntkCWq0L%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIXLHP1nKtj9E88gUCw%2BhuNPb3hHo78tnifDut4rJdslDs%2BEBOI3itekYaGrz39BPLbtH8RXaqHBDRgFmw1nru9qXY%3D&product=jira&product=confluence)** (Jira and Confluence), then follow [TESTING.md](TESTING.md) for a 5-minute walkthrough with sample data.

## Develop

```bash
nvm use 24
npm install
npm test                       # rules engine tests
forge deploy -e development
forge install -s <your-site>.atlassian.net -p Jira -e development
forge install -s <your-site>.atlassian.net -p Confluence -e development
```

## Scope and limits

- The rules are **informational samples with citations**, written for a demo. They are not legal advice. A real deployment would load rules maintained by the firm's compliance team.
- The merchant contract is sample data.
- Rovo features need a Rovo-enabled site (for example the Codegeist development site from `forge site provision`).

## License

[MIT](LICENSE) © AbdulKabir Subair
