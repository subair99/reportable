// All open notification deadlines across incidents, most urgent first.
import api, { route } from '@forge/api';
import { assessIncident } from '../engine/index.js';
import { listIncidents, loadState, saveState } from '../core/store.js';

async function issueInfo(issueId) {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueId}?fields=summary,assignee`,
      { headers: { Accept: 'application/json' } });
    if (!res.ok) return null; // deleted, or not visible to this user
    const b = await res.json();
    return { key: b.key, summary: b.fields?.summary ?? '', owner: b.fields?.assignee?.displayName ?? 'Unassigned' };
  } catch (e) {
    return null;
  }
}

export async function overview() {
  const now = new Date();
  const incidents = await listIncidents();
  const rows = await Promise.all(incidents.map(async ({ issueId }) => {
    const state = await loadState(issueId);
    const a = assessIncident({ facts: state.facts, anchors: state.anchors, filings: state.filings,
      previousDecisions: state.decisions, now });
    const open = a.obligations.flatMap((o) => o.clocks
      .filter((c) => c.status === 'running' || c.status === 'overdue')
      .map((c) => ({ issueId, obligationId: o.obligationId, regime: o.obligation.regime,
        recipient: o.obligation.recipient, kind: o.obligation.kind, stepId: c.stepId, label: c.label,
        status: c.status, dueAt: c.dueAt })));
    if (!open.length) return [];
    const info = await issueInfo(issueId);
    return info ? open.map((r) => ({ ...r, issueKey: info.key, summary: info.summary, owner: info.owner })) : [];
  }));
  const items = rows.flat().sort((x, y) => Date.parse(x.dueAt) - Date.parse(y.dueAt));
  return {
    generatedAt: now.toISOString(),
    items,
    counts: {
      overdue: items.filter((i) => i.status === 'overdue').length,
      within24h: items.filter((i) => i.status !== 'overdue' && Date.parse(i.dueAt) - now.getTime() <= 86400000).length,
      total: items.length,
      incidents: new Set(items.map((i) => i.issueId)).size,
    },
  };
}

export async function markFiledFromOverview({ issueId, obligationId, stepId, accountId }) {
  const state = await loadState(issueId);
  state.filings[obligationId] = { ...(state.filings[obligationId] ?? {}), [stepId]: new Date().toISOString() };
  state.history = state.history ?? [];
  state.history.push({ at: new Date().toISOString(), by: accountId, action: 'filed', obligationId, stepId, via: 'from overview' });
  await saveState(issueId, state);
  return overview();
}

// Undo the latest filing of an obligation (only if no later step was filed after it).
export function undoFilingIn(state, { obligationId, stepId, accountId, via }) {
  const filings = state.filings?.[obligationId] ?? {};
  if (!filings[stepId]) throw new Error('That step is not marked filed.');
  const later = Object.entries(filings).filter(([id, at]) => id !== stepId && Date.parse(at) > Date.parse(filings[stepId]));
  if (later.length) throw new Error('Undo the later filing first.');
  delete filings[stepId];
  state.filings[obligationId] = filings;
  state.history = state.history ?? [];
  state.history.push({ at: new Date().toISOString(), by: accountId, action: 'unfiled', obligationId, stepId, ...(via ? { via } : {}) });
}

export async function undoFromOverview({ issueId, obligationId, stepId, accountId }) {
  const state = await loadState(issueId);
  undoFilingIn(state, { obligationId, stepId, accountId, via: 'from overview' });
  await saveState(issueId, state);
  return overview();
}
