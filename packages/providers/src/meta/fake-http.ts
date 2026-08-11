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
  calls: Array<{
    method: string;
    url: string;
    headers: Readonly<Record<string, string>>;
    body: string | null;
  }>;
}

export function createFakeMetaHttp(routes: readonly FakeMetaRoute[]): FakeMetaHttp {
  const calls: FakeMetaHttp["calls"] = [];
  const http: HttpClient = async (input, init) => {
    const urlStr = typeof input === "string" ? input : input.toString();
    const url = new URL(urlStr);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({
      method,
      url: urlStr,
      headers: recordHeaders(init?.headers),
      body: init?.body === undefined || init.body === null ? null : String(init.body),
    });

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

function recordHeaders(value: unknown): Readonly<Record<string, string>> {
  if (!value || typeof value !== "object") return {};
  const recorded: Record<string, string> = {};
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (Array.isArray(entry) && typeof entry[0] === "string") {
        recorded[entry[0].toLowerCase()] = String(entry[1]);
      }
    }
    return recorded;
  }
  const forEach = Reflect.get(value, "forEach");
  if (typeof forEach === "function") {
    Reflect.apply(forEach, value, [
      (headerValue: unknown, headerName: unknown) => {
        if (typeof headerName === "string") {
          recorded[headerName.toLowerCase()] = String(headerValue);
        }
      },
    ]);
    return recorded;
  }
  for (const [name, headerValue] of Object.entries(value)) {
    if (headerValue !== undefined) recorded[name.toLowerCase()] = String(headerValue);
  }
  return recorded;
}
