#!/usr/bin/env node
'use strict';
/**
 * run-pipeline.js
 *
 * Full CI/CD Pipeline:
 *   1. Start the demo app (port 4000)
 *   2. Run Cypress E2E tests
 *   3. Parse results → orchestrator input
 *   4. Call AI Orchestrator (Planner → Analyzer → Decision Agent)
 *   5. Print the CI/CD decision + PR comment
 *   6. Save full JSON report to cypress/reports/orchestrator-result.json
 */

require('dotenv').config();
const cypress = require('cypress');
const chalk = require('chalk');
const ora = require('ora');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { parseCypressResults } = require('./parse-cypress-results');
const { orchestrate } = require('../src/orchestrator');

const SPEC_LIST = [
    'cypress/e2e/auth/login.spec.cy.js',
    'cypress/e2e/cart/add-to-cart.spec.cy.js',
    'cypress/e2e/checkout/payment.spec.cy.js',
    'cypress/e2e/checkout/order-summary.spec.cy.js',
    'cypress/e2e/checkout/promo-code.spec.cy.js',
    'cypress/e2e/smoke/critical-paths.spec.cy.js',
];

// ── 1. Start App Server ───────────────────────────────────────────────────────
function startAppServer() {
    return new Promise((resolve, reject) => {
        const server = spawn('node', ['app/server.js'], {
            cwd: path.resolve(__dirname, '..'),
            env: { ...process.env, APP_PORT: '4000' },
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        let ready = false;
        server.stdout.on('data', data => {
            const msg = data.toString();
            if (msg.includes('localhost:4000') && !ready) {
                ready = true;
                resolve(server);
            }
        });
        server.stderr.on('data', d => { if (!ready) console.error(d.toString()); });
        server.on('error', reject);
        setTimeout(() => { if (!ready) { ready = true; resolve(server); } }, 4000);
    });
}

// ── 2. Wait for server to be up ───────────────────────────────────────────────
async function waitForApp(url = 'http://localhost:4000/health', retries = 20) {
    const http = require('http');
    for (let i = 0; i < retries; i++) {
        await new Promise(r => setTimeout(r, 500));
        const up = await new Promise(resolve => {
            try {
                const req = http.get(url, res => resolve(res.statusCode === 200));
                req.on('error', () => resolve(false));
                req.setTimeout(1000, () => { req.destroy(); resolve(false); });
            } catch { resolve(false); }
        });
        if (up) return true;
    }
    return false;
}

// ── MAIN ──────────────────────────────────────────────────────────────────────
async function main() {
    console.log(chalk.bold.cyan('\n╔══════════════════════════════════════════════════════╗'));
    console.log(chalk.bold.cyan('║   🤖 Cypress AI DevOps Orchestrator — Pipeline       ║'));
    console.log(chalk.bold.cyan('║   App → Cypress → AI Analysis → CI Decision          ║'));
    console.log(chalk.bold.cyan('╚══════════════════════════════════════════════════════╝\n'));

    let appServer = null;

    try {
        // ── Step 1: Start app ────────────────────────────────────────────────────
        const s1 = ora(chalk.cyan('Starting demo app on port 4000…')).start();
        appServer = await startAppServer();
        const up = await waitForApp();
        if (up) s1.succeed(chalk.green('Demo app is up at http://localhost:4000'));
        else s1.warn(chalk.yellow('App may not be ready — proceeding anyway'));

        // ── Step 2: Run Cypress ──────────────────────────────────────────────────
        console.log('\n' + chalk.bold('─'.repeat(56)));
        const s2 = ora(chalk.cyan('Running Cypress specs…')).start();

        let cypressResult;
        try {
            cypressResult = await cypress.run({
                browser: 'electron',
                headed: false,
                quiet: false,
                config: { baseUrl: 'http://localhost:4000', video: false },
                spec: SPEC_LIST.join(','),
            });
            const { totalTests, totalPassed, totalFailed } = cypressResult;
            if (totalFailed > 0) {
                s2.warn(chalk.yellow(`Cypress done: ${totalPassed}/${totalTests} passed, ${totalFailed} failed`));
            } else {
                s2.succeed(chalk.green(`Cypress done: ${totalPassed}/${totalTests} passed ✅`));
            }
        } catch (err) {
            s2.fail(chalk.red(`Cypress run failed: ${err.message}`));
            cypressResult = { totalTests: 0, totalPassed: 0, totalFailed: 0, totalSkipped: 0, totalDuration: 0, runs: [] };
        }

        // ── Step 3: Parse Results → Orchestrator input ────────────────────────────
        console.log('\n' + chalk.bold('─'.repeat(56)));
        const s3 = ora(chalk.cyan('Parsing Cypress results…')).start();
        const orchInput = parseCypressResults(cypressResult, { spec_list: SPEC_LIST });
        s3.succeed(chalk.green(`Parsed: ${orchInput.failed} failure(s) found`));

        // Save parsed input
        const inputPath = path.resolve(__dirname, '../cypress/reports/pipeline-input.json');
        fs.mkdirSync(path.dirname(inputPath), { recursive: true });
        fs.writeFileSync(inputPath, JSON.stringify(orchInput, null, 2));
        console.log(chalk.gray(`  Saved orchestrator input → ${inputPath}`));

        // ── Step 4: Run Orchestrator ──────────────────────────────────────────────
        console.log('\n' + chalk.bold('─'.repeat(56)));
        const s4 = ora(chalk.cyan('Running AI Orchestrator (Planner → Analyzer → Decision Agent)…')).start();
        const orchResult = await orchestrate(orchInput);
        s4.succeed(chalk.green('AI Orchestration complete'));

        // ── Step 5: Print Decision ────────────────────────────────────────────────
        console.log('\n' + chalk.bold('─'.repeat(56)));
        const { decision_agent: da, analyzer, planner } = orchResult;
        const decisionColor = { PASS: chalk.green, RERUN: chalk.yellow, QUARANTINE: chalk.magenta, BLOCK: chalk.red };
        const riskColor = { Low: chalk.green, Medium: chalk.yellow, High: chalk.red };

        console.log(chalk.bold('\n🎯 FINAL CI/CD DECISION'));
        console.log(`  Decision     : ${(decisionColor[da.ci_decision] || chalk.white)(chalk.bold(da.ci_decision))}`);
        console.log(`  Release Risk : ${(riskColor[da.release_risk] || chalk.white)(chalk.bold(da.release_risk))}`);
        console.log(`  AI Provider  : ${orchResult.meta.ai_provider} (${process.env.AI_MODEL || 'rule_based'})`);

        console.log(chalk.bold('\n📋 Why:'));
        da.why.forEach(w => console.log(chalk.gray(`  • ${w}`)));

        console.log(chalk.bold('\n🔍 Failure Analysis:'));
        (analyzer.failures || []).forEach(f => {
            const c = { ProductBug: chalk.red, TestBug: chalk.yellow, Environment: chalk.magenta, Flaky: chalk.cyan, DataIssue: chalk.blue, Unknown: chalk.gray };
            console.log(`  ${(c[f.failure_type] || chalk.white)(`[${f.failure_type}]`)} ${f.test_name} — ${f.confidence_percent}%`);
            console.log(chalk.gray(`    → ${f.recommended_fix}`));
        });
        if (!(analyzer.failures || []).length) console.log(chalk.green('  ✓ No failures detected'));

        console.log(chalk.bold('\n⚡ Actions:'));
        da.actions.forEach(a => console.log(chalk.blue(`  [${a.action_type}] ${a.details}`)));

        console.log(chalk.bold.yellow('\n💬 PR Comment:'));
        console.log(`  ${da.pr_comment.summary}`);
        da.pr_comment.bullets.slice(0, 4).forEach(b => console.log(chalk.gray(`  • ${b}`)));

        // ── Step 6: Save full report ─────────────────────────────────────────────
        const reportPath = path.resolve(__dirname, '../cypress/reports/orchestrator-result.json');
        fs.writeFileSync(reportPath, JSON.stringify(orchResult, null, 2));
        console.log(chalk.green(`\n✓ Full report saved → ${reportPath}`));

        // ── Exit code ────────────────────────────────────────────────────────────
        const exitCode = da.ci_decision === 'BLOCK' ? 1 : 0;
        console.log(chalk.bold.cyan(`\n✅ Pipeline complete. Exit code: ${exitCode}\n`));
        process.exitCode = exitCode;

    } catch (err) {
        console.error(chalk.red('\n✗ Pipeline error: ' + err.message));
        console.error(err.stack);
        process.exitCode = 1;
    } finally {
        if (appServer) {
            appServer.kill();
            console.log(chalk.gray('App server stopped.'));
        }
    }
}

main();
