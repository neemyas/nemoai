import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const requiredPin = process.env.APP_PIN;

  if (!requiredPin) {
    return NextResponse.json({ ok: true, unlocked: true });
  }

  const cookiePin = req.cookies.get("nemo_pin")?.value;
  const headerPin = req.headers.get("x-app-pin");
  const authorized = cookiePin === requiredPin || headerPin === requiredPin;

  if (!authorized) {
    return NextResponse.json(
      { ok: false, unlocked: false, error: "PIN necessário." },
      { status: 401 }
    );
  }

  return NextResponse.json({ ok: true, unlocked: true });
}

export async function POST(req: NextRequest) {
  const requiredPin = process.env.APP_PIN;

  if (!requiredPin) {
    return NextResponse.json({ ok: true });
  }

  try {
    const body = await req.json();
    const pin = String(body?.pin ?? "").trim();

    if (!pin || pin !== requiredPin) {
      return NextResponse.json(
        { ok: false, error: "PIN inválido." },
        { status: 401 }
      );
    }

    const res = NextResponse.json({ ok: true });
    res.cookies.set("nemo_pin", pin, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });

    return res;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Requisição inválida." },
      { status: 400 }
    );
  }
}
