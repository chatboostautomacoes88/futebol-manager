import React from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  CalendarDays,
  Database,
  Globe,
  GraduationCap,
  HardDrive,
  Landmark,
  LayoutDashboard,
  LogIn,
  LogOut,
  Play,
  RotateCcw,
  Save,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import { Club, NavSection } from '../types';
import { CloudUser } from '../services/cloudSync';
import { ClubBadge } from './ClubBadge';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  club: Club;
  managerName: string;
  seasonYear: number;
  activeSection: NavSection;
  cloudUser: CloudUser | null;
  pendingOffersCount?: number;
  squadAlertCount?: number;
  boardAlertCount?: number;
  onlineInviteCount?: number;
  boardConfidence?: number;
  difficulty?: 'FACIL' | 'DIFICIL';
  onSelectSection: (section: NavSection) => void;
  onQuickSave: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onRequestNewGame: () => void;
  onRestartTutorial?: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Visão Geral', shortLabel: 'Início', icon: LayoutDashboard },
  { id: 'matchday', label: 'Dia de Jogo', shortLabel: 'Jogo', icon: Play },
  { id: 'squad', label: 'Elenco & Tática', shortLabel: 'Elenco', icon: Users },
  { id: 'training', label: 'Treino & Base', shortLabel: 'Treino', icon: GraduationCap },
  { id: 'calendar', label: 'Calendário', shortLabel: 'Agenda', icon: CalendarDays },
  { id: 'competitions', label: 'Competições', shortLabel: 'Torneios', icon: Trophy },
  { id: 'market', label: 'Mercado', shortLabel: 'Mercado', icon: ArrowLeftRight },
  { id: 'finances', label: 'Finanças', shortLabel: 'Finanças', icon: Wallet },
  { id: 'board', label: 'Diretoria', shortLabel: 'Diretoria', icon: Landmark },
  { id: 'online', label: 'Online', shortLabel: 'Online', icon: Globe },
  { id: 'editor', label: 'Editor de Dados', shortLabel: 'Editor', icon: Database },
  { id: 'save', label: 'Salvar / Carregar', shortLabel: 'Salvar', icon: HardDrive },
];

export function Sidebar({
  club,
  managerName,
  seasonYear,
  activeSection,
  cloudUser,
  pendingOffersCount = 0,
  squadAlertCount = 0,
  boardAlertCount = 0,
  onlineInviteCount = 0,
  boardConfidence,
  difficulty,
  onSelectSection,
  onQuickSave,
  onOpenAuth,
  onSignOut,
  onRequestNewGame,
  onRestartTutorial,
}: SidebarProps) {
  return (
    <>
      {/* Desktop Static Sidebar (lg+) — unchanged visual layout */}
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">
        <div className="flex flex-col h-full bg-[#0E131E] border-r border-slate-800/80 w-64">
          {/* Brand */}
          <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
                alt=""
                aria-hidden="true"
                className="w-10 h-10 object-contain shrink-0 drop-shadow-sm"
              />
              <span className="font-display font-bold text-sm tracking-tight text-slate-100 truncate">
                Brazuka Manager
              </span>
            </div>
          </div>

          {/* Club Identity Block */}
          <div className="p-4 border-b border-slate-800/80 bg-[#121824]/60">
            <div className="flex items-center gap-3">
              <ClubBadge club={club} size="md" />
              <div className="min-w-0">
                <div className="font-display font-bold text-sm text-slate-100 truncate">
                  {club.nome}
                </div>
                <div className="text-xs text-slate-300 truncate mt-0.5">
                  Série {club.divisao} · {seasonYear}
                </div>
                <div className="text-xs text-slate-400 truncate mt-0.5">
                  Téc. {managerName}
                  {difficulty && (
                    <span
                      className={`ml-1.5 font-mono text-[11px] font-bold uppercase ${
                        difficulty === 'DIFICIL' ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      · {difficulty === 'DIFICIL' ? 'Difícil' : 'Fácil'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1" aria-label="Menu do clube">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectSection(item.id)}
                  className={`min-h-[40px] w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-1 ${
                    active
                      ? 'bg-emerald-500/12 text-emerald-300 border border-emerald-500/30'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-400'}`}
                    aria-hidden="true"
                  />
                  <span className="truncate flex-1 text-left">{item.label}</span>
                  {item.id === 'squad' && squadAlertCount > 0 && (
                    <span
                      aria-label={`${squadAlertCount} alerta(s) no elenco`}
                      className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-mono text-[11px] font-bold leading-none shrink-0"
                    >
                      {squadAlertCount}
                    </span>
                  )}
                  {item.id === 'market' && pendingOffersCount > 0 && (
                    <span
                      aria-label={`${pendingOffersCount} pendência(s) no mercado`}
                      className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-mono text-[11px] font-bold leading-none shrink-0"
                    >
                      {pendingOffersCount}
                    </span>
                  )}
                  {item.id === 'board' &&
                    (boardAlertCount > 0 ? (
                      <span
                        aria-label={`${boardAlertCount} alerta(s) da diretoria`}
                        className="px-1.5 py-0.5 rounded bg-rose-500 text-white font-mono text-[11px] font-bold leading-none shrink-0"
                      >
                        {boardAlertCount}
                      </span>
                    ) : typeof boardConfidence === 'number' ? (
                      <span
                        className={`font-mono text-xs tabular-nums shrink-0 ${
                          boardConfidence >= 60
                            ? 'text-emerald-400'
                            : boardConfidence >= 35
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }`}
                      >
                        {boardConfidence}%
                      </span>
                    ) : null)}
                  {item.id === 'online' && onlineInviteCount > 0 && (
                    <span
                      aria-label={`${onlineInviteCount} convite(s) online pendente(s)`}
                      className="px-1.5 py-0.5 rounded bg-emerald-400 text-slate-950 font-mono text-[11px] font-bold leading-none shrink-0"
                    >
                      {onlineInviteCount > 9 ? '9+' : onlineInviteCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Bottom Quick Utilities */}
          <div className="p-3 border-t border-slate-800/80 space-y-1.5 shrink-0">
            {cloudUser ? (
              <div className="flex items-center justify-between gap-2 pl-2.5 pr-1 py-1.5 rounded-lg bg-[#121824] border border-slate-800">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-200 truncate">
                      {cloudUser.displayName}
                    </span>
                    {cloudUser.isAdmin && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold uppercase text-amber-300 shrink-0">
                        Admin
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">{cloudUser.email}</div>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  title="Sair da conta"
                  aria-label="Sair da conta"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md text-slate-300 hover:text-rose-300 hover:bg-slate-800 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[38px] w-full flex items-center justify-center px-3 py-2 rounded-lg bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/30 text-xs font-semibold text-sky-300 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                Entrar na Nuvem
              </button>
            )}
            <PWAInstallButton variant="sidebar" />
            <button
              type="button"
              onClick={onQuickSave}
              className="min-h-[38px] w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700/70 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              <Save className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              Salvar Carreira
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              {onRestartTutorial && (
                <button
                  type="button"
                  onClick={onRestartTutorial}
                  className="min-h-[36px] flex items-center justify-center px-2.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
                >
                  Guia
                </button>
              )}
              <button
                type="button"
                onClick={onRequestNewGame}
                className={`min-h-[36px] flex items-center justify-center px-2.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                  onRestartTutorial ? '' : 'col-span-2'
                }`}
              >
                Novo Jogo
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Tablet Narrow Icon Rail (md..lg: 768px–1023px) */}
      <aside className="hidden md:flex lg:hidden shrink-0 w-[84px] h-screen sticky top-0 flex-col bg-[#0E131E] border-r border-slate-800/80">
        {/* Compact Club Header */}
        <div className="h-16 flex flex-col items-center justify-center border-b border-slate-800/80 shrink-0 px-1.5">
          <div title={`${club.nome} · Série ${club.divisao} · ${seasonYear}`}>
            <ClubBadge club={club} size="sm" />
          </div>
          <span className="text-[10px] font-mono text-slate-400 leading-none mt-1 tabular-nums">
            {seasonYear}
          </span>
        </div>

        {/* Scrollable Icon + Short Label Rail */}
        <nav
          className="flex-1 overflow-y-auto px-1.5 py-2 space-y-1"
          aria-label="Menu do clube"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const badgeCount =
              item.id === 'market'
                ? pendingOffersCount
                : item.id === 'squad'
                  ? squadAlertCount
                  : item.id === 'board'
                    ? boardAlertCount
                    : item.id === 'online'
                      ? onlineInviteCount
                      : 0;
            const isDanger = item.id === 'board' && boardAlertCount > 0;

            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectSection(item.id)}
                className={`relative w-full min-h-[52px] flex flex-col items-center justify-center gap-1 px-1 py-1.5 rounded-xl border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/70 border-transparent'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 inset-y-2.5 w-0.5 rounded-full bg-emerald-400"
                  />
                )}
                <span className="relative inline-flex">
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      active ? 'text-emerald-400' : 'text-slate-300'
                    }`}
                    aria-hidden="true"
                  />
                  {badgeCount > 0 && (
                    <span
                      aria-hidden="true"
                      className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full font-mono text-[10px] font-bold flex items-center justify-center leading-none ring-2 ring-[#0E131E] ${
                        isDanger ? 'bg-rose-500 text-white' : 'bg-amber-400 text-slate-950'
                      }`}
                    >
                      {badgeCount > 9 ? '9+' : badgeCount}
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-medium leading-tight truncate max-w-full">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Compact Bottom Utility Rail */}
        <div className="p-1.5 border-t border-slate-800/80 space-y-1 shrink-0">
          <button
            type="button"
            onClick={onQuickSave}
            title="Salvar Carreira"
            aria-label="Salvar Carreira"
            className="w-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700/70 text-slate-200 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <Save className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none">Salvar</span>
          </button>

          <div className="grid grid-cols-2 gap-1">
            {onRestartTutorial && (
              <button
                type="button"
                onClick={onRestartTutorial}
                title="Guia Rápido"
                aria-label="Reabrir Guia Rápido"
                className="min-h-[36px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                <BookOpen className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onRequestNewGame}
              title="Novo Jogo"
              aria-label="Novo Jogo"
              className={`min-h-[36px] flex items-center justify-center rounded-lg text-slate-300 hover:text-rose-300 hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                onRestartTutorial ? '' : 'col-span-2'
              }`}
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {cloudUser ? (
            <button
              type="button"
              onClick={onSignOut}
              title={`Sair (${cloudUser.displayName}${cloudUser.isAdmin ? ' · Admin' : ''})`}
              aria-label={`Sair da conta ${cloudUser.displayName}`}
              className="w-full min-h-[38px] flex flex-col items-center justify-center gap-0.5 rounded-lg bg-[#121824] hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-rose-300 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="text-[9px] font-medium leading-none">
                {cloudUser.isAdmin ? 'Admin' : 'Sair'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              title="Entrar na Nuvem"
              aria-label="Entrar na Nuvem"
              className="w-full min-h-[38px] flex flex-col items-center justify-center gap-0.5 rounded-lg bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="text-[9px] font-medium leading-none">Entrar</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
