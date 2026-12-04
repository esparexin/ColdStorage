'use strict';

const VALID_CLASSIFICATIONS = [
  'ARCHITECTURAL DEFECT',
  'TECHNICAL DEBT',
  'SECURITY DEFECT',
  'BUSINESS LOGIC DEFECT',
  'INTENTIONAL BUSINESS LOGIC',
  'BUSINESS REQUIREMENT UNKNOWN',
  'LOCKED BUSINESS LOGIC',
];

const VALID_IMPACTS = ['NONE', 'POTENTIAL', 'CONFIRMED', 'UNKNOWN'];

function stripHtmlComments(text) {
  let out = String(text || '');
  while (true) {
    const start = out.indexOf('<!--');
    if (start === -1) break;
    const end = out.indexOf('-->', start + 4);
    if (end === -1) {
      out = out.slice(0, start);
      break;
    }
    out = out.slice(0, start) + out.slice(end + 3);
  }
  return out.replaceAll('-->', '');
}

function parseSections(body) {
  const clean = stripHtmlComments(body);
  const sections = new Map();
  const matches = [...clean.matchAll(/^##\s+(.+?)\s*$/gm)];
  for (let i = 0; i < matches.length; i += 1) {
    const title = matches[i][1].trim().toLowerCase();
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : clean.length;
    sections.set(title, clean.slice(start, end).trim());
  }
  return sections;
}

function extractField(sectionText, label) {
  if (!sectionText) return '';
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(?:^|\\n)[ \\t]*(?:-\\s*)?(?:\\*\\*)?${escaped}(?:\\*\\*)?[ \\t]*:[ \\t]*([^\\n]*)`, 'i');
  const m = sectionText.match(rx);
  return m ? m[1].trim() : '';
}

function hasMeaningfulText(value) {
  const normalized = String(value || '').trim();
  return normalized.length >= 3 && !/^[-_.]+$/.test(normalized);
}

function isNotApplicableValue(value) {
  return /^(?:n\/a|na|none|-)(?:\b|[\s\u2014\u2013-]|$)/i.test(String(value || '').trim());
}

function validatePrDeclarations(body, failures) {
  const cleanBody = stripHtmlComments(body).trim();
  if (cleanBody.length < 20) {
    failures.push('PR description is missing or too short (< 20 non-comment characters). Complete the canonical PR template.');
  }

  const sections = parseSections(body);
  const scopeText = sections.get('approved task scope') || '';
  const scopeVal = extractField(scopeText, 'Task / PR Scope') || scopeText;
  if (!hasMeaningfulText(scopeVal)) {
    failures.push('Missing required PR declaration: `## Approved Task Scope` (`Task / PR Scope`).');
  }

  const classText = sections.get('finding classification') || '';
  const classVal = extractField(classText, 'Classification') || classText;
  const matchedClasses = VALID_CLASSIFICATIONS.filter((c) => classVal.toUpperCase().includes(c));
  if (matchedClasses.length === 0) {
    failures.push(`Missing or invalid \`## Finding Classification\`. Must include one or more of: ${VALID_CLASSIFICATIONS.join(', ')}.`);
  }

  const impactText = sections.get('business behavior impact') || '';
  const impactRaw = (extractField(impactText, 'Impact') || impactText).trim().toUpperCase();
  const matchedImpacts = VALID_IMPACTS.filter((imp) => new RegExp(`\\b${imp}\\b`).test(impactRaw));
  const impact = matchedImpacts.length === 1 && VALID_IMPACTS.includes(impactRaw) ? impactRaw : null;
  if (!impact) {
    failures.push(`Missing or invalid \`## Business Behavior Impact\`. \`Impact\` must be strictly one of: ${VALID_IMPACTS.join(', ')}.`);
  }

  const beforeAfterText = sections.get('before-and-after behavior') || '';
  const beforeVal = extractField(beforeAfterText, 'Before');
  const afterVal = extractField(beforeAfterText, 'After');
  if (!hasMeaningfulText(beforeVal) || !hasMeaningfulText(afterVal)) {
    failures.push('Missing required `Before` or `After` behavior summary under `## Before-and-After Behavior`.');
  }

  const evidenceText = sections.get('business requirement evidence') || '';
  const evidenceVal = extractField(evidenceText, 'Evidence') || evidenceText;
  if (!hasMeaningfulText(evidenceVal)) {
    failures.push('Missing required `## Business Requirement Evidence` declaration.');
  } else if (impact && impact !== 'NONE' && isNotApplicableValue(evidenceVal)) {
    failures.push(`Business requirement evidence cannot be N/A when Business Behavior Impact is \`${impact}\`.`);
  }

  const verifyText = sections.get('verification results') || '';
  if (!hasMeaningfulText(extractField(verifyText, 'Checks Run'))) {
    failures.push('Missing required `Checks Run` under `## Verification Results`.');
  }
  if (!hasMeaningfulText(extractField(verifyText, 'Mocked vs Real Integration Testing'))) {
    failures.push('Missing required `Mocked vs Real Integration Testing` distinction under `## Verification Results`.');
  }
  const financialVerifyVal = extractField(verifyText, 'Financial & Historical Billing Verification');
  if (!hasMeaningfulText(financialVerifyVal)) {
    failures.push('Missing required `Financial & Historical Billing Verification` under `## Verification Results`.');
  }

  const approvalText = sections.get('approval & authorization references') || '';
  const implApprovalVal = extractField(approvalText, 'Owner Implementation Approval');
  const reqApprovalVal = extractField(approvalText, 'Business Requirement Approval');
  if (!hasMeaningfulText(implApprovalVal) || !hasMeaningfulText(reqApprovalVal)) {
    failures.push('Missing `Owner Implementation Approval` or `Business Requirement Approval` under `## Approval & Authorization References`.');
  } else if (impact && impact !== 'NONE' && isNotApplicableValue(reqApprovalVal)) {
    failures.push(`\`Business Requirement Approval\` cannot be N/A when Business Behavior Impact is \`${impact}\`.`);
  }
  if (
    !hasMeaningfulText(extractField(approvalText, 'Final Owner Acceptance')) ||
    !hasMeaningfulText(extractField(approvalText, 'Merge Authorization')) ||
    !hasMeaningfulText(extractField(approvalText, 'Deployment Authorization'))
  ) {
    failures.push('`## Approval & Authorization References` must explicitly distinguish `Final Owner Acceptance`, `Merge Authorization`, and `Deployment Authorization`.');
  }

  const risksText = sections.get('remaining risks & limitations') || '';
  if (!hasMeaningfulText(extractField(risksText, 'Risks / Limitations') || risksText)) {
    failures.push('Missing required `## Remaining Risks & Limitations` declaration.');
  }

  if (impact === 'NONE') {
    if (matchedClasses.includes('BUSINESS LOGIC DEFECT') || matchedClasses.includes('BUSINESS REQUIREMENT UNKNOWN')) {
      failures.push('Contradictory PR declaration: `Business Behavior Impact: NONE` conflicts with `BUSINESS LOGIC DEFECT` or `BUSINESS REQUIREMENT UNKNOWN`.');
    }
    if (/\b(?:behavior|calculation|formula|output)\s+(?:will\s+)?change(?:s|d)?\b/i.test(afterVal)) {
      failures.push('Contradictory PR declaration: `Impact: NONE` conflicts with `After` behavior stating behavioral changes.');
    }
  }

  return { cleanBody, impact, matchedClasses, financialVerifyVal };
}

module.exports = {
  VALID_CLASSIFICATIONS,
  VALID_IMPACTS,
  isNotApplicableValue,
  stripHtmlComments,
  validatePrDeclarations,
};
