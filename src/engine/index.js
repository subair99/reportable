// One engine for every surface (panel, cockpit, Rovo actions, MCP tools).
import { OBLIGATIONS } from './obligations.js';
import { evaluateObligation, VERDICT } from './rules.js';
import { computeClocks } from './clock.js';
import { detectDrift } from './drift.js';

export { OBLIGATIONS, VERDICT, evaluateObligation, computeClocks, detectDrift };

// Full assessment for one incident. `whatIf: true` marks a simulation (never saved).
export function assessIncident({ facts, anchors = {}, filings = {}, now = new Date(),
  obligations = OBLIGATIONS, previousDecisions = {}, whatIf = false }) {
  return {
    whatIf,
    assessedAt: new Date(now).toISOString(),
    obligations: obligations.map((o) => {
      const result = evaluateObligation(o, facts);
      const prev = previousDecisions[o.id];
      const drift = prev ? detectDrift(prev.assumptions ?? {}, facts) : [];
      return {
        obligation: { id: o.id, kind: o.kind, regime: o.regime, recipient: o.recipient, citation: o.citation },
        ...result,
        drift,
        reopened: Boolean(prev && drift.length && prev.verdict !== result.verdict),
        clocks: result.verdict === VERDICT.REPORTABLE
          ? computeClocks(o, { anchors, filings: filings[o.id] ?? {}, now })
          : [],
      };
    }),
  };
}
