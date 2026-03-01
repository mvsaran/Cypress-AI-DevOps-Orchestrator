'use strict';

const express = require('express');
const path = require('path');
const app = express();
const PORT = process.env.APP_PORT || 4000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── In-memory store ───────────────────────────────────────────────────────────
const USERS = [{ id: 1, email: 'user@test.com', password: 'password123', name: 'Alex Demo' }];
const sessions = {};
const carts = {};   // sessionId → [{ product, qty }]

const PRODUCTS = [
    { id: 1, name: 'Wireless Headphones', price: 89.99, image: '🎧', category: 'Electronics' },
    { id: 2, name: 'Mechanical Keyboard', price: 149.99, image: '⌨️', category: 'Electronics' },
    { id: 3, name: 'USB-C Hub (7-in-1)', price: 49.99, image: '🔌', category: 'Accessories' },
    { id: 4, name: 'Standing Desk Mat', price: 39.99, image: '🟩', category: 'Office' },
    { id: 5, name: 'Webcam 4K Pro', price: 119.99, image: '📷', category: 'Electronics' },
    { id: 6, name: 'Laptop Stand (Aluminium)', price: 59.99, image: '💻', category: 'Accessories' },
];

const PROMO_CODES = {
    SAVE20: { pct: 20, valid: true },
    DEMO10: { pct: 10, valid: true },
};

// Feature flags — toggled via query/env
const FLAGS = {
    PROMO_ENABLED: process.env.PROMO_ENABLED !== 'false',   // default: true
    PAYMENT_WIDGET_V2: process.env.PAYMENT_V2 !== 'false',   // default: true
};

function sid(req) { return req.headers['x-session-id'] || 'default'; }

// ── AUTH ──────────────────────────────────────────────────────────────────────
app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    const user = USERS.find(u => u.email === email && u.password === password);
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    const token = `tok_${Date.now()}_${user.id}`;
    sessions[token] = user;
    res.json({ token, user: { id: user.id, email: user.email, name: user.name } });
});

app.post('/api/auth/logout', (req, res) => {
    const token = req.headers['authorization']?.split(' ')[1];
    if (token) delete sessions[token];
    res.json({ ok: true });
});

// ── PRODUCTS ──────────────────────────────────────────────────────────────────
app.get('/api/products', (req, res) => {
    // Simulate occasional slowness (5% chance — for performance test)
    const delay = Math.random() < 0.05 ? 3500 : 0;
    setTimeout(() => res.json({ products: PRODUCTS, flags: FLAGS }), delay);
});

// ── CART ──────────────────────────────────────────────────────────────────────
app.get('/api/cart', (req, res) => {
    const cart = carts[sid(req)] || [];
    const subtotal = cart.reduce((s, i) => s + (i.product.price * i.qty), 0);
    res.json({ items: cart, subtotal: +subtotal.toFixed(2), count: cart.reduce((s, i) => s + i.qty, 0) });
});

app.post('/api/cart/add', (req, res) => {
    const { productId, qty = 1 } = req.body || {};
    const product = PRODUCTS.find(p => p.id === productId);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const cart = carts[sid(req)] = carts[sid(req)] || [];
    const existing = cart.find(i => i.product.id === productId);
    if (existing) existing.qty += qty;
    else cart.push({ product, qty });
    const subtotal = cart.reduce((s, i) => s + (i.product.price * i.qty), 0);
    res.json({ items: cart, subtotal: +subtotal.toFixed(2), count: cart.reduce((s, i) => s + i.qty, 0) });
});

app.delete('/api/cart/:productId', (req, res) => {
    const id = parseInt(req.params.productId, 10);
    const cart = carts[sid(req)] = (carts[sid(req)] || []).filter(i => i.product.id !== id);
    const subtotal = cart.reduce((s, i) => s + (i.product.price * i.qty), 0);
    res.json({ items: cart, subtotal: +subtotal.toFixed(2) });
});

app.delete('/api/cart', (req, res) => {
    carts[sid(req)] = [];
    res.json({ ok: true });
});

// ── PROMO ─────────────────────────────────────────────────────────────────────
app.get('/api/promo/:code', (req, res) => {
    if (!FLAGS.PROMO_ENABLED) return res.status(404).json({ error: 'Promo codes not available' });
    const promo = PROMO_CODES[req.params.code.toUpperCase()];
    if (!promo) return res.status(404).json({ error: 'Invalid promo code' });
    res.json({ code: req.params.code.toUpperCase(), discount_pct: promo.pct, valid: promo.valid });
});

// ── CHECKOUT ──────────────────────────────────────────────────────────────────
app.post('/api/checkout', (req, res) => {
    const cart = carts[sid(req)] || [];
    if (cart.length === 0) return res.status(400).json({ error: 'Cart is empty' });
    const { card_number, expiry, cvv, promo_code } = req.body || {};
    if (!card_number || !expiry || !cvv) return res.status(400).json({ error: 'Payment details required' });

    let subtotal = cart.reduce((s, i) => s + (i.product.price * i.qty), 0);
    let discount = 0;
    if (promo_code && FLAGS.PROMO_ENABLED) {
        const promo = PROMO_CODES[promo_code.toUpperCase()];
        if (promo) discount = +(subtotal * promo.pct / 100).toFixed(2);
    }
    const total = +(subtotal - discount).toFixed(2);
    carts[sid(req)] = [];       // clear cart after order

    res.json({
        order_id: `ORD-${Date.now()}`,
        items: cart,
        subtotal: +subtotal.toFixed(2),
        discount,
        total,
        status: 'confirmed',
    });
});

// ── FLAGS ──────────────────────────────────────────────────────────────────────
app.get('/api/flags', (req, res) => res.json(FLAGS));

const fs = require('fs');
app.get('/api/orchestrator-report', (req, res) => {
    try {
        const reportPath = path.join(__dirname, '..', 'cypress', 'reports', 'orchestrator-result.json');
        if (fs.existsSync(reportPath)) {
            const data = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
            res.json(data);
        } else {
            res.status(404).json({ error: 'Report not found' });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── HEALTH ────────────────────────────────────────────────────────────────────
app.get('/health', (req, res) => res.json({ status: 'ok', ts: new Date().toISOString() }));

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
    console.log(`\n🛒  Demo E-Commerce App running at: http://localhost:${PORT}`);
    console.log(`🏳️  Feature flags: PROMO_ENABLED=${FLAGS.PROMO_ENABLED}, PAYMENT_V2=${FLAGS.PAYMENT_WIDGET_V2}\n`);
});
