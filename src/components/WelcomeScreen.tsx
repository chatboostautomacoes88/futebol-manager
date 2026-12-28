import { useMemo } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Cloud,
  GraduationCap,
  Landmark,
  LogIn,
  Play,
  Shield,
  Trophy,
  Users,
} from 'lucide-react';
import { INITIAL_CLUBS } from '../data/clubs';
import { ClubBadge } from './ClubBadge';

interface WelcomeScreenProps {
  onOpenSignUp: () => void;
  onOpenSignIn: () => void;
}

const FOUR_STEPS = [
  {
    num: '01.',
    title: 'Escolha clube e patrocinador',
    desc: 'Assuma um dos 40 clubes das Séries A e B, escolha o nível de desafio e feche o patrocínio master.',
  },
  {
    num: '02.',
    title: 'Monte seu XI e a tática',
    desc: 'Defina formação, mentalidade, pressão e titulares considerando energia, moral, lesões e suspensões.',
  },
  {
    num: '03.',
    title: 'Comande o Dia de Jogo',
    desc: 'Acompanhe lances minuto a minuto com 5 substituições e ajustes táticos ao vivo, ou simule a rodada.',
  },
  {
    num: '04.',
    title: 'Negocie, forme e entregue metas',
    desc: 'Contrate, renove contratos, promova talentos da base e mantenha a confiança da diretoria em alta.',
  },
] as const;

export function WelcomeScreen({ onOpenSignUp, onOpenSignIn }: WelcomeScreenProps) {
  const showcaseClubs = useMemo(
    () =>
      [...INITIAL_CLUBS]
        .filter((c) => c.divisao === 'A')
        .sort((a, b) => b.reputacao - a.reputacao)
        .slice(0, 6),
    []
  );

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      {/* Skip to main content */}
      <a
        href="#welcome-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-emerald-500 focus:text-slate-950 focus:font-semibold focus:text-sm"
      >
        Pular para o conteúdo principal
      </a>

      {/* Top Bar: 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0E131E]/95 backdrop-blur-sm">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#welcome-main"
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
              alt=""
              aria-hidden="true"
              className="w-9 h-9 object-contain shrink-0"
            />
            <span className="font-display font-bold text-base sm:text-lg tracking-tight text-slate-100 whitespace-nowrap">
              Brazuka Manager
            </span>
          </a>

          {/* Zone 2: Clean single-line navigation links */}
          <nav
            aria-label="Navegação da apresentação"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300"
          >
            <a
              href="#como-funciona"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-2"
            >
              Como Funciona
            </a>
            <a
              href="#competicoes"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-2"
            >
              Competições
            </a>
            <a
              href="#gestao"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-2"
            >
              Gestão do Clube
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={onOpenSignIn}
              className="min-h-[44px] sm:min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              Entrar
            </button>
          </div>
        </div>
      </header>

      <main id="welcome-main" className="flex-1">
        {/* Hero Section: 30-second pitch */}
        <section className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-12 sm:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Left Column: Value Proposition & Primary CTA */}
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-emerald-400 font-medium">
                <span>Simulador de Futebol Brasileiro</span>
                <span aria-hidden="true" className="text-slate-500">
                  ·
                </span>
                <span className="text-slate-300">Séries A e B</span>
                <span aria-hidden="true" className="text-slate-500">
                  ·
                </span>
                <span className="text-slate-300">Salvo na Nuvem</span>
              </div>

              <h1 className="font-display font-bold tracking-tight text-slate-50 leading-[1.08] text-[clamp(2.15rem,4.2vw,3.5rem)] max-w-2xl">
                Assuma o banco de reservas de um clube brasileiro.
              </h1>

              <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
                Em menos de um minuto você escolhe seu clube entre 40 equipes das Séries A e B,
                monta o XI titular, disputa Brasileirão, Estaduais, Copa do Brasil e Libertadores,
                negocia no mercado e responde às cobranças da diretoria.
              </p>

              {/* Primary CTA + Quiet Secondary */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onOpenSignUp}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm sm:text-base transition-colors whitespace-nowrap cursor-pointer"
                >
                  Criar Conta Grátis e Jogar
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onOpenSignIn}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#121824] hover:bg-slate-800 border border-slate-700 text-slate-100 font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
                >
                  Já tenho conta
                </button>
              </div>

              {/* Clean unboxed facts strip */}
              <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Cloud className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                  Progresso sincronizado na sua conta
                </span>
                <span aria-hidden="true" className="hidden sm:inline text-slate-600">
                  ·
                </span>
                <span>Tutorial guiado na primeira carreira</span>
                <span aria-hidden="true" className="hidden sm:inline text-slate-600">
                  ·
                </span>
                <span>Jogue no computador ou celular</span>
              </div>
            </div>

            {/* Right Column: 30-Second Visual Dossier Card */}
            <div className="lg:col-span-5 flex">
              <div className="w-full bg-[#121824] border border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
                    <div>
                      <h2 className="text-base font-bold text-slate-100">O jogo em 30 segundos</h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Temporada completa com calendário real e gestão profunda
                      </p>
                    </div>
                    <Trophy className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden="true" />
                  </div>

                  {/* Key real scope numbers */}
                  <div className="grid grid-cols-2 gap-3 tabular-nums">
                    <div className="bg-[#0B0F17] border border-slate-800/80 rounded-xl p-3.5">
                      <div className="font-mono text-2xl font-bold text-slate-100">40</div>
                      <div className="text-xs text-slate-300 mt-0.5">Clubes das Séries A e B</div>
                    </div>
                    <div className="bg-[#0B0F17] border border-slate-800/80 rounded-xl p-3.5">
                      <div className="font-mono text-2xl font-bold text-emerald-400">4</div>
                      <div className="text-xs text-slate-300 mt-0.5">Competições por temporada</div>
                    </div>
                    <div className="bg-[#0B0F17] border border-slate-800/80 rounded-xl p-3.5">
                      <div className="font-mono text-2xl font-bold text-slate-100">960</div>
                      <div className="text-xs text-slate-300 mt-0.5">Jogadores com atributos</div>
                    </div>
                    <div className="bg-[#0B0F17] border border-slate-800/80 rounded-xl p-3.5">
                      <div className="font-mono text-2xl font-bold text-sky-400">90 min</div>
                      <div className="text-xs text-slate-300 mt-0.5">Ao vivo ou simulação rápida</div>
                    </div>
                  </div>
                </div>

                {/* Club Crests Preview */}
                <div className="pt-4 border-t border-slate-800/80 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span>Clubes prontos para assumir</span>
                    <span className="font-mono tabular-nums text-slate-300">+34 outros</span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-3 gap-2.5">
                    {showcaseClubs.map((club) => (
                      <div
                        key={club.id}
                        className="bg-[#0B0F17] border border-slate-800/80 rounded-lg px-2.5 py-2 flex items-center gap-2 min-w-0"
                      >
                        <ClubBadge club={club} size="xs" />
                        <span className="text-xs font-medium text-slate-200 truncate">
                          {club.sigla}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How it works in 4 steps */}
        <section
          id="como-funciona"
          aria-labelledby="how-it-works-heading"
          className="border-t border-slate-800/80 bg-[#0E131E]/60"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-8">
            <div className="max-w-2xl space-y-2">
              <h2
                id="how-it-works-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-100"
              >
                Do primeiro clique à primeira rodada em 4 passos
              </h2>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                Ao criar sua primeira carreira, um guia curto acompanha esses quatro passos — e você
                pode dispensá-lo quando quiser.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
              {FOUR_STEPS.map((step) => (
                <div
                  key={step.num}
                  className="bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-2.5"
                >
                  <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                    {step.num}
                  </div>
                  <h3 className="text-base font-bold text-slate-100 leading-snug">{step.title}</h3>
                  <p className="text-sm text-slate-300 leading-relaxed">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Competitions & Management Bento */}
        <section
          id="competicoes"
          aria-labelledby="features-heading"
          className="border-t border-slate-800/80"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-8">
            <div className="max-w-2xl space-y-2">
              <h2
                id="features-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-100"
              >
                Profundidade de futebol brasileiro sem complicação
              </h2>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                Cada decisão dentro e fora de campo tem impacto real no elenco, no caixa e na
                paciência da diretoria.
              </p>
            </div>

            <div id="gestao" className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Marquee card 1 (7 cols) */}
              <div className="lg:col-span-7 bg-[#121824] border border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2.5 text-emerald-400">
                  <Play className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-slate-100">
                    Dia de Jogo ao vivo e 4 competições oficiais
                  </h3>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Dispute Brasileirão em turno e returno, Estaduais com grupos e mata-mata, Copa do
                  Brasil em ida e volta e Libertadores com sorteios. Durante a partida, acompanhe
                  estatísticas em tempo real, faça até 5 substituições e altere formação,
                  mentalidade e pressão quando o jogo pedir.
                </p>
                <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-300">
                  <span>Brasileirão Séries A &amp; B</span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span>Estaduais</span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span>Copa do Brasil</span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span>Libertadores</span>
                </div>
              </div>

              {/* Card 2 (5 cols) */}
              <div className="lg:col-span-5 bg-[#121824] border border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2.5 text-sky-400">
                  <Users className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-slate-100">
                    Elenco vivo: energia, moral e lesões
                  </h3>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Pressão alta cansa mais e aumenta o risco de lesão; cartões suspendem atletas
                  automaticamente; reservas sem minutos cobram espaço. Rodar o elenco é parte real
                  da estratégia.
                </p>
              </div>

              {/* Card 3 (5 cols) */}
              <div className="lg:col-span-5 bg-[#121824] border border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2.5 text-amber-400">
                  <ArrowLeftRight className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-slate-100">
                    Mercado real com negociação e IA ativa
                  </h3>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Negocie valor de passe, parcelas, bônus, salários e empréstimos com opção de
                  compra. Clubes da IA disputam alvos com você e enviam propostas pelos seus
                  jogadores durante a janela.
                </p>
              </div>

              {/* Marquee card 4 (7 cols) */}
              <div className="lg:col-span-7 bg-[#121824] border border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2.5 text-emerald-400">
                  <Landmark className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-slate-100">
                    Treino semanal, categorias de base e Diretoria exigente
                  </h3>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Defina o foco semanal de treinos para evoluir jovens e gerenciar veteranos,
                  promova promessas da base Sub-20 e cumpra as metas da diretoria em liga, copas e
                  finanças — ou encare reuniões, ultimatos e risco real de demissão.
                </p>
                <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <GraduationCap className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    Base Sub-20 anual
                  </span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                    Metas por dificuldade (Fácil e Difícil)
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom Conversion Strip */}
            <div className="bg-[#121824] border border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="space-y-1.5 max-w-xl">
                <h3 className="font-display text-xl sm:text-2xl font-bold text-slate-100">
                  Pronto para estrear na área técnica?
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Crie sua conta em segundos para salvar suas carreiras na nuvem e retomar de onde
                  parou em qualquer dispositivo.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={onOpenSignUp}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap cursor-pointer"
                >
                  Criar Conta Grátis
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onOpenSignIn}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
                >
                  Entrar
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-800/80 bg-[#0E131E]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-2.5">
            <img
              src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
              alt=""
              aria-hidden="true"
              className="w-6 h-6 object-contain"
            />
            <span className="font-display font-semibold text-slate-200">Brazuka Manager</span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>Simulador de Gestão de Futebol Brasileiro</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={onOpenSignUp}
              className="min-h-[40px] px-2 text-slate-300 hover:text-emerald-400 transition-colors cursor-pointer"
            >
              Criar Conta
            </button>
            <button
              type="button"
              onClick={onOpenSignIn}
              className="min-h-[40px] px-2 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              Entrar
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
