'use strict';

const { callAI } = require('../ai-provider');

const FAILURE_TYPES = ['ProductBug', 'TestBug', 'Environment', 'DataIssue', 'Flaky', 'Unknown'];
const OWNERS = ['dev', 'qa', 'devops'];

/**
 * ANALYZER AGENT
 * Performs root-cause analysis on each Cypress failure.
 */
async function runAnalyzer(input, plannerOutput) {
    const prompt = buildAnalyzerPrompt(input, plannerOutput);
    return callAI(prompt, analyzerRuleBased, input);
}

function buildAnalyzerPrompt(input, plannerOutput) {
    return `You are the ANALYZER agent in a Cypress CI/CD orchestration system.

You have the planner's assessment:
${JSON.stringify(plannerOutput, null, 2)}

Analyze each failure and return a JSON object with EXACTLY these keys:
{
  "failures": [
    {
      "test_name": "",
      "spec_file": "",
      "failure_type": "ProductBug | TestBug | Environment | DataIssue | Flaky | Unknown",
      "likely_root_cause": "",
      "evidence": [],
      "recommended_fix": "",
      "owner": "dev | qa | devops",
      "confidence_percent": 0
    }
  ],
  "overall_patterns": [],
  "risk_notes": []
}

Rules:
- failure_type must be exactly one of: ProductBug, TestBug, Environment, DataIssue, Flaky, Unknown
- owner must be exactly one of: dev, qa, devops
- confidence_percent must be integer 0-100
- IMPORTANT: Any error containing words like "CRITICAL", "BLOCKER", or "ECONNREFUSED" MUST be classified as a ProductBug with confidence >= 95.
- Return ONLY valid JSON

CYPRESS RUN INPUT:
${JSON.stringify(input, null, 2)}`;
}

function analyzerRuleBased(input) {
    const failures = (input.failures || []).map(f => analyzeOnefailure(f, input));

    const overall_patterns = detectPatterns(failures, input);
    const risk_notes = buildRiskNotes(failures, input);

    return { failures, overall_patterns, risk_notes };
}

function analyzeOnefailure(f, input) {
    const error = (f.error_stack || '').toLowerCase();
    const net = (f.network_failures || '').toLowerCase();
    const dom = (f.dom_snapshot || '').toLowerCase();
    const step = (f.failed_step || '').toLowerCase();
    const console_log = (f.console_log_excerpt || '').toLowerCase();
    const test_name = f.test_name || 'Unknown Test';
    const spec_file = f.spec_file || 'unknown.spec.cy.js';

    let failure_type = 'Unknown';
    let likely_root_cause = 'Unable to determine root cause from available data.';
    let recommended_fix = 'Collect full logs and re-run to gather more signal.';
    let owner = 'qa';
    let confidence_percent = 30;
    const evidence = [];

    // Flaky detection
    const knownFlaky = (input.known_flaky_tests || []);
    const isKnownFlaky = knownFlaky.some(ft => test_name.includes(ft) || ft.includes(test_name));
    const prevFailures = (input.previous_failures_summary || '').toLowerCase();
    const hasHistoricalFlakiness = prevFailures.includes('failed') && prevFailures.match(/\d+\s+time/);

    if (isKnownFlaky) {
        failure_type = 'Flaky';
        likely_root_cause = `Test "${test_name}" is on the known-flaky list — likely timing or async race condition.`;
        recommended_fix = 'Add cy.intercept() wait or increase timeout. Consider quarantining until fixed.';
        owner = 'qa';
        confidence_percent = 85;
        evidence.push(`Test is in known_flaky_tests: [${knownFlaky.join(', ')}]`);
    } else if (error.includes('critical') || error.includes('blocker') || error.includes('gateway timeout')) {
        failure_type = 'ProductBug';
        likely_root_cause = 'Critically labelled failure detected in test stack — likely a major regression or gateway failure.';
        recommended_fix = 'Immediate investigation required. Check gateway logs and recent infrastructure changes.';
        owner = 'dev';
        confidence_percent = 95;
        evidence.push(`Critical keyword detected in error stack: "${error.substring(0, 100)}"`);
    } else if (net.includes('failed') || net.includes('503') || net.includes('timeout') || net.includes('econnrefused')) {
        failure_type = 'Environment';
        likely_root_cause = 'Network request failed — API or backend service may be unavailable in CI environment.';
        recommended_fix = 'Check CI environment service health. Verify API mocks or stubs are correctly configured.';
        owner = 'devops';
        confidence_percent = 80;
        evidence.push(`network_failures: "${f.network_failures}"`);
    } else if (error.includes('cannot read') || error.includes('undefined') || error.includes('null') || error.includes('typeerror')) {
        failure_type = 'ProductBug';
        likely_root_cause = 'JavaScript TypeError in application code — likely null/undefined reference due to a recent code change.';
        recommended_fix = 'Review the recent commit diff for null-safety guards. Add optional chaining (?.) where needed.';
        owner = 'dev';
        confidence_percent = 75;
        evidence.push(`Error contains TypeError: "${error.substring(0, 120)}"`);
    } else if (error.includes('timed out') || error.includes('cy.get') || step.includes('get') || step.includes('find')) {
        const hasRecentUIChange = (input.changed_files || []).some(f => f.includes('.jsx') || f.includes('.tsx') || f.includes('.html') || f.includes('.vue'));
        if (hasRecentUIChange) {
            failure_type = 'TestBug';
            likely_root_cause = 'Cypress selector timed out — a UI component was likely refactored, changing its DOM structure or selector.';
            recommended_fix = 'Update Cypress selector to match the new DOM. Use data-cy attributes for stable targeting.';
            owner = 'qa';
            confidence_percent = 72;
            evidence.push('Changed files include UI components (.jsx/.tsx/.html/.vue)');
        } else {
            failure_type = 'Flaky';
            likely_root_cause = 'Cypress timed out waiting for element — possible render delay or async state issue.';
            recommended_fix = 'Add explicit cy.intercept() alias and cy.wait(). Increase defaultCommandTimeout if needed.';
            owner = 'qa';
            confidence_percent = 60;
        }
        evidence.push(`failed_step: "${f.failed_step}"`);
    } else if (error.includes('assertion') || error.includes('expected') || error.includes('assert')) {
        failure_type = 'ProductBug';
        likely_root_cause = 'Test assertion failed — the application returned an unexpected value, likely due to a regression.';
        recommended_fix = 'Compare expected vs actual in the error. Trace back through the commit introducing the change.';
        owner = 'dev';
        confidence_percent = 70;
        evidence.push(`Assertion error: "${error.substring(0, 120)}"`);
    } else if (error.includes('401') || error.includes('403') || error.includes('unauthorized') || error.includes('forbidden')) {
        failure_type = 'Environment';
        likely_root_cause = 'Authentication/authorization failure — API token or session may be expired in CI.';
        recommended_fix = 'Refresh API tokens/secrets in CI environment. Verify environment variables are correctly injected.';
        owner = 'devops';
        confidence_percent = 88;
        evidence.push(`Auth error in stack: "${error.substring(0, 80)}"`);
    } else if (error.includes('fixture') || error.includes('seed') || error.includes('database') || console_log.includes('no records')) {
        failure_type = 'DataIssue';
        likely_root_cause = 'Test data seed or fixture issue — the required test data may not have been seeded before the test ran.';
        recommended_fix = 'Ensure beforeEach() data setup runs correctly. Check fixture files and database seed scripts.';
        owner = 'qa';
        confidence_percent = 75;
        evidence.push('Error references fixture/seed/database');
    }

    if (hasHistoricalFlakiness && failure_type !== 'Flaky') {
        evidence.push(`Historical note: "${input.previous_failures_summary}"`);
        risk_notes_helper_ref = true;
    }

    if (f.screenshot_text) evidence.push(`Screenshot OCR: "${f.screenshot_text}"`);
    if (f.video_notes) evidence.push(`Video notes: "${f.video_notes}"`);

    return { test_name, spec_file, failure_type, likely_root_cause, evidence, recommended_fix, owner, confidence_percent };
}

let risk_notes_helper_ref = false;

function detectPatterns(failures, input) {
    const patterns = [];
    const types = failures.map(f => f.failure_type);

    const typeCount = types.reduce((acc, t) => { acc[t] = (acc[t] || 0) + 1; return acc; }, {});
    Object.entries(typeCount).forEach(([type, count]) => {
        if (count > 1) patterns.push(`Multiple ${type} failures (${count}) — investigate shared root cause`);
    });

    if (types.every(t => t === 'Environment')) patterns.push('All failures are Environment type — likely a CI infra or service outage');
    if (types.every(t => t === 'Flaky')) patterns.push('All failures are Flaky — consider quarantine strategy without blocking merge');
    if (types.includes('ProductBug') && types.includes('TestBug')) patterns.push('Mix of ProductBug and TestBug — separate fixes needed across dev and QA teams');

    const { total_tests = 0, failed = 0 } = input;
    if (total_tests > 0 && (failed / total_tests) > 0.5) patterns.push(`Failure rate is ${Math.round((failed / total_tests) * 100)}% — possible systemic regression or environment issue`);

    if (risk_notes_helper_ref) patterns.push('Historical flakiness detected in this test suite — adds uncertainty to analysis');

    return patterns.length > 0 ? patterns : ['No strong cross-failure patterns detected — failures appear isolated'];
}

function buildRiskNotes(failures, input) {
    const notes = [];
    const { total_tests = 0, failed = 0 } = input;

    if (failures.some(f => f.failure_type === 'ProductBug')) notes.push('ProductBug failures detected — DO NOT merge without resolution or explicit waiver');
    if (failures.some(f => f.failure_type === 'Environment')) notes.push('Environment failures may mask real ProductBug regressions — re-run after fixing CI infra');
    if (failures.some(f => f.confidence_percent > 80)) notes.push('High-confidence failure analysis available — prioritize recommended fixes');
    if ((input.known_flaky_tests || []).length > 3) notes.push('Large flaky test list — consider dedicated flakiness remediation sprint');
    if (failed === 0) notes.push('No failures reported — but validate skipped tests are not hiding failures');
    if (total_tests === 0) notes.push('total_tests is 0 — verify Cypress run actually executed');

    return notes;
}

module.exports = { runAnalyzer };
