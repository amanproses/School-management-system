import { NextResponse, type NextRequest } from "next/server";

/** Only a shortcut to the login page. The API decides what a visitor may see. */
export function proxy(request: NextRequest) {
  if (request.cookies.has("sms_csrf")) return NextResponse.next();
  const url = new URL("/login", request.url);
  url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}
export const config = { matcher: ["/app/:path*"] };
