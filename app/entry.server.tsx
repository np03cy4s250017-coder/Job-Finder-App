import { randomBytes, randomUUID } from "node:crypto";
import { PassThrough } from "node:stream";

import type { EntryContext, RouterContextProvider } from "react-router";
import { createReadableStreamFromReadable } from "@react-router/node";
import { ServerRouter } from "react-router";
import { isbot } from "isbot";
import type { RenderToPipeableStreamOptions } from "react-dom/server";
import { renderToPipeableStream } from "react-dom/server";

import { currentRequestId, requestIdRouterContext, withRequestId } from "./.server/observability/context";
import { logger } from "./.server/observability/logger";
import { reportError } from "./.server/observability/sentry";
import { NonceProvider } from "./nonce";

export const streamTimeout = 5_000;

function securityHeaders(nonce: string): Record<string, string> {
  return {
    "Content-Security-Policy": [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
      "style-src 'self'",
      // Deliberately loose for one phase only: company logos are still
      // arbitrary URLs. Phase 4 moves them to R2 and this tightens to
      // "'self' https://<r2-domain>".
      "img-src 'self' https: data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join("; "),
    // No `preload` yet — that is difficult to reverse and should wait until
    // the production domain is settled.
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  };
}

// Optional hook React Router calls for every unhandled server-side error
// (loader/action throws, resource-route failures, render errors after the
// shell has already flushed). It never touches the response — only logging.
export function handleError(error: unknown, { request }: { request: Request }): void {
  // Don't log errors caused by the client disconnecting; they aren't ours to
  // fix and would just be noise correlated with a requestId nobody can act on.
  if (request.signal.aborted) return;
  logger.error("Unhandled server error", {
    error,
    method: request.method,
    url: request.url,
  });
  // reportError itself skips thrown Response objects (redirects, 403, 404,
  // 429, ...) — those are control flow, not failures, and reporting them
  // would burn the Sentry free tier on ordinary traffic within a day. It is
  // also a no-op with no SENTRY_DSN configured, and never throws.
  reportError(error, {
    requestId: currentRequestId(),
    route: new URL(request.url).pathname,
  });
}

export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  loadContext: RouterContextProvider,
) {
  // root.tsx's middleware mints this id before any loader/action runs and
  // enters the AsyncLocalStorage scope for the data-loading phase; read it
  // back here rather than minting a second, uncorrelated id for the render
  // phase. The fallback only matters for requests that never reach root's
  // middleware (there are none in this app today, but a resource route added
  // without going through root would otherwise get an undefined requestId).
  const requestId = loadContext.get(requestIdRouterContext) ?? randomUUID();
  return withRequestId(requestId, () => {
    const nonce = randomBytes(16).toString("base64");
    for (const [name, value] of Object.entries(securityHeaders(nonce))) {
      responseHeaders.set(name, value);
    }

    // https://httpwg.org/specs/rfc9110.html#HEAD
    if (request.method.toUpperCase() === "HEAD") {
      return new Response(null, {
        status: responseStatusCode,
        headers: responseHeaders,
      });
    }

    return new Promise((resolve, reject) => {
      let shellRendered = false;
      let userAgent = request.headers.get("user-agent");

      // Ensure requests from bots and SPA Mode renders wait for all content to load before responding
      // https://react.dev/reference/react-dom/server/renderToPipeableStream#waiting-for-all-content-to-load-for-crawlers-and-static-generation
      let readyOption: keyof RenderToPipeableStreamOptions =
        (userAgent && isbot(userAgent)) || routerContext.isSpaMode
          ? "onAllReady"
          : "onShellReady";

      // Abort the rendering stream after the `streamTimeout` so it has time to
      // flush down the rejected boundaries
      let timeoutId: ReturnType<typeof setTimeout> | undefined = setTimeout(
        () => abort(),
        streamTimeout + 1000,
      );

      const { pipe, abort } = renderToPipeableStream(
        <NonceProvider value={nonce}>
          <ServerRouter context={routerContext} url={request.url} nonce={nonce} />
        </NonceProvider>,
        {
          nonce,
          [readyOption]() {
            shellRendered = true;
            const body = new PassThrough({
              final(callback) {
                // Clear the timeout to prevent retaining the closure and memory leak
                clearTimeout(timeoutId);
                timeoutId = undefined;
                callback();
              },
            });
            const stream = createReadableStreamFromReadable(body);

            responseHeaders.set("Content-Type", "text/html");

            pipe(body);

            resolve(
              new Response(stream, {
                headers: responseHeaders,
                status: responseStatusCode,
              }),
            );
          },
          onShellError(error: unknown) {
            reject(error);
          },
          onError(error: unknown) {
            responseStatusCode = 500;
            // Log streaming rendering errors from inside the shell.  Don't log
            // errors encountered during initial shell rendering since they'll
            // reject and get logged in handleDocumentRequest.
            if (shellRendered) {
              logger.error("Streaming render error", { error });
            }
          },
        },
      );
    });
  });
}
