package com.nemoai.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Activity trampolim do assistente digital (ACTION_ASSIST e sessão do
 * VoiceInteractionService). Lança o painel flutuante do Jarvis
 * (folha parcial sobre a tela atual, sem abrir o app) e sai da frente: sem interface própria, fora dos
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
            JarvisVoice.openPanel(this);
        } catch (Exception ignored) {
        }
        finish();
    }
}
