// Drift: a stored verdict relied on facts (assumptions). If any assumption no
// longer matches the current facts, the verdict must be re-opened.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function detectDrift(assumptions, currentFacts) {
  return Object.entries(assumptions)
    .filter(([fact, was]) => currentFacts[fact] !== undefined && !same(was, currentFacts[fact]))
    .map(([fact, was]) => ({ fact, was, now: currentFacts[fact] }));
}
