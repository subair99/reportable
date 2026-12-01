import { requestTeamworkGraph } from '@forge/bridge';

const PREFIX = 'reportable'; // operation names: reportable_<purpose>

// One check per curated query. Each runs alone so one failure can't hide the rest.
export function buildChecks({ cloudId, accountId, issueId, projectId }) {
  const issueAri = `ari:cloud:jira:${cloudId}:issue/${issueId}`;
  const spaceAri = `ari:cloud:jira:${cloudId}:project/${projectId}`;
  const userAri = `ari:cloud:identity::user/${accountId}`;

  return [
    {
      name: 'spaceWorkItems',
      purpose: 'Precedent: recent work items in this project',
      field: 'jiraSpaceWorkItems', arg: 'spaceAri', ari: spaceAri,
      node: '__typename ... on JiraWorkItem { id title }',
    },
    {
      name: 'issueComments',
      purpose: 'Awareness evidence: comments on this issue (30 days)',
      field: 'jiraWorkItemComments', arg: 'id', ari: issueAri, extra: 'since: "P30D"',
      node: '__typename',
    },
    {
      name: 'teamsBySpace',
      purpose: 'Owner: teams linked to this project',
      field: 'atlassianTeamsBySpace', arg: 'spaceAri', ari: spaceAri,
      node: '__typename',
    },
    {
      name: 'userTeams',
      purpose: 'Owner: teams the current user belongs to',
      field: 'atlassianUserInTeams', arg: 'userId', ari: userAri,
      node: '__typename',
    },
    {
      name: 'issueDeployments',
      purpose: 'Change context: deployments linked to this issue',
      field: 'jiraWorkItemLinkedExternalDeployments', arg: 'id', ari: issueAri,
      node: '__typename',
    },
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

export async function runChecks(ctx) {
  const results = [];
  for (const c of buildChecks(ctx)) {
    const started = Date.now();
    const base = { name: c.name, purpose: c.purpose, field: c.field, ari: c.ari };
    try {
      const { data, errors } = await requestTeamworkGraph(toQuery(c), { ari: c.ari });
      const conn = data?.[c.field];
      const edges = conn?.edges ?? [];
      const errs = (errors ?? []).map((e) => e?.message ?? JSON.stringify(e));
      // A call is good only when it has data AND no errors (HTTP 200 can hide failures).
      const status = errs.length || !conn ? 'error' : edges.length ? 'data' : 'empty';
      results.push({
        ...base, status, count: edges.length,
        types: [...new Set(edges.map((e) => e?.node?.__typename))],
        sample: edges.slice(0, 3).map((e) => e.node),
        errors: errs, ms: Date.now() - started,
      });
    } catch (e) {
      results.push({
        ...base, status: 'error', count: 0, types: [], sample: [],
        errors: [String(e?.message ?? e)], ms: Date.now() - started,
      });
    }
  }
  return results;
}
