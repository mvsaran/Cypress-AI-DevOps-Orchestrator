'use strict';

require('dotenv').config();

const AI_PROVIDER = (process.env.AI_PROVIDER || 'rule_based').toLowerCase();
const AI_MODEL = process.env.AI_MODEL || 'gpt-4o';
const AI_MAX_TOKENS = parseInt(process.env.AI_MAX_TOKENS || '4096', 10);
const AI_TEMP = parseFloat(process.env.AI_TEMPERATURE || '0.7');

// ── Lazy-init clients ────────────────────────────────────────────────────────
let openaiClient = null;
let geminiClient = null;

function getOpenAI() {
  if (!openaiClient) {
    const { OpenAI } = require('openai');
    openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return openaiClient;
}

function getGemini() {
  if (!geminiClient) {
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    geminiClient = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  }
  return geminiClient;
}

// ── OpenAI call ───────────────────────────────────────────────────────────────
async function callOpenAI(prompt) {
  const client = getOpenAI();
  const response = await client.chat.completions.create({
    model: AI_MODEL,
    max_tokens: AI_MAX_TOKENS,
    temperature: AI_TEMP,
    messages: [
      {
        role: 'system',
        content: 'You are an expert Cypress CI/CD orchestration agent. Always respond with valid JSON only — no markdown, no code fences, no commentary.',
      },
      { role: 'user', content: prompt },
    ],
  });

  const text = response.choices[0]?.message?.content || '{}';
  // Strip any accidental markdown fences
  const clean = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  return JSON.parse(clean);
}

// ── Gemini call ───────────────────────────────────────────────────────────────
async function callGemini(prompt) {
  const genAI = getGemini();
  const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
  const result = await model.generateContent(prompt);
  const text = result.response.text();
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, text];
  return JSON.parse(match[1].trim());
}

// ── Public API ────────────────────────────────────────────────────────────────
/**
 * Call the configured AI provider with a prompt.
 * Falls back to `fallbackFn(context)` if:
 *   - provider is 'rule_based'
 *   - the required API key is missing
 *   - the AI call throws an error
 *
 * @param {string}   prompt     - Prompt to send
 * @param {Function} fallbackFn - Rule-based fallback (sync, receives context)
 * @param {*}        context    - Passed to fallbackFn on fallback
 */
async function callAI(prompt, fallbackFn, context = {}) {
  try {
    if (AI_PROVIDER === 'openai') {
      if (!process.env.OPENAI_API_KEY) {
        console.warn('[AI] OPENAI_API_KEY not set — using rule-based fallback');
        return fallbackFn(context);
      }
      console.log(`[AI] Using OpenAI (${AI_MODEL})`);
      return await callOpenAI(prompt);
    }

    if (AI_PROVIDER === 'gemini') {
      if (!process.env.GEMINI_API_KEY) {
        console.warn('[AI] GEMINI_API_KEY not set — using rule-based fallback');
        return fallbackFn(context);
      }
      console.log('[AI] Using Gemini (gemini-1.5-flash)');
      return await callGemini(prompt);
    }

    // 'rule_based' or anything else
    console.log('[AI] Using rule-based engine');
    return fallbackFn(context);

  } catch (err) {
    console.warn(`[AI] ${AI_PROVIDER} call failed (${err.message}) — using rule-based fallback`);
    return fallbackFn(context);
  }
}

module.exports = { callAI, AI_PROVIDER, AI_MODEL };
