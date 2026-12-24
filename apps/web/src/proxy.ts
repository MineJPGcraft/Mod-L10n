import { NextResponse, type NextRequest } from "next/server";

/**
 * Next.js 16 proxy entrypoint (replaces legacy middleware.ts).
 * Attaches security headers, prevents upstream CDN/proxy caching of personalized
 * pages and private APIs, and ensures SSE endpoints are never buffered.
 */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  const { pathname } = request.nextUrl;

  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("X-Frame-Options", "SAMEORIGIN");

  if (pathname.endsWith("/stream")) {
    response.headers.set("X-Accel-Buffering", "no");
    response.headers.set("Cache-Control", "private, no-cache, no-store, no-transform");
    response.headers.set("CDN-Cache-Control", "no-store");
    response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
    response.headers.set("Vary", "Cookie");
    return response;
  }

  // Never let CDNs (Cloudflare / Nginx) cache personalized SSR HTML or auth/task/admin APIs
  const isPublicAsset =
    pathname === "/logo.png" ||
    pathname.startsWith("/_next/") ||
    pathname.endsWith(".png") ||
    pathname.endsWith(".svg") ||
    pathname.endsWith(".ico");

  if (!isPublicAsset) {
    response.headers.set(
      "Cache-Control",
      "private, no-store, no-cache, must-revalidate, max-age=0",
    );
    response.headers.set("CDN-Cache-Control", "no-store");
    response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
    response.headers.set("Vary", "Cookie");
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
