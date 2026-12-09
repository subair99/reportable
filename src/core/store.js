// Shared storage for incidents: used by the panel, the sample loader and the Rovo actions.
import { kvs } from '@forge/kvs';

const INDEX = 'incident-index';
export const keyFor = (issueId) => `incident-${issueId}`;

export const freshState = () => ({
  facts: { contractServices: ['card-auth', 'payments-api'] },
  anchors: {}, anchorSources: {}, filings: {}, decisions: {}, history: [],
});

export async function loadState(issueId) {
  return (await kvs.get(keyFor(issueId))) ?? freshState();
}

export async function saveState(issueId, state, meta = {}) {
  state.history = (state.history ?? []).slice(-50);
  if (meta.issueKey) state.issueKey = meta.issueKey;
  if (meta.summary) state.summary = meta.summary;
  await kvs.set(keyFor(issueId), state);
  await indexIncident(issueId, state.issueKey ?? meta.issueKey ?? null);
}

export async function deleteState(issueId) {
  await kvs.delete(keyFor(issueId));
  const index = (await kvs.get(INDEX)) ?? {};
  delete index[issueId];
  await kvs.set(INDEX, index);
}

async function indexIncident(issueId, issueKey) {
  const index = (await kvs.get(INDEX)) ?? {};
  if (index[issueId] === issueKey && issueKey) return;
  index[issueId] = issueKey;
  await kvs.set(INDEX, index);
}

// [{ issueId, issueKey }] for every incident Reportable has state for.
export async function listIncidents() {
  const index = (await kvs.get(INDEX)) ?? {};
  return Object.entries(index).map(([issueId, issueKey]) => ({ issueId, issueKey }));
}

// Incidents saved before the index existed: register them the first time their panel opens.
export async function ensureIndexed(issueId, issueKey) {
  if (!issueId || !issueKey) return;
  const state = await kvs.get(keyFor(issueId));
  if (!state) return;
  const index = (await kvs.get(INDEX)) ?? {};
  if (index[issueId] === issueKey) return;
  await saveState(issueId, state, { issueKey });
}

// Display time zone per user (from the browser), plus the last one seen on this site.
export async function setTimeZone(accountId, tz) {
  new Intl.DateTimeFormat('en-GB', { timeZone: tz }); // throws if invalid
  if (accountId) await kvs.set(`tz-${accountId}`, tz);
  await kvs.set('tz-last', tz);
}

export async function getTimeZone(accountId) {
  return (accountId && (await kvs.get(`tz-${accountId}`))) || null;
}

export async function getLastTimeZone() {
  return (await kvs.get('tz-last')) || null;
}
