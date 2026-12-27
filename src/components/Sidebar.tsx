import React from 'react';
import {
  ArrowLeftRight,
  CalendarDays,
  Cloud,
  Database,
  GraduationCap,
  HardDrive,
  LayoutDashboard,
  LogOut,
  Play,
  PlusCircle,
  Save,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Club, NavSection } from '../types';
import { CloudUser } from '../services/cloudSync';
import { ClubBadge } from './ClubBadge';

interface SidebarProps {
  club: Club;
  managerName: string;
  seasonYear: number;
  activeSection: NavSection;
  cloudUser: CloudUser | null;
  pendingOffersCount?: number;
  difficulty?: 'FACIL' | 'DIFICIL';
  onSelectSection: (section: NavSection) => void;
  onQuickSave: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onRequestNewGame: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
  { id: 'matchday', label: 'Dia de Jogo', icon: Play },
  { id: 'squad', label: 'Elenco & Tática', icon: Users },
  { id: 'training', label: 'Treino & Base', icon: GraduationCap },
  { id: 'calendar', label: 'Calendário', icon: CalendarDays },
  { id: 'competitions', label: 'Competições', icon: Trophy },
  { id: 'market', label: 'Mercado', icon: ArrowLeftRight },
  { id: 'finances', label: 'Finanças', icon: Wallet },
  { id: 'editor', label: 'Editor de Base', icon: Database },
  { id: 'save', label: 'Salvar / Carregar', icon: HardDrive },
];

export function Sidebar({
  club,
  managerName,
  seasonYear,
  activeSection,
  cloudUser,
  pendingOffersCount = 0,
  difficulty,
  onSelectSection,
  onQuickSave,
  onOpenAuth,
  onSignOut,
  onRequestNewGame,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleNav = (id: NavSection) => {
    onSelectSection(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0E131E] border-r border-slate-800/80 w-64">
      {/* Brand + Close mobile */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
            alt="Brazuka Manager"
            className="w-10 h-10 object-contain shrink-0 drop-shadow-sm"
          />
          <span className="font-display font-bold text-sm tracking-tight text-slate-100 truncate">
            Brazuka Manager
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fechar menu"
          className="lg:hidden p-1.5 text-slate-400 hover:text-slate-100 rounded-md cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Club Identity Block */}
      <div className="p-4 border-b border-slate-800/80 bg-[#121824]/60">
        <div className="flex items-center gap-3">
          <ClubBadge club={club} size="md" />
          <div className="min-w-0">
            <div className="font-display font-bold text-sm text-slate-100 truncate">{club.nome}</div>
            <div className="text-xs text-slate-400 truncate mt-0.5">
              Série {club.divisao} · {seasonYear}
            </div>
            <div className="text-xs text-slate-500 truncate mt-0.5">
              Téc. {managerName}
              {difficulty && (
                <span
                  className={`ml-1.5 font-mono text-[10px] font-bold uppercase ${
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
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menu do clube">
        {NAV_ITEMS.filter((item) => item.id !== 'editor' || Boolean(cloudUser?.isAdmin)).map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-emerald-500/12 text-emerald-400 border border-emerald-500/25'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-500'}`} />
              <span className="truncate flex-1 text-left">{item.label}</span>
              {item.id === 'market' && pendingOffersCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-mono text-[10px] font-bold leading-none shrink-0">
                  {pendingOffersCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Quick Utilities */}
      <div className="p-3 border-t border-slate-800/80 space-y-1.5 shrink-0">
        {cloudUser ? (
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#121824] border border-slate-800">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-200 truncate">
                  {cloudUser.displayName}
                </span>
                {cloudUser.isAdmin && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[9px] font-bold uppercase text-amber-300 shrink-0">
                    Admin
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 truncate">{cloudUser.email}</div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              title="Sair da conta"
              aria-label="Sair da conta"
              className="p-1.5 rounded-md text-slate-400 hover:text-rose-300 hover:bg-slate-800 shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onOpenAuth();
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/30 text-xs font-semibold text-sky-300 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Cloud className="w-3.5 h-3.5" />
            Entrar na Nuvem
          </button>
        )}
        <button
          type="button"
          onClick={onQuickSave}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700/70 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Save className="w-3.5 h-3.5 text-emerald-400" />
          Salvar Carreira
        </button>
        <button
          type="button"
          onClick={onRequestNewGame}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 transition-colors whitespace-nowrap cursor-pointer"
        >
          <PlusCircle className="w-3.5 h-3.5" />
          Novo Jogo
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Static Sidebar */}
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">{sidebarContent}</aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
