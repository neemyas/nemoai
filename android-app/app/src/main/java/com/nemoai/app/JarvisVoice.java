package com.nemoai.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;

/**
 * "Falar com o Jarvis": abre a NemoAI (TWA) já no modo conversa por voz.
 * Não escuta em segundo plano e não tem wake word: só age quando o
 * usuário toca no atalho ou o sistema invoca o assistente digital
 * (segurar botão power configurado, gesto dos cantos, segurar Home).
 */
final class JarvisVoice {
    static final String VOICE_URL = "https://nemoai-two.vercel.app/?app=1&voz=1";

    private JarvisVoice() {}

    /** Intent que abre a tela principal (TWA) já no modo voz. */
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

    /** Intent da activity trampolim usada pelo assistente digital. */
    static Intent buildAssistIntent(Context context) {
        Intent intent = new Intent(context, JarvisAssistActivity.class);
        intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return intent;
    }

    static void openVoiceMode(Context context) {
        context.startActivity(buildVoiceIntent(context));
    }
}
