import { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { INITIAL_CLUBS } from '../data/clubs';
import { DEFAULT_CLUB_LOGOS } from '../data/defaultClubLogos';
import { Club } from '../types';
import { ClubBadge } from './ClubBadge';
import { PWAInstallButton } from './PWAInstallButton';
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
  { num: '02', title: 'Monte o time', sub: 'Formação, pressão e energia' },
  { num: '03', title: 'Jogue a rodada', sub: 'Ao vivo ou simulação rápida' },
  { num: '04', title: 'Negocie e vença', sub: 'Mercado, base e diretoria' },
] as const;

const COMPETITIONS_LIST = [
  'Brasileirão',
  'Estaduais',
  'Copa do Brasil',
  'Libertadores',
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
  const mergedClubLogos = useMemo(
    () => ({ ...DEFAULT_CLUB_LOGOS, ...customClubLogos }),
    [customClubLogos]
  );

  const hydratedClubs: Club[] = useMemo(
    () =>
      INITIAL_CLUBS.map((club) =>
        mergedClubLogos[club.id] ? { ...club, logoUrl: mergedClubLogos[club.id] } : club
      ),
    [mergedClubLogos]
  );

  const clubsWithRealCrests = useMemo(
    () =>
      hydratedClubs
        .filter((c) => Boolean(c.logoUrl))
        .sort((a, b) => b.reputacao - a.reputacao),
    [hydratedClubs]
  );

  const showcaseClubs = useMemo(() => {
    if (clubsWithRealCrests.length >= 2) {
      return clubsWithRealCrests.slice(0, 12);
    }
    return hydratedClubs
      .filter((c) => c.divisao === 'A')
      .sort((a, b) => b.reputacao - a.reputacao)
      .slice(0, 10);
  }, [clubsWithRealCrests, hydratedClubs]);

  const homePreviewClub = clubsWithRealCrests[0] ?? showcaseClubs[0] ?? hydratedClubs[0];
  const awayPreviewClub = clubsWithRealCrests[1] ?? showcaseClubs[1] ?? hydratedClubs[1];

  return (
    <div className="min-h-screen bg-[#080C14] text-slate-100 flex flex-col overflow-x-clip">
      <a
        href="#welcome-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-emerald-500 focus:text-slate-950 focus:font-semibold focus:text-sm"
      >
        Pular para o conteúdo principal
      </a>

      {/* Top Bar: clean 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#080C14]/90 backdrop-blur-md">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-8">
          <a
            href="#welcome-main"
            className="inline-flex items-center gap-2.5 min-w-0 shrink"
          >
            <img
              src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
              alt=""
              aria-hidden="true"
              className="w-8 h-8 sm:w-9 sm:h-9 object-contain shrink-0"
            />
            <span className="font-display font-bold text-base sm:text-lg tracking-tight text-white whitespace-nowrap truncate">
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

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="compact" />
            <button
              type="button"
              onClick={onOpenSignIn}
              className="min-h-[42px] sm:min-h-[40px] inline-flex items-center px-3.5 sm:px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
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
            className="absolute inset-0 bg-gradient-to-r from-[#080C14] via-[#080C14]/84 to-[#080C14]/50"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#080C14] via-transparent to-[#080C14]/60"
          />

          <div className="relative z-10 max-w-[1200px] mx-auto px-4 sm:px-6 pt-10 sm:pt-16 pb-12 sm:pb-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-10 lg:gap-12 items-center">
              {/* Left: Razor-sharp headline & CTA */}
              <div className="lg:col-span-7 space-y-5 sm:space-y-6">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm font-medium text-emerald-400 leading-normal">
                  <span>Futebol Brasileiro</span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="text-slate-200">Séries A e B</span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="text-slate-200">4 Competições</span>
                </div>

                <h1 className="font-display font-extrabold tracking-tight text-white leading-[1.16] sm:leading-[1.08] text-[clamp(1.85rem,6.5vw,3.75rem)] max-w-xl">
                  Comande um clube do futebol brasileiro.
                </h1>

                <p className="text-[15px] sm:text-lg text-slate-200/90 leading-relaxed max-w-lg">
                  Escale seus titulares, dispute 4 competições oficiais, negocie no mercado e responda à
                  diretoria.
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onOpenSignUp}
                    className="min-h-[48px] sm:min-h-[50px] inline-flex items-center justify-center gap-2.5 px-6 sm:px-7 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm sm:text-base transition-colors whitespace-nowrap cursor-pointer shadow-lg shadow-emerald-950/50"
                  >
                    Criar Conta Grátis
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSignIn}
                    className="min-h-[48px] sm:min-h-[50px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#0D131F]/80 hover:bg-[#162033] backdrop-blur-md border border-white/15 text-white font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Já tenho conta
                  </button>
                </div>

                {/* Clean Quantitative Strip (3 neat columns on mobile, inline row on sm+) */}
                <div className="pt-2 grid grid-cols-3 gap-3 sm:flex sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2 tabular-nums">
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1.5">
                    <span className="font-mono font-bold text-white text-base sm:text-lg leading-tight">
                      40
                    </span>
                    <span className="text-xs sm:text-sm text-slate-300 leading-snug">clubes</span>
                  </div>
                  <span aria-hidden="true" className="hidden sm:inline text-slate-600">
                    ·
                  </span>
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1.5">
                    <span className="font-mono font-bold text-emerald-400 text-base sm:text-lg leading-tight">
                      4
                    </span>
                    <span className="text-xs sm:text-sm text-slate-300 leading-snug">
                      competições
                    </span>
                  </div>
                  <span aria-hidden="true" className="hidden sm:inline text-slate-600">
                    ·
                  </span>
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1.5">
                    <span className="font-mono font-bold text-white text-base sm:text-lg leading-tight">
                      960
                    </span>
                    <span className="text-xs sm:text-sm text-slate-300 leading-snug">
                      jogadores
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Live Tactical & Matchday Visual Preview */}
              <div className="lg:col-span-5">
                <div className="rounded-2xl bg-[#0D131F]/90 backdrop-blur-md border border-white/12 overflow-hidden shadow-2xl">
                  {/* Live Score Header with Real Official Crests */}
                  <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.07] grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                      <ClubBadge club={homePreviewClub} size="md" />
                      <span className="text-sm font-bold text-white truncate">
                        {homePreviewClub.sigla}
                      </span>
                    </div>

                    <div className="text-center shrink-0 px-1">
                      <div className="font-mono text-lg sm:text-xl font-extrabold text-white tracking-wider tabular-nums leading-tight">
                        2 — 1
                      </div>
                      <div className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums mt-0.5 whitespace-nowrap">
                        74&apos; · Série A
                      </div>
                    </div>

                    <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 justify-end">
                      <span className="text-sm font-bold text-white truncate">
                        {awayPreviewClub.sigla}
                      </span>
                      <ClubBadge club={awayPreviewClub} size="md" />
                    </div>
                  </div>

                  {/* Mini Tactical Pitch Canvas */}
                  <div className="relative bg-gradient-to-b from-[#0D2A1E] via-[#0B2218] to-[#091B13] px-4 sm:px-5 pt-3.5 pb-4">
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 opacity-25"
                      style={{
                        backgroundImage:
                          'repeating-linear-gradient(0deg, rgba(16,185,129,0.2) 0px, rgba(16,185,129,0.2) 18px, transparent 18px, transparent 36px)',
                      }}
                    />
                    <div className="relative z-10 flex items-center justify-between gap-2 text-[11px] font-mono font-semibold text-emerald-200/90 pb-2.5 leading-tight">
                      <span className="truncate">4-3-3 · Pressão Alta</span>
                      <span className="text-emerald-300/80 shrink-0 whitespace-nowrap">
                        Titulares
                      </span>
                    </div>
                    <div className="relative z-10 w-full max-w-[300px] mx-auto aspect-[16/10]">
                      <svg viewBox="0 0 160 100" className="w-full h-full" aria-hidden="true">
                        <rect
                          x="2"
                          y="2"
                          width="156"
                          height="96"
                          rx="3"
                          fill="none"
                          stroke="rgba(167,243,208,0.3)"
                          strokeWidth="1.2"
                        />
                        <line
                          x1="2"
                          y1="50"
                          x2="158"
                          y2="50"
                          stroke="rgba(167,243,208,0.25)"
                          strokeWidth="1"
                        />
                        <circle
                          cx="80"
                          cy="50"
                          r="13"
                          fill="none"
                          stroke="rgba(167,243,208,0.25)"
                          strokeWidth="1"
                        />
                        <rect
                          x="44"
                          y="2"
                          width="72"
                          height="16"
                          fill="none"
                          stroke="rgba(167,243,208,0.25)"
                          strokeWidth="1"
                        />
                        <rect
                          x="44"
                          y="82"
                          width="72"
                          height="16"
                          fill="none"
                          stroke="rgba(167,243,208,0.25)"
                          strokeWidth="1"
                        />
                      </svg>
                      {HERO_PITCH_DOTS.map((p, idx) => (
                        <span
                          key={idx}
                          aria-hidden="true"
                          style={{ left: `${p.x}%`, top: `${p.y}%` }}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full border-2 border-[#080C14] shadow-sm ${
                            p.gk ? 'bg-amber-400' : 'bg-emerald-400'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Clean Bottom Live Match Metrics */}
                  <div className="grid grid-cols-3 divide-x divide-white/[0.07] bg-[#0B101B] text-center py-3 tabular-nums">
                    <div className="px-1">
                      <div className="font-mono text-sm font-bold text-white leading-tight">58%</div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-tight">Posse</div>
                    </div>
                    <div className="px-1">
                      <div className="font-mono text-sm font-bold text-emerald-400 leading-tight">
                        14
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-tight">Chutes</div>
                    </div>
                    <div className="px-1">
                      <div className="font-mono text-sm font-bold text-sky-400 leading-tight">
                        5
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-tight">Trocas</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Real Official Club Crests Rail */}
        <section id="clubes" className="border-b border-white/[0.06] bg-[#0B101A]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="font-display text-base font-bold text-slate-100 leading-snug">
                Clubes das Séries A e B
              </h2>
              <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0 whitespace-nowrap">
                40 equipes
              </span>
            </div>

            <div className="flex items-start gap-4 sm:gap-6 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {showcaseClubs.map((club) => (
                <div
                  key={club.id}
                  className="shrink-0 flex flex-col items-center gap-2 w-[78px] sm:w-[90px] group"
                >
                  <div className="transition-transform duration-200 group-hover:-translate-y-1">
                    <ClubBadge club={club} size="lg" />
                  </div>
                  <span className="text-xs font-medium text-slate-300 text-center truncate w-full leading-snug">
                    {club.nome}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* App Download Banner */}
        <PWAInstallButton variant="banner" />

        {/* Visual Editorial Showcase — Stacked cleanly on mobile, asymmetric 12-col grid on desktop */}
        <section
          id="dentro-de-campo"
          aria-labelledby="showcase-heading"
          className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-6 sm:space-y-7"
        >
          <h2
            id="showcase-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white leading-snug"
          >
            Tudo que decide uma temporada
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {/* Card 1: Matchday Live (Photo-backed, 7 cols) */}
            <article className="lg:col-span-7 relative min-h-[260px] sm:min-h-[330px] rounded-2xl overflow-hidden border border-white/10 flex flex-col justify-end">
              <img
                src={touchlineImg}
                alt="Técnico à beira do gramado comandando a equipe à noite"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#080C14] via-[#080C14]/70 to-transparent"
              />
              <div className="relative z-10 p-5 sm:p-7 pt-20 sm:pt-24 space-y-2 max-w-lg">
                <div className="text-xs font-semibold text-emerald-400 leading-normal">
                  Dia de Jogo
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-white leading-snug">
                  90 minutos no seu controle.
                </h3>
                <p className="text-sm text-slate-200/90 leading-relaxed">
                  Lances ao vivo, 5 substituições e ajustes táticos — ou simulação instantânea.
                </p>
              </div>
            </article>

            {/* Card 2: Squad, Energy & Academy (5 cols) */}
            <article className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-white/10 bg-gradient-to-br from-[#0F241D] via-[#0E1622] to-[#0B101A] flex flex-col justify-between gap-6 p-5 sm:p-7">
              <div className="space-y-3.5">
                {[
                  { label: 'Energia dos titulares', val: '86%', bar: 'w-[86%] bg-emerald-400' },
                  { label: 'Moral do Elenco', val: '79%', bar: 'w-[79%] bg-sky-400' },
                  { label: 'Base Sub-20', val: 'OVR 74 → 85', bar: 'w-[74%] bg-amber-400' },
                ].map((row) => (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-xs leading-snug tabular-nums">
                      <span className="text-slate-200 font-medium truncate">{row.label}</span>
                      <span className="font-mono text-white font-semibold shrink-0 whitespace-nowrap">
                        {row.val}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div className={`h-full rounded-full ${row.bar}`} />
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-sky-400 leading-normal">
                  Elenco &amp; Base
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-white leading-snug">
                  Elenco vivo, rodada a rodada.
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Energia, lesões, suspensões, treino semanal e jovens da base.
                </p>
              </div>
            </article>

            {/* Card 3: Market, Board & 4 Competitions (Full-width Photo-backed, 12 cols) */}
            <article className="lg:col-span-12 relative rounded-2xl overflow-hidden border border-white/10 flex flex-col lg:flex-row lg:items-end justify-end lg:justify-between p-5 sm:p-8 pt-16 sm:pt-20 lg:pt-24 gap-5 sm:gap-6">
              <img
                src={tunnelImg}
                alt="Jogadores entrando em campo pelo túnel do estádio sob refletores"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-r from-[#080C14] via-[#080C14]/82 to-[#080C14]/50"
              />

              <div className="relative z-10 space-y-2 max-w-lg">
                <div className="text-xs font-semibold text-amber-300 leading-normal">
                  Mercado &amp; Diretoria
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-white leading-snug">
                  Negocie cada real. Entregue metas.
                </h3>
                <p className="text-sm text-slate-200/90 leading-relaxed">
                  Contratos, empréstimos, IA ativa na janela e cobrança real da diretoria.
                </p>
              </div>

              <div className="relative z-10 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs sm:text-sm font-medium text-slate-200">
                {COMPETITIONS_LIST.map((comp, idx) => (
                  <span key={comp} className="inline-flex items-center gap-3 whitespace-nowrap">
                    <span>{comp}</span>
                    {idx < COMPETITIONS_LIST.length - 1 && (
                      <span aria-hidden="true" className="text-slate-600">
                        ·
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </article>
          </div>
        </section>

        {/* Compact 4-Step Strip (Clean vertical rows on mobile, grid on tablet/desktop) */}
        <section id="como-funciona" className="border-t border-white/[0.06] bg-[#0B101A]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 sm:py-14 space-y-6">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white leading-snug">
              Do zero à estreia em 4 passos
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {STEPS.map((step) => (
                <div
                  key={step.num}
                  className="rounded-xl bg-[#111723] border border-white/[0.07] p-4 sm:p-5 flex items-start gap-3.5 sm:block sm:space-y-1.5"
                >
                  <div className="font-mono text-xs font-bold text-emerald-400 tabular-nums pt-0.5 sm:pt-0 shrink-0">
                    {step.num}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="font-display text-sm sm:text-base font-bold text-white leading-snug">
                      {step.title}
                    </div>
                    <div className="text-xs text-slate-300 leading-relaxed">{step.sub}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Clean Final CTA */}
        <section className="border-t border-white/[0.06]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 sm:py-16 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white leading-snug">
                Sua área técnica espera por você.
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                Crie sua conta grátis e comece sua temporada agora.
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
          <div className="flex flex-wrap items-center justify-center gap-2">
            <img
              src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
              alt=""
              aria-hidden="true"
              className="w-6 h-6 object-contain shrink-0"
            />
            <span className="font-display font-semibold text-slate-200 whitespace-nowrap">
              Brazuka Manager
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="whitespace-nowrap">Futebol Brasileiro</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={onOpenSignUp}
              className="min-h-[40px] px-2 text-slate-300 hover:text-emerald-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              Criar Conta
            </button>
            <button
              type="button"
              onClick={onOpenSignIn}
              className="min-h-[40px] px-2 text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Entrar
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
