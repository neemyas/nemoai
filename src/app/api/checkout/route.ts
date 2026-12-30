import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { PLANS, PlanId } from '@/lib/plans';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
);

export async function POST(req: NextRequest) {
  // Compra dentro do aplicativo Android não é permitida nesta etapa
  // (exigiria Play Billing). O site continua vendendo normalmente.
  if (req.headers.get('x-nemoai-app') === '1') {
    return NextResponse.json(
      { error: 'A compra de planos não está disponível nesta versão do aplicativo.' },
      { status: 403 }
    );
  }
  try {
    const { userId, email, planId, method = 'pix' } = await req.json();
    const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();

    if (!mpToken) {
      return NextResponse.json(
        { error: 'MERCADOPAGO_ACCESS_TOKEN não configurado na Vercel.' },
        { status: 500 }
      );
    }

    const selected = PLANS[planId as PlanId];
    if (!selected || selected.id === 'free' || !userId) {
      return NextResponse.json({ error: 'Plano inválido.' }, { status: 400 });
    }

    const origin = req.nextUrl.origin;
    const payerEmail =
      email && String(email).includes('@')
        ? String(email).trim()
        : 'cliente@nemoai.app';

    if (method === 'card') {
      const subResp = await fetch('https://api.mercadopago.com/preapproval', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mpToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reason: `Assinatura Mensal ${selected.name}`,
          external_reference: `nemoai|${userId}|${selected.id}`,
          payer_email: payerEmail,
          auto_recurring: {
            frequency: 1,
            frequency_type: 'months',
            transaction_amount: selected.price,
            currency_id: 'BRL',
          },
          back_url: `${origin}/?assinatura=ok`,
          status: 'pending',
        }),
      });

      const subData = await subResp.json();
      if (!subResp.ok || !subData?.init_point) {
        return NextResponse.json(
          {
            error:
              subData?.message ||
              'Erro ao criar assinatura mensal no Mercado Pago.',
          },
          { status: 502 }
        );
      }

      return NextResponse.json({
        method: 'card',
        subscriptionId: String(subData.id),
        checkoutUrl: subData.init_point,
        amount: selected.price,
        planName: selected.name,
      });
    }

    const idempotencyKey = `nemoai_${userId}_${selected.id}_${Date.now()}`;
    const mpResp = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mpToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        transaction_amount: selected.price,
        description: `Assinatura ${selected.name} (30 dias)`,
        payment_method_id: 'pix',
        notification_url: `${origin}/api/webhook/pix`,
        external_reference: `nemoai|${userId}|${selected.id}`,
        payer: {
          email: payerEmail,
        },
      }),
    });

    const mpData = await mpResp.json();
    if (!mpResp.ok || !mpData?.id) {
      return NextResponse.json(
        { error: mpData?.message || 'Erro ao gerar Pix no Mercado Pago.' },
        { status: 502 }
      );
    }

    const txData = mpData.point_of_interaction?.transaction_data;
    await supabase.from('pix_payments').insert({
      payment_id: String(mpData.id),
      user_id: String(userId),
      plan: selected.id,
      amount: selected.price,
      status: 'pending',
    });

    return NextResponse.json({
      method: 'pix',
      paymentId: String(mpData.id),
      qrCode: txData?.qr_code || '',
      qrCodeBase64: txData?.qr_code_base64 || '',
      amount: selected.price,
      planName: selected.name,
    });
  } catch {
    return NextResponse.json(
      { error: 'Falha interna ao criar cobrança no Mercado Pago.' },
      { status: 500 }
    );
  }
}
