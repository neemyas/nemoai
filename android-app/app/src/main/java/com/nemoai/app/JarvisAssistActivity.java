package com.nemoai.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Trampolim do assistente digital (ACTION_ASSIST e sessão do
 * VoiceInteractionService): abre o painel NATIVO flutuante do
 * Jarvis (folha inferior sobre a tela atual, sem abrir o app)
 * e sai da frente.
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
            startActivity(JarvisVoice.buildPanelIntent(this));
        } catch (Exception ignored) {
        }
        finish();
    }
}
