import type { AppConfig } from '../shared/types.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * Calls the configured LLM provider and returns raw text (expected JSON when requested).
 */
export async function callLLM(
  config: AppConfig,
  messages: ChatMessage[],
  opts?: { jsonMode?: boolean; temperature?: number }
): Promise<string> {
  const temperature = opts?.temperature ?? 0.2;
  const jsonMode = opts?.jsonMode ?? true;

  switch (config.llmProvider) {
    case 'gemini':
      return callGemini(config, messages, { jsonMode, temperature });
    case 'openai':
      return callOpenAICompatible(config, messages, { jsonMode, temperature });
    case 'ollama':
      return callOllama(config, messages, { jsonMode, temperature });
    case 'demo':
    default:
      throw new Error('DEMO_MODE_DIRECT');
  }
}

async function callGemini(
  config: AppConfig,
  messages: ChatMessage[],
  opts: { jsonMode: boolean; temperature: number }
): Promise<string> {
  if (!config.geminiApiKey?.trim()) {
    throw new Error('Gemini API key belum diisi. Buka Settings untuk mengisi GEMINI_API_KEY.');
  }

  const systemParts = messages
    .filter((m) => m.role === 'system')
    .map((m) => ({ text: m.content }));

  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const model = config.geminiModel || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey.trim())}`;

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature: opts.temperature,
      ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  if (systemParts.length > 0) {
    body.systemInstruction = { parts: systemParts };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 400)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  if (!text) {
    throw new Error('Gemini API mengembalikan respons kosong.');
  }
  return text;
}

async function callOpenAICompatible(
  config: AppConfig,
  messages: ChatMessage[],
  opts: { jsonMode: boolean; temperature: number }
): Promise<string> {
  if (!config.openaiApiKey?.trim()) {
    throw new Error('OpenAI-compatible API key belum diisi di Settings.');
  }

  const base = (config.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const url = `${base}/chat/completions`;

  const body: Record<string, unknown> = {
    model: config.openaiModel || 'gpt-4o-mini',
    messages,
    temperature: opts.temperature,
    ...(opts.jsonMode ? { response_format: { type: 'json_object' } } : {}),
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.openaiApiKey.trim()}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI-compatible API error (${res.status}): ${errText.slice(0, 400)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content || '';
  if (!text) {
    throw new Error('OpenAI-compatible API mengembalikan respons kosong.');
  }
  return text;
}

async function callOllama(
  config: AppConfig,
  messages: ChatMessage[],
  opts: { jsonMode: boolean; temperature: number }
): Promise<string> {
  const base = (config.ollamaBaseUrl || 'http://localhost:11434').replace(/\/+$/, '');
  const url = `${base}/api/chat`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.ollamaModel || 'qwen2.5-coder:7b',
      messages,
      stream: false,
      ...(opts.jsonMode ? { format: 'json' } : {}),
      options: { temperature: opts.temperature },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Ollama API error (${res.status}): ${errText.slice(0, 400)}`);
  }

  const data = (await res.json()) as { message?: { content?: string } };
  const text = data.message?.content || '';
  if (!text) {
    throw new Error('Ollama mengembalikan respons kosong.');
  }
  return text;
}

/**
 * Extracts and parses a JSON object from an LLM response (handles markdown code fences).
 */
export function parseJsonResponse<T>(raw: string): T {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim()) as T;
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error(`Gagal mem-parsing JSON dari respons LLM: ${trimmed.slice(0, 200)}`);
  }
}
