import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OBLIGATIONS, assessIncident, evaluateObligation, computeClocks, detectDrift, VERDICT }
  from '../src/engine/index.js';
import { addMonthsUtc, escalationLevel } from '../src/engine/clock.js';

const ob = (id) => OBLIGATIONS.find((o) => o.id === id);
const BASE = {
  jurisdictions: ['NG', 'EU'], personalData: true, riskToRights: true, cyberIncident: true,
  doraMajor: true, contractServices: ['card-auth'], service: 'card-auth', customerImpact: true,
};

test('NDPA: all conditions true -> reportable', () => {
  assert.equal(evaluateObligation(ob('ndpa-s40-breach'), BASE).verdict, VERDICT.REPORTABLE);
});

test('NDPA: one mandatory condition false -> not reportable, and it decides', () => {
  const r = evaluateObligation(ob('ndpa-s40-breach'), { ...BASE, personalData: false });
  assert.equal(r.verdict, VERDICT.NOT_REPORTABLE);
  assert.deepEqual(r.decidedBy.map((c) => c.fact), ['personalData']);
});

test('NDPA: missing fact -> needs human, named as missing evidence', () => {
  const { riskToRights, ...facts } = BASE;
  const r = evaluateObligation(ob('ndpa-s40-breach'), facts);
  assert.equal(r.verdict, VERDICT.NEEDS_HUMAN);
  assert.deepEqual(r.missingEvidence, ['riskToRights']);
});

test('False beats unknown: one false condition decides even with gaps', () => {
  const r = evaluateObligation(ob('ndpa-s40-breach'), { jurisdictions: ['EU'] });
  assert.equal(r.verdict, VERDICT.NOT_REPORTABLE);
});

test('Contract: service must be in the contract list', () => {
  assert.equal(evaluateObligation(ob('sample-merchant-contract'), BASE).verdict, VERDICT.REPORTABLE);
  assert.equal(evaluateObligation(ob('sample-merchant-contract'), { ...BASE, service: 'marketing-site' }).verdict,
    VERDICT.NOT_REPORTABLE);
});

test('DORA initial: classification + 4h wins when it ends first', () => {
  const [initial] = computeClocks(ob('dora-major-ict'), {
    anchors: { awareness: '2026-12-08T01:00:00Z', classification: '2026-12-08T02:10:00Z' },
    now: '2026-12-08T03:00:00Z',
  });
  assert.equal(initial.dueAt, '2026-12-08T06:10:00.000Z');
  assert.equal(initial.bindingLimit.anchor, 'classification');
});

test('DORA initial: awareness + 24h wins when classification is late', () => {
  const [initial] = computeClocks(ob('dora-major-ict'), {
    anchors: { awareness: '2026-12-07T06:00:00Z', classification: '2026-12-08T04:00:00Z' },
    now: '2026-12-08T03:00:00Z',
  });
  assert.equal(initial.dueAt, '2026-12-08T06:00:00.000Z');
  assert.equal(initial.bindingLimit.anchor, 'awareness');
});

test('DORA follow-ups wait for the previous filing, then re-time from it', () => {
  const anchors = { awareness: '2026-12-08T01:00:00Z', classification: '2026-12-08T02:00:00Z' };
  const before = computeClocks(ob('dora-major-ict'), { anchors, now: '2026-12-08T03:00:00Z' });
  assert.equal(before[1].status, 'waiting');
  assert.equal(before[2].status, 'waiting');

  const after = computeClocks(ob('dora-major-ict'), {
    anchors, filings: { initial: '2026-12-08T05:30:00Z', intermediate: '2027-01-31T10:00:00Z' },
    now: '2026-12-08T06:00:00Z',
  });
  assert.equal(after[0].status, 'filed');
  assert.equal(after[1].dueAt, '2026-12-11T05:30:00.000Z'); // filed + 72h
  assert.equal(after[1].status, 'filed_late');
  assert.equal(after[2].dueAt, '2027-02-28T10:00:00.000Z'); // 31 Jan + 1 month, clamped
});

test('Overdue and late filing are shown, never hidden', () => {
  const [late] = computeClocks(ob('ndpa-s40-breach'), {
    anchors: { awareness: '2026-12-01T00:00:00Z' }, now: '2026-12-05T00:00:00Z',
  });
  assert.equal(late.status, 'overdue');
  assert.ok(late.msRemaining < 0);
});

test('No anchor yet -> waiting, not a made-up deadline', () => {
  const [c] = computeClocks(ob('ndpa-s40-breach'), { anchors: {}, now: '2026-12-08T00:00:00Z' });
  assert.equal(c.status, 'waiting');
  assert.equal(c.dueAt, null);
});

test('Escalation levels at 50/75/90 percent', () => {
  assert.deepEqual([0.49, 0.5, 0.75, 0.9].map(escalationLevel), [0, 1, 2, 3]);
});

test('Month arithmetic clamps to month end (leap year too)', () => {
  assert.equal(new Date(addMonthsUtc(Date.parse('2028-01-31T00:00:00Z'), 1)).toISOString(),
    '2028-02-29T00:00:00.000Z');
});

test('Drift: a changed assumption is reported', () => {
  assert.deepEqual(detectDrift({ personalData: false }, { personalData: true }),
    [{ fact: 'personalData', was: false, now: true }]);
  assert.deepEqual(detectDrift({ personalData: true }, { personalData: true }), []);
});

test('Drift re-opens an earlier "not reportable" NDPA verdict and starts its clock', () => {
  const first = assessIncident({
    facts: { ...BASE, personalData: false }, anchors: { awareness: '2026-12-08T01:52:00Z' },
    now: '2026-12-08T02:10:00Z',
  });
  const ndpa1 = first.obligations.find((o) => o.obligation.id === 'ndpa-s40-breach');
  assert.equal(ndpa1.verdict, VERDICT.NOT_REPORTABLE);
  assert.equal(ndpa1.clocks.length, 0);

  const second = assessIncident({
    facts: BASE, anchors: { awareness: '2026-12-08T01:52:00Z' }, now: '2026-12-08T02:30:00Z',
    previousDecisions: { 'ndpa-s40-breach': { verdict: ndpa1.verdict, assumptions: ndpa1.assumptions } },
  });
  const ndpa2 = second.obligations.find((o) => o.obligation.id === 'ndpa-s40-breach');
  assert.equal(ndpa2.verdict, VERDICT.REPORTABLE);
  assert.equal(ndpa2.reopened, true);
  assert.deepEqual(ndpa2.drift, [{ fact: 'personalData', was: false, now: true }]);
  assert.equal(ndpa2.clocks[0].dueAt, '2026-12-11T01:52:00.000Z');
});

test('What-if is flagged as a simulation', () => {
  assert.equal(assessIncident({ facts: BASE, whatIf: true }).whatIf, true);
});

test('Hero scenario: five clocks start for the BVN incident', () => {
  const res = assessIncident({
    facts: BASE, anchors: { awareness: '2026-12-08T01:52:00Z', classification: '2026-12-08T02:10:00Z' },
    now: '2026-12-08T02:15:00Z',
  });
  const reportable = res.obligations.filter((o) => o.verdict === VERDICT.REPORTABLE);
  assert.equal(reportable.length, 5);
  const running = reportable.flatMap((o) => o.clocks).filter((c) => c.status === 'running');
  assert.equal(running.length, 5); // DORA initial + NDPA + CERT + GDPR + contract
});
