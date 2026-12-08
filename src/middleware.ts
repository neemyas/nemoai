import { NextRequest, NextResponse } from "next/server";

export function middleware(req: NextRequest) {
  const requiredPin = process.env.APP_PIN;

  if (!requiredPin) {
    return NextResponse.next();
  }

  const { pathname } = req.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/auth") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  const cookiePin = req.cookies.get("nemo_pin")?.value;
  const headerPin = req.headers.get("x-app-pin");
  const isAuthorized = cookiePin === requiredPin || headerPin === requiredPin;

  if (isAuthorized) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "Acesso não autorizado. Informe o PIN." },
      { status: 401 }
    );
  }

  const res = NextResponse.next();
  res.headers.set("x-nemo-locked", "1");
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\..*).*)"],
};
