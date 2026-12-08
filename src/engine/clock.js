// Deadline solver. All times are ISO-8601 strings or Date; output is ISO (UTC).
// due(step) = earliest of its limits, each counted from that limit's anchor.
// Anchors: 'awareness', 'classification', or 'previous' (when the previous step was filed).

const HOUR = 3600 * 1000;
const toMs = (t) => (t instanceof Date ? t.getTime() : Date.parse(t));
const iso = (ms) => new Date(ms).toISOString();

// Calendar months in UTC, clamped to the last day (31 Jan + 1 month = 28/29 Feb).
export function addMonthsUtc(ms, months) {
  const d = new Date(ms);
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1,
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.getTime();
}

function limitDue(limit, anchorMs) {
  if (anchorMs === null || Number.isNaN(anchorMs)) return null;
  if (limit.months) return addMonthsUtc(anchorMs, limit.months);
  return anchorMs + limit.hours * HOUR;
}

// anchors: { awareness, classification }   filings: { [stepId]: filedAt }   now: time
export function computeClocks(obligation, { anchors = {}, filings = {}, now = new Date() } = {}) {
  const nowMs = toMs(now);
  const out = [];
  let previousFiledMs = null;
  let previousExists = false;

  for (const step of obligation.steps) {
    const anchorMs = {
      awareness: anchors.awareness ? toMs(anchors.awareness) : null,
      classification: anchors.classification ? toMs(anchors.classification) : null,
      previous: previousFiledMs,
    };

    // A step after the first only starts once the previous step was filed.
    if (previousExists && previousFiledMs === null) {
      out.push({ stepId: step.id, label: step.label, status: 'waiting', dueAt: null, startedAt: null,
        reason: 'Starts when the previous report is filed' });
      previousExists = true;
      continue;
    }

    const candidates = step.limits
      .map((l) => ({ limit: l, start: anchorMs[l.anchor], due: limitDue(l, anchorMs[l.anchor]) }))
      .filter((c) => c.due !== null);

    if (!candidates.length) {
      out.push({ stepId: step.id, label: step.label, status: 'waiting', dueAt: null, startedAt: null,
        reason: 'No anchor time yet' });
      previousExists = true;
      previousFiledMs = null;
      continue;
    }

    const binding = candidates.reduce((a, b) => (b.due < a.due ? b : a));
    const filedMs = filings[step.id] ? toMs(filings[step.id]) : null;
    const span = binding.due - binding.start;
    const elapsed = Math.max(0, (filedMs ?? nowMs) - binding.start);
    const fraction = span > 0 ? elapsed / span : 1;

    let status;
    if (filedMs !== null) status = filedMs <= binding.due ? 'filed' : 'filed_late';
    else status = nowMs > binding.due ? 'overdue' : 'running';

    out.push({
      stepId: step.id,
      label: step.label,
      status,
      startedAt: iso(binding.start),
      dueAt: iso(binding.due),
      bindingLimit: binding.limit,
      filedAt: filedMs !== null ? iso(filedMs) : null,
      msRemaining: filedMs === null ? binding.due - nowMs : null,
      escalation: filedMs === null && status === 'running' ? escalationLevel(fraction) : null,
    });

    previousExists = true;
    previousFiledMs = filedMs;
  }
  return out;
}

// 50/75/90% of the window used triggers escalation levels 1/2/3.
export function escalationLevel(fraction) {
  if (fraction >= 0.9) return 3;
  if (fraction >= 0.75) return 2;
  if (fraction >= 0.5) return 1;
  return 0;
}
