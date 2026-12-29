import { ScraperFunction, SearchResult } from "./types.js";
import { createConcurrencyLimiter } from "./concurrency.js";
import { randomUUID } from "node:crypto";

// EveryInfra: unified search + page-read REST API (api.everyinfra.com/api/v1/search),
// no SDK required. Both `web` search and `read` page extraction share one Bearer key.

const BASE = "https://api.everyinfra.com/api/v1";
const EVERYINFRA_API_KEY = process.env.EVERYINFRA_API_KEY ?? "";

export const shouldRunEveryInfra = !!EVERYINFRA_API_KEY;

const runGated = createConcurrencyLimiter(5);
const MAX_ATTEMPTS = 4;
const RETRYABLE = new Set([429, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function request(
  path: string,
  body: Record<string, unknown>,
  timeoutMs: number,
  apiKey = EVERYINFRA_API_KEY,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  const idemKey = `sb-${randomUUID().slice(0, 16)}`;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      const backoff = Math.min(1000 * 2 ** (attempt - 1), 8000);
      await sleep(backoff * (0.5 + Math.random()));
    }
    const budget = deadline - Date.now();
    if (budget <= 500) break;
    const response = await runGated(() =>
      fetchImpl(`${BASE}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idemKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(budget),
      }),
    );
    if (!RETRYABLE.has(response.status)) return response;
    await response.body?.cancel().catch(() => {});
  }
  throw new Error("EveryInfra HTTP 429/5xx");
}

export async function everyinfraSearchResults(
  query: string,
  numResults: number,
  opts?: { apiKey?: string; fetchImpl?: typeof fetch },
): Promise<SearchResult[]> {
  const response = await request(
    "/search",
    { tool: "web", q: query, num: numResults },
    30000,
    opts?.apiKey ?? EVERYINFRA_API_KEY,
    opts?.fetchImpl ?? fetch,
  );
  if (!response.ok) {
    throw new Error(`EveryInfra HTTP ${response.status}`);
  }
  const data: any = await response.json();
  const rows = Array.isArray(data?.results) ? data.results : [];
  return rows.map((item: any) => ({
    title: item.title || "",
    url: item.url || "",
    snippet: item.snippet || item.description || "",
  }));
}

export const everyinfraScraperImpl: ScraperFunction = async (
  url: string,
  timeout = 30000,
) => {
  const startTime = Date.now();
  try {
    const response = await request("/search", { tool: "read", url }, timeout);
    if (!response.ok) {
      return {
        url,
        response: { title: "", content: "", scrapingTimeMs: Date.now() - startTime },
        error: `EveryInfra HTTP ${response.status}`,
      };
    }
    const data: any = await response.json();
    const first = Array.isArray(data?.results) ? data.results[0] : data?.data;
    return {
      url,
      response: {
        title: first?.title || "",
        content: first?.content || first?.markdown || first?.text || "",
        scrapingTimeMs: Date.now() - startTime,
      },
    };
  } catch (error) {
    return {
      url,
      response: { title: "", content: "", scrapingTimeMs: Date.now() - startTime },
      error: error instanceof Error ? error.message : String(error),
    };
  }
};
