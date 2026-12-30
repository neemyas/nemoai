import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Política de Privacidade — NemoAI',
  description: 'Como o NemoAI trata seus dados.',
};

// Página exigida pela Play Store.
export default function PrivacidadePage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 text-slate-200">
      <h1 className="text-2xl font-bold text-white">Política de Privacidade — NemoAI</h1>
      <p className="mt-2 text-sm text-slate-400">Última atualização: 30 de dezembro de 2026.</p>

      <section className="mt-8 space-y-6 text-sm leading-6">
        <div>
          <h2 className="text-base font-semibold text-white">O que o NemoAI coleta</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Dados da conta: nome, e-mail e senha (guardada de forma protegida pelo provedor de autenticação) ou login com Google.</li>
            <li>Conversas: mensagens que você envia e as respostas do assistente, para manter seu histórico.</li>
            <li>Arquivos que você anexa (fotos, áudios e documentos) para o assistente analisar ou editar.</li>
            <li>Dados de uso: plano atual e contadores de uso (por exemplo, imagens geradas por dia).</li>
          </ul>
        </div>
        <div>
          <h2 className="text-base font-semibold text-white">Para que usamos</h2>
          <p className="mt-2">
            Para fazer o assistente funcionar: responder suas mensagens, gerar imagens e voz,
            buscar informações em tempo real e manter seu histórico e seu plano. Para gerar as
            respostas, o conteúdo da conversa é enviado a provedores de inteligência artificial
            parceiros. Não vendemos seus dados pessoais.
          </p>
        </div>
        <div>
          <h2 className="text-base font-semibold text-white">Pagamentos</h2>
          <p className="mt-2">
            Planos pagos contratados pelo site são processados por provedor de pagamento externo;
            o NemoAI não guarda número de cartão.
          </p>
        </div>
        <div>
          <h2 className="text-base font-semibold text-white">Seus direitos</h2>
          <p className="mt-2">
            Você pode apagar conversas dentro do aplicativo e pedir a exclusão da sua conta e dos
            seus dados pelo e-mail de contato abaixo. Atendemos pedidos de acesso, correção e
            exclusão conforme a LGPD.
          </p>
        </div>
        <div>
          <h2 className="text-base font-semibold text-white">Crianças</h2>
          <p className="mt-2">O NemoAI não é direcionado a menores de 13 anos.</p>
        </div>
        <div>
          <h2 className="text-base font-semibold text-white">Contato</h2>
          <p className="mt-2">
            Responsável: Neemias Rocha. E-mail de contato:{' '}
            <a href="mailto:n.s.r775@gmail.com" className="text-sky-300 underline">
              n.s.r775@gmail.com
            </a>
            .
          </p>
        </div>
      </section>
    </main>
  );
}
