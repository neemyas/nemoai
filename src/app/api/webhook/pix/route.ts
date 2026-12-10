import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
);

function parseExternalRef(ref: string): { userId?: string; plan?: string } {
  const parts = ref.split('|');
  // Suporta "nemoai|userId|plan" e "userId|plan"
  if (parts[0] === 'nemoai' && parts.length >= 3) {
    return { userId: parts[1], plan: parts[2] };
  }
  if (parts.length >= 2) {
    return { userId: parts[0], plan: parts[1] };
  }
  return {};
}

async function activateUserPlan(params: {
  userId: string;
  plan: string;
  email?: string | null;
  paymentMethod: 'pix' | 'card';
  subscriptionId?: string | null;
  days?: number;
}) {
  if (!['plus', 'pro', 'ultra'].includes(params.plan)) return;

  const durationDays = params.days || 30;
  const expiresAt = new Date(
    Date.now() + durationDays * 24 * 60 * 60 * 1000
  ).toISOString();

  await supabase.from('user_plans').upsert({
    user_id: params.userId,
    email: params.email || null,
    plan: params.plan,
    status: 'active',
    payment_method: params.paymentMethod,
    subscription_id: params.subscriptionId || null,
    expires_at: expiresAt,
    images_today: 0,
    videos_today: 0,
    usage_date: new Date().toISOString().slice(0, 10),
    updated_at: new Date().toISOString(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
    const body = await req.json().catch(() => ({}));
    const topic =
      body?.type ||
      body?.topic ||
      req.nextUrl.searchParams.get('type') ||
      req.nextUrl.searchParams.get('topic') ||
      'payment';
    const resourceId =
      body?.data?.id ||
      req.nextUrl.searchParams.get('data.id') ||
      req.nextUrl.searchParams.get('id') ||
      body?.id;

    if (!mpToken || !resourceId) {
      return NextResponse.json({ received: true });
    }

    /* ---- 1. ASSINATURA RECORRENTE (CARTÃO) ---- */
    if (String(topic).includes('preapproval')) {
      const subResp = await fetch(
        `https://api.mercadopago.com/preapproval/${resourceId}`,
        {
          headers: { Authorization: `Bearer ${mpToken}` },
        }
      );
      if (subResp.ok) {
        const sub = await subResp.json();
        const { userId, plan } = parseExternalRef(
          String(sub?.external_reference || '')
        );
        if (sub?.status === 'authorized' && userId && plan) {
          await activateUserPlan({
            userId,
            plan,
            email: sub?.payer_email || null,
            paymentMethod: 'card',
            subscriptionId: String(sub.id),
            days: 35,
          });
        } else if (
          ['cancelled', 'paused'].includes(sub?.status) &&
          userId
        ) {
          await supabase
            .from('user_plans')
            .update({ status: sub.status })
            .eq('user_id', userId);
        }
      }
      return NextResponse.json({ received: true });
    }

    /* ---- 2. PAGAMENTO (PIX OU COBRANÇA MENSAL DO CARTÃO) ---- */
    const payResp = await fetch(
      `https://api.mercadopago.com/v1/payments/${resourceId}`,
      {
        headers: { Authorization: `Bearer ${mpToken}` },
      }
    );
    if (!payResp.ok) {
      return NextResponse.json({ received: true });
    }

    const payment = await payResp.json();
    if (payment?.status === 'approved') {
      const { userId, plan } = parseExternalRef(
        String(payment.external_reference || '')
      );
      const isCard = payment?.payment_type_id === 'credit_card';

      if (userId && plan) {
        await supabase
          .from('pix_payments')
          .update({ status: 'approved', paid_at: new Date().toISOString() })
          .eq('payment_id', String(resourceId));

        await activateUserPlan({
          userId,
          plan,
          email: payment?.payer?.email || null,
          paymentMethod: isCard ? 'card' : 'pix',
          days: isCard ? 35 : 30,
        });
      }
    }

    return NextResponse.json({ received: true });
  } catch {
    return NextResponse.json({ received: true });
  }
}

