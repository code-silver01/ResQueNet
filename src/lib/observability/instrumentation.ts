import { NextRequest } from "next/server";
import { recordApiRequestMetric } from "./store";

const DYNAMIC_ID_PATTERNS: RegExp[] = [
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  /^(INC|RQ|JOB|MLJ|RESC|NR)-[A-Z0-9-]+$/i,
  /^\d+$/,
];

const EXCLUDED_ROUTES = new Set(["/api/observability/metrics", "/api/metrics"]);

/**
 * Normalizes API route strings so no query parameters, tokens, or unbounded IDs
 * ever enter SQLite endpoint metrics.
 */
export function normalizeRouteLabel(routeOrPath: string): string {
  const withoutQuery = (routeOrPath || "/api/unknown").split("?")[0].trim();
  const segments = withoutQuery
    .split("/")
    .filter(Boolean)
    .map((seg) => (DYNAMIC_ID_PATTERNS.some((rx) => rx.test(seg)) ? "[id]" : seg));

  return `/${segments.join("/")}`;
}

export type NextRouteHandler<TContext = unknown> = (
  req: NextRequest,
  context: TContext
) => Promise<Response> | Response;

export function withMetrics(
  routePattern: string,
  handler: (req: NextRequest) => Promise<Response> | Response
): (req: NextRequest, context?: unknown) => Promise<Response>;

export function withMetrics<TContext>(
  routePattern: string,
  handler: (req: NextRequest, context: TContext) => Promise<Response> | Response
): (req: NextRequest, context: TContext) => Promise<Response>;

/**
 * Wraps a Next.js App Router API handler to record real request count, final
 * status code (preserving 4xx vs 5xx and catching thrown errors as 500 without
 * swallowing propagation), and monotonic duration in milliseconds into SQLite.
 *
 * Automatically skips `/api/observability/metrics`.
 */
export function withMetrics<TContext = unknown>(
  routePattern: string,
  handler: NextRouteHandler<TContext>
) {
  const normalizedRoute = normalizeRouteLabel(routePattern);

  return async function instrumentedHandler(req: NextRequest, context?: TContext): Promise<Response> {
    const pathname = req?.nextUrl?.pathname || normalizedRoute;
    if (EXCLUDED_ROUTES.has(normalizedRoute) || EXCLUDED_ROUTES.has(pathname)) {
      return handler(req, context as TContext);
    }

    const startNs = process.hrtime.bigint();
    let statusCode = 500;

    try {
      const response = await handler(req, context as TContext);
      statusCode = typeof response?.status === "number" ? response.status : 200;
      return response;
    } catch (err) {
      statusCode = 500;
      throw err;
    } finally {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      await recordApiRequestMetric({
        method: req?.method || "GET",
        endpoint: normalizedRoute,
        statusCode,
        durationMs,
      });
    }
  };
}
