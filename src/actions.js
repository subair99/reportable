// Rovo actions (also exposed as MCP tools). All read-only (GET).
// Verdicts and deadlines always come from the engine, never from the model.
import api, { route } from '@forge/api';
import { OBLIGATIONS, assessIncident } from './engine/index.js';
import { loadState, listIncidents } from './core/store.js';

const NOTE = 'Rules are informational samples with citations; a person confirms every verdict. Times are UTC (ISO 8601).';

const FACT_WORDS = {
  jurisdictions: 'the incident affects this country or region',
  personalData: 'personal data is affected (for example BVN or card data)',
  riskToRights: "the breach is likely to risk customers' rights",
  cyberIncident: 'a cyber threat or breach was detected',
  doraMajor: 'the incident is classified as a major ICT incident under DORA',
  contractServices: 'the affected service is covered by the merchant contract',
  service: 'the affected service is known',
  customerImpact: 'customers of the service are affected',
};

const bool = (v) => {
  if (v === true || v === false) return v;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (['true', 'yes', 'y', '1'].includes(s)) return true;
    if (['false', 'no', 'n', '0'].includes(s)) return false;
  }
  return null;
};

async function jiraGet(path) {
  for (const who of ['asUser', 'asApp']) {
    try {
      const res = await api[who]().requestJira(path, { headers: { Accept: 'application/json' } });
      if (res.ok) return res.json();
      if (res.status === 404) return null;
    } catch (e) {
      // try the next identity
    }
  }
  return null;
}

async function resolveIssue(payload) {
  const ref = String(payload?.issueKey ?? payload?.context?.jira?.issueKey ?? '').trim();
  if (!ref) return null;
  const issue = await jiraGet(route`/rest/api/3/issue/${ref}?fields=summary,assignee`);
  if (!issue) return { error: `Issue ${ref} was not found or is not visible to you.` };
  return {
    id: String(issue.id), key: issue.key, summary: issue.fields?.summary ?? '',
    owner: issue.fields?.assignee?.displayName ?? 'Unassigned',
  };
}

function assess(state, now = new Date()) {
  return assessIncident({
    facts: state.facts, anchors: state.anchors, filings: state.filings,
    previousDecisions: state.decisions, now,
  });
}

const minutesLeft = (dueAt, now) => Math.round((Date.parse(dueAt) - now.getTime()) / 60000);

function verdictView(o, state) {
  return {
    obligation: o.obligation.regime,
    notifies: o.obligation.recipient,
    kind: o.obligation.kind,
    verdict: o.verdict,
    because: o.verdict === 'not_reportable'
      ? o.decidedBy.map((c) => `not true that ${FACT_WORDS[c.fact] ?? c.fact}`)
      : o.decidedBy.map((c) => FACT_WORDS[c.fact] ?? c.fact),
    missingEvidence: o.missingEvidence.map((f) => FACT_WORDS[f] ?? f),
    confirmedByPerson: state.decisions?.[o.obligationId]?.verdict === o.verdict,
    reopenedBecause: o.reopened ? o.drift.map((d) => `${d.fact} changed from ${JSON.stringify(d.was)} to ${JSON.stringify(d.now)}`) : [],
    citation: o.obligation.citation,
  };
}

function clockView(o, c, now) {
  return {
    obligation: o.obligation.regime,
    notifies: o.obligation.recipient,
    step: c.label,
    status: c.status,
    dueAt: c.dueAt,
    minutesRemaining: c.dueAt && !c.filedAt ? minutesLeft(c.dueAt, now) : null,
    filedAt: c.filedAt ?? null,
    countedFrom: c.bindingLimit ? c.bindingLimit.anchor : null,
    note: c.reason ?? null,
  };
}

const noIssue = { error: 'Tell me which incident: give an issue key such as CLSD-8, or ask from inside the issue.' };

// ---------- get-verdict ----------
export async function getVerdict(payload) {
  const issue = await resolveIssue(payload);
  if (!issue) return noIssue;
  if (issue.error) return issue;
  const state = await loadState(issue.id);
  const a = assess(state);
  return {
    issue: issue.key, summary: issue.summary, owner: issue.owner,
    awarenessAt: state.anchors?.awareness ?? null,
    verdicts: a.obligations.map((o) => verdictView(o, state)),
    note: NOTE,
  };
}

// ---------- get-clocks ----------
export async function getClocks(payload) {
  const issue = await resolveIssue(payload);
  if (!issue) return noIssue;
  if (issue.error) return issue;
  const now = new Date();
  const state = await loadState(issue.id);
  const a = assess(state, now);
  return {
    issue: issue.key, summary: issue.summary, owner: issue.owner, now: now.toISOString(),
    awarenessAt: state.anchors?.awareness ?? null,
    classificationAt: state.anchors?.classification ?? null,
    clocks: a.obligations.flatMap((o) => o.clocks.map((c) => clockView(o, c, now))),
    note: NOTE,
  };
}

// ---------- list-due ----------
export async function listDue(payload) {
  const hours = Number(payload?.withinHours) > 0 ? Number(payload.withinHours) : 24;
  const now = new Date();
  const horizon = now.getTime() + hours * 3600000;
  const due = [];
  for (const { issueId, issueKey } of await listIncidents()) {
    const state = await loadState(issueId);
    const a = assess(state, now);
    const open = a.obligations.flatMap((o) => o.clocks
      .filter((c) => (c.status === 'running' || c.status === 'overdue') && Date.parse(c.dueAt) <= horizon)
      .map((c) => clockView(o, c, now)));
    if (!open.length) continue;
    const issue = await jiraGet(route`/rest/api/3/issue/${issueId}?fields=summary,assignee`);
    if (!issue) continue; // deleted or not visible to this user
    for (const c of open) {
      due.push({ issue: issue.key ?? issueKey, summary: issue.fields?.summary ?? '',
        owner: issue.fields?.assignee?.displayName ?? 'Unassigned', ...c });
    }
  }
  due.sort((x, y) => Date.parse(x.dueAt) - Date.parse(y.dueAt));
  return { now: now.toISOString(), withinHours: hours, count: due.length, due, note: NOTE };
}

// ---------- what-if ----------
export async function whatIf(payload) {
  const facts = {
    contractServices: ['card-auth', 'payments-api'],
    jurisdictions: String(payload?.countries ?? '').split(/[,\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean),
    service: payload?.service ? String(payload.service).trim().toLowerCase().replace(/\s+/g, '-') : null,
    personalData: bool(payload?.personalData),
    riskToRights: bool(payload?.riskToRights),
    cyberIncident: bool(payload?.cyberIncident),
    doraMajor: bool(payload?.doraMajor),
    customerImpact: bool(payload?.customerImpact),
  };
  const now = new Date();
  const a = assessIncident({ facts, anchors: { awareness: now.toISOString(), classification: now.toISOString() },
    now, whatIf: true });
  return {
    simulation: true,
    assumedAwarenessAt: now.toISOString(),
    factsUsed: facts,
    verdicts: a.obligations.map((o) => ({
      obligation: o.obligation.regime, notifies: o.obligation.recipient, verdict: o.verdict,
      missingEvidence: o.missingEvidence.map((f) => FACT_WORDS[f] ?? f),
      deadlines: o.clocks.filter((c) => c.dueAt).map((c) => ({ step: c.label, dueAt: c.dueAt,
        hoursFromAwareness: Math.round((Date.parse(c.dueAt) - now.getTime()) / 3600000) })),
    })),
    note: `Simulation only: nothing was saved. ${NOTE}`,
  };
}

// ---------- explain-obligation ----------
export async function explainObligation(payload) {
  const q = String(payload?.obligation ?? '').toLowerCase();
  const matches = OBLIGATIONS.filter((o) => !q || [o.id, o.regime, o.recipient].some((s) => s && s.toLowerCase().includes(q)));
  return {
    obligations: matches.map((o) => ({
      obligation: o.regime, kind: o.kind, notifies: o.recipient,
      reportableWhenAllTrue: o.when.all.map((c) => FACT_WORDS[c.fact] ?? c.fact)
        .map((w, i) => (o.when.all[i].includes ? `${w} (${o.when.all[i].includes})` : w)),
      deadlines: o.steps.map((s) => ({
        step: s.label,
        rule: s.limits.map((l) => `${l.months ? `${l.months} month(s)` : `${l.hours} hours`} after ${
          l.anchor === 'previous' ? 'the previous report is filed' : l.anchor}`).join(', or '),
        earliestWins: s.limits.length > 1,
      })),
      citation: o.citation,
    })),
    note: NOTE,
  };
}
