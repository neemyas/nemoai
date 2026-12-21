import { NextRequest, NextResponse } from "next/server";

export function middleware(req: NextRequest) {
  const requiredPin = (process.env.APP_PIN || "").trim();

  if (!requiredPin) {
    return NextResponse.next();
  }

  const { pathname } = req.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/auth") ||
    pathname === "/api/bot-reply" ||
    pathname === "/api/webhook/pix" ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  const cookiePin = (req.cookies.get("nemo_pin")?.value || "").trim();
  const headerPin = (req.headers.get("x-app-pin") || "").trim();
  const authorized = cookiePin === requiredPin || headerPin === requiredPin;

  if (authorized) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "Acesso bloqueado. Informe o PIN." },
      { status: 401 }
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\..*).*)"],
};
