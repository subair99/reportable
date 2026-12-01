import { requestTeamworkGraph } from '@forge/bridge';

const PREFIX = 'reportable'; // operation names: reportable_<purpose>

export function buildChecks({ cloudId, accountId, issueId, projectId }) {
  const issueAri = `ari:cloud:jira:${cloudId}:issue/${issueId}`;
  const spaceAri = `ari:cloud:jira:${cloudId}:project/${projectId}`;
  const userAri = `ari:cloud:identity::user/${accountId}`;
  return [
    { name: 'spaceWorkItems', purpose: 'Precedent: recent work items in this project',
      field: 'jiraSpaceWorkItems', arg: 'spaceAri', ari: spaceAri },
    { name: 'issueComments', purpose: 'Awareness evidence: comments on this issue (30 days)',
      field: 'jiraWorkItemComments', arg: 'id', ari: issueAri, extra: 'since: "P30D"' },
    { name: 'teamsBySpace', purpose: 'Owner: teams linked to this project',
      field: 'atlassianTeamsBySpace', arg: 'spaceAri', ari: spaceAri },
    { name: 'userTeams', purpose: 'Owner: teams the current user belongs to',
      field: 'atlassianUserInTeams', arg: 'userId', ari: userAri },
    { name: 'issueDeployments', purpose: 'Change context: deployments linked to this issue',
      field: 'jiraWorkItemLinkedExternalDeployments', arg: 'id', ari: issueAri },
  ];
}

function toQuery(c) {
  const extra = c.extra ? `, ${c.extra}` : '';
  return `query ${PREFIX}_${c.name}($ari: ID!) {
  ${c.field}(${c.arg}: $ari${extra}, first: 25) {
    edges { node { __typename } }
    pageInfo { hasNextPage }
  }
}`;
}

// Null-safe: the API can return edges whose node is null (filtered or hidden).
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
      const errs = (errors ?? []).map((e) => e?.message ?? JSON.stringify(e));
      // Good only when data exists AND no errors. "hidden" = edges came back but nodes were null.
      const status = errs.length || !conn ? 'error'
        : nodes.length ? 'data' : edges.length ? 'hidden' : 'empty';
      results.push({ ...base, status, count: nodes.length, edges: edges.length,
        types: [...new Set(nodes.map((n) => n.__typename))], errors: errs, ms: Date.now() - started });
    } catch (e) {
      results.push({ ...base, status: 'error', count: 0, edges: 0, types: [],
        errors: [String(e?.message ?? e)], ms: Date.now() - started });
    }
  }
  return results;
}

// ---- Schema discovery: ask the API which fields really exist ----
const TYPE_Q = `query ${PREFIX}_schemaType($n: String!) {
  __type(name: $n) {
    name kind
    possibleTypes { name }
    fields { name args { name } type { name kind ofType { name kind ofType { name kind ofType { name } } } } }
  }
}`;

const unwrap = (t) => { while (t && !t.name) t = t.ofType; return t?.name ?? null; };
const fieldType = (t, f) => unwrap(t?.fields?.find((x) => x.name === f)?.type);

async function typeInfo(name) {
  if (!name) return null;
  const { data, errors } = await requestTeamworkGraph(TYPE_Q, { n: name });
  if (errors?.length) throw new Error(errors.map((e) => e?.message).join('; '));
  return data?.__type ?? null;
}

export async function describeSchema(fields, extraTypes = []) {
  const out = [];
  let query;
  try {
    query = await typeInfo('Query');
  } catch (e) {
    return [{ field: '(introspection)', error: String(e?.message ?? e) }];
  }
  if (!query) return [{ field: '(introspection)', error: '__type(Query) returned null: introspection may be disabled' }];

  for (const field of fields) {
    try {
      const qf = query.fields?.find((x) => x.name === field);
      if (!qf) { out.push({ field, error: 'not found on the Query type' }); continue; }
      const conn = await typeInfo(unwrap(qf.type));
      const edge = await typeInfo(fieldType(conn, 'edges'));
      const nodeName = fieldType(edge, 'node');
      const node = await typeInfo(nodeName);
      out.push({ field, args: (qf.args ?? []).map((a) => a.name), nodeType: nodeName, nodeKind: node?.kind,
        possibleTypes: (node?.possibleTypes ?? []).map((p) => p.name),
        nodeFields: (node?.fields ?? []).map((f) => f.name) });
    } catch (e) {
      out.push({ field, error: String(e?.message ?? e) });
    }
  }
  for (const t of extraTypes) {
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
