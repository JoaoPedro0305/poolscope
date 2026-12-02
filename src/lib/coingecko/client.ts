/**
 * Cliente HTTP central da CoinGecko API.
 *
 * Responsabilidades: limite de taxa (janela deslizante de 60 s), retry com backoff
 * apenas para 429/5xx/erro de rede, cache em memória com TTL, deduplicação de
 * requisições idênticas em andamento e um hook para registrar cada chamada.
 *
 * A chave nunca é registrada nem incluída em mensagens de erro.
 */

export interface CallRecord {
  endpoint: string; // caminho sem query string, ex. /onchain/networks/solana/pools/multi/...
  status: number | null; // null = erro de rede
  durationMs: number;
  attempt: number;
  cached: boolean;
  at: Date;
}

export interface ClientOptions {
  apiKey: string;
  baseUrl?: string;
  /** Requisições por minuto permitidas pelo cliente (margem abaixo do limite do plano). */
  maxPerMinute?: number;
  maxRetries?: number;
  /** TTL padrão do cache em ms. 0 desliga o cache. */
  defaultTtlMs?: number;
  timeoutMs?: number;
  onCall?: (record: CallRecord) => void;
  // Injeções para teste
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export type QueryValue = string | number | boolean | undefined | null;

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  /** Sobrescreve o TTL padrão. 0 = não usar cache. */
  ttlMs?: number;
}

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly endpoint: string,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "CoinGeckoError";
  }

  /** 401/403/10005: recurso fora do plano ou chave inválida. */
  get isPlanOrAuth(): boolean {
    return this.status === 401 || this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }
}

const DEFAULT_BASE_URL = "https://pro-api.coingecko.com/api/v3";

export function buildUrl(baseUrl: string, path: string, query?: Record<string, QueryValue>): string {
  const url = new URL(baseUrl.replace(/\/+$/, "") + (path.startsWith("/") ? path : `/${path}`));
  if (query) {
    for (const key of Object.keys(query).sort()) {
      const value = query[key];
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

/** Erro de rede, 408 (timeout do servidor, visto no megafilter), 429 e 5xx são transitórios. */
function isRetryable(status: number | null): boolean {
  return status === null || status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export function createCoinGeckoClient(options: ClientOptions) {
  if (typeof window !== "undefined") {
    throw new Error("O cliente CoinGecko só pode ser usado no servidor.");
  }
  if (!options.apiKey) {
    throw new Error("COINGECKO_API_KEY ausente.");
  }

  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
  const maxPerMinute = options.maxPerMinute ?? 400;
  const maxRetries = options.maxRetries ?? 3;
  const defaultTtlMs = options.defaultTtlMs ?? 60_000;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = options.random ?? Math.random;

  const sentAt: number[] = []; // timestamps das requisições na última janela
  let gate: Promise<void> = Promise.resolve();
  const cache = new Map<string, { expires: number; value: unknown }>();
  const inFlight = new Map<string, Promise<unknown>>();
  const stats = { requests: 0, cacheHits: 0, deduped: 0, retries: 0, errors: 0 };

  /** Reserva um slot na janela de 60 s, serializando as reservas. */
  function acquireSlot(): Promise<void> {
    const next = gate.then(async () => {
      for (;;) {
        const t = now();
        while (sentAt.length && t - sentAt[0] >= 60_000) sentAt.shift();
        if (sentAt.length < maxPerMinute) {
          sentAt.push(t);
          return;
        }
        await sleep(60_000 - (t - sentAt[0]) + 5);
      }
    });
    gate = next.catch(() => undefined);
    return next;
  }

  function backoffMs(attempt: number, retryAfter: string | null): number {
    const header = retryAfter ? Number(retryAfter) : NaN;
    if (Number.isFinite(header) && header >= 0) return Math.min(header * 1000, 60_000);
    const base = 1000 * 2 ** (attempt - 1); // 1s, 2s, 4s...
    return Math.min(base + random() * 500, 30_000);
  }

  async function execute<T>(path: string, url: string): Promise<T> {
    const endpoint = path.split("?")[0];
    for (let attempt = 1; ; attempt++) {
      await acquireSlot();
      const started = now();
      let status: number | null = null;
      let retryAfter: string | null = null;
      let body: unknown;
      try {
        stats.requests++;
        const res = await fetchImpl(url, {
          headers: { accept: "application/json", "x-cg-pro-api-key": options.apiKey },
          signal: AbortSignal.timeout(timeoutMs),
        });
        status = res.status;
        retryAfter = res.headers.get("retry-after");
        const text = await res.text();
        try {
          body = text ? JSON.parse(text) : null;
        } catch {
          body = text.slice(0, 500);
        }
      } catch {
        status = null;
      }
      options.onCall?.({ endpoint, status, durationMs: now() - started, attempt, cached: false, at: new Date(started) });

      if (status !== null && status >= 200 && status < 300) return body as T;

      if (isRetryable(status) && attempt <= maxRetries) {
        stats.retries++;
        await sleep(backoffMs(attempt, retryAfter));
        continue;
      }

      stats.errors++;
      const apiMessage =
        body && typeof body === "object" && "status" in body
          ? (body as { status?: { error_message?: string } }).status?.error_message
          : undefined;
      throw new CoinGeckoError(
        `CoinGecko ${status ?? "network error"} em ${endpoint}${apiMessage ? `: ${apiMessage}` : ""}`,
        status,
        endpoint,
        body,
      );
    }
  }

  async function get<T = unknown>(path: string, req: RequestOptions = {}): Promise<T> {
    const url = buildUrl(baseUrl, path, req.query);
    const ttl = req.ttlMs ?? defaultTtlMs;

    if (ttl > 0) {
      const hit = cache.get(url);
      if (hit && hit.expires > now()) {
        stats.cacheHits++;
        options.onCall?.({ endpoint: path.split("?")[0], status: 200, durationMs: 0, attempt: 0, cached: true, at: new Date(now()) });
        return hit.value as T;
      }
    }

    const pending = inFlight.get(url);
    if (pending) {
      stats.deduped++;
      return pending as Promise<T>;
    }

    const promise = execute<T>(path, url)
      .then((value) => {
        if (ttl > 0) cache.set(url, { expires: now() + ttl, value });
        return value;
      })
      .finally(() => inFlight.delete(url));
    inFlight.set(url, promise);
    return promise;
  }

  return {
    get,
    stats: () => ({ ...stats, cacheSize: cache.size, windowUsage: sentAt.length }),
    clearCache: () => cache.clear(),
  };
}

export type CoinGeckoClient = ReturnType<typeof createCoinGeckoClient>;
