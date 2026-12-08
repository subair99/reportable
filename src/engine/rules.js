// Tri-state rule evaluation: true, false or null (unknown).
// A fact that is missing makes its condition unknown, never false.

const isMissing = (v) => v === undefined || v === null;

export function evalCondition(cond, facts) {
  const value = facts[cond.fact];
  if (isMissing(value)) return null;
  if ('eq' in cond) return value === cond.eq;
  if ('includes' in cond) return Array.isArray(value) && value.includes(cond.includes);
  if ('includesFact' in cond) {
    const other = facts[cond.includesFact];
    if (isMissing(other)) return null;
    return Array.isArray(value) && value.includes(other);
  }
  throw new Error(`Unknown condition shape for fact "${cond.fact}"`);
}

export const VERDICT = {
  REPORTABLE: 'reportable',
  NOT_REPORTABLE: 'not_reportable',
  NEEDS_HUMAN: 'needs_human',
};

// Every condition in `all` is mandatory: one false decides "not reportable";
// all true decides "reportable"; otherwise a human must decide.
export function evaluateObligation(obligation, facts) {
  const results = obligation.when.all.map((cond) => ({ cond, result: evalCondition(cond, facts) }));
  const failed = results.filter((r) => r.result === false);
  const unknown = results.filter((r) => r.result === null);

  let verdict;
  if (failed.length) verdict = VERDICT.NOT_REPORTABLE;
  else if (unknown.length) verdict = VERDICT.NEEDS_HUMAN;
  else verdict = VERDICT.REPORTABLE;

  const factsUsed = [...new Set(results.flatMap(({ cond }) =>
    cond.includesFact ? [cond.fact, cond.includesFact] : [cond.fact]))];

  return {
    obligationId: obligation.id,
    verdict,
    decidedBy: failed.length ? failed.map((r) => r.cond) : results.map((r) => r.cond),
    missingEvidence: [...new Set(unknown.flatMap(({ cond }) =>
      [cond.fact, cond.includesFact].filter((f) => f && isMissing(facts[f]))))],
    // Assumptions = the facts this verdict relied on, frozen at decision time.
    assumptions: Object.fromEntries(factsUsed.filter((f) => !isMissing(facts[f])).map((f) => [f, facts[f]])),
  };
}

export function evaluateAll(obligations, facts) {
  return obligations.map((o) => evaluateObligation(o, facts));
}
