package com.nemoai.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Activity trampolim do assistente digital (ACTION_ASSIST e sessão do
 * VoiceInteractionService). Só repassa para a tela principal (TWA) já
 * no modo voz e sai da frente: sem interface própria, fora dos
 * recentes e sem histórico.
 */
public class JarvisAssistActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        openAndFinish();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openAndFinish();
    }

    private void openAndFinish() {
        try {
            JarvisVoice.openVoiceMode(this);
        } catch (Exception ignored) {
        }
        finish();
    }
}
