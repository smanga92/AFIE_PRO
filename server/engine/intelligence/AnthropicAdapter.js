/**
 * AFIE AnthropicAdapter
 *
 * Anthropic Claude implementation of the IntelligenceRouter provider interface.
 * Migrated from AIClient.js.
 */

import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '../core/Logger.js';

const logger = new Logger('AnthropicAdapter');

export class AnthropicAdapter {
  constructor(config, apiKey) {
    this.config = config;
    this.client = new Anthropic({ apiKey });
    this.providerId = 'anthropic';
  }

  /**
   * Makes an AI completion call.
   */
  async call({ model, systemPrompt, userPrompt, maxTokens, temperature }) {
    const startMs = Date.now();
    logger.debug(`AI call — model: ${model}, maxTokens: ${maxTokens}`);

    try {
      const message = await this.client.messages.create({
        model,
        max_tokens:  maxTokens || this.config.maxTokens || 4000,
        temperature: temperature ?? this.config.temperature ?? 0.2,
        system:      systemPrompt,
        messages:    [{ role: 'user', content: userPrompt }],
      });

      const durationMs   = Date.now() - startMs;
      const rawText      = message.content?.[0]?.text || '';
      const inputTokens  = message.usage?.input_tokens  ?? 0;
      const outputTokens = message.usage?.output_tokens ?? 0;

      logger.debug(`AI complete — ${inputTokens}in/${outputTokens}out/${durationMs}ms`);
      return { text: rawText, durationMs, inputTokens, outputTokens };
    } catch (err) {
      // Attach HTTP status from Anthropic SDK so ProviderErrorClassifier can use it
      if (err.status && !err.httpStatus) {
        err.httpStatus = err.status;
        err.errorBody  = err.error || {};
      }
      throw err;
    }
  }

  /**
   * Tests connectivity with a minimal API call.
   * @returns {Promise<{ ok: boolean, latencyMs: number, model?: string, error?: string }>}
   */
  async testConnectivity() {
    const startMs = Date.now();
    try {
      const model = this.config.fastModel || this.config.defaultModel;
      const result = await this.client.messages.create({
        model,
        max_tokens: 5,
        messages:   [{ role: 'user', content: 'hi' }],
      });
      return {
        ok:        true,
        latencyMs: Date.now() - startMs,
        model:     result.model || model,
      };
    } catch (err) {
      return {
        ok:        false,
        latencyMs: Date.now() - startMs,
        error:     err.message,
      };
    }
  }
}
