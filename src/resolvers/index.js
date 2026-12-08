import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { assessIncident, OBLIGATIONS } from '../engine/index.js';
import { listProjects, loadSample, removeSample, sampleStatus } from './sample.js';

const resolver = new Resolver();

// Demo service profile: which services the sample merchant contract covers.
const DEFAULT_FACTS = { contractServices: ['card-auth', 'payments-api'] };
const freshState = () => ({
  facts: { ...DEFAULT_FACTS }, anchors: {}, anchorSources: {}, filings: {}, decisions: {}, history: [],
});

const keyFor = (issueId) => `incident-${issueId}`;
const issueIdOf = (req) => String(req.context?.extension?.issue?.id ?? '');
const accountOf = (req) => req.context?.accountId ?? null;

async function load(issueId) {
  return (await kvs.get(keyFor(issueId))) ?? freshState();
}

async function save(issueId, state) {
  state.history = (state.history ?? []).slice(-50);
  await kvs.set(keyFor(issueId), state);
}

function log(state, accountId, action, detail = {}) {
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
    const first = comments
      .slice()
      .sort((a, b) => Date.parse(a.created) - Date.parse(b.created))[0];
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
  return { state, assessment, evidence: await evidenceFor(issueId), obligationCount: OBLIGATIONS.length };
}

resolver.define('getState', async (req) => {
  const issueId = issueIdOf(req);
  return respond(issueId, await load(issueId));
});

resolver.define('updateFacts', async (req) => {
  const issueId = issueIdOf(req);
  const state = await load(issueId);
  const changes = req.payload?.facts ?? {};
  state.facts = { ...state.facts, ...changes };
  log(state, accountOf(req), 'facts', { changes });
  await save(issueId, state);
  return respond(issueId, state);
});

resolver.define('setAnchor', async (req) => {
  const issueId = issueIdOf(req);
  const { name, at, source } = req.payload ?? {};
  if (!['awareness', 'classification'].includes(name)) throw new Error('Unknown anchor');
  const state = await load(issueId);
  state.anchors[name] = at ? new Date(at).toISOString() : new Date().toISOString();
  state.anchorSources[name] = source ?? 'manual';
  log(state, accountOf(req), 'anchor', { name, at: state.anchors[name], source: state.anchorSources[name] });
  await save(issueId, state);
  return respond(issueId, state);
});

// The human decision: freeze current verdicts and the facts they relied on.
resolver.define('confirmVerdicts', async (req) => {
  const issueId = issueIdOf(req);
  const state = await load(issueId);
  const { assessment } = await respond(issueId, state);
  const by = accountOf(req);
  const confirmedAt = new Date().toISOString();
  for (const o of assessment.obligations) {
    state.decisions[o.obligationId] = { verdict: o.verdict, assumptions: o.assumptions, confirmedAt, by };
  }
  log(state, by, 'confirm', { verdicts: assessment.obligations.map((o) => [o.obligationId, o.verdict]) });
  await save(issueId, state);
  return respond(issueId, state);
});

resolver.define('markFiled', async (req) => {
  const issueId = issueIdOf(req);
  const { obligationId, stepId } = req.payload ?? {};
  const state = await load(issueId);
  state.filings[obligationId] = { ...(state.filings[obligationId] ?? {}), [stepId]: new Date().toISOString() };
  log(state, accountOf(req), 'filed', { obligationId, stepId });
  await save(issueId, state);
  return respond(issueId, state);
});

// Simulation: same engine, hypothetical facts, nothing saved.
resolver.define('whatIf', async (req) => {
  const issueId = issueIdOf(req);
  const state = await load(issueId);
  const facts = { ...state.facts, ...(req.payload?.facts ?? {}) };
  const anchors = state.anchors.awareness ? state.anchors : { awareness: new Date().toISOString() };
  return { assessment: assessIncident({ facts, anchors, now: new Date(), whatIf: true }) };
});

resolver.define('resetIncident', async (req) => {
  const issueId = issueIdOf(req);
  await kvs.delete(keyFor(issueId));
  return respond(issueId, freshState());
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

// Kept from the Teamwork Graph spike.
resolver.define('logSpike', ({ payload }) => {
  console.log('[reportable] TWG spike results:\n' + JSON.stringify(payload, null, 2));
  return { logged: true };
});

export const handler = resolver.getDefinitions();
