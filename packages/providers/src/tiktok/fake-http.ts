import type { HttpClient } from "@repurpose/config";

export interface FakeTikTokRoute {
  method?: "GET" | "POST";
  path: string;
  status?: number;
  body: unknown;
  headers?: Readonly<Record<string, string>>;
}

export interface FakeTikTokHttp {
  http: HttpClient;
  calls: Array<{
    method: string;
    url: string;
    headers: Readonly<Record<string, string>>;
    body: string | null;
  }>;
}

export function createFakeTikTokHttp(routes: readonly FakeTikTokRoute[]): FakeTikTokHttp {
  const calls: FakeTikTokHttp["calls"] = [];
  const http: HttpClient = async (input, init) => {
    const urlString = typeof input === "string" ? input : input.toString();
    const url = new URL(urlString);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({
      method,
      url: urlString,
      headers: recordHeaders(init?.headers),
      body: init?.body === undefined || init.body === null ? null : String(init.body),
    });
    const route = routes.find(
      (candidate) =>
        (candidate.method ?? "GET") === method &&
        `${url.pathname}${url.search}` === candidate.path,
    );
    if (!route) {
      return Response.json(
        { error: { code: "fake_route_missing", message: "No fake route", log_id: "fake" } },
        { status: 599 },
      );
    }
    return Response.json(route.body, {
      status: route.status ?? 200,
      headers: route.headers,
    });
  };
  return { http, calls };
}

function recordHeaders(value: unknown): Readonly<Record<string, string>> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, string> = {};
  const forEach = Reflect.get(value, "forEach");
  if (typeof forEach === "function") {
    Reflect.apply(forEach, value, [
      (headerValue: unknown, headerName: unknown) => {
        if (typeof headerName === "string") {
          result[headerName.toLowerCase()] = String(headerValue);
        }
      },
    ]);
    return result;
  }
  for (const [headerName, headerValue] of Object.entries(value)) {
    if (headerValue !== undefined) {
      result[headerName.toLowerCase()] = String(headerValue);
    }
  }
  return result;
}
