package com.nemoai.app;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.view.View;
import android.view.animation.AccelerateDecelerateInterpolator;

/** Orbe azul pulsando do Jarvis (igual ao do site), desenhado nativamente. */
public class JarvisOrbView extends View {
    public static final int STATE_IDLE = 0;
    public static final int STATE_LISTENING = 1;
    public static final int STATE_THINKING = 2;
    public static final int STATE_SPEAKING = 3;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private ValueAnimator animator;
    private float pulse = 0f;
    private int state = STATE_IDLE;

    public JarvisOrbView(Context context) {
        super(context);
        ringPaint.setStyle(Paint.Style.STROKE);
        setContentDescription("Orbe do Jarvis");
    }

    public void setState(int newState) {
        state = newState;
        if (state == STATE_IDLE) {
            stopAnimator();
            pulse = 0f;
            invalidate();
            return;
        }
        long duration = state == STATE_LISTENING ? 900
                : state == STATE_SPEAKING ? 550 : 1300;
        stopAnimator();
        animator = ValueAnimator.ofFloat(0f, 1f);
        animator.setDuration(duration);
        animator.setRepeatMode(ValueAnimator.REVERSE);
        animator.setRepeatCount(ValueAnimator.INFINITE);
        animator.setInterpolator(new AccelerateDecelerateInterpolator());
        animator.addUpdateListener(a -> {
            pulse = (float) a.getAnimatedValue();
            invalidate();
        });
        animator.start();
    }

    private void stopAnimator() {
        if (animator != null) {
            animator.cancel();
            animator = null;
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        stopAnimator();
        super.onDetachedFromWindow();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float cx = getWidth() / 2f;
        float cy = getHeight() / 2f;
        float base = Math.min(getWidth(), getHeight()) * 0.30f;
        float radius = base * (1f + 0.10f * pulse);

        // Halo externo pulsante.
        if (state != STATE_IDLE) {
            ringPaint.setColor(0xFF38BDF8);
            ringPaint.setAlpha((int) (90 * (1f - pulse) + 25));
            ringPaint.setStrokeWidth(base * 0.16f);
            canvas.drawCircle(cx, cy, radius + base * (0.18f + 0.35f * pulse), ringPaint);
            ringPaint.setAlpha((int) (45 * (1f - pulse) + 12));
            canvas.drawCircle(cx, cy, radius + base * (0.45f + 0.55f * pulse), ringPaint);
        }

        // Esfera com degradê azul (claro em cima, azul forte embaixo).
        paint.setShader(new RadialGradient(
                cx - radius * 0.35f, cy - radius * 0.45f, radius * 1.9f,
                new int[]{0xFFBAE6FD, 0xFF38BDF8, 0xFF2563EB, 0xFF1D4ED8},
                new float[]{0f, 0.35f, 0.75f, 1f},
                Shader.TileMode.CLAMP));
        canvas.drawCircle(cx, cy, radius, paint);
        paint.setShader(null);
    }
}
