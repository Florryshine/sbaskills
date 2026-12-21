// lib/llmFallbackChain.js
//
// Shared multi-provider text generation used by content-engine/generate
// (the deep-research step that produces knowledge_assets), engines/blog,
// engines/visual-blueprint, and content-engine/podcast/generate.
//
// This used to be a hardcoded stub that always returned a fake Facebook
// sample post — every caller silently got nonsense back and failed
// validation. This is the real implementation, ported from the working
// provider chain already proven in engines/social, engines/quiz, etc.,
// so every engine now shares one tested fallback path instead of each
// reimplementing (or never implementing) its own.
//
// Order: Gemini (multiple keys x multiple models) → Groq (multiple keys)
// → OpenRouter → HuggingFace. First provider to return a non-empty
// response wins; callers are responsible for validating/parsing the
// content (see lib/robustJsonParse.js for JSON-shaped responses).

import { GoogleGenerativeAI } from '@google/generative-ai';
import Groq from 'groq-sdk';

const GEMINI_KEYS = [
  process.env.GEMINI_API_KEY_1,
  process.env.GEMINI_API_KEY_2,
  process.env.GEMINI_API_KEY_3,
  process.env.GEMINI_API_KEY,
].filter(Boolean);

const GROQ_KEYS = [
  process.env.GROQ_API_KEY_1,
  process.env.GROQ_API_KEY_2,
  process.env.GROQ_API_KEY_3,
  process.env.GROQ_API_KEY,
].filter(Boolean);

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const HUGGINGFACE_API_KEY = process.env.HUGGINGFACE_API_KEY;

// Model IDs live in lib/aiModels.js so a provider deprecation is a
// one-file change. Override with GEMINI_MODELS / GROQ_MODEL env vars.
import { GEMINI_MODELS, GROQ_MODEL, OPENROUTER_MODEL } from './aiModels.js';

async function tryGemini(prompt, { maxTokens, temperature, json }) {
  for (const key of GEMINI_KEYS) {
    const client = new GoogleGenerativeAI(key);
    for (const modelName of GEMINI_MODELS) {
      try {
        const model = client.getGenerativeModel({ model: modelName });
        const result = await model.generateContent({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            maxOutputTokens: maxTokens,
            temperature,
            // Callers that parse the reply as JSON pass json: true so the
            // thinking models return bare JSON instead of fenced prose.
            ...(json ? { responseMimeType: 'application/json' } : {}),
          },
        });
        const text = result.response.text();
        if (text && text.trim()) return { text, provider: `Gemini (${modelName})` };
      } catch (e) {
        // A 429/quota error on one model means this key is rate-limited
        // project-wide, not just for that one model — move to the next
        // key (or on to Groq) instead of burning the rest of the model
        // list on requests that will fail the same way.
        if (/429|quota|rate.?limit/i.test(e.message || '')) break;
      }
    }
  }
  return null;
}

async function tryGroq(prompt, { maxTokens, temperature, json }) {
  for (const key of GROQ_KEYS) {
    try {
      const groq = new Groq({ apiKey: key });
      const response = await groq.chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        model: GROQ_MODEL,
        max_tokens: maxTokens,
        temperature,
        ...(json ? { response_format: { type: 'json_object' }, reasoning_effort: 'low' } : {}),
      });
      const text = response.choices?.[0]?.message?.content?.trim();
      if (text) return { text, provider: `Groq (${GROQ_MODEL})` };
    } catch (e) {
      // try next key
    }
  }
  return null;
}

async function tryOpenRouter(prompt, { maxTokens, temperature }) {
  if (!OPENROUTER_API_KEY) return null;
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENROUTER_MODEL,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: maxTokens,
        temperature,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content?.trim();
    if (text) return { text, provider: 'OpenRouter' };
  } catch (e) {
    // fall through
  }
  return null;
}

async function tryHuggingFace(prompt, { maxTokens, temperature }) {
  if (!HUGGINGFACE_API_KEY) return null;
  try {
    const res = await fetch(
      'https://api-inference.huggingface.co/models/meta-llama/Llama-3.1-8B-Instruct',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${HUGGINGFACE_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inputs: prompt,
          parameters: { max_new_tokens: maxTokens, temperature, return_full_text: false },
        }),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.[0]?.generated_text?.trim();
    if (text) return { text, provider: 'HuggingFace' };
  } catch (e) {
    // fall through
  }
  return null;
}

/**
 * Generates text/structured data from the first provider in the fallback
 * chain that returns a response the caller considers valid.
 *
 * Supports two call signatures, both used across the codebase:
 *
 *   1. generateWithFallback(prompt, parseFn, validateFn, maxTokens)
 *      → { result, usedProvider, errors }
 *      Used by engines/blog, engines/visual-blueprint,
 *      content-engine/podcast/generate, content-engine/generate. Tries
 *      each provider in order; for each response, calls parseFn(text) then
 *      validateFn(parsed), and only stops at the first provider whose
 *      output passes validation (not just the first that responds at all —
 *      this is what actually gives the "fallback" behavior its value,
 *      since a provider can respond with malformed/incomplete JSON).
 *
 *   2. generateWithFallback(prompt, { maxTokens, temperature })
 *      → raw text string
 *      Used by lib/content-factory/generators/_shared.js. Returns the
 *      first non-empty response as-is; caller parses/validates itself.
 *      Throws if every provider fails, so the caller can surface a real
 *      error instead of silently proceeding with bad data.
 */
function describeValidationFailure(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return 'output was not a JSON object matching the caller\'s expected structure';
  }
  // This utility serves many unrelated engines. Never impose one engine's
  // schema (for example social segments/metadata) on every caller.
  const keys = Object.keys(parsed);
  if (!keys.length) return 'JSON object was empty; required fields were not returned';
    return `caller-specific validation rejected the response; returned keys: ${keys.join(', ')}`;
}

async function runProviderAttempt(attempt, prompt, opts, timeoutMs, providerName) {
  if (!Number.isFinite(timeoutMs)) return attempt(prompt, opts);
  let timer;
  try {
    return await Promise.race([
      attempt(prompt, opts),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${providerName} timed out after ${timeoutMs}ms`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function generateWithFallback(
  prompt,
  arg2,
  validateFn,
  maxTokens,
  generationOptions = {}
) {
  const attempts = [tryGemini, tryGroq, tryOpenRouter, tryHuggingFace];
  const errors = [];

  // Signature 1: (prompt, parseFn, validateFn, maxTokens)
  if (typeof arg2 === 'function') {
    const parseFn = arg2;
    const opts = { maxTokens: maxTokens || 4096, temperature: 0.7, json: true };
    const repairFingerprints = new Set();
    const attemptTimeoutMs = Number(generationOptions.attemptTimeoutMs) || Infinity;
    const totalTimeoutMs = Number(generationOptions.totalTimeoutMs) || Infinity;
    const deadline = Date.now() + totalTimeoutMs;
    const allowRepair = generationOptions.repairInvalidResponse !== false;

    for (const attempt of attempts) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        errors.push(`Generation time budget exhausted after ${totalTimeoutMs}ms`);
        break;
      }

      let response;
      try {
        response = await runProviderAttempt(
          attempt,
          prompt,
          opts,
          Math.min(attemptTimeoutMs, remainingMs),
          attempt.name || 'AI provider'
        );
      } catch (e) {
        errors.push(e.message);
        continue;
      }
      if (!response) continue;

      let parsed;
      try {
        parsed = parseFn(response.text);
      } catch (e) {
        parsed = null;
      }

      if (parsed && (!validateFn || validateFn(parsed))) {
        return { result: parsed, usedProvider: response.provider, errors };
      }

      // Failed parsing or validation — the model likely produced real
      // content but not in the exact JSON shape expected (extra prose,
      // wrong key names, etc). Rather than discarding a perfectly good
      // generation and burning a full extra provider attempt, ask the
      // same provider to convert its own last answer into strict JSON,
      // once, before moving on.
      const validationIssue = typeof parsed === 'object' && parsed !== null ? (validateFn?.describe?.(parsed) || describeValidationFailure(parsed)) : 'response could not be parsed as a JSON object';
      errors.push(`${response.provider}: response failed validation (${validationIssue})`);

      // Some models repeatedly emit the exact same invalid script. Do not
      // spend another repair call on a response we have already tried.
      const fingerprint = response.text.replace(/\s+/g, ' ').trim();
      if (repairFingerprints.has(fingerprint)) {
        errors.push(`${response.provider}: repeated an already-rejected response; skipped duplicate repair`);
        continue;
      }
      repairFingerprints.add(fingerprint);

      try {
        const repairPrompt = `You are repairing a failed structured-output response. Follow the ORIGINAL TASK and its exact output shape/schema below. Return one complete JSON object only: no markdown, no code fences, no explanation. Do not omit required fields. Preserve and improve the useful content from the failed response. You MUST correct the specific validation failure below; do not repeat the same invalid structure.\n\nSPECIFIC VALIDATION FAILURE TO FIX:\n${validationIssue}\n\nORIGINAL TASK AND REQUIRED OUTPUT SHAPE:\n${prompt}\n\nFAILED RESPONSE TO REPAIR:\n${response.text}`;
        const repairRemainingMs = deadline - Date.now();
        if (repairRemainingMs <= 0) {
          errors.push('Generation time budget exhausted before response repair');
          continue;
        }
        const repaired = await runProviderAttempt(
          attempt,
          repairPrompt,
          opts,
          Math.min(attemptTimeoutMs, repairRemainingMs),
          `${attempt.name || 'AI provider'} repair`
        );
        if (repaired) {
          const repairedParsed = parseFn(repaired.text);
          if (repairedParsed && (!validateFn || validateFn(repairedParsed))) {
            return { result: repairedParsed, usedProvider: `${repaired.provider} (repaired)`, errors };
          }
          const repairedIssue = typeof repairedParsed === 'object' && repairedParsed !== null ? (validateFn?.describe?.(repairedParsed) || describeValidationFailure(repairedParsed)) : 'repaired response could not be parsed as a JSON object';
          errors.push(`${repaired.provider}: repair attempt also failed validation (${repairedIssue})`);
        }
      } catch (e) {
        errors.push(`${response.provider} repair attempt: ${e.message}`);
      }
    }

    return { result: null, usedProvider: null, errors };
  }

  // Signature 2: (prompt, { maxTokens, temperature }) → raw text
  const options = arg2 || {};
  const opts = {
    maxTokens: options.maxTokens || 4096,
    temperature: options.temperature ?? 0.7,
  };

  for (const attempt of attempts) {
    try {
      const response = await attempt(prompt, opts);
      if (response) return response.text;
    } catch (e) {
      errors.push(e.message);
    }
  }

  throw new Error(
    `All LLM providers failed or returned empty output.${errors.length ? ' Errors: ' + errors.join('; ') : ''}`
  );
}
