// 1. GERAÇÃO DE IMAGEM (quando modo === 'Imagem', generateImage === true ou pedido de imagem)
    const isImageRequestText =
      /^(?:\/)?(?:imagem|gerar\s+imagem|gera\s+uma?\s+imagem|crie?\s+(?:uma?\s+|a\s+)?imagem|criar\s+(?:uma?\s+|a\s+)?imagem|fa[cç]a?\s+(?:uma?\s+|a\s+)?imagem|desenh[ae]\s+(?:uma?\s+|a\s+)?imagem|gerar\s+(?:uma?\s+|a\s+)?foto|crie?\s+(?:uma?\s+|a\s+)?foto)\b/i.test(
        cleanMessage
      );

    const wantsImage = Boolean(generateImage) || mode === 'Imagem' || isImageRequestText;

    if (wantsImage && !incomingImage) {
      const rawPrompt =
        cleanMessage
          .replace(
            /^(?:\/)?(?:imagem|gerar\s+imagem|gera\s+uma?\s+imagem|crie?\s+(?:uma?\s+|a\s+)?imagem|criar\s+(?:uma?\s+|a\s+)?imagem|fa[cç]a?\s+(?:uma?\s+|a\s+)?imagem|desenh[ae]\s+(?:uma?\s+|a\s+)?imagem|gerar\s+(?:uma?\s+|a\s+)?foto|crie?\s+(?:uma?\s+|a\s+)?foto)[:\s-]*/i,
            ''
          )
          .trim() || cleanMessage;

      // Traduz para inglês para o FLUX.1-schnell entender com precisão máxima
      let englishPrompt = rawPrompt;
      const textModel =
        availableIds.find((id) => id.includes('llama-3.3-70b')) ||
        availableIds.find((id) => id.includes('qwen')) ||
        availableIds[0];

      if (textModel && rawPrompt) {
        try {
          const promptRes = await groq.chat.completions.create({
            model: textModel,
            messages: [
              {
                role: 'system',
                content:
                  'Translate the user image description accurately into English preserving every visual detail. Return ONLY the English prompt.',
              },
              { role: 'user', content: rawPrompt },
            ],
            temperature: 0.2,
            max_tokens: 150,
          });
          const translated = promptRes.choices[0]?.message?.content?.trim();
          if (translated) englishPrompt = translated;
        } catch {
          // Mantém o prompt original se a tradução falhar
        }
      }

      const customEndpoint = process.env.IMAGE_GEN_API_URL?.trim();
      const customApiKey = process.env.IMAGE_GEN_API_KEY?.trim();

      let imageUrl = '';
      let providerUsed = 'pollinations-fallback';

      if (customEndpoint) {
        try {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
          };
          if (customApiKey) {
            headers.Authorization = `Bearer ${customApiKey}`;
          }

          const imgResp = await fetch(customEndpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: englishPrompt,
              prompt: englishPrompt,
              parameters: {
                width: 1024,
                height: 1024,
              },
            }),
          });

          if (imgResp.ok) {
            const contentType = imgResp.headers.get('content-type') || '';

            if (contentType.startsWith('image/')) {
              const arrayBuffer = await imgResp.arrayBuffer();
              const base64 = Buffer.from(arrayBuffer).toString('base64');
              imageUrl = `data:${contentType};base64,${base64}`;
              providerUsed = 'huggingface-flux';
            } else {
              const imgJson = await imgResp.json();
              const firstItem = Array.isArray(imgJson?.data) ? imgJson.data[0] : imgJson;
              if (typeof firstItem?.url === 'string' && firstItem.url) {
                imageUrl = firstItem.url;
              } else if (typeof firstItem?.b64_json === 'string' && firstItem.b64_json) {
                imageUrl = `data:image/png;base64,${firstItem.b64_json}`;
              } else if (typeof imgJson?.imageUrl === 'string' && imgJson.imageUrl) {
                imageUrl = imgJson.imageUrl;
              } else if (typeof imgJson?.dataUrl === 'string' && imgJson.dataUrl) {
                imageUrl = imgJson.dataUrl;
              }
              if (imageUrl) providerUsed = 'custom-image-api';
            }
          }
        } catch {
          // Segue para o fallback se falhar
        }
      }

      if (!imageUrl) {
        const seed = Math.floor(Math.random() * 999999);
        imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
          englishPrompt
        )}?width=1024&height=1024&seed=${seed}&nologo=true`;
      }

      const reply = `Imagem gerada: ${rawPrompt}`;

      await supabase.from('messages').insert({
        conversation_id: currentConvId,
        role: 'assistant',
        content: `${reply}\n${imageUrl}`,
        model: providerUsed,
      });

      return NextResponse.json({
        reply,
        imageUrl,
        conversationId: currentConvId,
        modelUsed: providerUsed,
      });
    }
