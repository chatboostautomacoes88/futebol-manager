import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FastForward,
  Play,
  Users,
  X,
} from 'lucide-react';
import { Club, NavSection } from '../types';
import { TUTORIAL_STEPS, TutorialStepId } from '../hooks/useOnboardingTutorial';
import { ClubBadge } from './ClubBadge';
import heroStadiumImg from '../assets/images/hero_stadium_night_1798495236000.jpg';
import touchlineImg from '../assets/images/feature_touchline_matchday_1798495237115.jpg';
import tunnelImg from '../assets/images/feature_stadium_tunnel_1798495241529.jpg';

interface TutorialCardModel {
  id: TutorialStepId;
  num: string;
  title: string;
  caption: string;
  visual: 'club' | 'tactics' | 'matchday' | 'market';
  action?: {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    onClick: () => void;
    variant: 'primary' | 'secondary';
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
}

function MiniPitchGraphic() {
  const dots = [
    { x: 50, y: 86, role: 'GK' },
    { x: 18, y: 68 },
    { x: 39, y: 71 },
    { x: 61, y: 71 },
    { x: 82, y: 68 },
    { x: 30, y: 48 },
    { x: 50, y: 53 },
    { x: 70, y: 48 },
    { x: 22, y: 26 },
    { x: 50, y: 20 },
    { x: 78, y: 26 },
  ];

  return (
    <div className="relative w-full h-full bg-gradient-to-b from-[#0E2A1F] via-[#0B2219] to-[#091A14] flex items-center justify-center overflow-hidden">
      {/* Subtle mowing stripes */}
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(16,185,129,0.18) 0px, rgba(16,185,129,0.18) 14px, transparent 14px, transparent 28px)',
        }}
      />
      <div className="relative z-10 w-[86%] h-[84%] max-w-[230px]">
        <svg
          viewBox="0 0 160 100"
          className="w-full h-full"
          aria-hidden="true"
        >
          <rect
            x="2"
            y="2"
            width="156"
            height="96"
            rx="3"
            fill="none"
            stroke="rgba(167,243,208,0.3)"
            strokeWidth="1.4"
          />
          <line x1="2" y1="50" x2="158" y2="50" stroke="rgba(167,243,208,0.25)" strokeWidth="1.1" />
          <circle cx="80" cy="50" r="13" fill="none" stroke="rgba(167,243,208,0.25)" strokeWidth="1.1" />
          <rect
            x="44"
            y="2"
            width="72"
            height="17"
            fill="none"
            stroke="rgba(167,243,208,0.25)"
            strokeWidth="1.1"
          />
          <rect
            x="44"
            y="81"
            width="72"
            height="17"
            fill="none"
            stroke="rgba(167,243,208,0.25)"
            strokeWidth="1.1"
          />
        </svg>
        {dots.map((d, idx) => (
          <span
            key={idx}
            aria-hidden="true"
            style={{ left: `${d.x}%`, top: `${d.y}%` }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border border-[#08131A] ${
              d.role === 'GK' ? 'bg-amber-400' : 'bg-emerald-400'
            }`}
          />
        ))}
      </div>
      <span className="absolute bottom-2 right-2.5 z-10 font-mono text-[10px] font-semibold text-emerald-200/90 tracking-wide">
        4-3-3
      </span>
    </div>
  );
}

interface TutorialDeckProps {
  cards: TutorialCardModel[];
  activeStepId: TutorialStepId;
  selectedClub?: Club | null;
  dismissLabel: string;
  onDismiss: () => void;
}

function TutorialSwipeDeck({
  cards,
  activeStepId,
  selectedClub,
  dismissLabel,
  onDismiss,
}: TutorialDeckProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Array<HTMLElement | null>>([]);
  const dragStateRef = useRef({ active: false, startX: 0, scrollLeft: 0, moved: false });

  const activeStepIndex = Math.max(
    0,
    cards.findIndex((c) => c.id === activeStepId)
  );
  const [visibleIndex, setVisibleIndex] = useState<number>(activeStepIndex);
  const [hasInteracted, setHasInteracted] = useState(false);

  const scrollToCard = useCallback((index: number) => {
    const clamped = Math.max(0, Math.min(cards.length - 1, index));
    const el = cardRefs.current[clamped];
    const track = trackRef.current;
    if (el && track) {
      const targetLeft = el.offsetLeft - (track.clientWidth - el.clientWidth) / 2;
      track.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
    setVisibleIndex(clamped);
  }, [cards.length]);

  useEffect(() => {
    setVisibleIndex(activeStepIndex);
    const el = cardRefs.current[activeStepIndex];
    const track = trackRef.current;
    if (el && track && activeStepIndex > 0) {
      const targetLeft = el.offsetLeft - 16;
      track.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
  }, [activeStepIndex]);

  const handleTrackScroll = () => {
    const track = trackRef.current;
    if (!track) return;
    const trackCenter = track.scrollLeft + track.clientWidth / 2;
    let closestIdx = 0;
    let minDist = Number.POSITIVE_INFINITY;
    cardRefs.current.forEach((el, idx) => {
      if (!el) return;
      const cardCenter = el.offsetLeft + el.clientWidth / 2;
      const dist = Math.abs(cardCenter - trackCenter);
      if (dist < minDist) {
        minDist = dist;
        closestIdx = idx;
      }
    });
    if (closestIdx !== visibleIndex) {
      setVisibleIndex(closestIdx);
      setHasInteracted(true);
    }
  };

  // Mouse drag-to-scroll on desktop (preserving clicks on buttons)
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a')) return;
    const track = trackRef.current;
    if (!track) return;
    dragStateRef.current = {
      active: true,
      startX: e.pageX - track.offsetLeft,
      scrollLeft: track.scrollLeft,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const track = trackRef.current;
    if (!track) return;
    const x = e.pageX - track.offsetLeft;
    const walk = x - dragStateRef.current.startX;
    if (Math.abs(walk) > 6) {
      dragStateRef.current.moved = true;
      setHasInteracted(true);
      e.preventDefault();
      track.scrollLeft = dragStateRef.current.scrollLeft - walk;
    }
  };

  const endMouseDrag = () => {
    dragStateRef.current.active = false;
  };

  const renderCardVisual = (visual: TutorialCardModel['visual']) => {
    if (visual === 'club') {
      return (
        <div className="relative w-full h-full overflow-hidden bg-[#0E1622]">
          <img
            src={heroStadiumImg}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0F1623] via-[#0F1623]/45 to-transparent" />
          <div className="absolute inset-0 flex items-center justify-center">
            {selectedClub ? (
              <div className="flex flex-col items-center gap-1">
                <ClubBadge club={selectedClub} size="lg" className="drop-shadow-lg" />
                <span className="text-[11px] font-semibold text-white drop-shadow-sm">
                  {selectedClub.nome}
                </span>
              </div>
            ) : (
              <img
                src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
                alt=""
                aria-hidden="true"
                className="w-14 h-14 object-contain drop-shadow-lg"
              />
            )}
          </div>
        </div>
      );
    }

    if (visual === 'tactics') {
      return <MiniPitchGraphic />;
    }

    if (visual === 'matchday') {
      return (
        <div className="relative w-full h-full overflow-hidden bg-[#0E1622]">
          <img
            src={touchlineImg}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-65"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0F1623] via-[#0F1623]/40 to-transparent" />
          <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-100">
            <span className="font-bold text-emerald-300 shrink-0 whitespace-nowrap">68&apos; AO VIVO</span>
            <span className="text-slate-200 truncate">Posse 57% · 5 trocas</span>
          </div>
        </div>
      );
    }

    return (
      <div className="relative w-full h-full overflow-hidden bg-[#0E1622]">
        <img
          src={tunnelImg}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-65"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0F1623] via-[#0F1623]/40 to-transparent" />
        <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-100">
          <span className="font-bold text-amber-300 shrink-0 whitespace-nowrap">JANELA ABERTA</span>
          <span className="text-slate-200 truncate">Propostas · Base</span>
        </div>
      </div>
    );
  };

  return (
    <section aria-label="Guia rápido da primeira carreira" className="mb-6 space-y-3">
      {/* Compact single-row header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <h2 className="font-display text-sm sm:text-base font-bold text-slate-100 whitespace-nowrap">
            Primeiros Passos
          </h2>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span className="font-mono text-xs text-emerald-400 font-semibold tabular-nums whitespace-nowrap">
            {visibleIndex + 1} / {cards.length}
          </span>
          {!hasInteracted && (
            <span className="text-xs text-slate-400 truncate hidden xs:inline sm:inline">
              Arraste para o lado →
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => scrollToCard(visibleIndex - 1)}
            disabled={visibleIndex <= 0}
            aria-label="Card anterior do guia"
            className="hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg bg-[#121824] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollToCard(visibleIndex + 1)}
            disabled={visibleIndex >= cards.length - 1}
            aria-label="Próximo card do guia"
            className="hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg bg-[#121824] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dispensar tutorial inicial"
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#121824] hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            <span>{dismissLabel}</span>
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Swipeable / Draggable horizontal card track */}
      <div
        ref={trackRef}
        onScroll={handleTrackScroll}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={endMouseDrag}
        onMouseLeave={endMouseDrag}
        className="flex gap-3.5 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-1.5 -mx-4 px-4 sm:mx-0 sm:px-0 cursor-grab active:cursor-grabbing select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {cards.map((card, idx) => {
          const isCurrent = idx === activeStepIndex;
          const isDone = idx < activeStepIndex;
          const ActionIcon = card.action?.icon;

          return (
            <article
              key={card.id}
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              className={`snap-center shrink-0 w-[84%] sm:w-[300px] lg:w-[calc(25%-10.5px)] lg:min-w-[260px] rounded-2xl overflow-hidden bg-[#121824] border transition-colors flex flex-col ${
                isCurrent
                  ? 'border-emerald-500/60 shadow-lg shadow-emerald-950/30'
                  : 'border-slate-800/90 hover:border-slate-700'
              }`}
            >
              {/* Visual header */}
              <div className="h-[112px] w-full shrink-0 border-b border-slate-800/70">
                {renderCardVisual(card.visual)}
              </div>

              {/* Clean low-text body */}
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        isCurrent
                          ? 'text-emerald-400'
                          : isDone
                            ? 'text-emerald-400/80'
                            : 'text-slate-400'
                      }`}
                    >
                      {card.num}
                    </span>
                    {isDone ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Feito
                      </span>
                    ) : isCurrent ? (
                      <span className="text-[11px] font-semibold text-emerald-300">Agora</span>
                    ) : (
                      <span className="text-[11px] text-slate-400">A seguir</span>
                    )}
                  </div>

                  <h3 className="font-display text-sm sm:text-[15px] font-bold text-slate-100 leading-snug">
                    {card.title}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">{card.caption}</p>
                </div>

                {card.action && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={card.action.onClick}
                      className={`min-h-[42px] sm:min-h-[36px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        card.action.variant === 'primary'
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          : 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100'
                      }`}
                    >
                      {ActionIcon && <ActionIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      {card.action.label}
                    </button>
                    {card.secondaryAction && (
                      <button
                        type="button"
                        onClick={card.secondaryAction.onClick}
                        className="min-h-[42px] sm:min-h-[36px] px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {card.secondaryAction.label}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Interactive swipe progress bars */}
      <div
        role="tablist"
        aria-label="Navegar entre os cards do guia"
        className="flex items-center justify-center gap-2 pt-0.5 sm:hidden"
      >
        {cards.map((card, idx) => {
          const isViewed = idx === visibleIndex;
          const isDone = idx < activeStepIndex;
          return (
            <button
              key={card.id}
              type="button"
              role="tab"
              aria-selected={isViewed}
              aria-label={`Ir para passo ${idx + 1}: ${card.title}`}
              onClick={() => scrollToCard(idx)}
              className="py-2 px-0.5 cursor-pointer"
            >
              <span
                className={`block h-1.5 rounded-full transition-all duration-200 ${
                  isViewed
                    ? 'w-7 bg-emerald-400'
                    : isDone
                      ? 'w-3 bg-emerald-500/45'
                      : 'w-3 bg-slate-700'
                }`}
              />
            </button>
          );
        })}
      </div>
    </section>
  );
}

interface PreGameTutorialBannerProps {
  selectedClub: Club;
  onDismiss: () => void;
}

/**
 * Passo 1 do tutorial em cards arrastáveis na tela de escolha de clube.
 */
export function PreGameTutorialBanner({
  selectedClub,
  onDismiss,
}: PreGameTutorialBannerProps) {
  const cards: TutorialCardModel[] = [
    {
      id: 'choose_club',
      num: '01.',
      title: `Assuma o ${selectedClub.nome}`,
      caption: 'Escolha seu clube na lista abaixo, selecione o patrocínio e inicie.',
      visual: 'club',
    },
    {
      id: 'setup_xi',
      num: '02.',
      title: 'Monte o XI titular',
      caption: 'Ajuste formação, pressão e poupe atletas cansados antes do apito.',
      visual: 'tactics',
    },
    {
      id: 'play_round',
      num: '03.',
      title: 'Comande a 1ª rodada',
      caption: 'Acompanhe minuto a minuto com 5 trocas ou simule a rodada.',
      visual: 'matchday',
    },
    {
      id: 'explore_market',
      num: '04.',
      title: 'Negocie no Mercado',
      caption: 'Contrate reforços, renove vínculos e entregue as metas da diretoria.',
      visual: 'market',
    },
  ];

  return (
    <TutorialSwipeDeck
      cards={cards}
      activeStepId="choose_club"
      selectedClub={selectedClub}
      dismissLabel="Pular"
      onDismiss={onDismiss}
    />
  );
}

interface InCareerTutorialBannerProps {
  step: TutorialStepId;
  activeSection: NavSection;
  club: Club;
  onNavigate: (section: NavSection) => void;
  onSimulateFirstRound: () => void;
  onAdvanceStep: (step: TutorialStepId) => void;
  onComplete: () => void;
  onDismiss: () => void;
}

/**
 * Passos 2, 3 e 4 do tutorial em cards arrastáveis dentro da primeira carreira.
 */
export function InCareerTutorialBanner({
  step,
  activeSection,
  club,
  onNavigate,
  onSimulateFirstRound,
  onAdvanceStep,
  onComplete,
  onDismiss,
}: InCareerTutorialBannerProps) {
  const effectiveStep: TutorialStepId = step === 'choose_club' ? 'setup_xi' : step;
  const activeMeta = TUTORIAL_STEPS.find((s) => s.id === effectiveStep) ?? TUTORIAL_STEPS[1];

  const onSquad = activeSection === 'squad';
  const onMatchday = activeSection === 'matchday';
  const onMarket = activeSection === 'market';

  const cards: TutorialCardModel[] = [
    {
      id: 'choose_club',
      num: '01.',
      title: `${club.nome} no comando`,
      caption: 'Clube definido. Sua primeira temporada já começou.',
      visual: 'club',
    },
    {
      id: 'setup_xi',
      num: '02.',
      title: 'Monte o XI titular',
      caption: onSquad
        ? 'Toque em dois atletas para trocar posições e salve a tática.'
        : 'Confira escalação, formação e energia antes da estreia.',
      visual: 'tactics',
      action:
        activeMeta.id === 'setup_xi'
          ? onSquad
            ? {
                label: 'Ir para 1ª Rodada',
                icon: ArrowRight,
                variant: 'primary',
                onClick: () => {
                  onAdvanceStep('setup_xi');
                  onNavigate('matchday');
                },
              }
            : {
                label: 'Abrir Elenco',
                icon: Users,
                variant: 'primary',
                onClick: () => onNavigate('squad'),
              }
          : {
              label: 'Ver Elenco',
              icon: Users,
              variant: 'secondary',
              onClick: () => onNavigate('squad'),
            },
    },
    {
      id: 'play_round',
      num: '03.',
      title: 'Dispute a 1ª rodada',
      caption: onMatchday
        ? 'Inicie ao vivo com 5 substituições ou simule instantâneo.'
        : 'Entre em campo na estreia ou simule a rodada agora.',
      visual: 'matchday',
      action:
        activeMeta.id === 'play_round'
          ? onMatchday
            ? {
                label: 'Simular Rodada',
                icon: FastForward,
                variant: 'primary',
                onClick: onSimulateFirstRound,
              }
            : {
                label: 'Dia de Jogo',
                icon: Play,
                variant: 'primary',
                onClick: () => onNavigate('matchday'),
              }
          : {
              label: 'Dia de Jogo',
              icon: Play,
              variant: 'secondary',
              onClick: () => onNavigate('matchday'),
            },
      secondaryAction:
        activeMeta.id === 'play_round' && !onMatchday
          ? {
              label: 'Simular',
              onClick: onSimulateFirstRound,
            }
          : undefined,
    },
    {
      id: 'explore_market',
      num: '04.',
      title: 'Explore o Mercado',
      caption: onMarket
        ? 'Busque reforços, renove vínculos ou liste atletas para receber propostas.'
        : 'Veja alvos disponíveis, empréstimos e contratos do elenco.',
      visual: 'market',
      action:
        activeMeta.id === 'explore_market'
          ? onMarket
            ? {
                label: 'Concluir Guia',
                icon: Check,
                variant: 'primary',
                onClick: onComplete,
              }
            : {
                label: 'Abrir Mercado',
                icon: ArrowLeftRight,
                variant: 'primary',
                onClick: () => onNavigate('market'),
              }
          : {
              label: 'Mercado',
              icon: ArrowLeftRight,
              variant: 'secondary',
              onClick: () => onNavigate('market'),
            },
    },
  ];

  return (
    <TutorialSwipeDeck
      cards={cards}
      activeStepId={effectiveStep}
      selectedClub={club}
      dismissLabel="Dispensar"
      onDismiss={onDismiss}
    />
  );
}
