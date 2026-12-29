import { describe, expect, it } from "vitest";
import { everyinfraSearchResults } from "./everyinfraClient.js";
import { PRICES, costUsd } from "./pricing.js";

describe("everyinfraClient", () => {
  it("maps POST /api/v1/search web results cleanly", async () => {
    let seenBody: any = null;
    const mockFetch: typeof fetch = async (_url, init) => {
      seenBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          id: "req_test",
          tool: "web",
          results: [
            { title: "Vitest Docs", url: "https://vitest.dev", snippet: "Fast unit test framework" },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const results = await everyinfraSearchResults("vitest docs", 5, {
      apiKey: "ei_test",
      fetchImpl: mockFetch,
    });
    expect(seenBody).toEqual({ tool: "web", q: "vitest docs", num: 5 });
    expect(results).toEqual([
      { title: "Vitest Docs", url: "https://vitest.dev", snippet: "Fast unit test framework" },
    ]);
  });

  it("registers accurate list pricing in PRICES", () => {
    expect(PRICES.everyinfra).toBeDefined();
    expect(costUsd("everyinfra", { searches: 1000, fetchedUrls: [] })).toBeCloseTo(0.6944, 4);
    expect(costUsd("everyinfra", { searches: 0, fetchedUrls: ["https://example.com"] })).toBeCloseTo(0.0006944, 6);
  });
});
