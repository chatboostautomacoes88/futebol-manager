import { useMemo } from 'react';
import { ArrowRight, LogIn, Trophy } from 'lucide-react';
import { INITIAL_CLUBS } from '../data/clubs';
import { Club } from '../types';
import { ClubBadge } from './ClubBadge';
import heroStadiumImg from '../assets/images/hero_stadium_night_1798495236000.jpg';
import touchlineImg from '../assets/images/feature_touchline_matchday_1798495237115.jpg';
import tunnelImg from '../assets/images/feature_stadium_tunnel_1798495241529.jpg';

interface WelcomeScreenProps {
  customClubLogos?: Record<string, string>;
  onOpenSignUp: () => void;
  onOpenSignIn: () => void;
}

const STEPS = [
  { num: '01', title: 'Escolha o clube', sub: 'Série A ou B e patrocínio' },
  { num: '02', title: 'Monte o XI', sub: 'Formação, pressão e energia' },
  { num: '03', title: 'Jogue a rodada', sub: 'Ao vivo ou simulação rápida' },
  { num: '04', title: 'Negocie e vença', sub: 'Mercado, base e diretoria' },
] as const;

const HERO_PITCH_DOTS = [
  { x: 50, y: 88, label: 'GOL', gk: true },
  { x: 18, y: 71, label: 'LE' },
  { x: 39, y: 74, label: 'ZAG' },
  { x: 61, y: 74, label: 'ZAG' },
  { x: 82, y: 71, label: 'LD' },
  { x: 31, y: 51, label: 'VOL' },
  { x: 50, y: 56, label: 'MC' },
  { x: 69, y: 51, label: 'MEI' },
  { x: 20, y: 27, label: 'PE' },
  { x: 50, y: 20, label: 'ATA' },
  { x: 80, y: 27, label: 'PD' },
];

export function WelcomeScreen({
  customClubLogos = {},
  onOpenSignUp,
  onOpenSignIn,
}: WelcomeScreenProps) {
  const hydratedClubs: Club[] = useMemo(
    () =>
      INITIAL_CLUBS.map((club) =>
        customClubLogos[club.id] ? { ...club, logoUrl: customClubLogos[club.id] } : club
      ),
    [customClubLogos]
  );

  // Prioriza clubes com escudo oficial carregado (ordenados por reputação)
  const clubsWithRealCrests = useMemo(
    () =>
      hydratedClubs
        .filter((c) => Boolean(c.logoUrl))
        .sort((a, b) => b.reputacao - a.reputacao),
    [hydratedClubs]
  );

  const showcaseClubs = useMemo(() => {
    if (clubsWithRealCrests.length >= 6) {
      return clubsWithRealCrests.slice(0, 10);
    }
    const realIds = new Set(clubsWithRealCrests.map((c) => c.id));
    const fallback = hydratedClubs
      .filter((c) => c.divisao === 'A' && !realIds.has(c.id))
      .sort((a, b) => b.reputacao - a.reputacao);
    return [...clubsWithRealCrests, ...fallback].slice(0, 10);
  }, [clubsWithRealCrests, hydratedClubs]);

  const homePreviewClub = showcaseClubs[0] ?? hydratedClubs[0];
  const awayPreviewClub = showcaseClubs[1] ?? hydratedClubs[1];

  return (
    <div className="min-h-screen bg-[#080C14] text-slate-100 flex flex-col">
      <a
        href="#welcome-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-emerald-500 focus:text-slate-950 focus:font-semibold focus:text-sm"
      >
        Pular para o conteúdo principal
      </a>

      {/* Top Bar: clean 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#080C14]/85 backdrop-blur-md">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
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
            <span className="font-display font-bold text-base sm:text-lg tracking-tight text-white whitespace-nowrap">
              Brazuka Manager
            </span>
          </a>

          <nav
            aria-label="Seções da apresentação"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300"
          >
            <a
              href="#clubes"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-2"
            >
              Clubes
            </a>
            <a
              href="#dentro-de-campo"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-2"
            >
              Dentro de Campo
            </a>
            <a
              href="#como-funciona"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-2"
            >
              Como Começar
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onOpenSignIn}
              className="min-h-[44px] sm:min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              Entrar
            </button>
          </div>
        </div>
      </header>

      <main id="welcome-main" className="flex-1">
        {/* Cinematic Stadium Hero */}
        <section className="relative overflow-hidden border-b border-white/[0.06]">
          <img
            src={heroStadiumImg}
            alt="Estádio brasileiro lotado à noite sob refletores"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-50 scale-[1.01]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#080C14] via-[#080C14]/82 to-[#080C14]/45"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#080C14] via-transparent to-[#080C14]/55"
          />

          <div className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 pt-12 sm:pt-16 pb-14 sm:pb-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left: Razor-sharp headline & CTA */}
              <div className="lg:col-span-7 space-y-6">
                <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-medium text-emerald-400">
                  <span>Futebol Brasileiro</span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="text-slate-200">Séries A e B</span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="text-slate-200">Salvo na Nuvem</span>
                </div>

                <h1 className="font-display font-extrabold tracking-tight text-white leading-[1.04] text-[clamp(2.35rem,5vw,3.95rem)] max-w-xl text-balance">
                  Comande um clube do futebol brasileiro.
                </h1>

                <p className="text-base sm:text-lg text-slate-200/90 leading-relaxed max-w-lg">
                  Escale seu XI, dispute 4 competições oficiais, negocie no mercado e responda à
                  diretoria.
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onOpenSignUp}
                    className="min-h-[50px] inline-flex items-center justify-center gap-2.5 px-7 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm sm:text-base transition-colors whitespace-nowrap cursor-pointer shadow-lg shadow-emerald-950/50"
                  >
                    Criar Conta Grátis
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSignIn}
                    className="min-h-[50px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#0D131F]/80 hover:bg-[#162033] backdrop-blur-md border border-white/15 text-white font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Já tenho conta
                  </button>
                </div>

                {/* Unboxed quantitative strip */}
                <div className="pt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm tabular-nums">
                  <div>
                    <span className="font-mono font-bold text-white text-base">40</span>{' '}
                    <span className="text-slate-300">clubes</span>
                  </div>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <div>
                    <span className="font-mono font-bold text-emerald-400 text-base">4</span>{' '}
                    <span className="text-slate-300">competições</span>
                  </div>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <div>
                    <span className="font-mono font-bold text-white text-base">960</span>{' '}
                    <span className="text-slate-300">jogadores</span>
                  </div>
                </div>
              </div>

              {/* Right: Live Tactical & Matchday Visual Preview */}
              <div className="lg:col-span-5">
                <div className="rounded-2xl bg-[#0D131F]/88 backdrop-blur-md border border-white/12 overflow-hidden shadow-2xl">
                  {/* Live Score Header with Real Crests */}
                  <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ClubBadge club={homePreviewClub} size="md" />
                      <span className="text-sm font-bold text-white truncate">
                        {homePreviewClub.sigla}
                      </span>
                    </div>

                    <div className="text-center shrink-0">
                      <div className="font-mono text-xl font-extrabold text-white tracking-wider tabular-nums">
                        2 — 1
                      </div>
                      <div className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">
                        74&apos; · Série A
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 min-w-0 justify-end">
                      <span className="text-sm font-bold text-white truncate">
                        {awayPreviewClub.sigla}
                      </span>
                      <ClubBadge club={awayPreviewClub} size="md" />
                    </div>
                  </div>

                  {/* Mini Tactical Pitch Canvas */}
                  <div className="relative h-[205px] bg-gradient-to-b from-[#0D2A1E] via-[#0B2218] to-[#091B13] flex items-center justify-center px-5 py-3">
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 opacity-25"
                      style={{
                        backgroundImage:
                          'repeating-linear-gradient(0deg, rgba(16,185,129,0.2) 0px, rgba(16,185,129,0.2) 18px, transparent 18px, transparent 36px)',
                      }}
                    />
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="w-full h-full max-w-[300px] relative z-10"
                      aria-hidden="true"
                    >
                      <rect
                        x="3"
                        y="3"
                        width="94"
                        height="94"
                        rx="2"
                        fill="none"
                        stroke="rgba(167,243,208,0.3)"
                        strokeWidth="1"
                      />
                      <line
                        x1="3"
                        y1="50"
                        x2="97"
                        y2="50"
                        stroke="rgba(167,243,208,0.25)"
                        strokeWidth="0.9"
                      />
                      <circle
                        cx="50"
                        cy="50"
                        r="11"
                        fill="none"
                        stroke="rgba(167,243,208,0.25)"
                        strokeWidth="0.9"
                      />
                      <rect
                        x="25"
                        y="3"
                        width="50"
                        height="15"
                        fill="none"
                        stroke="rgba(167,243,208,0.25)"
                        strokeWidth="0.9"
                      />
                      <rect
                        x="25"
                        y="82"
                        width="50"
                        height="15"
                        fill="none"
                        stroke="rgba(167,243,208,0.25)"
                        strokeWidth="0.9"
                      />
                      {HERO_PITCH_DOTS.map((p, idx) => (
                        <g key={idx}>
                          <circle
                            cx={p.x}
                            cy={p.y}
                            r="3.8"
                            fill={p.gk ? '#FBBF24' : '#10B981'}
                            stroke="#080C14"
                            strokeWidth="1.2"
                          />
                        </g>
                      ))}
                    </svg>
                    <span className="absolute top-3 left-4 font-mono text-[11px] font-semibold text-emerald-200/90">
                      4-3-3 · Pressão Alta
                    </span>
                  </div>

                  {/* Clean Bottom Live Match Metrics */}
                  <div className="grid grid-cols-3 divide-x divide-white/[0.07] bg-[#0B101B] text-center py-3 tabular-nums">
                    <div>
                      <div className="font-mono text-sm font-bold text-white">58%</div>
                      <div className="text-[11px] text-slate-400">Posse</div>
                    </div>
                    <div>
                      <div className="font-mono text-sm font-bold text-emerald-400">14</div>
                      <div className="text-[11px] text-slate-400">Chutes</div>
                    </div>
                    <div>
                      <div className="font-mono text-sm font-bold text-sky-400">5</div>
                      <div className="text-[11px] text-slate-400">Trocas</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Real Club Crests Rail */}
        <section id="clubes" className="border-b border-white/[0.06] bg-[#0B101A]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-100">
                Clubes das Séries A e B prontos para assumir
              </h2>
              <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                40 equipes
              </span>
            </div>

            <div className="flex items-center gap-4 sm:gap-6 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {showcaseClubs.map((club) => (
                <div
                  key={club.id}
                  className="shrink-0 flex flex-col items-center gap-2 w-[74px] sm:w-[86px] group"
                >
                  <div className="transition-transform duration-200 group-hover:-translate-y-1">
                    <ClubBadge club={club} size="lg" />
                  </div>
                  <span className="text-xs font-medium text-slate-300 text-center truncate w-full">
                    {club.nome}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Visual Editorial Showcase — Photography + Crisp Minimal Copy */}
        <section
          id="dentro-de-campo"
          aria-labelledby="showcase-heading"
          className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-7"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <h2
              id="showcase-heading"
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white"
            >
              Tudo que decide uma temporada
            </h2>
            <span className="text-xs sm:text-sm text-slate-400 sm:hidden">
              Arraste os cards para explorar →
            </span>
          </div>

          {/* Mobile: Horizontal Swipeable Cards | Desktop: Asymmetric 12-Col Visual Grid */}
          <div className="flex lg:grid lg:grid-cols-12 gap-4 sm:gap-5 overflow-x-auto lg:overflow-visible snap-x snap-mandatory lg:snap-none pb-2 lg:pb-0 -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {/* Card 1: Matchday Live (Photo-backed, 7 cols) */}
            <article className="snap-center shrink-0 w-[86%] sm:w-[70%] lg:w-auto lg:col-span-7 relative min-h-[290px] sm:min-h-[330px] rounded-2xl overflow-hidden border border-white/10 flex flex-col justify-end">
              <img
                src={touchlineImg}
                alt="Técnico à beira do gramado comandando a equipe à noite"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#080C14] via-[#080C14]/65 to-transparent"
              />
              <div className="relative z-10 p-6 sm:p-7 space-y-2 max-w-lg">
                <div className="text-xs font-semibold text-emerald-400">Dia de Jogo</div>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-white leading-tight">
                  90 minutos no seu controle.
                </h3>
                <p className="text-sm text-slate-200/90 leading-relaxed">
                  Lances ao vivo, 5 substituições e ajustes táticos — ou simulação instantânea.
                </p>
              </div>
            </article>

            {/* Card 2: Squad, Energy & Academy (Visual Pitch & Condition Canvas, 5 cols) */}
            <article className="snap-center shrink-0 w-[86%] sm:w-[70%] lg:w-auto lg:col-span-5 relative min-h-[290px] sm:min-h-[330px] rounded-2xl overflow-hidden border border-white/10 bg-gradient-to-br from-[#0F241D] via-[#0E1622] to-[#0B101A] flex flex-col justify-between p-6 sm:p-7">
              {/* Crisp visual condition bars — authentic football UI motif */}
              <div className="space-y-3 pt-1">
                {[
                  { label: 'Energia do XI', val: '86%', bar: 'w-[86%] bg-emerald-400' },
                  { label: 'Moral do Elenco', val: '79%', bar: 'w-[79%] bg-sky-400' },
                  { label: 'Base Sub-20', val: 'OVR 74 → 85', bar: 'w-[74%] bg-amber-400' },
                ].map((row) => (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-slate-300 font-sans font-medium">{row.label}</span>
                      <span className="text-white font-semibold">{row.val}</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div className={`h-full rounded-full ${row.bar}`} />
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-6">
                <div className="text-xs font-semibold text-sky-400">Elenco &amp; Base</div>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-white leading-tight">
                  Elenco vivo, rodada a rodada.
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Energia, lesões, suspensões, treino semanal e jovens da base.
                </p>
              </div>
            </article>

            {/* Card 3: Market, Board & 4 Competitions (Full-width Photo-backed, 12 cols) */}
            <article className="snap-center shrink-0 w-[86%] sm:w-[70%] lg:w-auto lg:col-span-12 relative min-h-[260px] sm:min-h-[250px] rounded-2xl overflow-hidden border border-white/10 flex flex-col lg:flex-row lg:items-end justify-end lg:justify-between p-6 sm:p-8 gap-6">
              <img
                src={tunnelImg}
                alt="Jogadores entrando em campo pelo túnel do estádio sob refletores"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-r from-[#080C14] via-[#080C14]/80 to-[#080C14]/45"
              />

              <div className="relative z-10 space-y-2 max-w-lg">
                <div className="text-xs font-semibold text-amber-300">Mercado &amp; Diretoria</div>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-white leading-tight">
                  Negocie cada real. Entregue metas.
                </h3>
                <p className="text-sm text-slate-200/90 leading-relaxed">
                  Contratos, empréstimos, IA ativa na janela e cobrança real da diretoria.
                </p>
              </div>

              <div className="relative z-10 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm font-medium text-slate-200">
                <Trophy className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Brasileirão</span>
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
            </article>
          </div>
        </section>

        {/* Compact 4-Step Strip (Swipeable on mobile, clean row on desktop) */}
        <section
          id="como-funciona"
          className="border-t border-white/[0.06] bg-[#0B101A]"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 sm:py-14 space-y-6">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              Do zero à estreia em 4 passos
            </h2>

            <div className="flex sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5 overflow-x-auto sm:overflow-visible snap-x snap-mandatory sm:snap-none pb-1 sm:pb-0 -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {STEPS.map((step) => (
                <div
                  key={step.num}
                  className="snap-center shrink-0 w-[68%] sm:w-auto rounded-xl bg-[#111723] border border-white/[0.07] p-4 sm:p-5 space-y-1.5"
                >
                  <div className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                    {step.num}
                  </div>
                  <div className="font-display text-sm sm:text-base font-bold text-white">
                    {step.title}
                  </div>
                  <div className="text-xs text-slate-300">{step.sub}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Clean Final CTA */}
        <section className="border-t border-white/[0.06]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 sm:py-16 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                Seu banco de reservas espera.
              </h2>
              <p className="text-sm text-slate-300">
                Crie sua conta grátis e salve suas carreiras na nuvem.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onOpenSignUp}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-7 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                Criar Conta Grátis
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onOpenSignIn}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                Entrar
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-white/[0.06] bg-[#0B101A]">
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
            <span>Futebol Brasileiro</span>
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
