package com.nemoai.app;

import android.app.assist.AssistContent;
import android.app.assist.AssistStructure;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.service.voice.VoiceInteractionSession;

/**
 * Sessão do assistente digital.
 *
 * Correção para HyperOS/MIUI (Poco): a versão anterior chamava
 * Context.startActivity() a partir do serviço e hide() em seguida.
 * Iniciar activity de serviço em segundo plano é bloqueado/limitado
 * (background activity launch) e esconder a sessão na hora corrida com
 * a abertura: a tela piscava, nada abria e o sistema travava.
 *
 * Agora usamos o mecanismo documentado para assistentes:
 * - setUiEnabled(false) em onPrepareShow: o sistema não cria a janela
 *   vazia da sessão (sem piscada/janela fantasma);
 * - startAssistantActivity() (API 29+; startVoiceActivity nas
 *   anteriores), que pede ao sistema para abrir nossa activity com a
 *   isenção de assistente, em vez de startActivity comum;
 * - a sessão só encerra depois de um instante, para não cancelar a
 *   abertura em aparelhos que tratam finish() imediato como desistência.
 */
public class JarvisAssistantSession extends VoiceInteractionSession {
    private boolean launched = false;
    private final Handler handler = new Handler(Looper.getMainLooper());

    public JarvisAssistantSession(Context context) {
        super(context);
    }

    @Override
    public void onPrepareShow(Bundle args, int showFlags) {
        super.onPrepareShow(args, showFlags);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // Vamos abrir uma activity de assistente; sem janela da sessão.
            setUiEnabled(false);
        }
    }

    private void launch() {
        if (launched) return;
        launched = true;
        Intent intent = JarvisVoice.buildAssistIntent(getContext());
        boolean started = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                startAssistantActivity(intent);
                started = true;
            } catch (Exception ignored) {
            }
        }
        if (!started) {
            try {
                startVoiceActivity(intent);
                started = true;
            } catch (Exception ignored) {
            }
        }
        if (!started) {
            try {
                getContext().startActivity(intent);
            } catch (Exception ignored) {
            }
        }
        // Encerra a sessão sem correr com a abertura da activity.
        handler.postDelayed(this::finish, 900);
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

    @Override
    public void onHide() {
        handler.removeCallbacksAndMessages(null);
        super.onHide();
    }
}
