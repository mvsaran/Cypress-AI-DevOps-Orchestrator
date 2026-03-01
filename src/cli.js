#!/usr/bin/env node
'use strict';

require('dotenv').config();
const { program } = require('commander');
const chalk = require('chalk');
const ora = require('ora');
const fs = require('fs');
const path = require('path');
const { orchestrate } = require('./orchestrator');

program
    .name('cy-orchestrator')
    .description('Cypress AI DevOps Orchestrator — multi-agent CI/CD analysis')
    .version('1.0.0')
    .option('-i, --input <file>', 'Path to input JSON file', 'demo/input.json')
    .option('-o, --output <file>', 'Save result JSON to file')
    .option('-p, --pretty', 'Pretty-print the JSON output')
    .parse(process.argv);

const opts = program.opts();

async function main() {
    console.log(chalk.bold.cyan('\n┌─────────────────────────────────────────────────┐'));
    console.log(chalk.bold.cyan('│   🤖 Cypress AI DevOps Orchestrator v1.0.0       │'));
    console.log(chalk.bold.cyan('│   PLANNER → ANALYZER → DECISION AGENT            │'));
    console.log(chalk.bold.cyan('└─────────────────────────────────────────────────┘\n'));

    // Load input
    const inputPath = path.resolve(opts.input);
    if (!fs.existsSync(inputPath)) {
        console.error(chalk.red(`✗ Input file not found: ${inputPath}`));
        console.error(chalk.yellow(`  Run with: node src/cli.js --input demo/input.json`));
        process.exit(1);
    }

    let input;
    try {
        input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    } catch (e) {
        console.error(chalk.red(`✗ Failed to parse input JSON: ${e.message}`));
        process.exit(1);
    }

    console.log(chalk.gray(`📂 Input: ${inputPath}`));
    console.log(chalk.gray(`🤖 AI Provider: ${process.env.AI_PROVIDER || 'rule_based'}`));
    console.log(chalk.gray(`📦 Repo: ${input.repo || 'N/A'} | Branch: ${input.branch || 'N/A'}`));
    console.log(chalk.gray(`🧪 Tests: ${input.total_tests || 0} total | ${input.failed || 0} failed\n`));

    const spinner = ora({ text: 'Running PLANNER agent...', color: 'cyan' }).start();

    let result;
    try {
        spinner.text = 'Running PLANNER → ANALYZER → DECISION AGENT...';
        result = await orchestrate(input);
        spinner.succeed(chalk.green('All 3 agents completed successfully'));
    } catch (err) {
        spinner.fail(chalk.red(`Orchestration failed: ${err.message}`));
        console.error(err.stack);
        process.exit(1);
    }

    // Print summary
    const { decision_agent, planner, analyzer } = result;
    console.log('\n' + chalk.bold('─'.repeat(52)));
    console.log(chalk.bold('📋 PLANNER SUMMARY'));
    console.log(chalk.bold('─'.repeat(52)));
    if (planner.missing_inputs.length > 0) {
        console.log(chalk.yellow(`  ⚠ Missing Inputs (${planner.missing_inputs.length}):`));
        planner.missing_inputs.slice(0, 3).forEach(m => console.log(chalk.yellow(`    • ${m}`)));
    } else {
        console.log(chalk.green('  ✓ All inputs present'));
    }
    console.log(chalk.blue(`  Priorities: ${planner.priorities.length}`));

    console.log('\n' + chalk.bold('─'.repeat(52)));
    console.log(chalk.bold('🔍 ANALYZER SUMMARY'));
    console.log(chalk.bold('─'.repeat(52)));
    (analyzer.failures || []).forEach(f => {
        const typeColor = {
            ProductBug: chalk.red, TestBug: chalk.yellow, Environment: chalk.magenta,
            Flaky: chalk.cyan, DataIssue: chalk.blue, Unknown: chalk.gray
        }[f.failure_type] || chalk.white;
        console.log(`  ${typeColor(`[${f.failure_type}]`)} ${chalk.white(f.test_name)} — ${f.confidence_percent}% confidence`);
        console.log(chalk.gray(`    → ${f.likely_root_cause.substring(0, 80)}...`));
    });
    if ((analyzer.overall_patterns || []).length > 0) {
        console.log(chalk.blue(`\n  Pattern: ${analyzer.overall_patterns[0]}`));
    }

    const decisionColor = { PASS: chalk.green, RERUN: chalk.yellow, QUARANTINE: chalk.magenta, BLOCK: chalk.red };
    const riskColor = { Low: chalk.green, Medium: chalk.yellow, High: chalk.red };

    console.log('\n' + chalk.bold('─'.repeat(52)));
    console.log(chalk.bold('⚡ DECISION AGENT OUTPUT'));
    console.log(chalk.bold('─'.repeat(52)));
    console.log(`  CI Decision : ${(decisionColor[decision_agent.ci_decision] || chalk.white)(chalk.bold(decision_agent.ci_decision))}`);
    console.log(`  Release Risk: ${(riskColor[decision_agent.release_risk] || chalk.white)(chalk.bold(decision_agent.release_risk))}`);
    console.log(`  Strategy    : ${decision_agent.test_selection.strategy}`);
    console.log(`  Actions     : ${decision_agent.actions.length} action(s) queued`);
    console.log('\n' + chalk.bold.yellow('  PR Comment Preview:'));
    console.log(chalk.italic(`  ${decision_agent.pr_comment.summary}`));

    // Output full JSON
    const output = opts.pretty ? JSON.stringify(result, null, 2) : JSON.stringify(result);
    console.log('\n' + chalk.bold('─'.repeat(52)));
    console.log(chalk.bold('📄 FULL JSON OUTPUT'));
    console.log(chalk.bold('─'.repeat(52)));
    console.log(output);

    // Save to file if requested
    if (opts.output) {
        const outPath = path.resolve(opts.output);
        fs.writeFileSync(outPath, JSON.stringify(result, null, 2));
        console.log(chalk.green(`\n✓ Result saved to: ${outPath}`));
    }

    console.log(chalk.bold.cyan('\n✅ Orchestration complete!\n'));
}

main();
