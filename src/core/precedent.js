// Precedent: earlier incidents with confirmed decisions that look like this one.
// Deterministic matching on service, regions and facts; no AI involved.
import { OBLIGATIONS } from '../engine/index.js';
import { listIncidents, loadState } from './store.js';

const BOOLEAN = ['personalData', 'riskToRights', 'cyberIncident', 'doraMajor', 'customerImpact'];
export const PRECEDENT_FACT_LABEL = {
  service: 'Affected service',
  jurisdictions: 'Countries / regions',
  personalData: 'Personal data affected',
  riskToRights: "Likely risk to customers' rights",
  cyberIncident: 'Cyber incident detected',
  doraMajor: 'Major ICT incident under DORA',
  customerImpact: 'Customers of the service affected',
};
const show = (v) => (v === true ? 'Yes' : v === false ? 'No' : Array.isArray(v) ? (v.join(', ') || 'none') : v ?? 'Unknown');
const known = (v) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0);
const regimeOf = (id) => OBLIGATIONS.find((o) => o.id === id)?.regime ?? id;

function compare(now, then) {
  let score = 0;
  const same = [];
  const differs = [];
  if (known(now.service) && now.service === then.service) { score += 3; same.push('same service'); }
  else if (known(now.service) && known(then.service)) differs.push({ fact: 'service', then: then.service, now: now.service });

  const a = now.jurisdictions ?? [];
  const b = then.jurisdictions ?? [];
  const shared = a.filter((x) => b.includes(x));
  if (shared.length) {
    score += shared.length;
    same.push(shared.length === a.length && a.length === b.length ? 'same regions' : `shares ${shared.join(', ')}`);
  }
  if (a.length && b.length && (a.length !== b.length || shared.length !== a.length)) {
    differs.push({ fact: 'jurisdictions', then: b, now: a });
  }

  for (const f of BOOLEAN) {
    if (!known(now[f]) || !known(then[f])) continue;
    if (now[f] === then[f]) score += 1;
    else differs.push({ fact: f, then: then[f], now: now[f] });
  }
  return { score, same, differs };
}

// Returns up to `limit` precedents, most similar first. Needs a shared service or a strong fact match.
export async function findPrecedents(issueId, facts, { limit = 3, minScore = 4 } = {}) {
  const others = (await listIncidents()).filter((i) => String(i.issueId) !== String(issueId));
  const found = [];
  for (const { issueId: id, issueKey } of others) {
    const s = await loadState(id);
    const decisions = Object.entries(s.decisions ?? {});
    if (!decisions.length) continue; // only incidents a person has decided on
    const { score, same, differs } = compare(facts ?? {}, s.facts ?? {});
    const bothServices = known(facts?.service) && known(s.facts?.service);
    if (bothServices && facts.service !== s.facts.service) continue; // a different service is not a precedent
    if (score < minScore) continue;
    const confirmedAt = decisions.map(([, d]) => d.confirmedAt).filter(Boolean).sort()[0] ?? null;
    const reason = decisions.map(([, d]) => d.reason).find(Boolean) ?? null;
    found.push({
      issueId: String(id),
      issueKey: s.issueKey ?? issueKey,
      summary: s.summary ?? null,
      awareAt: s.anchors?.awareness ?? null,
      confirmedAt,
      score,
      same,
      reason,
      verdicts: decisions.map(([oid, d]) => ({ obligationId: oid, regime: regimeOf(oid), verdict: d.verdict })),
      verdictText: null,
      differs: differs.map((d) => ({ ...d, label: PRECEDENT_FACT_LABEL[d.fact] ?? d.fact,
        text: `${PRECEDENT_FACT_LABEL[d.fact] ?? d.fact}: ${show(d.then)} then, ${show(d.now)} now` })),
    });
  }
  for (const p of found) p.verdictText = verdictLine(p);
  return found.sort((x, y) => y.score - x.score || Date.parse(y.awareAt ?? 0) - Date.parse(x.awareAt ?? 0)).slice(0, limit);
}

// One-line summary of the earlier verdicts, e.g. "DORA reportable; NDPA 2023 s.40 not reportable".
export function verdictLine(p) {
  const word = (v) => (v === 'not_reportable' ? 'not reportable' : v === 'needs_human' ? 'needs a human call' : 'reportable');
  return p.verdicts.map((v) => `${v.regime} ${word(v.verdict)}`).join('; ');
}
