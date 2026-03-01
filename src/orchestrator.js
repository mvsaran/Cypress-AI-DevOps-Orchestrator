'use strict';

const { runPlanner } = require('./agents/planner');
const { runAnalyzer } = require('./agents/analyzer');
const { runDecisionAgent } = require('./agents/decision');

/**
 * Main orchestrator: runs PLANNER → ANALYZER → DECISION AGENT in sequence.
 * @param {Object} input - The fully hydrated input object
 * @returns {Promise<Object>} - The full JSON result following the schema
 */
async function orchestrate(input) {
    // Step 1: PLANNER
    const plannerOutput = await runPlanner(input);

    // Step 2: ANALYZER
    const analyzerOutput = await runAnalyzer(input, plannerOutput);

    // Step 3: DECISION AGENT
    const decisionOutput = await runDecisionAgent(input, plannerOutput, analyzerOutput);

    return {
        meta: {
            orchestrated_at: new Date().toISOString(),
            repo: input.repo || 'unknown',
            branch: input.branch || 'unknown',
            commit_sha: input.commit_sha || 'unknown',
            ci_provider: input.ci_provider || 'unknown',
            ai_provider: process.env.AI_PROVIDER || 'rule_based',
            ai_model: process.env.AI_MODEL || 'gpt-4o'
        },
        input: {
            total_tests: input.total_tests,
            passed: input.passed,
            failed: input.failed,
            skipped: input.skipped,
            duration_seconds: input.duration_seconds
        },
        planner: plannerOutput,
        analyzer: analyzerOutput,
        decision_agent: decisionOutput
    };
}

module.exports = { orchestrate };
