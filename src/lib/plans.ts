export type PlanId = 'free' | 'plus' | 'pro' | 'ultra';

export interface PlanConfig {
  id: PlanId;
  name: string;
  price: number;
  priceLabel: string;
  imagesPerDay: number;
  videosPerDay: number;
  useFalImage: boolean;
  description: string;
  features: string[];
  highlight?: boolean;
}

export const PLANS: Record<PlanId, PlanConfig> = {
  free: {
    id: 'free',
    name: 'Grátis',
    price: 0,
    priceLabel: 'R$ 0,00',
    imagesPerDay: 3,
    videosPerDay: 0,
    useFalImage: false,
    description: 'Para testar o NemoAI no dia a dia.',
    features: [
      'Chat ilimitado com modelos rápidos',
      'Voz (áudio) e busca ao vivo',
      '3 imagens/dia com download',
    ],
  },
  plus: {
    id: 'plus',
    name: 'NemoAI Plus',
    price: 9.9,
    priceLabel: 'R$ 9,90/mês',
    imagesPerDay: 30,
    videosPerDay: 0,
    useFalImage: true,
    description: 'Mais imagens em alta definição com download.',
    features: [
      'Tudo do plano Grátis',
      '30 imagens/dia em HD (Flux fal.ai)',
      'Download direto ilimitado das imagens',
      'Acesso aos modelos fortes (Llama 70B)',
    ],
  },
  pro: {
    id: 'pro',
    name: 'NemoAI Pro',
    price: 19.9,
    priceLabel: 'R$ 19,90/mês',
    imagesPerDay: 100,
    videosPerDay: 2,
    useFalImage: true,
    highlight: true,
    description: 'Imagens em alta escala e geração de vídeos.',
    features: [
      'Tudo do plano Plus',
      '100 imagens/dia em HD com download',
      '2 vídeos/dia gerados por IA com download MP4',
      'Modelos avançados de raciocínio',
    ],
  },
  ultra: {
    id: 'ultra',
    name: 'NemoAI Ultra',
    price: 49.9,
    priceLabel: 'R$ 49,90/mês',
    imagesPerDay: 9999,
    videosPerDay: 6,
    useFalImage: true,
    description: 'Capacidade máxima para criadores e uso pesado.',
    features: [
      'Imagens ilimitadas em HD com download',
      '6 vídeos/dia gerados por IA com download MP4',
      'Prioridade máxima e memória eterna',
    ],
  },
};

