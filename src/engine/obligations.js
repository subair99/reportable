// Reportable obligations library (seed data).
// Every rule is an informational sample with a citation. Verify with counsel.
//
// Facts the rules read (missing = unknown):
//   jurisdictions: string[]   e.g. ['NG', 'EU']
//   personalData: boolean     personal data affected (e.g. BVN, card data)
//   riskToRights: boolean     breach likely to risk data subjects' rights
//   cyberIncident: boolean    a cyber threat or breach was detected
//   doraMajor: boolean        classified as a major ICT incident under DORA
//   contractServices: string[] services covered by the sample merchant contract
//   service: string           the affected service
//   customerImpact: boolean   customers of that service are affected

export const OBLIGATIONS = [
  {
    id: 'dora-major-ict',
    kind: 'regulatory',
    regime: 'DORA',
    recipient: 'EU competent authority',
    jurisdiction: 'EU',
    when: { all: [
      { fact: 'jurisdictions', includes: 'EU' },
      { fact: 'doraMajor', eq: true },
    ] },
    steps: [
      { id: 'initial', label: 'Initial notification',
        limits: [{ anchor: 'classification', hours: 4 }, { anchor: 'awareness', hours: 24 }] },
      { id: 'intermediate', label: 'Intermediate report',
        limits: [{ anchor: 'previous', hours: 72 }] },
      { id: 'final', label: 'Final report',
        limits: [{ anchor: 'previous', months: 1 }] },
    ],
    citation: 'https://www.eba.europa.eu/activities/single-rulebook/regulatory-activities/operational-resilience/joint-technical-standards-major-incident-reporting',
  },
  {
    id: 'ndpa-s40-breach',
    kind: 'regulatory',
    regime: 'NDPA 2023 s.40',
    recipient: 'Nigeria Data Protection Commission (NDPC)',
    jurisdiction: 'NG',
    when: { all: [
      { fact: 'jurisdictions', includes: 'NG' },
      { fact: 'personalData', eq: true },
      { fact: 'riskToRights', eq: true },
    ] },
    steps: [{ id: 'initial', label: 'Breach notification', limits: [{ anchor: 'awareness', hours: 72 }] }],
    citation: 'https://mondaq.com/nigeria/data-protection/1371660/data-breaches-compliance-obligations-under-the-nigerian-data-protection-act-2023',
  },
  {
    id: 'ng-cybercrimes-cert',
    kind: 'regulatory',
    regime: 'Cybercrimes Act (as amended)',
    recipient: 'National CERT (ngCERT)',
    jurisdiction: 'NG',
    when: { all: [
      { fact: 'jurisdictions', includes: 'NG' },
      { fact: 'cyberIncident', eq: true },
    ] },
    steps: [{ id: 'initial', label: 'Incident notification', limits: [{ anchor: 'awareness', hours: 72 }] }],
    citation: 'https://gpg-pdf.chambers.com/view/203792615/563/',
  },
  {
    id: 'gdpr-art33',
    kind: 'regulatory',
    regime: 'GDPR Art. 33',
    recipient: 'EU supervisory authority',
    jurisdiction: 'EU',
    when: { all: [
      { fact: 'jurisdictions', includes: 'EU' },
      { fact: 'personalData', eq: true },
      { fact: 'riskToRights', eq: true },
    ] },
    steps: [{ id: 'initial', label: 'Breach notification', limits: [{ anchor: 'awareness', hours: 72 }] }],
    citation: 'https://www.legiscope.com/blog/gdpr-data-breach-notification.html',
  },
  {
    id: 'sample-merchant-contract',
    kind: 'contractual',
    regime: 'Sample merchant contract (demo data)',
    recipient: 'Enterprise merchant',
    jurisdiction: null,
    when: { all: [
      { fact: 'contractServices', includesFact: 'service' },
      { fact: 'customerImpact', eq: true },
    ] },
    steps: [{ id: 'initial', label: 'Customer incident notice', limits: [{ anchor: 'awareness', hours: 24 }] }],
    citation: null,
  },
];
