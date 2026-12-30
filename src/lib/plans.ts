// src/lib/plans.ts
export type PlanId = 'free' | 'plus' | 'pro' | 'ultra';

export interface PlanConfig {
  id: PlanId;
  name: string;
  price: number;
  priceLabel: string;
  description: string;
  imagesPerDay: number;
  videosPerDay: number;
  dailyImages: number;
  dailyVideos: number;
  monthlyVideos?: number;
  highlight?: boolean;
  features: string[];
}

export const PLANS: Record<PlanId, PlanConfig> = {
  free: {
    id: 'free',
    name: 'Grátis',
    price: 0,
    priceLabel: 'R$ 0,00',
    description: 'Para testar o NemoAI no dia a dia.',
    imagesPerDay: 3,
    videosPerDay: 1,
    dailyImages: 3,
    dailyVideos: 1,
    features: [
      'Chat ilimitado com modelos rápidos',
      'Voz (áudio) e busca ao vivo',
      'Análise de texto, código e arquivos',
      '3 imagens grátis por dia: criar, editar foto e +18 (qualidade padrão)',
    ],
  },
  plus: {
    id: 'plus',
    name: 'NemoAI Plus',
    price: 9.9,
    priceLabel: 'R$ 9,90/mês',
    description: 'Imagens em alta definição com download.',
    imagesPerDay: 20,
    videosPerDay: 0,
    dailyImages: 20,
    dailyVideos: 0,
    features: [
      'Tudo do plano Grátis',
      '20 imagens/dia em HD',
      'Download direto ilimitado das imagens',
      'Imagens +18 de personagens fictícios adultos',
      'Acesso aos modelos fortes (Llama 70B)',
    ],
  },
  pro: {
    id: 'pro',
    name: 'NemoAI Pro',
    price: 19.9,
    priceLabel: 'R$ 19,90/mês',
    description: 'Alto volume de imagens em HD e raciocínio avançado.',
    imagesPerDay: 50,
    videosPerDay: 0,
    dailyImages: 50,
    dailyVideos: 0,
    highlight: true,
    features: [
      'Tudo do plano Plus',
      '50 imagens/dia em HD com download',
      'Edição de fotos enviadas por IA',
      'Modelos avançados de raciocínio',
    ],
  },
  ultra: {
    id: 'ultra',
    name: 'NemoAI Ultra',
    price: 49.9,
    priceLabel: 'R$ 49,90/mês',
    description: 'Capacidade máxima para criadores e uso intenso.',
    imagesPerDay: 150,
    videosPerDay: 0,
    dailyImages: 150,
    dailyVideos: 0,
    monthlyVideos: 2,
    features: [
      'Tudo do plano Pro',
      '150 imagens/dia em HD com download',
      '2 vídeos/mês gerados por IA com download MP4',
      'Prioridade máxima e memória eterna',
    ],
  },
};
