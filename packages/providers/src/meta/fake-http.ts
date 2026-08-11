import type { HttpClient } from "@repurpose/config";

/**
 * Test-only Meta Graph API dispatcher. Matches on `pathname + query` prefix
 * so tests can assert exact URLs are being called (not just any URL). Every
 * response is synthetic (hand-authored from Meta's public v22 docs); no live
 * capture ever enters the repo.
 */
export interface FakeMetaRoute {
  method?: "GET" | "POST" | "DELETE";
  /** substring match on `url.pathname` — e.g. "/oauth/access_token" */
  pathIncludes: string;
  /** additional query-string substring match, e.g. "grant_type=fb_exchange_token" */
  queryIncludes?: string;
  status?: number;
  body: unknown;
  headers?: Readonly<Record<string, string>>;
}

export interface FakeMetaHttp {
  http: HttpClient;
  calls: Array<{ method: string; url: string }>;
}

export function createFakeMetaHttp(routes: readonly FakeMetaRoute[]): FakeMetaHttp {
  const calls: Array<{ method: string; url: string }> = [];
  const http: HttpClient = async (input, init) => {
    const urlStr = typeof input === "string" ? input : input.toString();
    const url = new URL(urlStr);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ method, url: urlStr });

    const match = routes.find((r) => {
      if ((r.method ?? "GET").toUpperCase() !== method) return false;
      if (!url.pathname.includes(r.pathIncludes)) return false;
      if (r.queryIncludes && !url.search.includes(r.queryIncludes)) return false;
      return true;
    });

    if (!match) {
      return new Response(
        JSON.stringify({
          error: { message: `no fake route for ${method} ${url.pathname}${url.search}`, code: 0 },
        }),
        { status: 599, headers: { "content-type": "application/json" } },
      );
    }
    const body =
      typeof match.body === "string" ? match.body : JSON.stringify(match.body);
    return new Response(body, {
      status: match.status ?? 200,
      headers: { "content-type": "application/json", ...(match.headers ?? {}) },
    });
  };
  return { http, calls };
}
