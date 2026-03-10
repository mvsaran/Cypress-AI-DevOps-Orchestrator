'use strict';

const { callAI } = require('../ai-provider');

/**
 * DECISION AGENT
 * Makes CI/CD decisions: rerun, quarantine, block/allow merge.
 * Selects tests to run next. Drafts PR comment.
 */
async function runDecisionAgent(input, plannerOutput, analyzerOutput) {
    const prompt = buildDecisionPrompt(input, plannerOutput, analyzerOutput);
    return callAI(prompt, decisionRuleBased, { input, plannerOutput, analyzerOutput });
}

function buildDecisionPrompt(input, plannerOutput, analyzerOutput) {
    return `You are the DECISION AGENT in a Cypress CI/CD orchestration system.

Given the planner and analyzer outputs, make CI/CD decisions.

Return a JSON object with EXACTLY these keys:
{
  "ci_decision": "PASS | RERUN | QUARANTINE | BLOCK",
  "release_risk": "Low | Medium | High",
  "why": [],
  "actions": [
    {
      "action_type": "rerun_failed | run_smoke | run_impacted | open_bug | quarantine_test | notify_team | collect_artifacts",
      "details": ""
    }
  ],
  "test_selection": {
    "strategy": "all | failed_only | impacted_only | smoke_then_full",
    "impacted_specs": [],
    "reasoning": ""
  },
  "pr_comment": {
    "summary": "",
    "bullets": [],
    "next_steps": []
  }
}

Rules:
- ci_decision must be exactly one of: PASS, RERUN, QUARANTINE, BLOCK
- release_risk must be exactly one of: Low, Medium, High
- impacted_specs must only contain values from the provided spec_list
- pr_comment must be short and actionable (suitable for GitHub PR)
- IMPORTANT: If any ProductBug is detected in a critical spec (like smoke tests), the decision MUST be BLOCK.
- Return ONLY valid JSON

PLANNER OUTPUT:
${JSON.stringify(plannerOutput, null, 2)}

ANALYZER OUTPUT:
${JSON.stringify(analyzerOutput, null, 2)}

ORIGINAL INPUT:
${JSON.stringify(input, null, 2)}`;
}

function decisionRuleBased({ input, plannerOutput, analyzerOutput }) {
    const failures = analyzerOutput.failures || [];
    const { total_tests = 0, failed = 0, skipped = 0 } = input;
    const failureRate = total_tests > 0 ? (failed / total_tests) * 100 : 0;
    const specList = input.spec_list || [];
    const gitDiffAvailable = input.git_diff && !input.git_diff.includes('{{');
    const changedFiles = input.changed_files || [];

    // --- CI Decision Logic ---
    const hasProductBug = failures.some(f => f.failure_type === 'ProductBug');
    const hasHighConfidenceBug = failures.some(f => f.failure_type === 'ProductBug' && f.confidence_percent >= 75);
    const allFlaky = failures.length > 0 && failures.every(f => f.failure_type === 'Flaky');
    const allEnvironment = failures.length > 0 && failures.every(f => f.failure_type === 'Environment');
    const hasAuthIssue = failures.some(f => f.failure_type === 'Environment' && f.likely_root_cause.toLowerCase().includes('auth'));

    let ci_decision = 'PASS';
    let release_risk = 'Low';
    const why = [];
    const actions = [];

    if (failed === 0 && skipped === 0) {
        ci_decision = 'PASS';
        release_risk = 'Low';
        why.push('All tests passed with no failures or skips.');
    } else if (hasProductBug) {
        ci_decision = 'BLOCK';
        release_risk = 'High';
        why.push('ProductBug failure(s) detected — blocking merge to protect main branch.');
        why.push(`${failures.filter(f => f.failure_type === 'ProductBug').length} ProductBug failure(s) require developer investigation.`);
        actions.push({ action_type: 'open_bug', details: `Create bug tickets for: ${failures.filter(f => f.failure_type === 'ProductBug').map(f => f.test_name).join(', ')}` });
        actions.push({ action_type: 'notify_team', details: 'Alert dev team via Slack/Teams with failure analysis report' });
    } else if (allEnvironment || hasAuthIssue) {
        ci_decision = 'RERUN';
        release_risk = 'Medium';
        why.push('All failures are Environment/infrastructure related — not code regressions.');
        why.push('Rerunning after CI environment stabilization is recommended.');
        actions.push({ action_type: 'notify_team', details: 'Alert DevOps team about CI environment issue' });
        actions.push({ action_type: 'collect_artifacts', details: 'Collect CI logs, API gateway logs, and container health metrics' });
    } else if (allFlaky) {
        ci_decision = 'QUARANTINE';
        release_risk = 'Low';
        why.push('All failures are known-flaky tests — quarantining to prevent false merge blocks.');
        why.push('Merge is safe but flaky tests should be fixed in a follow-up ticket.');
        failures.forEach(f => {
            actions.push({ action_type: 'quarantine_test', details: `Quarantine: ${f.test_name} in ${f.spec_file}` });
        });
    } else if (hasProductBug && !hasHighConfidenceBug) {
        ci_decision = 'RERUN';
        release_risk = 'Medium';
        why.push('Possible ProductBug detected but with lower confidence — rerunning to confirm.');
        why.push('Mixed failure types suggest partial environment instability.');
        actions.push({ action_type: 'rerun_failed', details: 'Rerun only the failed specs to get a second signal' });
    } else if (failureRate > 0) {
        ci_decision = 'RERUN';
        release_risk = 'Medium';
        why.push(`Failure rate is ${failureRate.toFixed(0)}% — rerunning to distinguish flakiness from real bugs.`);
        actions.push({ action_type: 'rerun_failed', details: 'Rerun failed tests once before final decision' });
    }

    if (failed > 0) {
        actions.push({ action_type: 'collect_artifacts', details: 'Download Cypress screenshots, videos, and mochawesome report' });
    }
    if (actions.length === 0) {
        actions.push({ action_type: 'run_smoke', details: 'Run smoke suite to validate core flows before merge' });
    }

    // --- Test Selection ---
    let strategy = 'failed_only';
    let impacted_specs = [];
    let selection_reasoning = '';

    if (gitDiffAvailable && changedFiles.length > 0) {
        strategy = 'impacted_only';
        // Map changed files to likely spec files
        impacted_specs = specList.filter(spec => {
            return changedFiles.some(changed => {
                const changedBase = changed.replace(/\.(jsx?|tsx?|vue|html)$/, '');
                const specBase = spec.replace(/\.spec\.cy\.(js|ts)$/, '').replace(/.*\//, '');
                return changedBase.includes(specBase) || spec.toLowerCase().includes(specBase.toLowerCase());
            });
        });

        if (impacted_specs.length === 0) {
            strategy = 'smoke_then_full';
            selection_reasoning = 'Could not map changed files to specific specs — running smoke suite first, then full suite.';
        } else {
            selection_reasoning = `Mapped ${changedFiles.length} changed file(s) to ${impacted_specs.length} impacted spec(s).`;
        }
    } else if (failed === 0) {
        strategy = 'smoke_then_full';
        impacted_specs = specList.slice(0, Math.min(3, specList.length));
        selection_reasoning = 'No failures and no git diff — running smoke tests to validate core flows.';
    } else {
        strategy = 'failed_only';
        impacted_specs = [...new Set(failures.map(f => f.spec_file))].filter(s => specList.includes(s));
        selection_reasoning = `Targeting ${failures.length} failed spec(s) for re-execution.`;
    }

    // --- PR Comment ---
    const decisionEmoji = { PASS: '✅', RERUN: '🔄', QUARANTINE: '🚧', BLOCK: '🚫' }[ci_decision] || '❓';
    const riskEmoji = { Low: '🟢', Medium: '🟡', High: '🔴' }[release_risk];

    const pr_comment = {
        summary: `${decisionEmoji} CI Decision: **${ci_decision}** | ${riskEmoji} Release Risk: **${release_risk}** | ${failed}/${total_tests} tests failed`,
        bullets: [
            ...why,
            ...analyzerOutput.overall_patterns || [],
            ...(plannerOutput.missing_inputs || []).slice(0, 2).map(m => `⚠️ Missing: ${m}`)
        ].slice(0, 6),
        next_steps: actions.map(a => `${a.action_type.replace(/_/g, ' ')}: ${a.details}`).slice(0, 4)
    };

    return {
        ci_decision,
        release_risk,
        why,
        actions,
        test_selection: { strategy, impacted_specs, reasoning: selection_reasoning },
        pr_comment
    };
}

module.exports = { runDecisionAgent };
