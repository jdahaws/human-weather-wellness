import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/r2";

// Committed synthetic fixtures, so tests never depend on whatever live data is on this machine
const DIST_DATA_DIR = path.resolve(__dirname, "..", "..", "web", "public", "mock-data");

function createMockR2Bucket(baseDir: string): R2Bucket {
  return {
    async get(key: string) {
      const fullPath = path.join(baseDir, key);
      if (!fs.existsSync(fullPath)) return null;
      const buf = fs.readFileSync(fullPath);
      return {
        key,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(buf));
            controller.close();
          },
        }),
        httpEtag: `"mock-etag-${buf.length}"`,
        async json() {
          return JSON.parse(buf.toString("utf-8"));
        },
        async text() {
          return buf.toString("utf-8");
        },
      } as unknown as R2ObjectBody;
    },
  } as unknown as R2Bucket;
}

const env: Env = {
  DATA_BUCKET: createMockR2Bucket(DIST_DATA_DIR),
};

describe("Human Weather Wellness Cloudflare Worker", () => {
  it("serves GET /api/v1/manifest with all 4 active regions, CORS, Cache-Control, and CC BY 4.0 headers", async () => {
    const res = await worker.fetch(new Request("https://example.org/api/v1/manifest"), env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("X-Data-License")).toBe("CC-BY-4.0");
    expect(res.headers.get("Cache-Control")).toContain("max-age=300");

    const data = (await res.json()) as {
      regions: Array<{ id: string; status: string }>;
      attribution: { non_commercial: boolean };
    };
    expect(data.attribution.non_commercial).toBe(true);
    expect(data.regions.map((r) => r.id)).toEqual([
      "sahel",
      "south-asia-heat",
      "tropical-arbovirus",
      "urban-smoke-basins",
    ]);
    expect(data.regions.every((r) => r.status === "active")).toBe(true);
  });

  it("serves regional summaries, city series, and CSV archives across all 4 regions", async () => {
    for (const [region, city] of [
      ["sahel", "niamey"],
      ["south-asia-heat", "jacobabad"],
      ["tropical-arbovirus", "manaus"],
      ["urban-smoke-basins", "chiang-mai"],
    ]) {
      const summaryRes = await worker.fetch(
        new Request(`https://example.org/api/v1/regions/${region}/summary`),
        env
      );
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.headers.get("Cache-Control")).toContain("max-age=3600");
      const summary = (await summaryRes.json()) as { latest_archive_date: string; cities: unknown[] };
      expect(summary.cities).toHaveLength(5);

      const seriesRes = await worker.fetch(
        new Request(`https://example.org/api/v1/regions/${region}/series/${city}`),
        env
      );
      expect(seriesRes.status).toBe(200);
      const series = (await seriesRes.json()) as { points: unknown[] };
      expect(series.points).toHaveLength(90);

      const csvRes = await worker.fetch(
        new Request(`https://example.org/api/v1/regions/${region}/archive/${summary.latest_archive_date}.csv`),
        env
      );
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get("Content-Type")).toContain("text/csv");
      expect(csvRes.headers.get("Cache-Control")).toContain("immutable");
      const csvText = await csvRes.text();
      expect(csvText).toContain(city);
    }
  });

  it("serves SEO & GEO endpoints (/robots.txt, /sitemap.xml, /llms.txt, /llms-full.txt, /.well-known/mcp.json)", async () => {
    const robotsRes = await worker.fetch(new Request("https://example.org/robots.txt"), env);
    expect(robotsRes.status).toBe(200);
    const robots = await robotsRes.text();
    expect(robots).toContain("Sitemap: https://example.org/sitemap.xml");
    expect(robots).toContain("PerplexityBot");

    const sitemapRes = await worker.fetch(new Request("https://example.org/sitemap.xml"), env);
    expect(sitemapRes.status).toBe(200);
    expect(sitemapRes.headers.get("Content-Type")).toContain("application/xml");
    const xml = await sitemapRes.text();
    expect(xml).toContain("https://example.org/privacy-policy");
    expect(xml).toContain("https://example.org/regions/south-asia-heat/jacobabad");
    expect(xml).toContain("https://example.org/regions/urban-smoke-basins/chiang-mai");

    const llmsRes = await worker.fetch(new Request("https://example.org/llms.txt"), env);
    expect(llmsRes.status).toBe(200);
    const llms = await llmsRes.text();
    expect(llms).toContain("Human Weather Wellness Monitor");
    expect(llms).toContain("https://example.org/mcp");
    expect(llms).toContain("South Asia Wet-Bulb Heat");

    const fullRes = await worker.fetch(new Request("https://example.org/llms-full.txt"), env);
    expect(fullRes.status).toBe(200);
    const full = await fullRes.text();
    expect(full).toContain("Jacobabad");
    expect(full).toContain("Manaus");
    expect(full).toContain("Kathmandu");
    expect(full).toContain("CC BY 4.0");

    const wellKnownRes = await worker.fetch(
      new Request("https://example.org/.well-known/mcp.json"),
      env
    );
    expect(wellKnownRes.status).toBe(200);
    const wk = (await wellKnownRes.json()) as { endpoint: string; tools: string[] };
    expect(wk.endpoint).toBe("https://example.org/mcp");
    expect(wk.tools).toContain("get_regional_health_summary");

    const auth = await worker.fetch(new Request("https://example.org/.well-known/mcp-registry-auth"), env);
    expect(await auth.text()).toMatch(/^v=MCPv1; k=ed25519; p=\S{44}\n$/);
  });

  it("serves all 20 cities in one overview over REST and MCP", async () => {
    const rest = await worker.fetch(new Request("https://example.org/api/v1/pressure"), env);
    expect(rest.status).toBe(200);
    const data = (await rest.json()) as { regions: Array<{ cities: unknown[] }> };
    expect(data.regions.flatMap((r) => r.cities)).toHaveLength(20);

    const mcp = await worker.fetch(
      new Request("https://example.org/mcp", {
        method: "POST",
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "get_pressure_overview", arguments: {} },
        }),
      }),
      env
    );
    const { result } = (await mcp.json()) as {
      result: { isError: boolean; structuredContent: { regions: Array<{ cities: Array<{ text: string }> }> } };
    };
    expect(result.isError).toBe(false);
    const cities = result.structuredContent.regions.flatMap((r) => r.cities);
    expect(cities).toHaveLength(20);
    expect(cities.every((c) => c.text && !("outlook" in c))).toBe(true);
  });

  it("answers 'compared to normal' over MCP, for all cities and day by day", async () => {
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await worker.fetch(
        new Request("https://example.org/mcp", {
          method: "POST",
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
        }),
        env
      );
      return ((await res.json()) as { result: { structuredContent: any } }).result.structuredContent;
    };

    const overview = await call("get_pressure_overview", {});
    const niamey = overview.regions[0].cities.find((c: { slug: string }) => c.slug === "niamey");
    expect(niamey.vs_normal.baseline_period).toBe("1991-2020");
    expect(niamey.vs_normal.temp_comparison).toMatch(/normal$/);
    expect(niamey.vs_normal.text).toContain("Niamey, Niger on Dec 24: average temperature");
    expect(overview._meta.attribution).toContain("Copernicus Climate Change Service");

    const series = await call("get_city_exposure_series", { region: "sahel", city: "niamey", days: 14 });
    expect(series.points.every((p: { temp_departure_c?: unknown }) => typeof p.temp_departure_c === "number")).toBe(true);
  });

  it("gives each page its own link preview, and still serves pages when data is missing", async () => {
    const html = fs.readFileSync(path.resolve(__dirname, "..", "..", "web", "index.html"), "utf-8");
    const ASSETS = {
      fetch: async () => new Response(html, { headers: { "Content-Type": "text/html", ETag: '"x"' } }),
    } as unknown as Fetcher;
    const page = async (p: string, e: Env) => {
      const res = await worker.fetch(new Request(`https://example.org${p}`), e);
      expect(res.status).toBe(200);
      expect(res.headers.get("ETag")).toBeNull();
      return res.text();
    };
    const withAssets = { ...env, ASSETS };

    const city = await page("/regions/sahel/kano", withAssets);
    expect(city).toMatch(/og:description" content="Kano, Nigeria: dry, dusty air scored \d+\/100/);
    expect(city).toContain('og:image" content="https://example.org/og-card.png"');
    expect(city.match(/<title>/g)).toHaveLength(1);

    const unknown = await page('/regions/sahel/"><script>x', withAssets);
    expect(unknown).toContain('rel="canonical" href="https://example.org/regions/sahel"');
    expect(unknown).not.toContain("<script>x");

    const noData = { ASSETS, DATA_BUCKET: createMockR2Bucket("/nonexistent") };
    expect(await page("/regions/sahel/kano", noData)).toContain(
      'href="https://example.org/regions/sahel/kano"'
    );
  });

  const callTool = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await worker.fetch(
      new Request("https://example.org/mcp", {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      }),
      env
    );
    return ((await res.json()) as { result: { isError: boolean; structuredContent: any } }).result;
  };

  it("explains over MCP why dry, dusty air matters, wherever a score is given", async () => {
    const why = await callTool("get_why_it_matters", { region: "sahel" });
    const [sahel] = why.structuredContent.regions;
    expect(sahel.summary).toContain("meningitis");
    expect(sahel.how_weather_could_lead_to_illness[1].sources[0].url).toContain("doi.org");
    expect((await callTool("get_why_it_matters")).structuredContent.regions).toHaveLength(4);
    expect((await callTool("get_why_it_matters", { region: "constructor" })).isError).toBe(true);

    const overview = await callTool("get_pressure_overview");
    expect(overview.structuredContent.regions.every((r: any) => r.why_it_matters)).toBe(true);
    const summary = await callTool("get_regional_health_summary", { region: "sahel" });
    expect(summary.structuredContent.why_it_matters).toContain("meningitis");
    const series = await callTool("get_city_exposure_series", { region: "sahel", city: "kano" });
    expect(series.structuredContent.why_it_matters).toContain("meningitis");
  });

  it("compares with normal over MCP for all cities, one region or one city", async () => {
    const all = await callTool("get_compared_to_normal");
    expect(all.structuredContent.regions.flatMap((r: any) => r.cities)).toHaveLength(20);
    const one = await callTool("get_compared_to_normal", { city: "niamey" });
    expect(one.structuredContent.regions).toHaveLength(1);
    expect(one.structuredContent.regions[0].cities[0].vs_normal.baseline_period).toBe("1991-2020");
    expect((await callTool("get_compared_to_normal", { region: "sahel", city: "hanoi" })).isError).toBe(true);
  });

  it("gives crawlers the health explanation without JavaScript, as HTML and Markdown", async () => {
    const html = fs.readFileSync(path.resolve(__dirname, "..", "..", "web", "index.html"), "utf-8");
    const ASSETS = {
      fetch: async () => new Response(html, { headers: { "Content-Type": "text/html" } }),
    } as unknown as Fetcher;
    const get = async (p: string, e: Env = { ...env, ASSETS }) =>
      worker.fetch(new Request(`https://example.org${p}`), e);

    const region = await (await get("/regions/sahel")).text();
    expect(region).toMatch(/<title>[^<]*meningitis/);
    expect(region).toMatch(/<div id="root"><main[^>]*><h1>[^<]*meningitis/);
    expect(region).toContain('href="https://example.org/regions/sahel.md"');
    for (const [, json] of region.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(json);
    expect(await (await get("/regions/sahel/kano")).text()).toContain("<h2>Compared to normal</h2>");
    expect(await (await get("/")).text()).toContain("meningitis belt, where");
    expect(await (await get("/methodology")).text()).toContain('<div id="root"></div>');

    const md = await get("/regions/sahel.md");
    expect(md.headers.get("Content-Type")).toContain("text/markdown");
    expect(md.headers.get("Link")).toBe('<https://example.org/regions/sahel>; rel="canonical"');
    const text = await md.text();
    expect(text).toContain("How the weather could lead to illness");
    expect(text).toContain("Compared to normal: Kano, Nigeria");
    expect((await get("/regions/nowhere.md")).status).toBe(404);

    const noData = { ASSETS, DATA_BUCKET: createMockR2Bucket("/nonexistent") };
    expect(await (await get("/regions/sahel", noData)).text()).toContain("How the weather could lead to illness");
    expect((await get("/regions/sahel.md", noData)).status).toBe(200);
  });

  it("rejects path traversal and invalid slugs", async () => {
    const badRegion = await worker.fetch(
      new Request("https://example.org/api/v1/regions/..%2Fsecret/summary"),
      env
    );
    expect(badRegion.status).toBe(400);

    const badDate = await worker.fetch(
      new Request("https://example.org/api/v1/regions/sahel/archive/not-a-date.csv"),
      env
    );
    expect(badDate.status).toBe(400);
  });

  it("handles Streamable HTTP MCP initialize, tools/list, and tools/call across regions", async () => {
    const initRes = await worker.fetch(
      new Request("https://example.org/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      }),
      env
    );
    expect(initRes.status).toBe(200);

    const callRes = await worker.fetch(
      new Request("https://example.org/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "get_city_exposure_series",
            arguments: { region: "south-asia-heat", city: "jacobabad", days: 21 },
          },
        }),
      }),
      env
    );
    const callJson = (await callRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          returned_points: number;
          _meta: { license: string; non_commercial: boolean };
        };
      };
    };
    expect(callJson.result.isError).toBe(false);
    expect(callJson.result.structuredContent.returned_points).toBe(21);
    expect(callJson.result.structuredContent._meta.license).toBe("CC BY 4.0");
    expect(callJson.result.structuredContent._meta.non_commercial).toBe(true);
  });

  const mcp = (init: RequestInit) => worker.fetch(new Request("https://example.org/mcp", init), env);

  it("answers MCP event-stream GETs with 405 so clients don't reconnect in a loop", async () => {
    const stream = await mcp({ headers: { Accept: "text/event-stream" } });
    expect(stream.status).toBe(405);
    expect(stream.headers.get("Allow")).toContain("POST");
    expect((await mcp({ headers: { Accept: "text/html" } })).status).toBe(200);
  });

  it("accepts any MCP notification with an empty 202", async () => {
    const res = await mcp({
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled" }),
    });
    expect(res.status).toBe(202);
    expect(await res.text()).toBe("");
  });

  it("allows the MCP-Protocol-Version header in browser preflights", async () => {
    const res = await mcp({ method: "OPTIONS" });
    expect(res.headers.get("Access-Control-Allow-Headers")).toContain("MCP-Protocol-Version");
  });

  describe("edge cache", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("ignores query strings and caches the digest, but never caches errors", async () => {
      const store = new Map<string, Response>();
      vi.stubGlobal("caches", {
        default: {
          match: async (req: Request) => store.get(req.url)?.clone(),
          put: async (req: Request, res: Response) => void store.set(req.url, res),
        },
      });
      let reads = 0;
      const counting: Env = {
        DATA_BUCKET: {
          get: (key: string) => {
            reads += 1;
            return env.DATA_BUCKET.get(key);
          },
        } as unknown as R2Bucket,
      };
      const get = (p: string) => worker.fetch(new Request(`https://example.org${p}`), counting);

      await get("/api/v1/manifest?x=1");
      const hit = await get("/api/v1/manifest?x=2");
      expect(hit.headers.get("X-Cache-Status")).toBe("HIT");
      expect(reads).toBe(1);

      await get("/llms-full.txt");
      const afterDigest = reads;
      await get("/llms-full.txt?x=3");
      expect(reads).toBe(afterDigest);

      expect((await get("/api/v1/regions/nowhere/summary")).status).toBe(404);
      expect([...store.keys()].some((k) => k.includes("nowhere"))).toBe(false);
    });
  });
});
