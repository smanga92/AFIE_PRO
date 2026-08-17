/**
 * AFIE BaseAIProvider
 *
 * Abstract base class for all AI provider adapters.
 * Every provider (Anthropic, OpenAI, Gemini, Local, etc.) extends this.
 *
 * Subclasses must implement:
 *   async complete(request: AIRequest): Promise<AIResponse>
 *
 * Subclasses may override:
 *   isAvailable(): boolean
 *   parseJsonResponse(rawText: string): Object
 */

import { Logger } from '../../server/engine/core/Logger.js';

const logger = new Logger('BaseAIProvider');

/**
 * @typedef {Object} AIRequest
 * @property {string} model
 * @property {string} systemPrompt
 * @property {string} userPrompt
 * @property {number} [maxTokens]
 * @property {number} [temperature]
 * @property {'text'|'json'} [responseFormat]
 */

/**
 * @typedef {Object} AIResponse
 * @property {string|Object} text     - Parsed JSON object if responseFormat='json', else string
 * @property {string}        model
 * @property {string}        providerId
 * @property {number}        inputTokens
 * @property {number}        outputTokens
 * @property {number}        durationMs
 */

export class BaseAIProvider {
  /**
   * @param {Object} config  - Provider config from PROVIDERS_CONFIG.ai.registry
   */
  constructor(config) {
    this.config     = config;
    this.id         = config.id;
    this.name       = config.name;
    this.models     = config.models || {};
    this.defaults   = config.defaults || {};
    this.limits     = config.limits   || {};
  }

  /**
   * Returns true if this provider can accept calls.
   * Override in subclasses for key-presence checks.
   * @returns {boolean}
   */
  isAvailable() {
    return this.config.enabled !== false;
  }

  /**
   * Makes a single completion call. Must be implemented by subclass.
   * @param {AIRequest} request
   * @returns {Promise<AIResponse>}
   */
  async complete(_request) {
    throw new Error(`${this.constructor.name}.complete() is not implemented.`);
  }

  /**
   * Wraps complete() with retry logic from config.defaults.
   * All callers should use this instead of complete() directly.
   * @param {AIRequest} request
   * @returns {Promise<AIResponse>}
   */
  async completeWithRetry(request) {
    const maxRetries  = this.defaults.maxRetries  ?? 2;
    const retryDelayMs = this.defaults.retryDelayMs ?? 3000;
    const shouldRetry  = this.defaults.retryOnFailure !== false;

    let lastErr;
    const attempts = shouldRetry ? maxRetries + 1 : 1;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return await this.complete(request);
      } catch (err) {
        lastErr = err;
        if (attempt < attempts) {
          logger.warn(`${this.id} attempt ${attempt} failed: ${err.message} — retrying in ${retryDelayMs}ms`);
          await new Promise(r => setTimeout(r, retryDelayMs));
        }
      }
    }

    throw lastErr;
  }

  /**
   * Parses a JSON response, stripping markdown fences if present.
   * @param {string} rawText
   * @returns {Object}
   */
  parseJsonResponse(rawText) {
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
      logger.error(`${this.id}: Failed to parse JSON response:`, err.message);
      logger.error('Raw (first 400):', text.slice(0, 400));
      throw new Error(`${this.id} returned invalid JSON: ${err.message}`);
    }
  }
}
