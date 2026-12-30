# NemoAI Android (Play Store)

Aplicativo Android do NemoAI em formato **TWA** (Trusted Web Activity):
o app abre o site `https://nemoai-two.vercel.app/?app=1` em tela cheia,
sem barra de navegador, depois que o `assetlinks.json` estiver com a
impressão digital da chave certa.

- Pacote: `com.nemoai.app` · Nome: NemoAI · targetSdk 36
- No modo aplicativo o site esconde o modo +18 e a compra de planos
  (pagamento externo dentro do app viola a política da Play Store).
  No site normal nada muda.

## Gerar o APK de teste (sem chave)

GitHub → **Actions** → **NemoAI Android (APK teste + AAB Play Store)**
→ **Run workflow**. Baixe o artefato `nemoai-apk-teste` e instale no celular.

## Chave de assinatura (só o dono faz, uma vez)

A chave é nova, só do NemoAI, e **nunca** deve ser enviada para ninguém
nem colocada no repositório. Ela mora em dois lugares: backup no seu PC
e nos secrets do GitHub.

1. No PC, com Java instalado, rode (troque a senha por uma sua e guarde):
   `keytool -genkeypair -v -keystore nemoai-upload.keystore -alias nemoai -keyalg RSA -keysize 2048 -validity 10000`
2. Guarde o arquivo `nemoai-upload.keystore` em lugar seguro (backup).
   Perder essa chave = não conseguir atualizar o app na loja.
3. Pegue a impressão digital SHA-256:
   `keytool -list -v -keystore nemoai-upload.keystore -alias nemoai`
   Copie a linha `SHA256:` e cole em `public/.well-known/assetlinks.json`
   no lugar dos zeros (`00:00:...`). Depois do deploy, o app abre sem
   barra de navegador. (Quando a Play assinar a versão final, a Play
   Console mostra outra impressão digital — a do certificado de
   assinatura do app; adicione ela também no mesmo arquivo.)
4. Crie os secrets no GitHub (repo → Settings → Secrets and variables
   → Actions → New repository secret):
   - `NEMOAI_KEYSTORE_BASE64`: o arquivo da chave em base64.
     PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("nemoai-upload.keystore")) | Set-Clipboard`
     e cole no campo do secret. Nunca cole esse texto em site, chat ou print.
   - `NEMOAI_KEY_PASSWORD`: a senha que você escolheu no passo 1.
   - `NEMOAI_KEY_ALIAS`: `nemoai` (opcional; esse já é o padrão).
5. Rode o workflow de novo: agora ele também gera o artefato
   `nemoai-aab-play-store` (o arquivo que sobe na Play Console).
   A cada envio novo para a loja, aumente o `versionCode`.

## Play Console (passos do dono)

1. Criar aplicativo novo: nome **NemoAI**, idioma português (Brasil),
   aplicativo gratuito.
2. Política de privacidade: `https://nemoai-two.vercel.app/privacidade`
   (revisar o texto e colocar o e-mail de contato antes).
3. Ficha da loja: descrição, ícone 512, imagem de destaque e prints
   do celular.
4. Formulário de segurança dos dados e classificação de conteúdo
   (responder com verdade: conta, conversas, arquivos enviados).
5. Enviar o AAB em teste interno primeiro, instalar pelo link de teste
   e conferir: login, conversa, voz, imagem — e confirmar que não
   aparece botão +18 nem compra de plano dentro do app.
6. Se a conta pedir 12 testadores por 14 dias para app novo, cumprir
   o teste fechado antes de pedir produção.
