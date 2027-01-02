import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Briefcase,
  Calendar,
  Check,
  Database,
  Dumbbell,
  Globe,
  LayoutDashboard,
  LayoutGrid,
  Loader2,
  LogIn,
  LogOut,
  Play,
  RotateCcw,
  Save,
  Shield,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { Club, NavSection } from '../types';
import { CloudUser } from '../services/cloudSync';
import { ClubBadge } from './ClubBadge';
import { PWAInstallButton } from './PWAInstallButton';

export interface NavAlertCounts {
  market: number;
  squad: number;
  board: number;
  online?: number;
}

export type SaveSyncStatus = 'saved' | 'saving' | 'error';

interface MobileBottomNavProps {
  club: Club;
  managerName: string;
  seasonYear: number;
  activeSection: NavSection;
  alerts: NavAlertCounts;
  boardConfidence?: number;
  saveStatus: SaveSyncStatus;
  cloudUser: CloudUser | null;
  muted: boolean;
  onToggleMute: () => void;
  moreOpen: boolean;
  onSetMoreOpen: (open: boolean) => void;
  onSelectSection: (section: NavSection) => void;
  onQuickSave: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onRequestNewGame: () => void;
  onRestartTutorial?: () => void;
  onVisibilityChange?: (visible: boolean) => void;
}

const MORE_SECTIONS: {
  id: NavSection;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'online', label: 'Online', subtitle: 'Amistoso ao vivo', icon: Globe },
  { id: 'training', label: 'Treino & Base', subtitle: 'Evolução e sub-20', icon: Dumbbell },
  { id: 'calendar', label: 'Calendário', subtitle: 'Agenda da temporada', icon: Calendar },
  { id: 'competitions', label: 'Competições', subtitle: 'Tabelas e copas', icon: Trophy },
  { id: 'finances', label: 'Finanças', subtitle: 'Caixa, patrocínios e bancos', icon: Wallet },
  { id: 'board', label: 'Diretoria', subtitle: 'Metas e confiança', icon: Briefcase },
  { id: 'editor', label: 'Editor de Dados', subtitle: 'Clubes e jogadores', icon: Database },
  { id: 'save', label: 'Salvar / Carregar', subtitle: 'Carreiras na nuvem', icon: Save },
];

const MORE_SECTION_IDS = new Set<NavSection>(MORE_SECTIONS.map((s) => s.id));

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  club,
  managerName,
  seasonYear,
  activeSection,
  alerts,
  boardConfidence,
  saveStatus,
  cloudUser,
  muted,
  onToggleMute,
  moreOpen,
  onSetMoreOpen,
  onSelectSection,
  onQuickSave,
  onOpenAuth,
  onSignOut,
  onRequestNewGame,
  onRestartTutorial,
  onVisibilityChange,
}) => {
  const isMoreSectionActive = MORE_SECTION_IDS.has(activeSection);
  const onlineAlertCount = alerts.online ?? 0;
  const moreHasAlert = alerts.board > 0 || onlineAlertCount > 0;

  // Floating tab bar visibility: hides smoothly on scroll down, reappears on scroll up
  const [barVisible, setBarVisible] = useState(true);
  const lastScrollYRef = useRef<number>(0);
  const directionAnchorYRef = useRef<number>(0);
  const lastDirectionRef = useRef<'up' | 'down' | null>(null);
  const suppressHideUntilRef = useRef<number>(0);

  // Swipe-down gesture state for bottom sheet dismissal (uses Tailwind translate classes, no inline styles)
  const dragStartYRef = useRef<number | null>(null);
  const [dragStage, setDragStage] = useState<0 | 1 | 2>(0);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  // Always reveal the floating dock when switching sections or opening the "Mais" sheet
  useEffect(() => {
    setBarVisible(true);
    suppressHideUntilRef.current = Date.now() + 200;
    if (typeof window !== 'undefined') {
      const y = Math.max(0, window.scrollY);
      lastScrollYRef.current = y;
      directionAnchorYRef.current = y;
      lastDirectionRef.current = null;
    }
  }, [activeSection, moreOpen]);

  // Listen to vertical scroll to hide on downward swipe and reveal on upward scroll
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const initialY = Math.max(0, window.scrollY);
    lastScrollYRef.current = initialY;
    directionAnchorYRef.current = initialY;

    const handleScroll = () => {
      if (moreOpen) {
        setBarVisible(true);
        return;
      }
      const currentY = Math.max(0, window.scrollY);
      if (Date.now() < suppressHideUntilRef.current) {
        lastScrollYRef.current = currentY;
        directionAnchorYRef.current = currentY;
        lastDirectionRef.current = null;
        return;
      }
      if (currentY <= 24) {
        setBarVisible(true);
        lastScrollYRef.current = currentY;
        directionAnchorYRef.current = currentY;
        lastDirectionRef.current = null;
        return;
      }

      const diff = currentY - lastScrollYRef.current;
      if (Math.abs(diff) < 1) return;

      const dir: 'down' | 'up' = diff > 0 ? 'down' : 'up';
      if (dir !== lastDirectionRef.current) {
        lastDirectionRef.current = dir;
        directionAnchorYRef.current = lastScrollYRef.current;
      }

      const travel = Math.abs(currentY - directionAnchorYRef.current);
      if (dir === 'down' && currentY > 64 && travel >= 14) {
        setBarVisible(false);
        directionAnchorYRef.current = currentY;
      } else if (dir === 'up' && travel >= 10) {
        setBarVisible(true);
        directionAnchorYRef.current = currentY;
      }

      lastScrollYRef.current = currentY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [moreOpen]);

  useEffect(() => {
    if (!moreOpen) {
      setDragStage(0);
      dragStartYRef.current = null;
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSetMoreOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 50);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(focusTimer);
    };
  }, [moreOpen, onSetMoreOpen]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      dragStartYRef.current = e.touches[0].clientY;
      setDragStage(0);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null || e.touches.length !== 1) return;
    const delta = e.touches[0].clientY - dragStartYRef.current;
    if (delta > 64) {
      setDragStage(2);
    } else if (delta > 20) {
      setDragStage(1);
    } else {
      setDragStage(0);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null) return;
    const endY = e.changedTouches[0]?.clientY ?? dragStartYRef.current;
    const delta = endY - dragStartYRef.current;
    dragStartYRef.current = null;
    if (delta > 68) {
      setDragStage(0);
      onSetMoreOpen(false);
    } else {
      setDragStage(0);
    }
  };

  const handleNavigateFromBar = (section: NavSection) => {
    if (moreOpen) onSetMoreOpen(false);
    onSelectSection(section);
  };

  const handleNavigateFromSheet = (section: NavSection) => {
    onSetMoreOpen(false);
    onSelectSection(section);
  };

  const sheetDragClass =
    dragStage === 2
      ? 'translate-y-16 opacity-85'
      : dragStage === 1
        ? 'translate-y-5 opacity-95'
        : 'translate-y-0 opacity-100';

  const isDockShown = barVisible || moreOpen;

  useEffect(() => {
    onVisibilityChange?.(isDockShown);
  }, [isDockShown, onVisibilityChange]);

  return (
    <>
      {/* Floating Bottom Navigation Dock — Mobile (< md), hides on scroll down and reveals on scroll up */}
      <nav
        aria-label="Navegação principal"
        onFocus={() => setBarVisible(true)}
        className={`md:hidden fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 transition-all duration-300 ease-out will-change-transform ${
          isDockShown
            ? 'translate-y-0 opacity-100 pointer-events-auto'
            : 'translate-y-[calc(100%+2.5rem+env(safe-area-inset-bottom))] opacity-0 pointer-events-none'
        }`}
      >
        <div className="grid grid-cols-5 items-end max-w-md mx-auto rounded-2xl bg-[#0E131E]/92 backdrop-blur-xl border border-slate-700/80 shadow-[0_14px_34px_rgba(0,0,0,0.62)] ring-1 ring-white/[0.04] px-1.5 pt-1 pb-1.5">
          {/* 1. Início */}
          <button
            type="button"
            onClick={() => handleNavigateFromBar('overview')}
            aria-current={activeSection === 'overview' && !moreOpen ? 'page' : undefined}
            className={`relative min-h-[52px] flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-400 ${
              activeSection === 'overview' && !moreOpen
                ? 'text-emerald-400'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            {activeSection === 'overview' && !moreOpen && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-emerald-400"
              />
            )}
            <LayoutDashboard className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="text-[11px] font-medium leading-none truncate max-w-full">
              Início
            </span>
          </button>

          {/* 2. Elenco */}
          <button
            type="button"
            onClick={() => handleNavigateFromBar('squad')}
            aria-current={activeSection === 'squad' && !moreOpen ? 'page' : undefined}
            aria-label={
              alerts.squad > 0
                ? `Elenco, ${alerts.squad} alerta${alerts.squad > 1 ? 's' : ''} de lesão ou cansaço`
                : 'Elenco'
            }
            className={`relative min-h-[52px] flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-400 ${
              activeSection === 'squad' && !moreOpen
                ? 'text-emerald-400'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            {activeSection === 'squad' && !moreOpen && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-emerald-400"
              />
            )}
            <span className="relative inline-flex">
              <Users className="w-5 h-5 shrink-0" aria-hidden="true" />
              {alerts.squad > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-slate-950 font-mono text-[10px] font-bold flex items-center justify-center leading-none ring-2 ring-[#0E131E]"
                >
                  {alerts.squad > 9 ? '9+' : alerts.squad}
                </span>
              )}
            </span>
            <span className="text-[11px] font-medium leading-none truncate max-w-full">
              Elenco
            </span>
          </button>

          {/* 3. Jogo (Center Hero Action) */}
          <button
            type="button"
            onClick={() => handleNavigateFromBar('matchday')}
            aria-current={activeSection === 'matchday' && !moreOpen ? 'page' : undefined}
            className="relative min-h-[56px] flex flex-col items-center justify-end gap-1 px-1 pb-1 pt-0.5 transition-transform active:scale-[0.96] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 rounded-xl"
          >
            <span
              className={`-mt-4 w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-lg ${
                activeSection === 'matchday' && !moreOpen
                  ? 'bg-emerald-400 text-slate-950 ring-2 ring-emerald-200/90 ring-offset-2 ring-offset-[#0E131E] shadow-emerald-500/35'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 ring-1 ring-emerald-300/50 shadow-emerald-500/25'
              }`}
            >
              <Play className="w-5 h-5 fill-current ml-0.5" aria-hidden="true" />
            </span>
            <span
              className={`text-[11px] font-bold leading-none ${
                activeSection === 'matchday' && !moreOpen ? 'text-emerald-300' : 'text-emerald-400'
              }`}
            >
              Jogo
            </span>
          </button>

          {/* 4. Mercado */}
          <button
            type="button"
            onClick={() => handleNavigateFromBar('market')}
            aria-current={activeSection === 'market' && !moreOpen ? 'page' : undefined}
            aria-label={
              alerts.market > 0
                ? `Mercado, ${alerts.market} proposta${alerts.market > 1 ? 's' : ''} ou pedido${alerts.market > 1 ? 's' : ''} pendente${alerts.market > 1 ? 's' : ''}`
                : 'Mercado'
            }
            className={`relative min-h-[52px] flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-400 ${
              activeSection === 'market' && !moreOpen
                ? 'text-emerald-400'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            {activeSection === 'market' && !moreOpen && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-emerald-400"
              />
            )}
            <span className="relative inline-flex">
              <ArrowLeftRight className="w-5 h-5 shrink-0" aria-hidden="true" />
              {alerts.market > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-slate-950 font-mono text-[10px] font-bold flex items-center justify-center leading-none ring-2 ring-[#0E131E]"
                >
                  {alerts.market > 9 ? '9+' : alerts.market}
                </span>
              )}
            </span>
            <span className="text-[11px] font-medium leading-none truncate max-w-full">
              Mercado
            </span>
          </button>

          {/* 5. Mais (opens Bottom Sheet) */}
          <button
            type="button"
            onClick={() => onSetMoreOpen(!moreOpen)}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            aria-controls="mobile-more-sheet"
            aria-label={
              onlineAlertCount > 0
                ? `Mais opções, ${onlineAlertCount} convite${onlineAlertCount > 1 ? 's' : ''} online`
                : moreHasAlert
                  ? 'Mais opções, há aviso da Diretoria'
                  : 'Mais opções'
            }
            className={`relative min-h-[52px] flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-400 ${
              moreOpen || isMoreSectionActive
                ? 'text-emerald-400'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            {(moreOpen || isMoreSectionActive) && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-emerald-400"
              />
            )}
            <span className="relative inline-flex">
              <LayoutGrid className="w-5 h-5 shrink-0" aria-hidden="true" />
              {onlineAlertCount > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-400 text-slate-950 font-mono text-[10px] font-bold flex items-center justify-center leading-none ring-2 ring-[#0E131E]"
                >
                  {onlineAlertCount > 9 ? '9+' : onlineAlertCount}
                </span>
              ) : moreHasAlert ? (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-[#0E131E]"
                />
              ) : null}
            </span>
            <span className="text-[11px] font-medium leading-none truncate max-w-full">Mais</span>
          </button>
        </div>
      </nav>

      {/* "Mais" Bottom Sheet — Mobile (< md) */}
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-more-sheet-title"
          id="mobile-more-sheet"
        >
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
            onClick={() => onSetMoreOpen(false)}
            aria-hidden="true"
          />

          {/* Sheet Surface */}
          <div
            className={`relative z-10 bg-[#0E131E] border-t border-slate-700/80 rounded-t-3xl shadow-2xl max-h-[86dvh] flex flex-col transition-transform duration-150 ease-out ${sheetDragClass}`}
          >
            {/* Swipe Handle + Header */}
            <div
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              className="pt-2.5 pb-3 px-4 border-b border-slate-800/80 shrink-0 select-none touch-pan-y"
            >
              <div
                aria-hidden="true"
                className="w-11 h-1.5 rounded-full bg-slate-600/90 mx-auto mb-3"
              />
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <ClubBadge club={club} size="sm" />
                  <div className="min-w-0">
                    <h2
                      id="mobile-more-sheet-title"
                      className="text-sm font-bold text-slate-100 truncate"
                    >
                      {club.nome} · {seasonYear}
                    </h2>
                    <p className="text-[11px] text-slate-400 truncate">
                      Téc. {managerName} · Série {club.divisao}
                    </p>
                  </div>
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => onSetMoreOpen(false)}
                  aria-label="Fechar menu Mais"
                  className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800/90 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Scrollable Sheet Content */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              {/* Remaining Game Sections */}
              <section aria-label="Outras seções do clube">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2.5 px-0.5">
                  Gestão do Clube
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {MORE_SECTIONS.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    const showBoardAlert = item.id === 'board' && alerts.board > 0;
                    const showOnlineAlert = item.id === 'online' && onlineAlertCount > 0;
                    const lowConfidence =
                      item.id === 'board' &&
                      typeof boardConfidence === 'number' &&
                      boardConfidence < 50;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavigateFromSheet(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`relative min-h-[56px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                          isActive
                            ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                            : 'bg-[#121824] border-slate-800/90 text-slate-200 hover:bg-slate-800/80'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : showBoardAlert
                                ? 'bg-rose-500/15 text-rose-400'
                                : showOnlineAlert
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-slate-800/90 text-slate-300'
                          }`}
                        >
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold leading-tight truncate flex items-center gap-1.5">
                            <span className="truncate">{item.label}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 truncate mt-0.5">
                            {item.id === 'board' && typeof boardConfidence === 'number'
                              ? `Confiança ${boardConfidence}%`
                              : showOnlineAlert
                                ? `${onlineAlertCount} convite${onlineAlertCount > 1 ? 's' : ''} recebido${onlineAlertCount > 1 ? 's' : ''}`
                                : item.subtitle}
                          </div>
                        </div>
                        {showBoardAlert && (
                          <span
                            aria-label="Aviso na Diretoria"
                            className="shrink-0 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white font-mono text-[10px] font-bold flex items-center justify-center"
                          >
                            {alerts.board}
                          </span>
                        )}
                        {showOnlineAlert && (
                          <span
                            aria-label={`${onlineAlertCount} convite(s) online`}
                            className="shrink-0 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-400 text-slate-950 font-mono text-[10px] font-bold flex items-center justify-center"
                          >
                            {onlineAlertCount > 9 ? '9+' : onlineAlertCount}
                          </span>
                        )}
                        {!showBoardAlert && !showOnlineAlert && lowConfidence && (
                          <span
                            aria-hidden="true"
                            className="shrink-0 w-2 h-2 rounded-full bg-amber-400"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Quick Utilities */}
              <section aria-label="Ações rápidas e utilitários" className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-0.5">
                  Carreira &amp; Preferências
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onQuickSave();
                      onSetMoreOpen(false);
                    }}
                    className="min-h-[48px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700/80 text-xs font-semibold text-slate-100 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
                  >
                    {saveStatus === 'saving' ? (
                      <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
                    ) : (
                      <Save className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    <span>Salvar Carreira</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleMute}
                    className="min-h-[48px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#121824] hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
                  >
                    {muted ? (
                      <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    <span>{muted ? 'Som Desativado' : 'Som Ativado'}</span>
                  </button>
                </div>

                {onRestartTutorial && (
                  <button
                    type="button"
                    onClick={() => {
                      onRestartTutorial();
                      onSetMoreOpen(false);
                    }}
                    className="w-full min-h-[48px] flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#121824] hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
                  >
                    <span className="flex items-center gap-2.5">
                      <BookOpen className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Guia Rápido</span>
                    </span>
                    <span className="text-[11px] text-slate-400">Reabrir</span>
                  </button>
                )}

                <PWAInstallButton
                  variant="sidebar"
                  onAfterAction={() => onSetMoreOpen(false)}
                />
              </section>

              {/* Account / Admin Block */}
              <section aria-label="Conta na nuvem" className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-0.5">
                  Conta
                </div>
                {cloudUser ? (
                  <div className="rounded-xl bg-[#121824] border border-slate-800/90 p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {cloudUser.displayName}
                        </span>
                        {cloudUser.isAdmin && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 shrink-0">
                            <Shield className="w-2.5 h-2.5" aria-hidden="true" />
                            Admin
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {cloudUser.email}
                      </div>
                      <div
                        className={`inline-flex items-center gap-1 text-[10px] mt-1 ${
                          saveStatus === 'error'
                            ? 'text-rose-400'
                            : saveStatus === 'saving'
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                        }`}
                      >
                        {saveStatus === 'saving' ? (
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        ) : saveStatus === 'error' ? (
                          <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-400" aria-hidden="true" />
                        ) : (
                          <Check className="w-3 h-3" aria-hidden="true" />
                        )}
                        {saveStatus === 'saving'
                          ? 'Sincronizando na nuvem...'
                          : saveStatus === 'error'
                            ? 'Erro ao sincronizar'
                            : 'Sincronizado na nuvem'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onSetMoreOpen(false);
                        onSignOut();
                      }}
                      className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
                    >
                      <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Sair</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onSetMoreOpen(false);
                      onOpenAuth();
                    }}
                    className="w-full min-h-[48px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
                  >
                    <LogIn className="w-4 h-4 shrink-0" />
                    <span>Entrar na Conta na Nuvem</span>
                  </button>
                )}
              </section>

              {/* Destructive Zone — Separated */}
              <section
                aria-label="Zona de reinício"
                className="pt-3 border-t border-slate-800/90"
              >
                <button
                  type="button"
                  onClick={() => {
                    onSetMoreOpen(false);
                    onRequestNewGame();
                  }}
                  className="w-full min-h-[48px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-950/25 hover:bg-rose-950/45 border border-rose-500/35 text-xs font-semibold text-rose-300 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-rose-400"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Novo Jogo (voltar ao menu inicial)</span>
                </button>
              </section>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
