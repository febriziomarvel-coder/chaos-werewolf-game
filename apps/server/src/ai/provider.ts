export interface LlmRequest { system: string; user: string; signal?: AbortSignal }
/** Kontrak penyedia model. Mengembalikan teks JSON mentah, atau null bila gagal/kuota habis. */
export interface LlmProvider {
  complete(req: LlmRequest): Promise<string | null>;
  status(): 'on' | 'limited' | 'off';
}
/** Untuk /health: alasan AI diam, tanpa membocorkan key. */
export type AiHealth = 'aktif' | 'kuota_habis' | 'key_ditolak' | 'tanpa_key';
export interface ProviderConfig {
  apiKey: string; baseUrl: string; models: string[]; dailyCalls: number; timeoutMs: number;
}
type Log = (event: string, data: Record<string, unknown>) => void;

/** null = tidak ada key, AI bermain tanpa mengobrol. */
export function configFromEnv(env: Record<string, string | undefined>): ProviderConfig | null {
  // Nama variabel diketik manual di dashboard, jadi tanda baca, spasi, dan huruf kecil dimaafkan (AI.API.KEY = AI_API_KEY).
  const entry = Object.entries(env).find(([k, v]) => ['AIAPIKEY', 'GROQAPIKEY'].includes(k.replace(/[^a-z]/gi, '').toUpperCase()) && typeof v === 'string' && v.trim());
  const apiKey = entry?.[1]?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: (env.AI_BASE_URL?.trim() || 'https://api.groq.com/openai/v1').replace(/\/+$/, ''),
    models: (env.AI_MODELS?.trim() || 'openai/gpt-oss-120b,qwen/qwen3.8-27b,openai/gpt-oss-20b').split(',').map((m) => m.trim()).filter(Boolean),
    dailyCalls: Number(env.AI_DAILY_CALLS) || 1000,
    timeoutMs: 8_000,
  };
}

const MAX_ATTEMPTS = 3;

/** Cocok untuk penyedia dengan API bergaya OpenAI: Groq, OpenRouter, Ollama, dan sejenisnya. */
export class OpenAiCompatible implements LlmProvider {
  private restUntil = new Map<string, number>();
  private day = '';
  private calls = 0;
  private dead = false;
  constructor(private cfg: ProviderConfig, private log: Log = () => {}, private now: () => number = Date.now) {}

  private ready() { return this.cfg.models.filter((m) => (this.restUntil.get(m) ?? 0) <= this.now()); }
  private budgetLeft() {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    if (today !== this.day) { this.day = today; this.calls = 0; }
    return this.calls < this.cfg.dailyCalls;
  }
  status() { return this.dead ? 'off' as const : this.budgetLeft() && this.ready().length ? 'on' as const : 'limited' as const; }

  async complete(req: LlmRequest): Promise<string | null> {
    // Timeout berlaku untuk seluruh percobaan, supaya AI tidak menjawab topik yang sudah lewat.
    const timeout = AbortSignal.timeout(this.cfg.timeoutMs);
    const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;
    const tried = new Set<string>();
    for (let i = 0; i < MAX_ATTEMPTS && !signal.aborted; i++) {
      const ready = this.ready();
      const model = ready.find((m) => !tried.has(m)) ?? ready[0];
      if (!model || this.dead || !this.budgetLeft()) return null;
      this.calls++;
      tried.add(model);
      try {
        const res = await fetch(`${this.cfg.baseUrl}/chat/completions`, {
          method: 'POST', signal,
          headers: { authorization: `Bearer ${this.cfg.apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model, temperature: 0.9, max_completion_tokens: 700, response_format: { type: 'json_object' },
            ...(model.includes('gpt-oss') ? { reasoning_effort: 'low' } : model.includes('qwen3') ? { reasoning_effort: 'none' } : {}),
            messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
          }),
        });
        const body = await res.json().catch(() => null) as { choices?: { message?: { content?: string } }[]; error?: { code?: string } } | null;
        const text = body?.choices?.[0]?.message?.content;
        if (res.ok && text) return text;
        this.onFailure(model, res, body?.error?.code);
      } catch (e) {
        if (req.signal?.aborted) return null;
        this.log('ai_call_failed', { model, error: (e as Error).name });
      }
    }
    return null;
  }

  private onFailure(model: string, res: Response, code?: string) {
    this.log('ai_call_failed', { model, status: res.status, code });
    const rest = (ms: number) => this.restUntil.set(model, this.now() + ms);
    if (res.status === 401 || res.status === 403) this.dead = true;
    else if (res.status === 429) rest(Math.max(1, Number(res.headers.get('retry-after')) || 60) * 1000);
    else if (res.status === 404 || code?.startsWith('model_')) rest(3_600_000);
  }
}
