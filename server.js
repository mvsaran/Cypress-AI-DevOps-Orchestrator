'use strict';

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { orchestrate } = require('./src/orchestrator');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ─── API ROUTES ───────────────────────────────────────────────────────────────

// POST /api/orchestrate — run orchestration on provided input
app.post('/api/orchestrate', async (req, res) => {
    try {
        const input = req.body;
        if (!input || typeof input !== 'object') {
            return res.status(400).json({ error: 'Invalid input: expected a JSON object' });
        }
        const result = await orchestrate(input);
        res.json(result);
    } catch (err) {
        console.error('[Server] Orchestration error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// GET /api/demo — run orchestration on the demo input file
app.get('/api/demo', async (req, res) => {
    try {
        const demoPath = path.join(__dirname, 'demo', 'input.json');
        if (!fs.existsSync(demoPath)) {
            return res.status(404).json({ error: 'Demo input file not found' });
        }
        const input = JSON.parse(fs.readFileSync(demoPath, 'utf8'));
        const result = await orchestrate(input);
        res.json(result);
    } catch (err) {
        console.error('[Server] Demo error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// GET /api/demo-input — return the raw demo input for the UI to display
app.get('/api/demo-input', (req, res) => {
    try {
        const demoPath = path.join(__dirname, 'demo', 'input.json');
        const input = JSON.parse(fs.readFileSync(demoPath, 'utf8'));
        res.json(input);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Serve index.html for any non-API routes (SPA fallback)
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ─── START ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
    console.log(`\n🤖 Cypress AI DevOps Orchestrator`);
    console.log(`✅ Server running at: http://localhost:${PORT}`);
    console.log(`🎯 Demo endpoint:    http://localhost:${PORT}/api/demo`);
    console.log(`📂 Web UI:           http://localhost:${PORT}\n`);
});
