/**
 * AFIE Provider Stubs
 *
 * OpenAI, Gemini, and Local provider adapters.
 * Each implements the same interface as AnthropicAdapter.
 * These are functional stubs — they will make real API calls
 * once the API key is set in the admin panel.
 *
 * OpenAI and Gemini use OpenAI-compatible REST APIs.
 * Local uses any OpenAI-format endpoint (Ollama, LM Studio, etc.)
 */

import { Logger } from '../core/Logger.js';

const logger = new Logger('ProviderAdapters');

// ─── Shared OpenAI-compatible fetch helper ────────────────────────────────────

async function openAICompatibleCall({ endpoint, apiKey, model, systemPrompt, userPrompt, maxTokens, temperature, timeoutMs = 120000 }) {
  const controller = new AbortController();
  const timer      = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${endpoint}/chat/completions`, {
      method:  'POST',
      signal:  controller.signal,
      headers: {
        'Content-Type':  'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens:  maxTokens || 4000,
        temperature: temperature ?? 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user',   content: userPrompt   },
        ],
      }),
    });

    if (!response.ok) {
      const parsedBody = await response.json().catch(() => ({}));
      const error = new Error(parsedBody.error?.message || `HTTP ${response.status}`);
      error.httpStatus = response.status;
      error.errorBody  = parsedBody;
      // AFIE-009: preserve the raw Retry-After header so parseRetryAfterMs
      // can use the provider's stated value rather than parsing the body message.
      const retryAfterHeader = response.headers.get('retry-after');
      if (retryAfterHeader !== null) {
        error.retryAfterHeader = retryAfterHeader;
      }
      throw error;
    }

    const data = await response.json();
    const text = data.choices?.[0]?.message?.content || '';
    return {
      text,
      durationMs:   0,
      inputTokens:  data.usage?.prompt_tokens     ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
    };
  } finally {
    clearTimeout(timer);
  }
}

// ─── OpenAI Adapter ───────────────────────────────────────────────────────────

export class OpenAIAdapter {
  constructor(config, apiKey) {
    this.config     = config;
    this.apiKey     = apiKey;
    this.providerId = 'openai';
    this.endpoint   = (config.endpoint || 'https://api.openai.com/v1').replace(/\/$/, '');
  }

  async call({ model, systemPrompt, userPrompt, maxTokens, temperature }) {
    if (!this.apiKey) throw new Error('OpenAI API key not set. Add it in Admin → Intelligence Providers.');
    const startMs = Date.now();
    const result  = await openAICompatibleCall({
      endpoint: this.endpoint, apiKey: this.apiKey, model,
      systemPrompt, userPrompt, maxTokens, temperature,
      timeoutMs: this.config.timeoutMs,
    });
    return { ...result, durationMs: Date.now() - startMs };
  }

  async testConnectivity() {
    const startMs = Date.now();
    if (!this.apiKey) return { ok: false, latencyMs: 0, error: 'API key not set' };
    try {
      const result = await openAICompatibleCall({
        endpoint: this.endpoint, apiKey: this.apiKey,
        model:       this.config.fastModel || this.config.defaultModel,
        systemPrompt: 'test', userPrompt: 'hi', maxTokens: 5, temperature: 0,
        timeoutMs:    15000,
      });
      return { ok: true, latencyMs: Date.now() - startMs };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - startMs, error: err.message };
    }
  }
}

// ─── Gemini Adapter ───────────────────────────────────────────────────────────

export class GeminiAdapter {
  constructor(config, apiKey) {
    this.config     = config;
    this.apiKey     = apiKey;
    this.providerId = 'gemini';
    // Gemini uses OpenAI-compatible endpoint via openai-compat shim
    this.endpoint   = (config.endpoint || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/$/, '');
  }

  async call({ model, systemPrompt, userPrompt, maxTokens, temperature }) {
    if (!this.apiKey) throw new Error('Gemini API key not set. Add it in Admin → Intelligence Providers.');
    const startMs = Date.now();
    const result  = await openAICompatibleCall({
      endpoint: this.endpoint, apiKey: this.apiKey, model,
      systemPrompt, userPrompt, maxTokens, temperature,
      timeoutMs: this.config.timeoutMs,
    });
    return { ...result, durationMs: Date.now() - startMs };
  }

  async testConnectivity() {
    const startMs = Date.now();
    if (!this.apiKey) return { ok: false, latencyMs: 0, error: 'API key not set' };
    try {
      await openAICompatibleCall({
        endpoint: this.endpoint, apiKey: this.apiKey,
        model: this.config.fastModel || this.config.defaultModel,
        systemPrompt: 'test', userPrompt: 'hi', maxTokens: 5, temperature: 0,
        timeoutMs: 15000,
      });
      return { ok: true, latencyMs: Date.now() - startMs };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - startMs, error: err.message };
    }
  }
}

// ─── Local Adapter ────────────────────────────────────────────────────────────

export class LocalAdapter {
  constructor(config, _apiKey) {
    this.config     = config;
    this.providerId = 'local';
    // Local models typically don't need a key but accept one if the endpoint requires it
    this.apiKey     = _apiKey || 'local';
    this.endpoint   = (config.endpoint || 'http://localhost:11434/v1').replace(/\/$/, '');
  }

  async call({ model, systemPrompt, userPrompt, maxTokens, temperature }) {
    // Warn if model name uses "provider/model" format — Groq and most local
    // endpoints expect plain names like "llama-3.3-70b-versatile", not paths.
    if (model && model.includes('/')) {
      const { Logger } = await import('../core/Logger.js');
      new Logger('LocalAdapter').warn(
        `Model name "${model}" uses "provider/model" format — Groq/Ollama/LM Studio ` +
        `expect a plain name (e.g. "llama-3.3-70b-versatile"). ` +
        `Fix in Admin → Intelligence Providers → Local → Model.`
      );
    }
    const startMs = Date.now();
    const result  = await openAICompatibleCall({
      endpoint: this.endpoint, apiKey: this.apiKey, model,
      systemPrompt, userPrompt, maxTokens, temperature,
      timeoutMs: this.config.timeoutMs || 300000,
    });
    return { ...result, durationMs: Date.now() - startMs };
  }

  async testConnectivity() {
    const startMs = Date.now();
    try {
      await openAICompatibleCall({
        endpoint: this.endpoint, apiKey: this.apiKey,
        model: this.config.defaultModel || 'llama3',
        systemPrompt: 'test', userPrompt: 'hi', maxTokens: 5, temperature: 0,
        timeoutMs: 20000,
      });
      return { ok: true, latencyMs: Date.now() - startMs };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - startMs, error: err.message };
    }
  }
}
