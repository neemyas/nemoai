package com.nemoai.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.provider.Settings;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.text.InputType;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Painel flutuante NATIVO do Jarvis, igual ao Gemini: folha inferior
 * arredondada por cima da tela atual/inicial (papel de parede visível
 * atrás), sem abrir o aplicativo, sem navegador e sem barra de URL.
 *
 * A Custom Tab parcial caiu para tela cheia no HyperOS (print do
 * Neminho em 2026-12-30), por isso o painel é 100% nativo:
 * SpeechRecognizer pt-BR + /api/chat + /api/tts (voz Jarvis), com o
 * código de conexão gerado logado no site (?painel=1), guardado
 * criptografado no aparelho. Nenhuma chave secreta no APK.
 */
public class JarvisPanelActivity extends Activity {
    private static final int REQ_MIC = 42;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final List<String[]> history = new ArrayList<>();

    private JarvisOrbView orb;
    private TextView statusText;
    private TextView userText;
    private TextView replyText;
    private LinearLayout loginBox;
    private EditText codeInput;
    private View sheet;
    private LinearLayout pill;
    private Button micSettingsButton;
    private final Set<String> triedRecognizers = new HashSet<>();
    private int busyRetries;

    private SpeechRecognizer recognizer;
    private MediaPlayer player;
    private TextToSpeech deviceTts;
    private String token;
    private boolean listening;
    private boolean speaking;
    private boolean thinking;
    private boolean closed;
    private float sheetDownY;
    // Última transcrição parcial da frase atual. No Poco/HyperOS o
    // resultado final (onResults) às vezes nunca chega (print do
    // Neminho: "boa noite" transcrito e nada acontecia), então a
    // parcial estável vira a mensagem pelo watchdog abaixo.
    private String lastPartial = "";
    private boolean phraseSubmitted;
    // Conversa contínua: depois de responder, volta a ouvir sozinho
    // e fica ouvindo (silêncio NÃO encerra) até ele falar "parar"
    // ou tocar no orbe/X. Print de 2026-12-31: respondeu uma vez e
    // caiu em "Não ouvi nada" porque o ciclo seguinte da escuta
    // (reaberta na hora, com o reconhecedor reaproveitado após o
    // cancel) deu NO_MATCH/TIMEOUT e virou estado final.
    private boolean continuous;
    private boolean sessionActive;
    private ComponentName chosenRecognizer;
    private String lastReplyNormalized = "";
    private long speechEndedAt;
    private final Runnable relisten = () -> {
        if (continuous && !closed && !speaking && !thinking) {
            startListening();
        }
    };
    private final Runnable partialWatchdog = () -> {
        if (!closed && !thinking && !speaking && !phraseSubmitted
                && lastPartial != null && !lastPartial.trim().isEmpty()) {
            submitHeard(lastPartial.trim());
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.setBackgroundDrawableResource(android.R.color.transparent);
        window.setDimAmount(0.35f);
        window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        WindowManager.LayoutParams params = window.getAttributes();
        params.gravity = Gravity.BOTTOM;
        params.width = WindowManager.LayoutParams.MATCH_PARENT;
        params.height = WindowManager.LayoutParams.MATCH_PARENT;
        window.setAttributes(params);
        setFinishOnTouchOutside(true);

        token = JarvisTokenStore.load(this);
        setContentView(buildUi());
        animateSheetIn();
        startFlow();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (!listening && !speaking && !thinking) startFlow();
    }

    // ---------- Interface (folha inferior estilo Gemini) ----------

    private View buildUi() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.TRANSPARENT);
        root.setOnClickListener(v -> closePanel());

        // Visual mínimo pedido pelo Neminho: só a bolinha pulsando
        // flutuando embaixo, com uma pílula pequena de status acima.
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        column.setPadding(dp(24), 0, dp(24), dp(30));
        sheet = column;
        column.setOnClickListener(v -> { /* toque no painel não fecha */ });

        pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.VERTICAL);
        pill.setPadding(dp(18), dp(12), dp(18), dp(12));
        GradientDrawable pillBg = new GradientDrawable();
        pillBg.setColor(Color.argb(222, 16, 18, 24));
        pillBg.setCornerRadius(dp(24));
        pillBg.setStroke(dp(1), Color.argb(90, 56, 189, 248));
        pill.setBackground(pillBg);
        pill.setVisibility(View.GONE);

        statusText = centeredText(15, Color.rgb(186, 230, 253));
        statusText.setTypeface(Typeface.DEFAULT_BOLD);
        pill.addView(statusText);

        userText = centeredText(13, Color.rgb(161, 170, 184));
        userText.setPadding(0, dp(6), 0, 0);
        userText.setVisibility(View.GONE);
        pill.addView(userText);

        replyText = centeredText(14, Color.rgb(241, 245, 249));
        replyText.setPadding(0, dp(6), 0, 0);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(replyText);
        scroll.setVisibility(View.GONE);
        scroll.setTag("replyScroll");
        LinearLayout.LayoutParams scrollParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        pill.addView(scroll, scrollParams);

        micSettingsButton = pillButton("Abrir configurações do app");
        micSettingsButton.setVisibility(View.GONE);
        micSettingsButton.setOnClickListener(v -> openAppSettings());
        LinearLayout.LayoutParams micParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        micParams.gravity = Gravity.CENTER_HORIZONTAL;
        micParams.topMargin = dp(10);
        pill.addView(micSettingsButton, micParams);

        loginBox = buildLoginBox();
        pill.addView(loginBox);

        LinearLayout.LayoutParams pillParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        pillParams.bottomMargin = dp(6);
        column.addView(pill, pillParams);

        // Bolinha + X pequeno no canto dela.
        FrameLayout orbBox = new FrameLayout(this);
        orb = new JarvisOrbView(this);
        orb.setOnClickListener(v -> onOrbTap());
        orbBox.addView(orb, new FrameLayout.LayoutParams(dp(128), dp(128)));
        Button close = new Button(this);
        close.setText("✕");
        close.setTextColor(Color.rgb(226, 232, 240));
        close.setTextSize(12);
        GradientDrawable closeBg = new GradientDrawable();
        closeBg.setColor(Color.argb(200, 30, 41, 59));
        closeBg.setCornerRadius(dp(999));
        close.setBackground(closeBg);
        close.setPadding(0, 0, 0, 0);
        close.setOnClickListener(v -> closePanel());
        FrameLayout.LayoutParams closeParams =
                new FrameLayout.LayoutParams(dp(32), dp(32), Gravity.TOP | Gravity.END);
        orbBox.addView(close, closeParams);
        LinearLayout.LayoutParams orbBoxParams = new LinearLayout.LayoutParams(
                dp(128), dp(128));
        orbBoxParams.gravity = Gravity.CENTER_HORIZONTAL;
        column.addView(orbBox, orbBoxParams);

        FrameLayout.LayoutParams columnParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM);
        root.addView(column, columnParams);
        return root;
    }

    private LinearLayout buildLoginBox() {
        LinearLayout login = new LinearLayout(this);
        login.setOrientation(LinearLayout.VERTICAL);
        login.setVisibility(View.GONE);

        TextView info = centeredText(13, Color.rgb(203, 213, 225));
        info.setText("Conecte o painel à sua conta (só uma vez): abra a "
                + "NemoAI, gere o código de conexão, copie e cole aqui.");
        info.setPadding(0, dp(8), 0, dp(10));
        login.addView(info);

        codeInput = new EditText(this);
        codeInput.setHint("Cole o código aqui");
        codeInput.setHintTextColor(Color.rgb(100, 116, 139));
        codeInput.setTextColor(Color.WHITE);
        codeInput.setTextSize(12);
        codeInput.setInputType(InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_PASSWORD
                | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        GradientDrawable inputBg = new GradientDrawable();
        inputBg.setColor(Color.rgb(9, 11, 16));
        inputBg.setCornerRadius(dp(14));
        inputBg.setStroke(dp(1), Color.rgb(51, 65, 85));
        codeInput.setBackground(inputBg);
        codeInput.setPadding(dp(14), dp(12), dp(14), dp(12));
        login.addView(codeInput);

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(0, dp(10), 0, 0);
        Button paste = pillButton("Colar código");
        paste.setOnClickListener(v -> pasteCode());
        Button connect = pillButton("Conectar");
        connect.setOnClickListener(v -> connectWithCode());
        Button openApp = pillButton("Gerar código");
        openApp.setOnClickListener(v -> openPairingPage());
        row.addView(paste, weightParams());
        row.addView(connect, weightParams());
        row.addView(openApp, weightParams());
        login.addView(row);
        return login;
    }

    private LinearLayout.LayoutParams weightParams() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        p.setMargins(dp(4), 0, dp(4), 0);
        return p;
    }

    private Button pillButton(String label) {
        Button button = new Button(this);
        button.setText(label);
        button.setTextColor(Color.rgb(226, 232, 240));
        button.setTextSize(13);
        button.setAllCaps(false);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.rgb(30, 41, 59));
        bg.setCornerRadius(dp(999));
        bg.setStroke(dp(1), Color.rgb(71, 85, 105));
        button.setBackground(bg);
        button.setPadding(dp(16), dp(8), dp(16), dp(8));
        return button;
    }

    private TextView centeredText(int sizeSp, int color) {
        TextView text = new TextView(this);
        text.setTextSize(sizeSp);
        text.setTextColor(color);
        text.setGravity(Gravity.CENTER);
        return text;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void animateSheetIn() {
        sheet.post(() -> {
            sheet.setTranslationY(dp(60));
            sheet.setAlpha(0f);
            sheet.animate().translationY(0f).alpha(1f).setDuration(240).start();
        });
    }

    // ---------- Fluxo da conversa ----------

    private void startFlow() {
        if (token == null || token.isEmpty()) {
            showLogin("Conecte o painel para falar com o Jarvis");
            return;
        }
        loginBox.setVisibility(View.GONE);
        continuous = true;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            setStatus("Preciso da permissão do microfone para ouvir você.");
            micSettingsButton.setVisibility(View.GONE);
            requestPermissions(
                    new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            return;
        }
        startListening();
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQ_MIC
                && results.length > 0
                && results[0] == PackageManager.PERMISSION_GRANTED) {
            startListening();
        } else if (requestCode == REQ_MIC) {
            setStatus("Preciso da permissão do microfone para ouvir você.");
            micSettingsButton.setVisibility(
                    shouldShowRequestPermissionRationale(
                            Manifest.permission.RECORD_AUDIO)
                            ? View.GONE : View.VISIBLE);
            orb.setState(JarvisOrbView.STATE_IDLE);
        }
    }

    private void onOrbTap() {
        // Pedido do Neminho: tocar no orbe para/encerra a conversa.
        closePanel();
    }

    /**
     * Candidatos de reconhecimento, Google primeiro, NUNCA o nosso
     * próprio JarvisRecognitionService: ele só existe para o contrato
     * do assistente e responde ERROR_CLIENT. Se o padrão do sistema
     * cair nele (foi o que aconteceu no Poco), o painel não ouve.
     */
    private List<ComponentName> recognizerCandidates() {
        List<ComponentName> google = new ArrayList<>();
        List<ComponentName> others = new ArrayList<>();
        try {
            Intent query = new Intent(
                    android.speech.RecognitionService.SERVICE_INTERFACE);
            for (ResolveInfo info : getPackageManager()
                    .queryIntentServices(query, 0)) {
                if (info.serviceInfo == null) continue;
                String pkg = info.serviceInfo.packageName;
                if (pkg.equals(getPackageName())) continue;
                ComponentName component =
                        new ComponentName(pkg, info.serviceInfo.name);
                if (pkg.startsWith("com.google.")) google.add(component);
                else others.add(component);
            }
        } catch (Exception ignored) {
        }
        // Componente clássico do app do Google, mesmo se a consulta
        // de pacotes não enxergar o serviço.
        ComponentName classic = new ComponentName(
                "com.google.android.googlequicksearchbox",
                "com.google.android.voicesearch.serviceapi.GoogleRecognitionService");
        if (!google.contains(classic)) google.add(0, classic);
        google.addAll(others);
        return google;
    }

    private SpeechRecognizer createRecognizer() {
        // Criada uma vez e reaproveitada (ver startListening).
        List<ComponentName> candidates = recognizerCandidates();
        if (chosenRecognizer != null) {
            candidates.remove(chosenRecognizer);
            candidates.add(0, chosenRecognizer);
        }
        for (ComponentName component : candidates) {
            String key = component.flattenToShortString();
            if (chosenRecognizer == null && triedRecognizers.contains(key)) {
                continue;
            }
            try {
                SpeechRecognizer created =
                        SpeechRecognizer.createSpeechRecognizer(this, component);
                if (created != null) {
                    chosenRecognizer = component;
                    return created;
                }
            } catch (Exception ignored) {
            }
            triedRecognizers.add(key);
            if (component.equals(chosenRecognizer)) chosenRecognizer = null;
        }
        return null;
    }

    private void destroyRecognizer() {
        sessionActive = false;
        if (recognizer != null) {
            try { recognizer.cancel(); } catch (Exception ignored) {}
            try { recognizer.destroy(); } catch (Exception ignored) {}
            recognizer = null;
        }
        listening = false;
    }

    private void scheduleRelisten(long delayMs) {
        if (!continuous || closed) return;
        main.removeCallbacks(relisten);
        main.postDelayed(relisten, delayMs);
    }

    private void startListening() {
        // Um único reconhecedor, reaproveitado entre os ciclos
        // (ciclo que já funcionou no Poco na 341ea8f). Destruir e
        // recriar a cada ciclo/retry fazia o serviço do Google
        // responder BUSY/CLIENT em loop: status "Ouvindo..." sem
        // nunca transcrever (print de 2026-12-31 11:56). Sem vigia
        // do "parar" durante a fala: ele competia pelo microfone;
        // durante a fala, toque no orbe interrompe/encerra.
        if (closed || sessionActive || thinking || speaking) return;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            startFlow();
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            setStatus("Este aparelho não tem reconhecimento de voz ativo. "
                    + "Ative o app do Google e toque no orbe.");
            orb.setState(JarvisOrbView.STATE_IDLE);
            return;
        }
        if (recognizer == null) {
            recognizer = createRecognizer();
            if (recognizer == null) {
                triedRecognizers.clear();
                setStatus("Ouvindo...");
                scheduleRelisten(2000);
                return;
            }
            recognizer.setRecognitionListener(recognitionListener());
        }
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "pt-BR");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false);
        intent.putExtra(
                RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS,
                1200);
        intent.putExtra(
                RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS,
                800);
        intent.putExtra(
                RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS,
                0);
        try {
            lastPartial = "";
            phraseSubmitted = false;
            main.removeCallbacks(partialWatchdog);
            recognizer.startListening(intent);
            sessionActive = true;
            listening = true;
            micSettingsButton.setVisibility(View.GONE);
            setStatus("Ouvindo...");
            orb.setState(JarvisOrbView.STATE_LISTENING);
        } catch (Exception e) {
            sessionActive = false;
            listening = false;
            retryWithNextRecognizer("Não consegui começar a ouvir.");
        }
    }

    /** Serviço falhou: marca como tentado e segue ouvindo no próximo. */
    private void retryWithNextRecognizer(String fallbackMessage) {
        if (chosenRecognizer != null) {
            triedRecognizers.add(chosenRecognizer.flattenToShortString());
            chosenRecognizer = null;
        }
        destroyRecognizer();
        if (closed || speaking || thinking) return;
        // Conversa contínua: nunca vira estado final; tenta o
        // próximo candidato e, se acabarem, recomeça a lista.
        setStatus("Ouvindo...");
        orb.setState(JarvisOrbView.STATE_LISTENING);
        boolean hasNext = false;
        for (ComponentName component : recognizerCandidates()) {
            if (!triedRecognizers.contains(component.flattenToShortString())) {
                hasNext = true;
                break;
            }
        }
        if (!hasNext) triedRecognizers.clear();
        scheduleRelisten(hasNext ? 450 : 1500);
    }

    private RecognitionListener recognitionListener() {
        return new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle params) {
                if (closed) return;
                listening = true;
                busyRetries = 0;
                setStatus("Ouvindo...");
                orb.setState(JarvisOrbView.STATE_LISTENING);
            }
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float rmsdB) {}
            @Override public void onBufferReceived(byte[] buffer) {}
            @Override public void onEndOfSpeech() {
                if (closed) return;
                listening = false;
                // Fala acabou: se o resultado final não vier logo,
                // a parcial estável é enviada pelo watchdog.
                if (!phraseSubmitted && lastPartial != null
                        && !lastPartial.trim().isEmpty()) {
                    main.removeCallbacks(partialWatchdog);
                    main.postDelayed(partialWatchdog, 900);
                }
            }
            @Override public void onError(int error) {
                sessionActive = false;
                listening = false;
                if (closed || speaking || thinking) return;
                // Já tinha frase transcrita: usa ela em vez de
                // descartar (NO_MATCH/SPEECH_TIMEOUT com parcial).
                if (!phraseSubmitted && lastPartial != null
                        && !lastPartial.trim().isEmpty()) {
                    submitHeard(lastPartial.trim());
                    return;
                }
                switch (error) {
                    case SpeechRecognizer.ERROR_NO_MATCH:
                    case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                    case SpeechRecognizer.ERROR_AUDIO:
                        // Silêncio NÃO encerra a conversa contínua:
                        // espera e reabre a escuta na MESMA instância.
                        setStatus("Ouvindo...");
                        orb.setState(JarvisOrbView.STATE_LISTENING);
                        scheduleRelisten(900);
                        break;
                    case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                        // Ocupado: espera de verdade (backoff) na mesma
                        // instância; só recria depois de insistir.
                        setStatus("Ouvindo...");
                        orb.setState(JarvisOrbView.STATE_LISTENING);
                        if (busyRetries < 4) {
                            busyRetries++;
                            scheduleRelisten(900L * busyRetries);
                        } else {
                            busyRetries = 0;
                            retryWithNextRecognizer(
                                    "O serviço de voz está ocupado.");
                        }
                        break;
                    case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                        continuous = false;
                        setStatus("Preciso da permissão do microfone para ouvir você.");
                        micSettingsButton.setVisibility(View.VISIBLE);
                        orb.setState(JarvisOrbView.STATE_IDLE);
                        break;
                    case SpeechRecognizer.ERROR_NETWORK:
                    case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                        setStatus("Sem internet para ouvir agora. "
                                + "Continuo tentando...");
                        orb.setState(JarvisOrbView.STATE_LISTENING);
                        scheduleRelisten(2500);
                        break;
                    case 12: // ERROR_LANGUAGE_NOT_SUPPORTED (API 31+)
                    case 13: // ERROR_LANGUAGE_UNAVAILABLE (API 31+)
                        retryWithNextRecognizer(
                                "O português não está disponível neste serviço de voz.");
                        break;
                    case SpeechRecognizer.ERROR_CLIENT:
                    case SpeechRecognizer.ERROR_SERVER:
                    case 11: // ERROR_SERVER_DISCONNECTED (API 31+)
                    default:
                        retryWithNextRecognizer(
                                "O serviço de voz não respondeu.");
                        break;
                }
            }
            @Override public void onResults(Bundle results) {
                sessionActive = false;
                listening = false;
                if (closed) return;
                busyRetries = 0;
                ArrayList<String> heard = results.getStringArrayList(
                        SpeechRecognizer.RESULTS_RECOGNITION);
                String text = (heard == null || heard.isEmpty())
                        ? "" : heard.get(0).trim();
                if (phraseSubmitted) return;
                if (text.isEmpty()) text = lastPartial.trim();
                if (text.isEmpty()) {
                    main.removeCallbacks(partialWatchdog);
                    setStatus("Ouvindo...");
                    orb.setState(JarvisOrbView.STATE_LISTENING);
                    scheduleRelisten(500);
                    return;
                }
                submitHeard(text);
            }
            @Override public void onPartialResults(Bundle partial) {
                if (closed || thinking || speaking) return;
                ArrayList<String> heard = partial.getStringArrayList(
                        SpeechRecognizer.RESULTS_RECOGNITION);
                if (heard == null || heard.isEmpty()) return;
                String text = heard.get(0).trim();
                if (text.isEmpty()) return;
                if (!text.equals(lastPartial)) {
                    lastPartial = text;
                    setUserText(text);
                    // Parcial nova reinicia o watchdog: frase com
                    // pausa natural não é cortada no meio; parcial
                    // estável por 1,2s vira mensagem enviada.
                    main.removeCallbacks(partialWatchdog);
                    main.postDelayed(partialWatchdog, 1200);
                }
            }
            @Override public void onEvent(int eventType, Bundle params) {}
        };
    }

    private void stopListening() {
        main.removeCallbacks(partialWatchdog);
        main.removeCallbacks(relisten);
        sessionActive = false;
        listening = false;
        if (recognizer != null) {
            try { recognizer.cancel(); } catch (Exception ignored) {}
        }
    }

    /**
     * Fecha a frase ouvida (final, parcial estável, erro com parcial
     * ou toque na bolinha) e segue a conversa: Pensando -> resposta
     * na pílula -> voz Jarvis -> volta a ouvir sozinho.
     */
    private void submitHeard(String message) {
        if (closed || thinking || speaking || phraseSubmitted) return;
        if (message == null || message.trim().isEmpty()) return;
        if (isEchoOfLastReply(message)) {
            // Eco da resposta que ela acabou de falar: ignora e
            // continua ouvindo, sem mandar como mensagem dele.
            lastPartial = "";
            setUserText("");
            stopListening();
            setStatus("Ouvindo...");
            orb.setState(JarvisOrbView.STATE_LISTENING);
            scheduleRelisten(600);
            return;
        }
        phraseSubmitted = true;
        stopListening();
        lastPartial = "";
        askJarvis(message.trim());
    }

    private void askJarvis(String message) {
        if (thinking) return;
        setUserText(message);
        if (isStopCommand(message)) {
            closePanel();
            return;
        }
        thinking = true;
        setStatus("Pensando...");
        orb.setState(JarvisOrbView.STATE_THINKING);
        history.add(new String[]{"user", message});
        List<String[]> snapshot = new ArrayList<>(history);
        io.execute(() -> {
            try {
                String reply = JarvisApi.chat(token, message, snapshot);
                history.add(new String[]{"assistant", reply});
                if (history.size() > 12) {
                    history.subList(0, history.size() - 12).clear();
                }
                main.post(() -> {
                    thinking = false;
                    if (closed) return;
                    setReplyText(cleanForDisplay(reply));
                    speak(reply);
                });
            } catch (JarvisApi.ApiException e) {
                main.post(() -> {
                    thinking = false;
                    if (closed) return;
                    if (e.status == 401) {
                        JarvisTokenStore.clear(this);
                        token = null;
                        showLogin("Sua conexão expirou. Gere um código novo e cole aqui.");
                    } else if (e.status == 429) {
                        setStatus("Muitas mensagens seguidas. "
                                + "Espere um pouquinho...");
                        orb.setState(JarvisOrbView.STATE_LISTENING);
                        scheduleRelisten(3000);
                    } else {
                        setStatus("O servidor não respondeu agora. "
                                + "Pode falar de novo.");
                        orb.setState(JarvisOrbView.STATE_LISTENING);
                        scheduleRelisten(1500);
                    }
                });
            } catch (Exception e) {
                main.post(() -> {
                    thinking = false;
                    if (closed) return;
                    setStatus("Sem conexão agora. Pode falar de novo.");
                    orb.setState(JarvisOrbView.STATE_LISTENING);
                    scheduleRelisten(2000);
                });
            }
        });
    }

    private String normalizeSpeech(String text) {
        if (text == null) return "";
        String clean = java.text.Normalizer.normalize(
                        text.toLowerCase(Locale.ROOT),
                        java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "")
                .replaceAll("[^a-z0-9 ]", " ")
                .replaceAll("\\s+", " ")
                .trim();
        return clean;
    }

    /**
     * Comando isolado/curto ("parar", "para", "chega", "silêncio",
     * "parar jarvis", "para por favor"). Frase maior contendo a
     * palavra ("como faço pra parar de fumar") NÃO é comando.
     */
    private boolean isStopCommand(String message) {
        String clean = normalizeSpeech(message);
        if (clean.isEmpty()) return false;
        String[] tokens = clean.split(" ");
        if (tokens.length > 3) return false;
        boolean hasStop = false;
        for (String token : tokens) {
            if (token.equals("parar") || token.equals("para")
                    || token.equals("chega") || token.equals("silencio")) {
                hasStop = true;
            } else if (!token.equals("jarvis") && !token.equals("nemo")
                    && !token.equals("por") && !token.equals("favor")
                    && !token.equals("ai")) {
                return false;
            }
        }
        return hasStop;
    }

    private boolean isEchoOfLastReply(String message) {
        if (lastReplyNormalized.isEmpty()) return false;
        if (System.currentTimeMillis() - speechEndedAt > 6000
                && !speaking) {
            return false;
        }
        String heard = normalizeSpeech(message);
        return !heard.isEmpty()
                && (lastReplyNormalized.equals(heard)
                        || lastReplyNormalized.contains(heard));
    }

    // ---------- Voz Jarvis ----------

    private void speak(String reply) {
        String spoken = cleanForSpeech(reply);
        lastReplyNormalized = normalizeSpeech(spoken);
        if (spoken.isEmpty()) {
            speechEndedAt = System.currentTimeMillis();
            scheduleRelisten(400);
            return;
        }
        speaking = true;
        setStatus("Falando...");
        orb.setState(JarvisOrbView.STATE_SPEAKING);
        io.execute(() -> {
            try {
                byte[] mp3 = JarvisApi.tts(token, spoken);
                main.post(() -> playMp3(mp3, spoken));
            } catch (JarvisApi.ApiException e) {
                main.post(() -> {
                    if (e.status == 401) {
                        JarvisTokenStore.clear(this);
                        token = null;
                        speaking = false;
                        showLogin("Sua conexão expirou. Gere um código novo e cole aqui.");
                    } else {
                        String reason = e.getMessage();
                        speakWithDeviceVoice(spoken,
                                reason == null || reason.isEmpty()
                                        ? "o servidor de voz falhou"
                                        : reason);
                    }
                });
            } catch (Exception e) {
                main.post(() -> speakWithDeviceVoice(spoken,
                        "não consegui falar com o servidor de voz"));
            }
        });
    }

    private void playMp3(byte[] mp3, String spokenFallback) {
        if (closed) return;
        // Confere se é MP3 de verdade (ID3 ou quadro MPEG) antes de
        // tocar; erro aqui caía na voz do aparelho em silêncio.
        boolean looksMp3 = mp3.length > 3
                && ((mp3[0] == 'I' && mp3[1] == 'D' && mp3[2] == '3')
                        || ((mp3[0] & 0xFF) == 0xFF
                                && (mp3[1] & 0xE0) == 0xE0));
        if (!looksMp3) {
            speakWithDeviceVoice(spokenFallback,
                    "o áudio da voz Jarvis veio inválido");
            return;
        }
        try {
            File file = new File(getCacheDir(), "jarvis-painel.mp3");
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(mp3);
            }
            stopPlayer();
            player = new MediaPlayer();
            player.setAudioAttributes(new android.media.AudioAttributes
                    .Builder()
                    .setUsage(android.media.AudioAttributes
                            .USAGE_ASSISTANT)
                    .setContentType(android.media.AudioAttributes
                            .CONTENT_TYPE_SPEECH)
                    .build());
            player.setDataSource(file.getAbsolutePath());
            player.setOnPreparedListener(mp -> {
                if (closed) return;
                setStatus("Falando... (voz Jarvis)");
                mp.start();
            });
            player.setOnCompletionListener(mp -> onSpeechDone());
            player.setOnErrorListener((mp, what, extra) -> {
                speakWithDeviceVoice(spokenFallback,
                        "não consegui tocar o áudio da voz Jarvis");
                return true;
            });
            player.prepareAsync();
        } catch (Exception e) {
            speakWithDeviceVoice(spokenFallback,
                    "não consegui tocar o áudio da voz Jarvis");
        }
    }

    /**
     * Reserva: voz do aparelho, só pt-BR (nunca português de
     * Portugal). O motivo aparece na pílula, igual ao selo do site:
     * nunca trocar de voz em silêncio.
     */
    private void speakWithDeviceVoice(String text, String reason) {
        if (closed) return;
        setStatus("Voz do aparelho — " + reason);
        if (deviceTts == null) {
            deviceTts = new TextToSpeech(this, status -> {
                if (status == TextToSpeech.SUCCESS && pickBrazilianVoice()) {
                    utterDevice(text);
                } else {
                    onSpeechDone();
                }
            });
        } else if (pickBrazilianVoice()) {
            utterDevice(text);
        } else {
            onSpeechDone();
        }
    }

    private boolean pickBrazilianVoice() {
        try {
            Voice best = null;
            for (Voice voice : deviceTts.getVoices()) {
                Locale locale = voice.getLocale();
                if (locale == null) continue;
                String lang = locale.getLanguage().toLowerCase(Locale.ROOT);
                String country = locale.getCountry().toUpperCase(Locale.ROOT);
                if (!lang.equals("pt") || !country.equals("BR")) continue;
                if (best == null || voice.getQuality() > best.getQuality()) {
                    best = voice;
                }
            }
            if (best != null) {
                deviceTts.setVoice(best);
                deviceTts.setLanguage(new Locale("pt", "BR"));
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private void utterDevice(String text) {
        deviceTts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {}
            @Override public void onDone(String id) {
                main.post(() -> onSpeechDone());
            }
            @Override public void onError(String id) {
                main.post(() -> onSpeechDone());
            }
        });
        deviceTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "jarvis-painel");
    }

    private void onSpeechDone() {
        if (!speaking) return;
        speaking = false;
        speechEndedAt = System.currentTimeMillis();
        if (closed) return;
        // Conversa contínua: terminou de falar, espera o microfone
        // liberar/eco morrer e volta a ouvir sozinho, pulsando.
        setStatus("Ouvindo...");
        orb.setState(JarvisOrbView.STATE_LISTENING);
        scheduleRelisten(700);
    }

    private void stopSpeaking() {
        speaking = false;
        stopPlayer();
        if (deviceTts != null) {
            try { deviceTts.stop(); } catch (Exception ignored) {}
        }
    }

    private void stopPlayer() {
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) {}
            try { player.release(); } catch (Exception ignored) {}
            player = null;
        }
    }

    private String cleanForDisplay(String reply) {
        return reply.replaceAll("[*_`#>]", "").trim();
    }

    private String cleanForSpeech(String reply) {
        String text = reply
                .replaceAll("https?://\\S+", "")
                .replaceAll("[*_`#>|]", "")
                .replaceAll("\\s+", " ")
                .trim();
        if (text.length() > 700) text = text.substring(0, 700);
        return text;
    }

    // ---------- Conexão (código gerado no site) ----------

    private void showLogin(String message) {
        continuous = false;
        stopListening();
        setStatus(message);
        orb.setState(JarvisOrbView.STATE_IDLE);
        loginBox.setVisibility(View.VISIBLE);
    }

    private void pasteCode() {
        ClipboardManager clipboard =
                (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData clip = clipboard != null ? clipboard.getPrimaryClip() : null;
        if (clip != null && clip.getItemCount() > 0) {
            CharSequence text = clip.getItemAt(0).coerceToText(this);
            if (text != null) codeInput.setText(text.toString().trim());
        }
    }

    private void connectWithCode() {
        String code = codeInput.getText().toString().trim();
        if (code.isEmpty()) {
            setStatus("Cole o código gerado na NemoAI primeiro.");
            return;
        }
        setStatus("Conectando...");
        io.execute(() -> {
            boolean ok = JarvisApi.verifyToken(code);
            main.post(() -> {
                if (closed) return;
                if (ok) {
                    token = code;
                    JarvisTokenStore.save(this, code);
                    loginBox.setVisibility(View.GONE);
                    startFlow();
                } else {
                    setStatus("Código inválido ou expirado. Gere um novo na NemoAI.");
                }
            });
        });
    }

    private void openPairingPage() {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW,
                    Uri.parse(JarvisApi.BASE + "/?app=1&painel=1"));
            intent.setClassName(getPackageName(),
                    "com.google.androidbrowserhelper.trusted.LauncherActivity");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    // ---------- Ciclo de vida ----------

    private void setStatus(String text) {
        statusText.setText(text);
        pill.setVisibility(View.VISIBLE);
    }

    private void setUserText(String text) {
        userText.setText(text);
        userText.setVisibility(text == null || text.isEmpty()
                ? View.GONE : View.VISIBLE);
        if (userText.getVisibility() == View.VISIBLE) {
            pill.setVisibility(View.VISIBLE);
        }
    }

    private void setReplyText(String text) {
        replyText.setText(text);
        View scroll = pill.findViewWithTag("replyScroll");
        if (scroll != null) {
            scroll.setVisibility(text == null || text.isEmpty()
                    ? View.GONE : View.VISIBLE);
        }
        if (text != null && !text.isEmpty()) pill.setVisibility(View.VISIBLE);
    }

    private void openAppSettings() {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getPackageName()));
            startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    private void closePanel() {
        if (closed) return;
        closed = true;
        continuous = false;
        stopListening();
        destroyRecognizer();
        stopSpeaking();
        sheet.animate().translationY(dp(80)).alpha(0f)
                .setDuration(200)
                .withEndAction(this::finish)
                .start();
    }

    @Override
    public void onBackPressed() {
        closePanel();
    }

    @Override
    protected void onDestroy() {
        closed = true;
        stopListening();
        stopSpeaking();
        if (recognizer != null) {
            try { recognizer.destroy(); } catch (Exception ignored) {}
            recognizer = null;
        }
        if (deviceTts != null) {
            try { deviceTts.shutdown(); } catch (Exception ignored) {}
            deviceTts = null;
        }
        io.shutdownNow();
        super.onDestroy();
    }
}
