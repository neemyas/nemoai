import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { PLANS, PlanId } from '@/lib/plans';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
);

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get('userId') || '';
  if (!userId) {
    return NextResponse.json({ plan: 'free', config: PLANS.free });
  }

  const today = new Date().toISOString().slice(0, 10);
  const { data } = await supabase
    .from('user_plans')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (!data) {
    return NextResponse.json({
      plan: 'free',
      imagesToday: 0,
      videosToday: 0,
      config: PLANS.free,
    });
  }

  let activePlan = (data.plan as PlanId) || 'free';
  if (
    activePlan !== 'free' &&
    data.expires_at &&
    new Date(data.expires_at).getTime() < Date.now()
  ) {
    activePlan = 'free';
    await supabase
      .from('user_plans')
      .update({ plan: 'free', status: 'expired' })
      .eq('user_id', userId);
  }

  const isSameDay = data.usage_date === today;
  return NextResponse.json({
    plan: activePlan,
    expiresAt: data.expires_at,
    paymentMethod: data.payment_method || null,
    imagesToday: isSameDay ? data.images_today : 0,
    videosToday: isSameDay ? data.videos_today : 0,
    config: PLANS[activePlan] || PLANS.free,
  });
}

