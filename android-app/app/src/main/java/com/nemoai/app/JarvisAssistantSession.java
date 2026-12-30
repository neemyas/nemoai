package com.nemoai.app;

import android.app.assist.AssistContent;
import android.app.assist.AssistStructure;
import android.content.Context;
import android.os.Bundle;
import android.service.voice.VoiceInteractionSession;

/** Sessão do assistente: abre a NemoAI no modo voz e encerra. */
public class JarvisAssistantSession extends VoiceInteractionSession {
    private boolean launched = false;

    public JarvisAssistantSession(Context context) {
        super(context);
    }

    private void launch() {
        if (launched) return;
        launched = true;
        try {
            JarvisVoice.openVoiceMode(getContext());
        } catch (Exception ignored) {
        }
        hide();
    }

    @Override
    public void onShow(Bundle args, int showFlags) {
        super.onShow(args, showFlags);
        launch();
    }

    @Override
    public void onHandleAssist(
            Bundle data, AssistStructure structure, AssistContent content) {
        launch();
    }
}
