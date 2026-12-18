// Confluence filing pack: one page per incident with verdicts, deciding facts, deadlines,
// decision history and draft notices. Re-running updates the same page (new version).
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { assessIncident, OBLIGATIONS } from '../engine/index.js';
import { loadState, saveState, getTimeZone, getLastTimeZone } from '../core/store.js';
import { findPrecedents } from '../core/precedent.js';

const SPACE_KEY = 'filing-space';

const FACT_LABEL = {
  jurisdictions: 'Countries / regions',
  service: 'Affected service',
  contractServices: 'Services covered by the merchant contract',
  personalData: 'Personal data affected (e.g. BVN, card data)',
  riskToRights: "Likely risk to customers' rights",
  cyberIncident: 'Cyber incident detected',
  doraMajor: 'Major ICT incident under DORA',
  customerImpact: 'Customers of the service affected',
};
const VERDICT = {
  reportable: ['Red', 'REPORTABLE'],
  needs_human: ['Yellow', 'NEEDS A HUMAN CALL'],
  not_reportable: ['Grey', 'NOT REPORTABLE'],
};
const STATUS = {
  running: ['Blue', 'RUNNING'], overdue: ['Red', 'OVERDUE'], filed: ['Green', 'FILED'],
  filed_late: ['Yellow', 'FILED LATE'], waiting: ['Grey', 'WAITING'],
};

const cond = (c) => {
  const l = FACT_LABEL[c.fact] ?? c.fact;
  if ('includes' in c) return `${l} include ${c.includes}`;
  if ('includesFact' in c) return `${l} include the ${FACT_LABEL[c.includesFact]?.toLowerCase() ?? c.includesFact}`;
  if ('eq' in c) return c.eq === true ? l : `${l}: ${show(c.eq)}`;
  return l;
};
const cite = (c, label = 'Source') => (/^https?:\/\//.test(c ?? '')
  ? `<a href="${esc(c)}">${esc(label)}</a>` : esc(c || 'Sample contract clause (demo data)'));
const ruleOf = (id) => OBLIGATIONS.find((o) => o.id === id);
const regimeOf = (id) => ruleOf(id)?.regime ?? id;
const stepOf = (id, stepId) => ruleOf(id)?.steps.find((x) => x.id === stepId)?.label ?? stepId;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const show = (v) => (v === true ? 'Yes' : v === false ? 'No' : v == null ? 'Unknown'
  : Array.isArray(v) ? (v.join(', ') || 'none') : String(v));
const lozenge = ([colour, title]) =>
  `<ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${colour}</ac:parameter><ac:parameter ac:name="title">${esc(title)}</ac:parameter></ac:structured-macro>`;
const user = (id) => (id ? `<ac:link><ri:user ri:account-id="${esc(id)}" /></ac:link>` : 'Reportable');
const panel = (name, html) => `<ac:structured-macro ac:name="${name}"><ac:rich-text-body>${html}</ac:rich-text-body></ac:structured-macro>`;
const table = (head, rows) => `<table><tbody><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${
  rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

function fmt(iso, tz) {
  if (!iso) return '—';
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' }).formatToParts(new Date(iso));
  const g = (t) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('day')} ${g('month')} ${g('year')}, ${g('hour')}:${g('minute')} ${g('timeZoneName')}`;
}

async function confluence(method, path, body) {
  const res = await api.asUser().requestConfluence(path, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = json?.errors?.map((e) => e.title ?? e.detail).join('; ') || json?.message || res.statusText;
    const err = new Error(`Confluence ${method} failed (${res.status}): ${msg}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

// ---------- settings (home page) ----------
export async function filingSettings() {
  const current = (await kvs.get(SPACE_KEY)) ?? null;
  let spaces = [];
  let error = null;
  try {
    const res = await confluence('GET', route`/wiki/api/v2/spaces?limit=100&status=current`);
    spaces = (res?.results ?? [])
      .filter((s) => s.type !== 'personal')
      .map((s) => ({ id: String(s.id), key: s.key, name: s.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (e) {
    error = String(e.message ?? e);
  }
  return { current, spaces, error };
}

export async function setFilingSpace(space) {
  if (!space?.id) throw new Error('Choose a space');
  const value = { id: String(space.id), key: space.key, name: space.name };
  await kvs.set(SPACE_KEY, value);
  return value;
}

// ---------- page content ----------
function draftNotice(o, ctx) {
  const step = o.clocks.find((c) => c.status === 'running' || c.status === 'overdue') ?? o.clocks[0];
  // Only the facts this obligation's rule depends on.
  const rule = ruleOf(o.obligationId);
  const keys = [...new Set((rule?.when?.all ?? []).flatMap((c) => [c.fact, c.includesFact]).filter(Boolean))]
    .filter((k) => k !== 'contractServices');
  if (!keys.includes('service')) keys.unshift('service');
  const facts = keys.map((k) => `<li>${esc(FACT_LABEL[k] ?? k)}: ${esc(show(ctx.facts[k]))}</li>`).join('');
  const head = `<h3>${esc(o.obligation.regime)}: ${esc(step?.label ?? 'Notification')}</h3>
<p><strong>To:</strong> ${esc(o.obligation.recipient)}<br/>
<strong>Subject:</strong> ${esc(step?.label ?? 'Incident notification')}, ${esc(ctx.issueKey)}<br/>
<strong>Due:</strong> ${esc(fmt(step?.dueAt, ctx.tz))}</p>`;
  if (o.obligation.kind === 'contractual') {
    return `${head}
<p>Dear [merchant contact],</p>
<p>Under the incident-notice clause of our agreement, we are letting you know about an incident affecting
${esc(show(ctx.facts.service))}, a service we provide to you. We became aware of it on ${esc(fmt(ctx.anchors.awareness, ctx.tz))}.</p>
<p>What we know so far:</p><ul>${facts}</ul>
<p>Impact on your customers: [describe]. What we are doing: [describe]. Next update by: [time].</p>
<p>Contact: ${esc(ctx.owner)}, [email], [phone].</p>
<p><em>Basis: ${cite(o.obligation.citation)}</em></p>`;
  }
  return `${head}
<p>[Organisation name] notifies ${esc(o.obligation.recipient)} of an incident affecting ${esc(show(ctx.facts.service))}.
We became aware of it on ${esc(fmt(ctx.anchors.awareness, ctx.tz))}.</p>
<p>Facts relevant to this notification:</p><ul>${facts}</ul>
<p>Containment and next steps: [describe]. Contact: ${esc(ctx.owner)}, [email], [phone].</p>
<p><em>Basis: ${esc(o.obligation.regime)} (${cite(o.obligation.citation, 'source')})</em></p>`;
}

function buildPage({ issueKey, summary, owner, state, assessment, tz, generatedBy, precedents = [] }) {
  const ctx = { issueKey, owner, tz, facts: state.facts, anchors: state.anchors };
  const obs = assessment.obligations;
  const counts = obs.reduce((a, o) => ({ ...a, [o.verdict]: (a[o.verdict] ?? 0) + 1 }), {});
  const due = obs.flatMap((o) => o.clocks.filter((c) => c.status === 'running' || c.status === 'overdue')
    .map((c) => ({ o, c }))).sort((x, y) => Date.parse(x.c.dueAt) - Date.parse(y.c.dueAt));

  const overview = table(['Field', 'Value'], [
    ['Incident', `${esc(issueKey)}: ${esc(summary)}`],
    ['Owner', esc(owner)],
    ['Verdicts', `${counts.reportable ?? 0} reportable · ${counts.needs_human ?? 0} need a human call · ${counts.not_reportable ?? 0} not reportable`],
    ['Next deadline', due[0] ? `${esc(due[0].o.obligation.regime)}, ${esc(due[0].c.label)}: ${esc(fmt(due[0].c.dueAt, tz))} ${lozenge(STATUS[due[0].c.status])}` : 'None running'],
    ['Aware since', `${esc(fmt(state.anchors.awareness, tz))} (${esc(state.anchorSources?.awareness ?? 'not set')})`],
    ['Classified as major', `${esc(fmt(state.anchors.classification, tz))} (${esc(state.anchorSources?.classification ?? 'not set')})`],
    ['Generated', `${esc(fmt(new Date().toISOString(), tz))} by ${user(generatedBy)}`],
  ]);

  const obligations = table(['Obligation', 'Notify', 'Verdict', 'Why', 'Confirmed', 'Basis'], obs.map((o) => {
    const d = state.decisions?.[o.obligationId];
    const why = o.verdict === 'not_reportable'
      ? `Not met: ${o.decidedBy.map(cond).join(', ')}`
      : o.verdict === 'needs_human'
        ? `Missing: ${o.missingEvidence.map((f) => FACT_LABEL[f] ?? f).join(', ')}`
        : `All conditions met: ${o.decidedBy.map(cond).join('; ')}`;
    const reopened = o.reopened ? `<br/>${lozenge(['Yellow', 'REOPENED'])} ${o.drift.map((x) =>
      `${esc(FACT_LABEL[x.fact] ?? x.fact)} changed ${esc(show(x.was))} → ${esc(show(x.now))}`).join('; ')}` : '';
    const confirmed = d?.verdict === o.verdict ? `${esc(fmt(d.confirmedAt, tz))} by ${user(d.by)}` : 'Not yet confirmed';
    return [esc(o.obligation.regime), esc(o.obligation.recipient), lozenge(VERDICT[o.verdict]) + reopened,
      esc(why), confirmed, cite(o.obligation.citation)];
  }));

  const deadlines = table(['Obligation', 'Step', 'Status', 'Due', 'Filed', 'Counted from'],
    obs.filter((o) => o.clocks.length).flatMap((o) => o.clocks.map((c) => [
      esc(o.obligation.regime), esc(c.label), lozenge(STATUS[c.status] ?? ['Grey', c.status]),
      esc(c.dueAt ? fmt(c.dueAt, tz) : c.reason ?? '—'), esc(c.filedAt ? fmt(c.filedAt, tz) : '—'),
      esc(c.bindingLimit ? `${c.bindingLimit.anchor === 'previous' ? 'previous filing' : c.bindingLimit.anchor}${c.bindingLimit.hours ? ` + ${c.bindingLimit.hours} h` : ''}${c.bindingLimit.months ? ` + ${c.bindingLimit.months} month` : ''}` : '—'),
    ])));

  const facts = table(['Fact', 'Value'], Object.entries(FACT_LABEL).map(([k, l]) => [esc(l), esc(show(state.facts[k]))]));

  const describe = (h) => {
    if (h.action === 'facts') return `Facts changed: ${Object.entries(h.changes ?? {}).map(([k, v]) => `${FACT_LABEL[k] ?? k} → ${show(v)}`).join('; ')}`;
    if (h.action === 'anchor') return `${h.name === 'awareness' ? 'Awareness' : 'Classification'} time set to ${fmt(h.at, tz)} (${h.source})`;
    if (h.action === 'confirm') return `Verdicts confirmed: ${(h.verdicts ?? []).map(([id, v]) =>
      `${regimeOf(id)} ${v === 'not_reportable' ? 'not reportable' : v === 'needs_human' ? 'needs a human call' : 'reportable'}`).join('; ')}`;
    if (h.action === 'filed') return `Marked filed: ${regimeOf(h.obligationId)}, ${stepOf(h.obligationId, h.stepId)}${h.via ? ` (${h.via})` : ''}`;
    if (h.action === 'unfiled') return `Filing undone: ${regimeOf(h.obligationId)}, ${stepOf(h.obligationId, h.stepId)}${h.via ? ` (${h.via})` : ''}`;
    if (h.action === 'sample') return 'Sample incident created';
    if (h.action === 'pack') return `Filing pack ${h.updated ? 'updated' : 'created'}`;
    return h.note ?? h.action;
  };
  const history = table(['When', 'Who', 'What'], (state.history ?? []).slice(-30).reverse()
    .map((h) => [esc(fmt(h.at, tz)), user(h.by), esc(describe(h))]));

  const precedentHtml = precedents.length
    ? table(['Incident', 'When', 'Why similar', 'Decided then', 'Reason recorded', 'What differs now'], precedents.map((p) => [
      esc(`${p.issueKey}${p.summary ? `: ${p.summary}` : ''}`), esc(fmt(p.awareAt, tz)), esc(p.same.join(', ')),
      esc(p.verdictText), esc(p.reason ?? '—'), esc(p.differs.length ? p.differs.map((d) => d.text).join('; ') : 'No differences in recorded facts'),
    ]))
    : '<p>No similar incidents with confirmed decisions were found.</p>';

  const reportable = obs.filter((o) => o.verdict === 'reportable');
  return `${panel('info', `<p>Prepared by Reportable from Jira issue ${esc(issueKey)}. Rules are informational samples with citations; a person confirms every verdict. Review every draft before sending.</p>`)}
<h2>Overview</h2>${overview}
<h2>Obligations and verdicts</h2>${obligations}
<h2>Deadlines</h2>${deadlines}
<h2>Facts relied on</h2>${facts}
<h2>Precedents considered</h2>${precedentHtml}
<h2>Draft notices</h2>${reportable.length ? reportable.map((o) => draftNotice(o, ctx)).join('') : '<p>No reportable obligations.</p>'}
<h2>Decision history</h2>${history}`;
}

// ---------- create or update ----------
export async function generatePack({ issueId, issueKey, accountId }) {
  const space = await kvs.get(SPACE_KEY);
  if (!space) throw new Error('Choose a filing space first: Apps → Reportable → Filing space.');

  const issueRes = await api.asUser().requestJira(route`/rest/api/3/issue/${issueId}?fields=summary,assignee`,
    { headers: { Accept: 'application/json' } });
  if (!issueRes.ok) throw new Error(`Could not read the issue (${issueRes.status})`);
  const issue = await issueRes.json();
  const key = issue.key ?? issueKey;
  const owner = issue.fields?.assignee?.displayName ?? 'Unassigned';

  const state = await loadState(issueId);
  const tz = (await getTimeZone(accountId)) ?? (await getLastTimeZone()) ?? 'UTC';
  const existing = state.filingPack;
  state.history = state.history ?? [];
  state.history.push({ at: new Date().toISOString(), by: accountId, action: 'pack', updated: Boolean(existing?.pageId) });
  const assessment = assessIncident({ facts: state.facts, anchors: state.anchors, filings: state.filings,
    previousDecisions: state.decisions, now: new Date() });
  const title = `Reportable filing pack: ${key}`;
  const body = { representation: 'storage',
    value: buildPage({ issueKey: key, summary: issue.fields?.summary ?? '', owner, state, assessment, tz, generatedBy: accountId,
      precedents: await findPrecedents(issueId, state.facts).catch(() => []) }) };

  let page = null;
  if (existing?.pageId && existing.spaceId === space.id) {
    try {
      const current = await confluence('GET', route`/wiki/api/v2/pages/${existing.pageId}`);
      page = await confluence('PUT', route`/wiki/api/v2/pages/${existing.pageId}`, {
        id: existing.pageId, status: 'current', title, body,
        version: { number: (current?.version?.number ?? 1) + 1, message: 'Updated by Reportable' },
      });
    } catch (e) {
      if (e.status !== 404) throw e; // page deleted: create a new one below
    }
  }
  if (!page) {
    page = await confluence('POST', route`/wiki/api/v2/pages`, { spaceId: space.id, status: 'current', title, body });
  }

  const url = `${page._links?.base ?? ''}${page._links?.webui ?? ''}`;
  // Link the page from the Jira issue (same globalId updates the existing link).
  await api.asUser().requestJira(route`/rest/api/3/issue/${issueId}/remotelink`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      globalId: `reportable-pack-${issueId}`,
      relationship: 'Filing pack',
      object: { url, title, summary: 'Verdicts, deadlines, draft notices and decision history' },
    }),
  }).catch(() => null);

  state.filingPack = { pageId: String(page.id), spaceId: space.id, spaceName: space.name, url,
    version: page.version?.number ?? 1, updatedAt: new Date().toISOString(), by: accountId };
  await saveState(issueId, state, { issueKey: key });
  return state.filingPack;
}
