import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Checkbox, Heading, Inline, Lozenge, SectionMessage, Select, Stack, Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

// ---------- small helpers ----------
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

const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—');

function duration(ms) {
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86400000);
  const h = Math.floor((abs % 86400000) / 3600000);
  const m = Math.floor((abs % 3600000) / 60000);
  return [d && `${d}d`, (d || h) && `${h}h`, `${m}m`].filter(Boolean).join(' ');
}

function clockBadge(c, nowMs) {
  if (c.status === 'filed') return { appearance: 'success', text: `Filed ${when(c.filedAt)}` };
  if (c.status === 'filed_late') return { appearance: 'removed', text: `Filed late ${when(c.filedAt)}` };
  if (c.status === 'waiting') return { appearance: 'default', text: c.reason };
  const left = Date.parse(c.dueAt) - nowMs;
  if (left < 0) return { appearance: 'removed', text: `Overdue by ${duration(left)}` };
  return { appearance: c.escalation >= 2 ? 'removed' : c.escalation === 1 ? 'moved' : 'inprogress',
    text: `Due in ${duration(left)}` };
}

// ---------- panel ----------
const App = () => {
  const [data, setData] = useState(null);
  const [sim, setSim] = useState(null); // { facts, assessment } while simulating
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());

  const call = useCallback(async (name, payload) => {
    setBusy(true);
    setError(null);
    try {
      const res = await invoke(name, payload);
      return res;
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

  return (
    <Stack space="space.200">
      {sim && (
        <SectionMessage appearance="discovery" title="Simulation: nothing is saved">
          <Text>Change any fact to see which clocks a failure would start.</Text>
          <Button onClick={() => setSim(null)}>Exit simulation</Button>
        </SectionMessage>
      )}
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}

      {reopened.length > 0 && (
        <SectionMessage appearance="warning" title="A confirmed verdict was reopened">
          {reopened.map((o) => (
            <Text key={o.obligationId}>
              {o.obligation.regime}: {o.drift.map((d) => `${FACT_LABEL[d.fact] ?? d.fact} changed from ${JSON.stringify(d.was)} to ${JSON.stringify(d.now)}`).join('; ')}
            </Text>
          ))}
        </SectionMessage>
      )}

      {/* ---- Facts ---- */}
      <Heading size="small">Incident facts</Heading>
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

      {/* ---- Awareness ---- */}
      <Heading size="small">When did the clocks start?</Heading>
      <Text>Awareness: {when(state.anchors.awareness)} ({state.anchorSources.awareness ?? 'not set'})</Text>
      <Text>DORA classification: {when(state.anchors.classification)} ({state.anchorSources.classification ?? 'not set'})</Text>
      {evidence?.firstComment && (
        <Text>First comment {when(evidence.firstComment.at)} by {evidence.firstComment.author}: "{evidence.firstComment.excerpt}"</Text>
      )}
      {!sim && (
        <Inline space="space.100" shouldWrap>
          <Button isDisabled={busy} onClick={() => refresh('setAnchor', { name: 'awareness', source: 'set now' })}>
            Aware now
          </Button>
          {evidence?.firstComment && (
            <Button isDisabled={busy} onClick={() => refresh('setAnchor',
              { name: 'awareness', at: evidence.firstComment.at, source: 'first comment' })}>
              Use first comment time
            </Button>
          )}
          {evidence?.createdAt && (
            <Button isDisabled={busy} onClick={() => refresh('setAnchor',
              { name: 'awareness', at: evidence.createdAt, source: 'issue created' })}>
              Use issue created time
            </Button>
          )}
          <Button isDisabled={busy} onClick={() => refresh('setAnchor', { name: 'classification', source: 'classified now' })}>
            Classified as major now
          </Button>
        </Inline>
      )}

      {/* ---- Verdicts and clocks ---- */}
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
              return (
                <Inline key={c.stepId} space="space.100" alignBlock="center" shouldWrap>
                  <Text>{c.label}</Text>
                  <Lozenge appearance={b.appearance}>{b.text}</Lozenge>
                  {c.dueAt && <Text>due {when(c.dueAt)}</Text>}
                  {!sim && (c.status === 'running' || c.status === 'overdue') && (
                    <Button appearance="subtle" isDisabled={busy}
                      onClick={() => refresh('markFiled', { obligationId: o.obligationId, stepId: c.stepId })}>
                      Mark as filed
                    </Button>
                  )}
                </Inline>
              );
            })}
          </Stack>
        );
      })}

      {/* ---- Actions ---- */}
      {!sim && (
        <Inline space="space.100" shouldWrap>
          <Button appearance={unconfirmed ? 'primary' : 'default'} isDisabled={busy}
            onClick={() => refresh('confirmVerdicts')}>
            {unconfirmed ? 'Confirm verdicts' : 'Verdicts confirmed'}
          </Button>
          <Button isDisabled={busy} onClick={startSim}>What-if simulation</Button>
          <Button appearance="subtle" isDisabled={busy} onClick={() => refresh('resetIncident')}>
            Reset (demo)
          </Button>
        </Inline>
      )}
      <Text>Rules are informational samples with citations. A human confirms every verdict.</Text>
    </Stack>
  );
};

ForgeReconciler.render(<App />);
