// Sample-data loader: builds a small fintech demo on any site, and removes it again.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { OBLIGATIONS, evaluateObligation } from '../engine/index.js';
import { saveState, deleteState } from '../core/store.js';

const REGISTRY = 'sample-registry';
const CONTRACT = ['card-auth', 'payments-api'];

async function jira(method, path, body) {
  const res = await api.asUser().requestJira(path, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = json?.errorMessages?.join('; ') || JSON.stringify(json?.errors ?? json) || res.statusText;
    throw new Error(`${method} failed (${res.status}): ${msg}`);
  }
  return json;
}

const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

export async function listProjects() {
  const page = await jira('GET', route`/rest/api/3/project/search?maxResults=50&orderBy=name`);
  const projects = (page?.values ?? []).map((p) => ({
    key: p.key, name: p.name, type: p.projectTypeKey,
  }));
  // Service-management spaces first: Reportable is built for JSM incidents.
  return projects.sort((a, b) => (a.type === 'service_desk' ? -1 : 0) - (b.type === 'service_desk' ? -1 : 0));
}

async function pickIssueType(projectKey) {
  const meta = await jira('GET', route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`);
  const types = (meta?.issueTypes ?? meta?.values ?? []).filter((t) => !t.subtask);
  if (!types.length) throw new Error(`No issue types available in ${projectKey}`);
  return types.find((t) => /incident/i.test(t.name))
    ?? types.find((t) => /task/i.test(t.name))
    ?? types[0];
}

async function createIssue(projectKey, issueTypeId, summary) {
  const created = await jira('POST', route`/rest/api/3/issue`, {
    fields: { project: { key: projectKey }, issuetype: { id: issueTypeId }, summary },
  });
  return { id: String(created.id), key: created.key, summary };
}

async function addComment(issueKey, text) {
  const c = await jira('POST', route`/rest/api/3/issue/${issueKey}/comment`, { body: adf(text) });
  return new Date(c.created).toISOString();
}

// Confirmed decisions for a set of facts, as if a person had signed them off.
function confirmed(facts, by, at, reason) {
  return Object.fromEntries(OBLIGATIONS.map((o) => {
    const r = evaluateObligation(o, facts);
    return [o.id, { verdict: r.verdict, assumptions: r.assumptions, confirmedAt: at, by, reason }];
  }));
}

function stateFor({ facts, anchors, anchorSources, decisions, note, by, filings = {} }) {
  return {
    facts, anchors, anchorSources, filings, decisions,
    history: [{ at: new Date().toISOString(), by, action: 'sample', note }],
    sample: true,
  };
}

export async function sampleStatus() {
  return (await kvs.get(REGISTRY)) ?? null;
}

export async function loadSample(projectKey, accountId) {
  if (await kvs.get(REGISTRY)) throw new Error('Sample data is already loaded. Remove it first.');
  const type = await pickIssueType(projectKey);
  const now = new Date();
  const iso = now.toISOString();
  const created = [];

  try {
    // 1. Precedent: an earlier card-auth incident ruled not reportable (no personal data).
    const pastAt = new Date(now.getTime() - 260 * 86400000);
    const pastMonth = pastAt.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
    const past = await createIssue(projectKey, type.id, `[Sample] Card auth latency spike (${pastMonth}): no customer data exposed`);
    created.push(past);
    await addComment(past.key, 'DPO review: logs checked, no personal data exposed. Not reportable under NDPA or GDPR.');
    const pastFacts = { jurisdictions: ['NG', 'EU'], service: 'card-auth', contractServices: CONTRACT,
      personalData: false, riskToRights: false, cyberIncident: false, doraMajor: false, customerImpact: true };
    await saveState(past.id, stateFor({
      facts: pastFacts,
      anchors: { awareness: pastAt.toISOString() },
      anchorSources: { awareness: 'sample data' },
      decisions: confirmed(pastFacts, accountId, iso, 'No personal data in logs (DPO review)'),
      filings: { 'sample-merchant-contract': { initial: new Date(now.getTime() - 259.6 * 86400000).toISOString() } },
      note: 'Precedent incident', by: accountId,
    }), { issueKey: past.key, summary: past.summary });

    // 2. Out-of-scope example: a marketing-site outage, nothing reportable.
    const quiet = await createIssue(projectKey, type.id, '[Sample] Marketing site outage: brochure pages down');
    created.push(quiet);
    const quietFacts = { jurisdictions: ['NG'], service: 'marketing-site', contractServices: CONTRACT,
      personalData: false, riskToRights: false, cyberIncident: false, doraMajor: false, customerImpact: false };
    await saveState(quiet.id, stateFor({
      facts: quietFacts,
      anchors: { awareness: new Date(now.getTime() - 3 * 3600000).toISOString() },
      anchorSources: { awareness: 'sample data' },
      decisions: confirmed(quietFacts, accountId, iso, 'Brochure site only; no customers or data affected'),
      note: 'Not-reportable example', by: accountId,
    }), { issueKey: quiet.key, summary: quiet.summary });

    // 3. Hero incident: confirmed with "no personal data", ready for the BVN drift moment.
    const hero = await createIssue(projectKey, type.id, '[Sample] Card auth errors: BVN values may be visible in auth logs');
    created.push(hero);
    const alertAt = await addComment(hero.key,
      'Alert fired: card-auth error rate up 40%. Engineer reports BVN values may be visible in auth logs. Investigating.');
    const heroFacts = { jurisdictions: ['NG', 'EU'], service: 'card-auth', contractServices: CONTRACT,
      personalData: false, riskToRights: true, cyberIncident: true, doraMajor: true, customerImpact: true };
    await saveState(hero.id, stateFor({
      facts: heroFacts,
      anchors: { awareness: alertAt, classification: iso },
      anchorSources: { awareness: 'first comment', classification: 'classified at triage' },
      decisions: confirmed(heroFacts, accountId, iso, 'Initial triage: BVN exposure not yet confirmed'),
      note: 'Hero incident', by: accountId,
    }), { issueKey: hero.key, summary: hero.summary });

    const registry = { projectKey, issueType: type.name, loadedAt: iso, by: accountId, issues: created, heroKey: hero.key };
    await kvs.set(REGISTRY, registry);
    return registry;
  } catch (e) {
    // Roll back anything half-created so the judge's site stays clean.
    await removeIssues(created);
    throw e;
  }
}

async function removeIssues(issues) {
  const failed = [];
  for (const i of issues) {
    try {
      await jira('DELETE', route`/rest/api/3/issue/${i.id}`);
    } catch (e) {
      failed.push({ key: i.key, error: String(e?.message ?? e) });
    }
    await deleteState(i.id);
  }
  return failed;
}

export async function removeSample() {
  const registry = await kvs.get(REGISTRY);
  if (!registry) return { removed: 0, failed: [] };
  const failed = await removeIssues(registry.issues ?? []);
  await kvs.delete(REGISTRY);
  return { removed: (registry.issues ?? []).length - failed.length, failed };
}
