/**
 * AFIE AI Provider Placeholders — RETIRED
 *
 * V2B AI calls now go through IntelligenceRouter (via AIProviderRegistry.js)
 * which reads provider config from admin-config.json and supports:
 *
 *   anthropic | openai | gemini | local (Groq, Ollama, LM Studio, any OpenAI-compat)
 *
 * You configure the active provider from the Admin Panel — no code changes needed.
 * This file is kept empty to avoid import errors from any legacy references.
 */

export class OpenAIProvider     {}
export class GoogleProvider     {}
export class OpenRouterProvider {}
export class LocalModelProvider {}
