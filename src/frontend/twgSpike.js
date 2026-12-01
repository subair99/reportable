import { requestTeamworkGraph } from '@forge/bridge';

const PREFIX = 'reportable'; // operation names: reportable_<purpose>
const WORK_ITEM = '__typename ... on JiraWorkItem { id key summary createdAt resolvedAt webUrl }';

export function buildChecks({ cloudId, accountId, issueId, projectId }) {
  const issueAri = `ari:cloud:jira:${cloudId}:issue/${issueId}`;
  const spaceAri = `ari:cloud:jira:${cloudId}:project/${projectId}`;
  const userAri = `ari:cloud:identity::user/${accountId}`;
  return [
    { name: 'spaceWorkItems', purpose: 'Precedent: recent work items in this project',
      field: 'jiraSpaceWorkItems', arg: 'spaceAri', ari: spaceAri, node: WORK_ITEM },
    { name: 'assignedToMe', purpose: 'Indexing check: work items assigned to me',
      field: 'atlassianUserAssignedJiraWorkItems', arg: 'userId', ari: userAri, node: WORK_ITEM },
    { name: 'reportedByMe', purpose: 'Indexing check: work items I reported',
      field: 'atlassianUserReportedJiraWorkItems', arg: 'userId', ari: userAri, node: WORK_ITEM },
    { name: 'issueComments', purpose: 'Awareness evidence: comments on this issue (30 days)',
      field: 'jiraWorkItemComments', arg: 'id', ari: issueAri, extra: 'since: "P30D"', node: '__typename' },
    { name: 'teamsBySpace', purpose: 'Owner: teams linked to this project',
      field: 'atlassianTeamsBySpace', arg: 'spaceAri', ari: spaceAri, node: '__typename' },
  ];
}

function toQuery(c) {
  const extra = c.extra ? `, ${c.extra}` : '';
  return `query ${PREFIX}_${c.name}($ari: ID!) {
  ${c.field}(${c.arg}: $ari${extra}, first: 25) {
    edges { node { ${c.node} } }
    pageInfo { hasNextPage }
  }
}`;
}

const nodesOf = (conn) => (conn?.edges ?? []).filter(Boolean).map((e) => e.node).filter(Boolean);

export async function runChecks(ctx) {
  const results = [];
  for (const c of buildChecks(ctx)) {
    const started = Date.now();
    const base = { name: c.name, purpose: c.purpose, field: c.field, ari: c.ari };
    try {
      const { data, errors } = await requestTeamworkGraph(toQuery(c), { ari: c.ari });
      const conn = data?.[c.field];
      const edges = conn?.edges ?? [];
      const nodes = nodesOf(conn);
      const errs = [...new Set((errors ?? []).map((e) => e?.message ?? JSON.stringify(e)))];
      const status = !conn ? 'error'
        : nodes.length ? 'data' : edges.length ? 'hidden' : errs.length ? 'error' : 'empty';
      results.push({ ...base, status, count: nodes.length, edges: edges.length,
        types: [...new Set(nodes.map((n) => n.__typename))],
        sample: nodes.slice(0, 5), errors: errs, ms: Date.now() - started });
    } catch (e) {
      results.push({ ...base, status: 'error', count: 0, edges: 0, types: [], sample: [],
        errors: [String(e?.message ?? e)], ms: Date.now() - started });
    }
  }
  return results;
}

// ---- Schema discovery ----
const TYPE_Q = `query ${PREFIX}_schemaType($n: String!) {
  __type(name: $n) {
    name kind
    possibleTypes { name }
    fields { name args { name } type { name kind ofType { name kind ofType { name kind ofType { name } } } } }
  }
}`;

async function typeInfo(name) {
  if (!name) return null;
  const { data, errors } = await requestTeamworkGraph(TYPE_Q, { n: name });
  if (errors?.length) throw new Error(errors.map((e) => e?.message).join('; '));
  return data?.__type ?? null;
}

export async function describeTypes(names) {
  const out = [];
  for (const t of names) {
    try {
      const info = await typeInfo(t);
      out.push({ field: `type ${t}`, nodeType: t, nodeKind: info?.kind,
        possibleTypes: (info?.possibleTypes ?? []).map((p) => p.name),
        nodeFields: (info?.fields ?? []).map((f) => f.name) });
    } catch (e) {
      out.push({ field: `type ${t}`, error: String(e?.message ?? e) });
    }
  }
  return out;
}
