import Anthropic from '@anthropic-ai/sdk';
import { db } from '../../db';
import { env } from '../../env';
import { HttpError } from '../http';
import { settings } from '../settings';

export const aiConfigured = Boolean(env.ANTHROPIC_API_KEY);
export const unavailable = () => new HttpError(503, 'AI_UNAVAILABLE');

/** Proste zadania trafiają do taniego modelu; dokumenty i asystent do mocniejszego. */
export type Tier = 'fast' | 'standard';

// Cennik (USD za 1 mln tokenów: wejście, wyjście, odczyt z cache). Nieznany model liczymy najdrożej.
const prices: Record<string, [number, number, number]> = {
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
  'claude-sonnet-5-6': [2, 10, 0.1],
  'claude-opus-5-6': [4, 20, 0.2],
  'claude-opus-4-8': [5, 25, 0.5],
};

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 3, timeout: 120_000 }));

export type Scope = { userId: string; organizationId: string | null; feature: string };

export async function spent(where: { userId?: string; organizationId?: string }) {
  const month = new Date();
  month.setUTCDate(1);
  month.setUTCHours(0, 0, 0, 0);
  const sum = await db.aiUsage.aggregate({ where: { ...where, createdAt: { gte: month } }, _sum: { costMicroUsd: true } });
  return (sum._sum.costMicroUsd ?? 0) / 1_000_000;
}

async function checkLimits({ userId, organizationId }: Scope) {
  const config = await settings();
  if ((await spent({ userId })) >= config.aiUserMonthlyUsd) throw new HttpError(429, 'AI_LIMIT');
  if (organizationId && (await spent({ organizationId })) >= config.aiOrgMonthlyUsd) throw new HttpError(429, 'AI_LIMIT');
  // Bezpiecznik operatora: łączny miesięczny wydatek całej platformy.
  if ((await spent({})) >= config.aiPlatformMonthlyUsd) throw new HttpError(429, 'AI_LIMIT');
  return config;
}

export type Request = {
  tier: Tier;
  system: string;
  messages: Anthropic.Beta.BetaMessageParam[];
  tools?: Anthropic.Beta.BetaTool[];
  schema?: Record<string, unknown>;
  maxTokens?: number;
};

/** Jedyne miejsce, przez które idzie każde wywołanie modelu: limit, koszt i błędy. */
export async function complete(scope: Scope, request: Request) {
  if (!aiConfigured) throw unavailable();
  const config = await checkLimits(scope);
  const name = request.tier === 'fast' ? config.aiModelFast : config.aiModelStandard;
  // Modele z filtrami bezpieczeństwa mają zapasową ścieżkę po odmowie.
  const fallbacks = /^claude-(opus|sonnet)-5-[56]/.test(name);
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await anthropic().beta.messages.create({
      model: name,
      max_tokens: request.maxTokens ?? 8000,
      system: request.system,
      messages: request.messages,
      cache_control: { type: 'ephemeral' },
      output_config: {
        effort: request.tier === 'fast' ? 'low' : 'medium',
        ...(request.schema && { format: { type: 'json_schema' as const, schema: request.schema } }),
      },
      ...(request.tools && { tools: request.tools }),
      ...(fallbacks && { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
    });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) throw new HttpError(429, 'AI_BUSY');
    if (error instanceof Anthropic.APIError) {
      console.error('AI', error.status, error.message);
      throw unavailable();
    }
    throw error;
  }
  const usage = response.usage;
  const [input, output, cached] = prices[response.model] ?? [8, 40, 0.8];
  const written = usage.cache_creation_input_tokens ?? 0;
  const read = usage.cache_read_input_tokens ?? 0;
  await db.aiUsage.create({
    data: {
      ...scope,
      model: response.model,
      inputTokens: usage.input_tokens + written + read,
      outputTokens: usage.output_tokens,
      cacheReadTokens: read,
      // Tokeny × USD/mln = mikrodolary.
      costMicroUsd: Math.ceil(usage.input_tokens * input + written * input * 1.25 + read * cached + usage.output_tokens * output),
    },
  });
  if (response.stop_reason === 'refusal') throw new HttpError(422, 'AI_REFUSED');
  if (response.stop_reason !== 'end_turn' && response.stop_reason !== 'tool_use') throw new HttpError(502, 'AI_INCOMPLETE');
  return response;
}

export const textOf = (response: Anthropic.Beta.BetaMessage) =>
  response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();

export async function transcribe(file: { data: Buffer; fileName: string; mime: string }) {
  if (!env.AI_TRANSCRIBE_URL) throw new HttpError(503, 'TRANSCRIPTION_UNAVAILABLE');
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(file.data)], { type: file.mime }), file.fileName);
  form.set('model', env.AI_TRANSCRIBE_MODEL);
  form.set('language', 'pl');
  const response = await fetch(env.AI_TRANSCRIBE_URL, {
    method: 'POST',
    body: form,
    headers: env.AI_TRANSCRIBE_KEY ? { authorization: `Bearer ${env.AI_TRANSCRIBE_KEY}` } : {},
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null);
  const text = response?.ok ? ((await response.json()) as { text?: string }).text?.trim() : null;
  if (!text) throw new HttpError(503, 'TRANSCRIPTION_UNAVAILABLE');
  return text;
}
