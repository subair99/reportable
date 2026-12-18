import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { assessIncident, OBLIGATIONS } from '../engine/index.js';
import { loadState, saveState, deleteState, freshState, ensureIndexed, setTimeZone } from '../core/store.js';
import { listProjects, loadSample, removeSample, sampleStatus } from './sample.js';
import { filingSettings, setFilingSpace, generatePack } from './filing.js';
import { overview, markFiledFromOverview, undoFromOverview, undoFilingIn } from './overview.js';
import { findPrecedents } from '../core/precedent.js';

const resolver = new Resolver();

const issueOf = (req) => ({
  id: String(req.context?.extension?.issue?.id ?? ''),
  key: req.context?.extension?.issue?.key ?? null,
});
const accountOf = (req) => req.context?.accountId ?? null;

function log(state, accountId, action, detail = {}) {
  state.history = state.history ?? [];
  state.history.push({ at: new Date().toISOString(), by: accountId, action, ...detail });
}

// Plain text from Atlassian Document Format (for a short comment excerpt).
function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(adfText).join(' ');
}

// Evidence for the awareness time: issue created + earliest comment (read as the user).
async function evidenceFor(issueId) {
  try {
    const res = await api.asUser().requestJira(
      route`/rest/api/3/issue/${issueId}?fields=created,comment,summary`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) return { error: `Jira returned ${res.status}` };
    const body = await res.json();
    const comments = body.fields?.comment?.comments ?? [];
    const first = comments.slice().sort((a, b) => Date.parse(a.created) - Date.parse(b.created))[0];
    return {
      summary: body.fields?.summary ?? null,
      createdAt: body.fields?.created ? new Date(body.fields.created).toISOString() : null,
      firstComment: first ? {
        at: new Date(first.created).toISOString(),
        author: first.author?.displayName ?? 'Unknown',
        excerpt: adfText(first.body).replace(/\s+/g, ' ').trim().slice(0, 140),
      } : null,
    };
  } catch (e) {
    return { error: String(e?.message ?? e) };
  }
}

async function respond(issueId, state) {
  const assessment = assessIncident({
    facts: state.facts, anchors: state.anchors, filings: state.filings,
    previousDecisions: state.decisions, now: new Date(),
  });
  const precedents = await findPrecedents(issueId, state.facts).catch(() => []);
  return { state, assessment, evidence: await evidenceFor(issueId), precedents, obligationCount: OBLIGATIONS.length };
}

async function mutate(req, fn) {
  const issue = issueOf(req);
  const state = await loadState(issue.id);
  await fn(state);
  await saveState(issue.id, state, { issueKey: issue.key });
  return respond(issue.id, state);
}

resolver.define('getState', async (req) => {
  const issue = issueOf(req);
  await ensureIndexed(issue.id, issue.key);
  return respond(issue.id, await loadState(issue.id));
});

resolver.define('updateFacts', (req) => mutate(req, (state) => {
  const changes = req.payload?.facts ?? {};
  state.facts = { ...state.facts, ...changes };
  log(state, accountOf(req), 'facts', { changes });
}));

resolver.define('setAnchor', (req) => mutate(req, (state) => {
  const { name, at, source } = req.payload ?? {};
  if (!['awareness', 'classification'].includes(name)) throw new Error('Unknown anchor');
  state.anchors[name] = at ? new Date(at).toISOString() : new Date().toISOString();
  state.anchorSources[name] = source ?? 'manual';
  log(state, accountOf(req), 'anchor', { name, at: state.anchors[name], source: state.anchorSources[name] });
}));

// The human decision: freeze current verdicts and the facts they relied on.
resolver.define('confirmVerdicts', (req) => mutate(req, (state) => {
  const assessment = assessIncident({ facts: state.facts, anchors: state.anchors, filings: state.filings });
  const by = accountOf(req);
  const confirmedAt = new Date().toISOString();
  for (const o of assessment.obligations) {
    state.decisions[o.obligationId] = { verdict: o.verdict, assumptions: o.assumptions, confirmedAt, by };
  }
  log(state, by, 'confirm', { verdicts: assessment.obligations.map((o) => [o.obligationId, o.verdict]) });
}));

resolver.define('undoFiled', (req) => mutate(req, (state) => {
  const { obligationId, stepId } = req.payload ?? {};
  undoFilingIn(state, { obligationId, stepId, accountId: accountOf(req) });
}));

resolver.define('markFiled', (req) => mutate(req, (state) => {
  const { obligationId, stepId } = req.payload ?? {};
  state.filings[obligationId] = { ...(state.filings[obligationId] ?? {}), [stepId]: new Date().toISOString() };
  log(state, accountOf(req), 'filed', { obligationId, stepId });
}));

// Simulation: same engine, hypothetical facts, nothing saved.
resolver.define('whatIf', async (req) => {
  const state = await loadState(issueOf(req).id);
  const facts = { ...state.facts, ...(req.payload?.facts ?? {}) };
  const anchors = state.anchors.awareness ? state.anchors : { awareness: new Date().toISOString() };
  return { assessment: assessIncident({ facts, anchors, now: new Date(), whatIf: true }) };
});

resolver.define('resetIncident', async (req) => {
  const issue = issueOf(req);
  await deleteState(issue.id);
  return respond(issue.id, freshState());
});

resolver.define('rememberTimeZone', async (req) => {
  const tz = req.payload?.timeZone;
  if (tz) await setTimeZone(accountOf(req), tz);
  return { ok: true };
});

// ---- Confluence filing pack ----
resolver.define('generatePack', async (req) => {
  const issue = issueOf(req);
  await generatePack({ issueId: issue.id, issueKey: issue.key, accountId: accountOf(req) });
  return respond(issue.id, await loadState(issue.id));
});
resolver.define('filingSettings', async () => filingSettings());
resolver.define('setFilingSpace', async (req) => ({ current: await setFilingSpace(req.payload?.space) }));

// ---- All-incidents overview (global page) ----
resolver.define('overview', async () => overview());
resolver.define('overviewMarkFiled', async (req) => {
  const { issueId, obligationId, stepId } = req.payload ?? {};
  if (!issueId || !obligationId || !stepId) throw new Error('Missing deadline details');
  return markFiledFromOverview({ issueId: String(issueId), obligationId, stepId, accountId: accountOf(req) });
});

resolver.define('overviewUndoFiled', async (req) => {
  const { issueId, obligationId, stepId } = req.payload ?? {};
  if (!issueId || !obligationId || !stepId) throw new Error('Missing deadline details');
  return undoFromOverview({ issueId: String(issueId), obligationId, stepId, accountId: accountOf(req) });
});

// ---- Sample data (global page) ----
resolver.define('sampleStatus', async () => ({ registry: await sampleStatus() }));
resolver.define('listProjects', async () => ({ projects: await listProjects() }));
resolver.define('loadSample', async (req) => {
  const projectKey = req.payload?.projectKey;
  if (!projectKey) throw new Error('Choose a project first');
  return { registry: await loadSample(projectKey, accountOf(req)) };
});
resolver.define('removeSample', async () => ({ result: await removeSample(), registry: null }));

export const handler = resolver.getDefinitions();
