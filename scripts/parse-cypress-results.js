'use strict';
/**
 * parse-cypress-results.js
 *
 * Converts Cypress Node API results object into the Orchestrator input schema.
 */

function parseCypressResults(cypressResult, options = {}) {
    const {
        repo = 'local/shopai-demo',
        branch = process.env.BRANCH || 'main',
        ciProvider = 'Local CLI',
        baseUrl = 'http://localhost:4000',
        commitSha = process.env.COMMIT_SHA || 'local-run-' + Date.now(),
        prTitle = 'Local Cypress Run',
        prDesc = 'Automated pipeline triggered from run-pipeline.js',
        knownFlaky = ['should load checkout page within 3 seconds'],
        specList = [],
    } = options;

    const runs = cypressResult.runs || [];

    // Build failures list
    const failures = [];
    runs.forEach(run => {
        const specFile = (run.spec?.relative || run.spec?.name || 'unknown.spec.cy.js')
            .replace(/\\/g, '/');

        run.tests?.forEach(test => {
            const attempt = test.attempts?.[test.attempts.length - 1];
            if (attempt?.state !== 'failed') return;

            const err = attempt.error || {};
            failures.push({
                test_name: test.title?.join(' — ') || 'Unknown Test',
                spec_file: specFile,
                failed_step: err.codeFrame?.frame?.trim()?.split('\n')[0] || attempt.error?.name || '',
                error_stack: [err.name, err.message, err.stack].filter(Boolean).join('\n').slice(0, 800),
                console_log_excerpt: (run.reporterStats?.suites || '') + '',
                network_failures: '',    // Not available from Cypress Node API directly
                dom_snapshot: '',
                screenshot_text: run.screenshots?.find(s => s.testTitleParts?.join(' ') === test.title?.join(' '))?.path || '',
                video_notes: run.video || '',
            });
        });
    });

    // Compute stats
    const totalTests = cypressResult.totalTests || 0;
    const passed = cypressResult.totalPassed || 0;
    const failed = cypressResult.totalFailed || 0;
    const skipped = cypressResult.totalSkipped || 0 + (cypressResult.totalPending || 0);
    const duration = Math.round((cypressResult.totalDuration || 0) / 1000);

    // Changed files — from git if available
    let changedFiles = [];
    try {
        const { execSync } = require('child_process');
        const diff = execSync('git diff --name-only HEAD~1 HEAD 2>/dev/null || echo ""', { encoding: 'utf8' });
        changedFiles = diff.trim().split('\n').filter(Boolean);
    } catch (_) { /* no git */ }

    // Spec list defaulting
    const allSpecs = specList.length > 0 ? specList : runs.map(r =>
        (r.spec?.relative || r.spec?.name || '').replace(/\\/g, '/')
    ).filter(Boolean);

    return {
        repo,
        branch,
        ci_provider: ciProvider,
        base_url: baseUrl,
        commit_sha: commitSha,
        pr_title: prTitle,
        pr_description: prDesc,
        git_diff: changedFiles.length > 0 ? changedFiles.join('\n') : '',
        changed_files: changedFiles,
        total_tests: totalTests,
        passed,
        failed,
        skipped,
        duration_seconds: duration,
        failures,
        previous_failures_summary: failed > 0
            ? `${failed} test(s) failed in this run out of ${totalTests}`
            : 'All tests passed',
        known_flaky_tests: knownFlaky,
        recent_pipeline_incidents: '',
        spec_list: allSpecs,
    };
}

module.exports = { parseCypressResults };
