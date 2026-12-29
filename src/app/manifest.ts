import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'NemoAI',
    short_name: 'NemoAI',
    description: 'Assistente de IA com voz, imagens e notícias em tempo real.',
    start_url: '/',
    display: 'standalone',
    background_color: '#040a1c',
    theme_color: '#040a1c',
    icons: [
      { src: '/icon', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/logo.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}
