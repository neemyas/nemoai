package com.nemoai.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;

import androidx.browser.customtabs.CustomTabsIntent;

/**
 * "Falar com o Jarvis" como painel flutuante, igual ao Gemini:
 * segurar o botão Liga/Desliga (assistente digital) ou tocar no atalho
 * NÃO abre o aplicativo inteiro. Abre uma folha parcial (partial
 * Custom Tab) por cima da tela atual/inicial, só com o orbe azul
 * pulsando, o status (Ouvindo/Pensando/Falando), o que ele falou e a
 * resposta curta (?app=1&voz=1&overlay=1).
 *
 * Por que Custom Tab parcial e não WebView própria: a conversa por voz
 * do site usa o reconhecimento de voz do Chrome
 * (webkitSpeechRecognition), que NÃO existe dentro de WebView, e o
 * login já está salvo no Chrome (o mesmo do app TWA). Na folha parcial
 * os dois continuam funcionando, sem login novo e sem chave no APK.
 * Se o navegador não suportar folha parcial, ela abre em tela cheia
 * só com o painel compacto (ainda sem a interface do app).
 *
 * Não escuta em segundo plano e não tem wake word.
 */
final class JarvisVoice {
    static final String VOICE_URL = "https://nemoai-two.vercel.app/?app=1&voz=1";
    static final String OVERLAY_URL =
            "https://nemoai-two.vercel.app/?app=1&voz=1&overlay=1";

    private JarvisVoice() {}

    /** Intent que abre a tela principal (TWA) já no modo voz (reserva). */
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

    /** Intent da activity que lança o painel do assistente. */
    static Intent buildAssistIntent(Context context) {
        Intent intent = new Intent(context, JarvisAssistActivity.class);
        intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return intent;
    }

    /**
     * Abre o painel flutuante do Jarvis sobre a tela atual.
     * Deve ser chamado de uma Activity (a trampolim do assistente).
     */
    static void openPanel(Activity activity) {
        try {
            int screenHeight =
                    activity.getResources().getDisplayMetrics().heightPixels;
            // Folha inferior com ~62% da tela: orbe, status e textos,
            // com a tela inicial aparecendo atrás, igual ao Gemini.
            int panelHeight = Math.round(screenHeight * 0.62f);

            CustomTabsIntent customTabsIntent = new CustomTabsIntent.Builder()
                    .setShowTitle(false)
                    .setToolbarColor(Color.rgb(9, 9, 11))
                    .setInitialActivityHeightPx(
                            panelHeight,
                            CustomTabsIntent.ACTIVITY_HEIGHT_ADJUSTABLE)
                    .build();
            customTabsIntent.intent.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            customTabsIntent.launchUrl(activity, Uri.parse(OVERLAY_URL));
        } catch (Exception e) {
            // Sem navegador com Custom Tabs: reserva é o app em voz.
            try {
                activity.startActivity(buildVoiceIntent(activity));
            } catch (Exception ignored) {
            }
        }
    }

    static void openVoiceMode(Context context) {
        context.startActivity(buildVoiceIntent(context));
    }
}
