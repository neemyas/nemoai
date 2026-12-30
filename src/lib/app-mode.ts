// Modo aplicativo (Play Store / PWA instalado).
// No app instalado o NemoAI NÃO mostra o modo +18 nem compra de plano
// (pagamento externo dentro do app viola a política da Play Store).
// No site normal nada muda.
export const APP_MODE_STORAGE_KEY = 'nemoai_app_mode_v1';
export const APP_MODE_HEADER = 'x-nemoai-app';

export function detectAppMode(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('app') === '1') {
      try {
        window.localStorage.setItem(APP_MODE_STORAGE_KEY, '1');
      } catch {}
      return true;
    }
    if (window.localStorage.getItem(APP_MODE_STORAGE_KEY) === '1') return true;
    if (window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.matchMedia('(display-mode: fullscreen)').matches) return true;
    if (
      (window.navigator as Navigator & { standalone?: boolean }).standalone
    )
      return true;
    if (document.referrer.startsWith('android-app://')) return true;
  } catch {}
  return false;
}
