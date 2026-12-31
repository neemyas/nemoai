package com.nemoai.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;

/**
 * Entradas do Jarvis:
 * - assistente digital / atalho: painel NATIVO flutuante
 *   (JarvisPanelActivity), folha inferior sobre a tela atual,
 *   igual ao Gemini, sem abrir o app e sem navegador;
 * - ícone normal: aplicativo TWA como sempre.
 *
 * A Custom Tab parcial foi abandonada: no HyperOS ela abria em
 * tela cheia com barra do navegador (print de 2026-12-30).
 */
final class JarvisVoice {
    static final String VOICE_URL = "https://nemoai-two.vercel.app/?app=1&voz=1";

    private JarvisVoice() {}

    /** Intent do painel nativo do assistente. */
    static Intent buildAssistIntent(Context context) {
        Intent intent = new Intent(context, JarvisAssistActivity.class);
        intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return intent;
    }

    /** Intent do painel nativo (atalho da tela inicial). */
    static Intent buildPanelIntent(Context context) {
        Intent intent = new Intent(context, JarvisPanelActivity.class);
        intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return intent;
    }

    /** Reserva: app inteiro já no modo voz. */
    static Intent buildVoiceIntent(Context context) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(VOICE_URL));
        intent.setClassName(
                context.getPackageName(),
                "com.google.androidbrowserhelper.trusted.LauncherActivity");
        intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return intent;
    }
}
