package com.nemoai.app;

import android.app.Activity;
import android.os.Bundle;

/** Activity mínima para ACTION_ASSIST (alguns aparelhos usam essa via). */
public class JarvisAssistActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            JarvisVoice.openVoiceMode(this);
        } catch (Exception ignored) {
        }
        finish();
    }
}
