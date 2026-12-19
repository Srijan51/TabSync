import 'server-only';
import type { z } from 'zod';
import { env } from '../env';
import { LlmUnavailableError } from '../errors';

export type SupportedLlmProviderName = 'gemini' | 'openai' | 'anthropic' | 'groq';

export interface LlmGenerateTextOptions {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
}

export interface LlmStructuredJsonOptions<T> extends LlmGenerateTextOptions {
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
}

export interface LLMProvider {
  readonly providerName: SupportedLlmProviderName;
  generateText(options: LlmGenerateTextOptions): Promise<string>;
  generateStructuredJson<T>(options: LlmStructuredJsonOptions<T>): Promise<T>;
}

const LLM_TIMEOUT_MS = 10_000;
const LLM_MAX_ATTEMPTS = 2; // Initial try + 1 retry

export function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }
  return trimmed;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

class HttpLlmProvider implements LLMProvider {
  public readonly providerName: SupportedLlmProviderName;
  private readonly apiKey: string;
  private readonly modelOverride?: string;

  constructor(
    providerName: SupportedLlmProviderName,
    apiKey: string,
    modelOverride?: string,
  ) {
    this.providerName = providerName;
    this.apiKey = apiKey;
    this.modelOverride = modelOverride;
  }

  async generateText(options: LlmGenerateTextOptions): Promise<string> {
    return this.withRetry(() => this.callProvider(options, false));
  }

  async generateStructuredJson<T>(
    options: LlmStructuredJsonOptions<T>,
  ): Promise<T> {
    return this.withRetry(async () => {
      const rawText = await this.callProvider(options, true);
      const cleaned = stripMarkdownCodeFences(rawText);
      const parsedJson: unknown = JSON.parse(cleaned);
      return options.schema.parse(parsedJson);
    });
  }

  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= LLM_MAX_ATTEMPTS; attempt += 1) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        if (attempt < LLM_MAX_ATTEMPTS) {
          continue;
        }
      }
    }

    const safeMsg =
      lastError instanceof Error ? lastError.message : 'LLM request failed';
    console.error('[TabSync LLM Unavailable]', {
      provider: this.providerName,
      message: safeMsg,
    });
    throw new LlmUnavailableError();
  }

  private async callProvider(
    options: LlmGenerateTextOptions,
    expectJson: boolean,
  ): Promise<string> {
    const temperature = options.temperature ?? 0.1;

    if (this.providerName === 'gemini') {
      const model = this.modelOverride ?? 'gemini-2.5-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
      const res = await fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: options.systemPrompt }],
            },
            contents: [
              {
                role: 'user',
                parts: [{ text: options.userPrompt }],
              },
            ],
            generationConfig: {
              temperature,
              ...(expectJson ? { responseMimeType: 'application/json' } : {}),
            },
          }),
        },
        LLM_TIMEOUT_MS,
      );

      if (!res.ok) {
        throw new Error(`Gemini HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        throw new Error('Empty Gemini response');
      }
      return text;
    }

    if (this.providerName === 'openai' || this.providerName === 'groq') {
      const config =
        this.providerName === 'groq'
          ? {
              label: 'Groq',
              endpoint: 'https://api.groq.com/openai/v1/chat/completions',
              defaultModel: 'openai/gpt-oss-120b',
            }
          : {
              label: 'OpenAI',
              endpoint: 'https://api.openai.com/v1/chat/completions',
              defaultModel: 'gpt-4o-mini',
            };
      return this.callOpenAiCompatibleChat({
        ...config,
        model: this.modelOverride ?? config.defaultModel,
        options,
        expectJson,
        temperature,
      });
    }

    // Anthropic
    const res = await fetchWithTimeout(
      'https://api.anthropic.com/v1/messages',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: this.modelOverride ?? 'claude-3-5-haiku-20241022',
          max_tokens: 1024,
          temperature,
          system: options.systemPrompt,
          messages: [{ role: 'user', content: options.userPrompt }],
        }),
      },
      LLM_TIMEOUT_MS,
    );

    if (!res.ok) {
      throw new Error(`Anthropic HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = data.content?.find((block) => block.type === 'text')?.text;
    if (!text) {
      throw new Error('Empty Anthropic response');
    }
    return text;
  }

  private async callOpenAiCompatibleChat(params: {
    label: string;
    endpoint: string;
    model: string;
    options: LlmGenerateTextOptions;
    expectJson: boolean;
    temperature: number;
  }): Promise<string> {
    const res = await fetchWithTimeout(
      params.endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: params.model,
          temperature: params.temperature,
          ...(params.expectJson ? { response_format: { type: 'json_object' } } : {}),
          messages: [
            { role: 'system', content: params.options.systemPrompt },
            { role: 'user', content: params.options.userPrompt },
          ],
        }),
      },
      LLM_TIMEOUT_MS,
    );

    if (!res.ok) {
      throw new Error(`${params.label} HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const text = data.choices?.[0]?.message?.content;
    if (!text) {
      throw new Error(`Empty ${params.label} response`);
    }
    return text;
  }
}

export function createLlmProvider(
  providerName: SupportedLlmProviderName,
  apiKey: string,
  modelOverride?: string,
): LLMProvider {
  return new HttpLlmProvider(providerName, apiKey, modelOverride);
}

export function getLLMProvider(override?: LLMProvider): LLMProvider {
  if (override) {
    return override;
  }
  const apiKey = env.LLM_API_KEY?.trim();
  if (!apiKey) {
    throw new LlmUnavailableError();
  }
  return createLlmProvider(env.LLM_PROVIDER, apiKey, env.LLM_MODEL);
}
