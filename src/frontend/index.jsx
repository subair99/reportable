import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Checkbox, Heading, Inline, Lozenge, SectionMessage, Select, Stack, Text,
} from '@forge/react';
import { rememberTimeZone } from './timezone';
import { invoke, router } from '@forge/bridge';

// ---------- helpers ----------
const TRI = [
  { label: 'Unknown', value: 'unknown' },
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
];
const toTri = (v) => (v === true ? 'yes' : v === false ? 'no' : 'unknown');
const fromTri = (s) => (s === 'yes' ? true : s === 'no' ? false : null);
const triOption = (v) => TRI.find((o) => o.value === toTri(v));

const SERVICES = [
  { label: 'Unknown', value: '' },
  { label: 'Card Auth', value: 'card-auth' },
  { label: 'Payments API', value: 'payments-api' },
  { label: 'Marketing Site', value: 'marketing-site' },
];

const BOOLEAN_FACTS = [
  ['personalData', 'Personal data affected (e.g. BVN, card data)'],
  ['riskToRights', "Likely risk to customers' rights"],
  ['cyberIncident', 'Cyber threat or breach detected'],
  ['doraMajor', 'Major ICT incident under DORA'],
  ['customerImpact', 'Customers of the service affected'],
];

const FACT_LABEL = Object.fromEntries([
  ...BOOLEAN_FACTS,
  ['jurisdictions', 'Countries / regions'],
  ['service', 'Affected service'],
  ['contractServices', 'Services covered by the merchant contract'],
]);

const VERDICT_UI = {
  reportable: { label: 'Reportable', appearance: 'removed' },
  needs_human: { label: 'Needs a human call', appearance: 'moved' },
  not_reportable: { label: 'Not reportable', appearance: 'default' },
};

const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');

const show = (v) => {
  if (v === true) return 'Yes';
  if (v === false) return 'No';
  if (v === null || v === undefined) return 'Unknown';
  if (Array.isArray(v)) return v.join(', ') || 'none';
  return String(v);
};

function duration(ms) {
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86400000);
  const h = Math.floor((abs % 86400000) / 3600000);
  const m = Math.floor((abs % 3600000) / 60000);
  return [d && `${d}d`, (d || h) && `${h}h`, `${m}m`].filter(Boolean).join(' ');
}

function short(ms) {
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86400000);
  const h = Math.floor((abs % 86400000) / 3600000);
  const m = Math.floor((abs % 3600000) / 60000);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

function clockBadge(c, nowMs) {
  if (c.status === 'filed') return { appearance: 'success', text: 'Filed' };
  if (c.status === 'filed_late') return { appearance: 'removed', text: 'Filed late' };
  if (c.status === 'waiting') return { appearance: 'default', text: c.reason };
  const left = Date.parse(c.dueAt) - nowMs;
  if (left < 0) return { appearance: 'removed', text: `Overdue ${short(left)}` };
  return {
    appearance: c.escalation >= 2 ? 'removed' : c.escalation === 1 ? 'moved' : 'inprogress',
    text: `${short(left)} left`,
  };
}

function summarise(assessment, nowMs) {
  const counts = { reportable: 0, needs_human: 0, not_reportable: 0 };
  assessment.obligations.forEach((o) => { counts[o.verdict] += 1; });
  const open = assessment.obligations.flatMap((o) => o.clocks
    .filter((c) => c.status === 'running' || c.status === 'overdue')
    .map((c) => ({ regime: o.obligation.regime, label: c.label, due: Date.parse(c.dueAt) })));
  const next = open.sort((a, b) => a.due - b.due)[0];
  return { counts, next, nowMs };
}

// ---------- panel ----------
const App = () => {
  useEffect(() => { rememberTimeZone(); }, []);
  const [data, setData] = useState(null);
  const [sim, setSim] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [showFacts, setShowFacts] = useState(null); // null = decide from data
  const [confirming, setConfirming] = useState(null); // 'obligationId/stepId' awaiting confirmation

  const call = useCallback(async (name, payload) => {
    setBusy(true);
    setError(null);
    try {
      return await invoke(name, payload);
    } catch (e) {
      setError(String(e?.message ?? e));
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const refresh = useCallback(async (name = 'getState', payload) => {
    const res = await call(name, payload);
    if (res) setData(res);
  }, [call]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  if (error && !data) return <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>;
  if (!data) return <Text>Loading Reportable…</Text>;

  const { state, evidence } = data;
  const facts = sim ? sim.facts : state.facts;
  const assessment = sim ? sim.assessment : data.assessment;
  const factsSet = Object.keys(state.facts).filter((k) => k !== 'contractServices' && state.facts[k] !== null).length;
  const factsOpen = showFacts ?? (factsSet === 0 || Boolean(sim));

  const setFacts = async (changes) => {
    if (sim) {
      const next = { ...sim.facts, ...changes };
      const res = await call('whatIf', { facts: next });
      if (res) setSim({ facts: next, assessment: res.assessment });
    } else {
      await refresh('updateFacts', { facts: changes });
    }
  };

  const toggleJurisdiction = (code) => {
    const list = facts.jurisdictions ?? [];
    setFacts({ jurisdictions: list.includes(code) ? list.filter((c) => c !== code) : [...list, code] });
  };

  const startSim = async () => {
    const res = await call('whatIf', { facts: state.facts });
    if (res) setSim({ facts: { ...state.facts }, assessment: res.assessment });
  };

  const reopened = assessment.obligations.filter((o) => o.reopened);
  const unconfirmed = !sim && assessment.obligations.some(
    (o) => state.decisions[o.obligationId]?.verdict !== o.verdict);
  const lastConfirm = Object.values(state.decisions)[0];
  const { counts, next } = summarise(assessment, nowMs);
  const nextLeft = next ? next.due - nowMs : null;

  return (
    <Stack space="space.200">
      {sim && (
        <SectionMessage appearance="discovery" title="Simulation: nothing is saved">
          <Text>Change any fact below to see which clocks a failure would start.</Text>
          <Button onClick={() => setSim(null)}>Exit simulation</Button>
        </SectionMessage>
      )}
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}

      {/* ---- Summary: the answer first ---- */}
      <SectionMessage
        appearance={nextLeft !== null && nextLeft < 0 ? 'error' : counts.reportable ? 'warning' : 'information'}
        title={`${counts.reportable} reportable · ${counts.needs_human} need a call · ${counts.not_reportable} not reportable`}>
        <Text>
          {next
            ? `Next deadline: ${next.regime}, ${next.label}, ${nextLeft < 0 ? `overdue by ${duration(nextLeft)}` : `in ${duration(nextLeft)}`} (${when(new Date(next.due).toISOString())}).`
            : counts.reportable ? 'Set the awareness time to start the clocks.' : 'No clocks running.'}
        </Text>
      </SectionMessage>

      {reopened.length > 0 && (
        <SectionMessage appearance="warning" title="A confirmed verdict was reopened">
          {reopened.map((o) => (
            <Text key={o.obligationId}>
              {o.obligation.regime}: {o.drift.map((d) => `${FACT_LABEL[d.fact] ?? d.fact} changed ${show(d.was)} → ${show(d.now)}`).join('; ')}
            </Text>
          ))}
        </SectionMessage>
      )}

      {/* ---- Obligations ---- */}
      <Heading size="small">Obligations</Heading>
      {assessment.obligations.map((o) => {
        const ui = VERDICT_UI[o.verdict];
        return (
          <Stack key={o.obligationId} space="space.050">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={ui.appearance}>{ui.label}</Lozenge>
              <Text weight="bold">{o.obligation.regime}</Text>
              <Text>→ {o.obligation.recipient}</Text>
              {o.obligation.kind === 'contractual' && <Lozenge>contract</Lozenge>}
            </Inline>
            {o.verdict === 'not_reportable' && (
              <Text>Decided by: {o.decidedBy.map((c) => FACT_LABEL[c.fact] ?? c.fact).join(', ')}</Text>
            )}
            {o.missingEvidence.length > 0 && (
              <Text>Missing evidence: {o.missingEvidence.map((f) => FACT_LABEL[f] ?? f).join(', ')}</Text>
            )}
            {o.clocks.map((c) => {
              const b = clockBadge(c, nowMs);
              const canFile = !sim && (c.status === 'running' || c.status === 'overdue');
              const id = `${o.obligationId}/${c.stepId}`;
              // Only the most recent filing of an obligation can be undone, so a chain is never half-undone.
              const filedTimes = Object.values(state.filings?.[o.obligationId] ?? {}).map((t) => Date.parse(t));
              const canUndo = !sim && c.filedAt && Date.parse(c.filedAt) === Math.max(...filedTimes);
              return (
                <Stack key={c.stepId} space="space.0">
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Text>{c.label}</Text>
                    <Lozenge appearance={b.appearance}>{b.text}</Lozenge>
                    {canFile && confirming !== id && (
                      <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={() => setConfirming(id)}>
                        Mark filed
                      </Button>
                    )}
                    {canFile && confirming === id && (
                      <Inline space="space.050" alignBlock="center">
                        <Text size="small">Mark as filed?</Text>
                        <Button appearance="primary" spacing="compact" isDisabled={busy}
                          onClick={async () => { setConfirming(null); await refresh('markFiled', { obligationId: o.obligationId, stepId: c.stepId }); }}>
                          Yes, filed
                        </Button>
                        <Button appearance="subtle" spacing="compact" onClick={() => setConfirming(null)}>Cancel</Button>
                      </Inline>
                    )}
                    {canUndo && (
                      <Button appearance="subtle" spacing="compact" isDisabled={busy}
                        onClick={() => refresh('undoFiled', { obligationId: o.obligationId, stepId: c.stepId })}>
                        Undo
                      </Button>
                    )}
                  </Inline>
                  {c.dueAt && (
                    <Text size="small">
                      {c.filedAt ? `Filed ${when(c.filedAt)} · was due ${when(c.dueAt)}` : `Due ${when(c.dueAt)}`}
                    </Text>
                  )}
                </Stack>
              );
            })}
          </Stack>
        );
      })}

      {/* ---- Precedent ---- */}
      {!sim && (data.precedents ?? []).length > 0 && (
        <Stack space="space.100">
          <Heading size="small">Similar incidents</Heading>
          {data.precedents.map((p) => (
            <Stack key={p.issueId} space="space.0">
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Button appearance="link" spacing="compact" onClick={() => router.navigate(`/browse/${p.issueKey}`)}>{p.issueKey}</Button>
                <Text>{[p.awareAt && new Date(p.awareAt).toLocaleDateString([], { month: 'long', year: 'numeric' }), ...p.same].filter(Boolean).join(' · ')}</Text>
              </Inline>
              {p.summary && <Text size="small">{p.summary}</Text>}
              <Text size="small">Decided then: {p.verdictText}</Text>
              {p.reason && <Text size="small">Reason recorded: {p.reason}</Text>}
              <Text size="small">
                {p.differs.length
                  ? `What differs now: ${p.differs.map((d) => d.text).join('; ')}`
                  : 'No differences in the recorded facts: the same verdicts would be expected.'}
              </Text>
            </Stack>
          ))}
        </Stack>
      )}

      {/* ---- Actions ---- */}
      {!sim && (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Button appearance={unconfirmed ? 'primary' : 'default'} isDisabled={busy}
            onClick={() => refresh('confirmVerdicts')}>
            {unconfirmed ? 'Confirm verdicts' : 'Verdicts confirmed'}
          </Button>
          <Button isDisabled={busy} onClick={startSim}>What-if simulation</Button>
          {!unconfirmed && lastConfirm?.confirmedAt && (
            <Text size="small">Confirmed {when(lastConfirm.confirmedAt)}</Text>
          )}
        </Inline>
      )}

      {/* ---- Confluence filing pack ---- */}
      {!sim && (
        <Stack space="space.050">
          <Heading size="small">Filing pack</Heading>
          {state.filingPack ? (
            <Text size="small">
              Confluence page in {state.filingPack.spaceName}, version {state.filingPack.version}, updated {when(state.filingPack.updatedAt)}.
            </Text>
          ) : (
            <Text size="small">Creates a Confluence page with verdicts, deadlines, draft notices and the decision history, linked to this issue.</Text>
          )}
          <Inline space="space.100" shouldWrap>
            <Button appearance={state.filingPack ? 'default' : 'primary'} isDisabled={busy}
              onClick={() => refresh('generatePack')}>
              {busy ? 'Working…' : state.filingPack ? 'Update filing pack' : 'Create filing pack'}
            </Button>
            {state.filingPack?.url && (
              <Button appearance="link" onClick={() => router.open(state.filingPack.url)}>Open filing pack</Button>
            )}
          </Inline>
        </Stack>
      )}

      {/* ---- Clock start ---- */}
      <Heading size="small">When did the clocks start?</Heading>
      <Text>Awareness: {when(state.anchors.awareness)} ({state.anchorSources.awareness ?? 'not set'})</Text>
      <Text>DORA classification: {when(state.anchors.classification)} ({state.anchorSources.classification ?? 'not set'})</Text>
      {evidence?.firstComment && (
        <Text size="small">First comment {when(evidence.firstComment.at)} by {evidence.firstComment.author}: "{evidence.firstComment.excerpt}"</Text>
      )}
      {!sim && (
        <Inline space="space.100" shouldWrap>
          {evidence?.firstComment && (
            <Button isDisabled={busy} onClick={() => refresh('setAnchor',
              { name: 'awareness', at: evidence.firstComment.at, source: 'first comment' })}>
              Use first comment time
            </Button>
          )}
          <Button isDisabled={busy} onClick={() => refresh('setAnchor', { name: 'awareness', source: 'set now' })}>
            Aware now
          </Button>
          <Button isDisabled={busy} onClick={() => refresh('setAnchor', { name: 'classification', source: 'classified now' })}>
            Classified as major now
          </Button>
        </Inline>
      )}

      {/* ---- Facts (collapsible) ---- */}
      <Inline space="space.100" alignBlock="center">
        <Heading size="small">Incident facts</Heading>
        <Button appearance="subtle" spacing="compact" onClick={() => setShowFacts(!factsOpen)}>
          {factsOpen ? 'Hide' : `Edit (${factsSet} set)`}
        </Button>
      </Inline>
      {!factsOpen && (
        <Text size="small">
          {[`Regions: ${show(facts.jurisdictions)}`, `Service: ${show(facts.service)}`,
            ...BOOLEAN_FACTS.map(([k, l]) => `${l.split(' (')[0]}: ${show(facts[k])}`)].join(' · ')}
        </Text>
      )}
      {factsOpen && (
        <Stack space="space.150">
          <Inline space="space.200">
            <Checkbox label="Nigeria" isChecked={(facts.jurisdictions ?? []).includes('NG')}
              onChange={() => toggleJurisdiction('NG')} isDisabled={busy} />
            <Checkbox label="European Union" isChecked={(facts.jurisdictions ?? []).includes('EU')}
              onChange={() => toggleJurisdiction('EU')} isDisabled={busy} />
          </Inline>
          <Stack space="space.050">
            <Text>{FACT_LABEL.service}</Text>
            <Select options={SERVICES} isDisabled={busy}
              value={SERVICES.find((s) => s.value === (facts.service ?? '')) ?? SERVICES[0]}
              onChange={(opt) => setFacts({ service: opt?.value || null })} />
          </Stack>
          {BOOLEAN_FACTS.map(([key, label]) => (
            <Stack key={key} space="space.050">
              <Text>{label}</Text>
              <Select options={TRI} value={triOption(facts[key])} isDisabled={busy}
                onChange={(opt) => setFacts({ [key]: fromTri(opt?.value) })} />
            </Stack>
          ))}
        </Stack>
      )}

      {!sim && (
        <Inline space="space.100" alignBlock="center">
          <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={() => refresh('resetIncident')}>
            Reset this incident
          </Button>
          <Text size="small">Rules are informational samples with citations. A person confirms every verdict.</Text>
        </Inline>
      )}
    </Stack>
  );
};

ForgeReconciler.render(<App />);
