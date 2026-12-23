import { NextResponse, type NextRequest } from "next/server";

/**
 * Next.js 16 proxy entrypoint (replaces legacy middleware.ts).
 * Attaches security headers and ensures SSE endpoints are never buffered by upstream proxies.
 */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();

  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("X-Frame-Options", "SAMEORIGIN");

  if (request.nextUrl.pathname.endsWith("/stream")) {
    response.headers.set("X-Accel-Buffering", "no");
    response.headers.set("Cache-Control", "no-cache, no-transform");
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
