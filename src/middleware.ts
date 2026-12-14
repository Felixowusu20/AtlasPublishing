import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/** NID serial pattern: tcsd.2026.0006 */
const NID_TAIL = /^[a-z][a-z0-9_-]{0,20}\.\d{4}\.\d{4}$/i;

/**
 * Fix mistaken relative links (e.g. from /articles/…/nid/tcsd.2026.0006)
 * and bare pasted paths with an encoded slash (nid%2Ftcsd.2026.0006).
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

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