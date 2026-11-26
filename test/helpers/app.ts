import type { AppOptions } from "../../backend/src/app-options.js";
import { createApp } from "../../backend/src/app.js";

interface RequestOptions {
  url: string;
  method?: "GET" | "POST";
  headers?: Record<string, string | undefined>;
  payload?: unknown;
}

export function buildApp(options: AppOptions) {
  const ready = createApp(options);
  const listening = ready.then(async (app) => {
    await app.listen(0, "127.0.0.1");
    return app.getUrl();
  });

  return {
    async inject({ url, method, headers, payload }: RequestOptions) {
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
      const response = await fetch(new URL(url, await listening), {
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
