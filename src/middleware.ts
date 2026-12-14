import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/** NID serial pattern: tcsd.2026.0006 */
const NID_TAIL = /^[a-z][a-z0-9_-]{0,20}\.\d{4}\.\d{4}$/i;

/**
 * Fix mistaken relative links (e.g. from /articles/…/nid/tcsd.2026.0006)
 * and bare pasted paths with an encoded slash (nid%2Ftcsd.2026.0006).
 */
function nidResolverHostname(): string | null {
  const explicit = process.env.NID_RESOLVER_HOST?.trim().toLowerCase();
  if (explicit) return explicit;
  const origin = process.env.NEXT_PUBLIC_NID_RESOLVER_ORIGIN?.trim();
  if (!origin) return null;
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = request.headers.get("host")?.split(":")[0]?.toLowerCase() ?? "";
  const resolverHost = nidResolverHostname();

  if (resolverHost && host === resolverHost) {
    if (pathname === "/" || pathname === "") {
      return NextResponse.rewrite(new URL("/nid", request.url));
    }
    const bare = pathname.match(/^\/([^/]+)\/?$/);
    if (bare && NID_TAIL.test(bare[1]!)) {
      const url = request.nextUrl.clone();
      url.pathname = `/nid/${bare[1]!.toLowerCase()}`;
      return NextResponse.rewrite(url);
    }
  }

  const encodedSlash = pathname.match(/^\/nid%2F(.+)$/i);
  if (encodedSlash) {
    const url = request.nextUrl.clone();
    url.pathname = `/nid/${decodeURIComponent(encodedSlash[1]!)}`;
    return NextResponse.redirect(url, 308);
  }

  const nested = pathname.match(/\/nid\/([^/]+)$/i);
  if (
    nested &&
    NID_TAIL.test(nested[1]!) &&
    !pathname.startsWith("/nid/") &&
    pathname !== `/nid/${nested[1]}`
  ) {
    const url = request.nextUrl.clone();
    url.pathname = `/nid/${nested[1]!.toLowerCase()}`;
    url.search = request.nextUrl.search;
    return NextResponse.redirect(url, 308);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};