/**
 * AFIE IntelligenceRouter
 *
 * Provider-agnostic AI call dispatcher.
 *
 * The engine calls this module for all AI operations.
 * It never imports a provider adapter directly — the active
 * provider is determined at runtime from admin config.
 *
 * Model roles:
 *   'primary' — Pass 2 reasoning, Morning Brief synthesis
 *   'fast'    — Fact extraction (Pass 1), Story matching tiebreaker
 *
 * Fallback: if the primary provider fails and a fallback is configured,
 * the call is retried on the fallback provider.
 *
 * Usage:
 *   const router = await createRouter(adminConfig, secrets);
 *   const result = await router.call({ role: 'primary', systemPrompt, userPrompt, ... });
 */

import { AnthropicAdapter }                         from './AnthropicAdapter.js';
import { OpenAIAdapter, GeminiAdapter, LocalAdapter } from './ProviderAdapters.js';
import { recordProviderSuccess, recordProviderFailure } from '../core/ProviderStats.js';
import { Logger }                                    from '../core/Logger.js';

const logger = new Logger('IntelligenceRouter');

const ADAPTER_MAP = {
  anthropic: AnthropicAdapter,
  openai:    OpenAIAdapter,
  gemini:    GeminiAdapter,
  local:     LocalAdapter,
};

// ─── Secret key names per provider ───────────────────────────────────────────
const SECRET_KEY = {
  anthropic: 'anthropic_api_key',
  openai:    'openai_api_key',
  gemini:    'gemini_api_key',
  local:     'local_api_key',
};

/**
 * Creates a configured IntelligenceRouter instance.
 *
 * @param {Object} adminConfig  - from AdminConfigReader.readAdminConfig()
 * @param {Object} secrets      - from AdminConfigReader.readSecrets()
 * @returns {IntelligenceRouter}
 */
export function createRouter(adminConfig, secrets) {
  const providers    = adminConfig.providers || {};
  const activeId     = providers.active || 'anthropic';
  const providerConf = (providers.registry || {})[activeId] || {};

  const PrimaryClass = ADAPTER_MAP[activeId];
  if (!PrimaryClass) {
    throw new Error(`Unknown AI provider "${activeId}". Check Admin → Intelligence Providers.`);
  }

  const primaryKey    = secrets[SECRET_KEY[activeId]];
  const primaryAdapter = new PrimaryClass(providerConf, primaryKey);

  // Fallback provider (optional)
  let fallbackAdapter = null;
  const fallbackId    = providerConf.fallbackModel ? null : null; // fallback is a different provider
  // Future: resolve fallback provider if configured

  return new IntelligenceRouter(activeId, providerConf, primaryAdapter, fallbackAdapter);
}

// ─── IntelligenceRouter class ─────────────────────────────────────────────────

class IntelligenceRouter {
  constructor(providerId, config, primaryAdapter, fallbackAdapter) {
    this.providerId      = providerId;
    this.config          = config;
    this.primary         = primaryAdapter;
    this.fallback        = fallbackAdapter;
  }

  /**
   * Makes an AI call using the active provider.
   *
   * @param {Object} params
   * @param {'primary'|'fast'} params.role
   * @param {string}  params.systemPrompt
   * @param {string}  params.userPrompt
   * @param {number}  [params.maxTokens]
   * @param {number}  [params.temperature]
   * @param {'json'|'text'} [params.responseFormat]
   * @returns {Promise<string|Object>}
   */
  async call({ role = 'primary', systemPrompt, userPrompt, maxTokens, temperature, responseFormat = 'text' }) {
    const model = this._resolveModel(role);
    const startMs = Date.now();

    try {
      const result = await this.primary.call({
        model, systemPrompt, userPrompt, maxTokens, temperature,
      });

      recordProviderSuccess(this.providerId, Date.now() - startMs, model);

      return responseFormat === 'json'
        ? this._parseJson(result.text)
        : result.text;

    } catch (primaryErr) {
      recordProviderFailure(this.providerId, primaryErr.message, Date.now() - startMs);
      logger.error(`Primary provider "${this.providerId}" failed: ${primaryErr.message}`);

      // Attempt fallback if configured
      if (this.fallback) {
        logger.warn('Attempting fallback provider...');
        try {
          const result = await this.fallback.call({ model, systemPrompt, userPrompt, maxTokens, temperature });
          return responseFormat === 'json' ? this._parseJson(result.text) : result.text;
        } catch (fallbackErr) {
          logger.error('Fallback provider also failed:', fallbackErr.message);
        }
      }

      throw primaryErr;
    }
  }

  /**
   * Identical to call() but also returns the actual provider and model that
   * served the request, so callers can record accurate provenance.
   *
   * Use this instead of call() whenever the result needs to be attributed
   * to a specific provider/model (e.g. V2B enrichment, reanalysis).
   *
   * @param {Object} params  - same as call()
   * @returns {Promise<{ result: string|Object, providerId: string, model: string }>}
   *   result    — the text string or parsed JSON object (same as call() return value)
   *   providerId — the router's active provider id (e.g. 'groq', 'anthropic')
   *   model      — the model that was selected for this role
   */
  async callWithProvenance(params) {
    const model  = this._resolveModel(params.role ?? 'primary');
    const result = await this.call(params);
    return {
      result,
      providerId: this.providerId,
      model,
    };
  }

  /**
   * Tests connectivity for the active provider.
   * Used by the secret rotation test-before-commit workflow.
   */
  async testConnectivity() {
    return this.primary.testConnectivity();
  }

  _resolveModel(role) {
    if (role === 'fast') return this.config.fastModel || this.config.defaultModel;
    return this.config.defaultModel;
  }

  _parseJson(rawText) {
    let text = rawText.trim();
    if (text.startsWith('```')) {
      const lines = text.split('\n');
      lines.shift();
      if (lines[lines.length - 1].startsWith('```')) lines.pop();
      text = lines.join('\n').trim();
    }
    try {
      return JSON.parse(text);
    } catch (err) {
      // Attempt to recover truncated JSON — common when maxTokens cuts off mid-string.
      // Strategy: find the last complete object in the "facts" array and close the structure.
      const recovered = this._recoverTruncatedJson(text);
      if (recovered) {
        logger.warn('AI response was truncated — recovered partial JSON (' + (recovered.facts?.length ?? 0) + ' facts)');
        return recovered;
      }
      logger.error('Failed to parse AI JSON response:', err.message);
      logger.error('Raw response (first 400 chars):', text.slice(0, 400));
      throw new Error(`AI returned invalid JSON: ${err.message}`);
    }
  }

  /**
   * Attempts to salvage a truncated JSON response by finding the last complete
   * fact object and closing the JSON structure around it.
   */
  _recoverTruncatedJson(text) {
    try {
      // Find the last complete closing brace for a fact object
      // Walk backwards to find the last '}' that closes a complete fact entry
      const factsMatch = text.match(/"facts"\s*:\s*\[/);
      if (!factsMatch) return null;

      const factsStart = text.indexOf('[', factsMatch.index);
      let depth = 0;
      let lastCompleteEnd = -1;

      for (let i = factsStart; i < text.length; i++) {
        if (text[i] === '{') depth++;
        if (text[i] === '}') {
          depth--;
          if (depth === 1) lastCompleteEnd = i; // closed a fact object (depth=1 = inside the array)
        }
      }

      if (lastCompleteEnd === -1) return null;

      // Reconstruct: take everything up to the last complete fact, close the array + object
      const truncated = text.slice(0, lastCompleteEnd + 1) + '\n  ]\n}';
      const parsed = JSON.parse(truncated);
      return parsed;
    } catch {
      return null;
    }
  }
}

/**
 * Convenience: creates a one-time router for testing a specific provider config.
 * Used by /api/admin/providers/test.
 *
 * @param {string} providerId
 * @param {Object} providerConfig
 * @param {string} apiKey
 */
export function createTestRouter(providerId, providerConfig, apiKey) {
  const AdapterClass = ADAPTER_MAP[providerId];
  if (!AdapterClass) throw new Error(`Unknown provider: ${providerId}`);
  const adapter = new AdapterClass(providerConfig, apiKey);
  return { testConnectivity: () => adapter.testConnectivity() };
}
