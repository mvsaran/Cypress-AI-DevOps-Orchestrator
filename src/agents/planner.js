'use strict';

const { callAI } = require('../ai-provider');

/**
 * PLANNER AGENT
 * Decides what information is missing and what checks to perform.
 */
async function runPlanner(input) {
    const prompt = buildPlannerPrompt(input);
    return callAI(prompt, plannerRuleBased, input);
}

function buildPlannerPrompt(input) {
    return `You are the PLANNER agent in a Cypress CI/CD orchestration system.

Analyze the following CI run inputs and produce a JSON object with EXACTLY these keys:
{
  "missing_inputs": [],   // list of string descriptions of missing or placeholder data
  "checks_to_perform": [], // list of specific checks/assertions to verify
  "priorities": []         // list of prioritized investigation areas
}

Return ONLY valid JSON, no markdown, no explanation.

INPUT:
${JSON.stringify(input, null, 2)}`;
}

function plannerRuleBased(input) {
    const missing = [];
    const checks = [];
    const priorities = [];

    // Detect template placeholders or empty values
    const rawStr = JSON.stringify(input);
    const placeholders = rawStr.match(/\{\{[^}]+\}\}/g) || [];
    placeholders.forEach(p => missing.push(`Template placeholder not filled: ${p}`));

    if (!input.repo) missing.push('repo name is missing');
    if (!input.branch) missing.push('branch name is missing');
    if (!input.commit_sha) missing.push('commit SHA is missing');
    if (!input.base_url) missing.push('base_url is missing');
    if (!input.ci_provider) missing.push('ci_provider is missing');
    if (!input.git_diff || input.git_diff === '{{git_diff}}') missing.push('git_diff not provided — impacted test mapping will be skipped');
    if (!input.spec_list || input.spec_list.length === 0) missing.push('spec_list is empty — smart spec selection unavailable');

    const { total_tests = 0, passed = 0, failed = 0 } = input;
    const failureRate = total_tests > 0 ? (failed / total_tests) * 100 : 0;

    checks.push(`Verify all ${failed} failure(s) have complete error stacks and DOM snapshots`);
    checks.push(`Check if any failures match known_flaky_tests list: [${(input.known_flaky_tests || []).join(', ') || 'none'}]`);
    checks.push(`Confirm test duration (${input.duration_seconds}s) is within expected baseline`);
    checks.push(`Review network_failures in each failure block for API-level issues`);
    checks.push(`Cross-reference git changed_files with failing spec paths`);

    if (failureRate > 50) priorities.push('HIGH: Failure rate exceeds 50% — likely systemic issue or environment outage');
    if (failureRate > 0 && failureRate <= 50) priorities.push('MEDIUM: Investigate individual test failures for root cause');
    if ((input.known_flaky_tests || []).length > 0) priorities.push('MEDIUM: Review known-flaky tests — may inflate failure count');
    priorities.push('Analyze DOM snapshots and error stacks for each failure');
    priorities.push('Map changed files to spec coverage to identify impacted tests');
    if (!input.git_diff || input.git_diff === '{{git_diff}}') {
        priorities.push('LOW: No git diff — run smoke suite as fallback strategy');
    }

    return { missing_inputs: missing, checks_to_perform: checks, priorities };
}

module.exports = { runPlanner };
