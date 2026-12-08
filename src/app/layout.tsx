import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'NemoAI' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="pt-BR"><body className="bg-[#0b1120] text-slate-100">{children}</body></html>;
}
