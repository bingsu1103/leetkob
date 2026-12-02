import type { HttpApiOptions } from "../../backend/src/bootstrap/http-api.options.js";
import { createHttpApi } from "../../backend/src/bootstrap/http-api.factory.js";

interface RequestOptions {
  url: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string | undefined>;
  payload?: unknown;
  sameOrigin?: boolean;
}

export function buildApp(options: HttpApiOptions) {
  const ready = createHttpApi(options);
  const listening = ready.then(async (app) => {
    await app.listen(0, "127.0.0.1");
    return app.getUrl();
  });

  return {
    async inject({
      url,
      method,
      headers,
      payload,
      sameOrigin,
    }: RequestOptions) {
      const requestHeaders = new Headers();
      for (const [name, value] of Object.entries(headers ?? {})) {
        if (value !== undefined) requestHeaders.set(name, value);
      }
      if (
        payload !== undefined &&
        typeof payload !== "string" &&
        !requestHeaders.has("content-type")
      ) {
        requestHeaders.set("content-type", "application/json");
      }
      const requestUrl = new URL(url, await listening);
      if (sameOrigin) requestHeaders.set("origin", requestUrl.origin);
      const response = await fetch(requestUrl, {
        method: method ?? "GET",
        headers: requestHeaders,
        ...(payload === undefined
          ? {}
          : {
              body:
                typeof payload === "string" ? payload : JSON.stringify(payload),
            }),
      });
      const body = await response.text();
      return {
        statusCode: response.status,
        headers: Object.fromEntries(response.headers),
        body,
        json<T>(): T {
          return JSON.parse(body) as T;
        },
      };
    },
    async close() {
      await listening;
      await (await ready).close();
    },
  };
}
