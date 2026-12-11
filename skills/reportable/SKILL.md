---
name: reportable
description: Answer incident notification questions (is it reportable, to whom, by when, what is due soon) using the Reportable MCP tools for Jira. Use for DORA, NDPA, Nigeria Cybercrimes Act, GDPR Art. 33 and merchant-contract notice deadlines.
---

# Reportable

Reportable is an Atlassian Forge app for Jira. Its rules engine decides which notification obligations an
incident triggers and computes every deadline. These tools expose that engine to any agent connected to the
Reportable MCP server (`https://mcp.atlassian.com/forge/<appId>`) or to a Rovo Studio agent.

## Golden rule

Never compute, estimate or round a deadline or a verdict yourself. Call a tool and report what it returns.
Tool times are UTC (ISO 8601). Convert them to the user's time zone and always say how long remains.

## Tools

| Tool | Use when the user asks | Input |
|---|---|---|
| `get-verdict` | "Is CLSD-8 reportable?", "Why?", "What evidence is missing?" | `issueKey` (optional inside an issue) |
| `get-clocks` | "When is the DORA report due?", "What's filed?" | `issueKey` (optional inside an issue) |
| `list-due` | "What's due before 9am?", "Anything overdue?" | `withinHours` (default 24) |
| `what-if` | "What if card-auth leaked BVN data in NG and EU?" | `countries`, `service`, `personalData`, `riskToRights`, `cyberIncident`, `doraMajor`, `customerImpact` |
| `explain-obligation` | "How does the NDPA rule work?" | `obligation` (empty lists all) |
| `find-precedents` | "Have we seen this before?", "What did we decide last time?" | `issueKey` (optional inside an issue) |

## How to answer

1. Pick the tool from the table. For "before 9am", pass the hours from now until the next 09:00 in the user's time zone as `withinHours`.
2. Lead with the most urgent item: obligation, who to notify, due time, time remaining, owner.
3. Say "overdue" plainly when `minutesRemaining` is negative. Never hide a late filing.
4. For `verdict: needs_human`, list `missingEvidence` and suggest who can confirm it (DPO, security lead, incident manager).
5. If `reopenedBecause` is not empty, say which fact changed and that the verdict needs a person to confirm it again.
6. For `what-if`, say it is a simulation and nothing was saved.
7. Quote the `citation` when explaining why.
8. For precedents, state what was decided then, the reason recorded, and what differs now. A difference in a fact can mean a different verdict today.
9. End with: "Rules are informational samples; a person confirms every verdict."

## Example

User: What's due in the next 24 hours?

Call `list-due` with `withinHours: 24`, then answer:

> 2 notifications due in the next 24 hours:
> 1. **CLSD-8 · DORA initial notification** to the competent authority, due 22:41 WAT (3 h 58 min left). Owner: Mitch Davis.
> 2. **CLSD-8 · Merchant contract notice** to the merchant, due tomorrow 19:21 WAT (23 h 38 min left). Owner: Mitch Davis.
>
> Rules are informational samples; a person confirms every verdict.

## Limits

- The tools are read-only. Filing, confirming verdicts and editing facts happen in the Reportable panel in Jira.
- Only incidents opened in Reportable at least once appear in `list-due`.
- Results respect the caller's Jira permissions; an issue the caller cannot see is reported as not found.
