import type { Metadata, Viewport } from 'next';
import PwaRegister from './pwa-register';
import './globals.css';
export const metadata: Metadata = {
  title: 'NemoAI',
  description: 'Assistente de IA com voz, imagens e notícias em tempo real.',
  applicationName: 'NemoAI',
  appleWebApp: { capable: true, title: 'NemoAI', statusBarStyle: 'black-translucent' },
};
export const viewport: Viewport = {
  themeColor: '#040a1c',
  width: 'device-width',
  initialScale: 1,
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="pt-BR"><body className="bg-[#0b1120] text-slate-100"><PwaRegister />{children}</body></html>;
}
