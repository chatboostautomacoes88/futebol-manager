import { Calendar, CalendarClock, Menu, Play, Save, Trophy, Wallet } from 'lucide-react';
import { Club, NavSection } from '../types';
import { formatCurrencyBRL, formatDateBR } from '../engine/formatters';

interface TopBarProps {
  club: Club;
  activeSection: NavSection;
  currentDate: string;
  currentRound: number;
  seasonComplete: boolean;
  onOpenMobileMenu: () => void;
  onQuickSave: () => void;
  onOpenMatchday: () => void;
  onAdvanceDate: () => void;
  onOpenSeasonSummary: () => void;
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Visão Geral',
  matchday: 'Dia de Jogo',
  squad: 'Elenco & Tática',
  calendar: 'Calendário',
  competitions: 'Competições',
  market: 'Mercado de Transferências',
  finances: 'Finanças do Clube',
  editor: 'Editor de Base (40 Clubes)',
  save: 'Salvar, Exportar e Elencos JSON',
};

export function TopBar({
  club,
  activeSection,
  currentDate,
  currentRound,
  seasonComplete,
  onOpenMobileMenu,
  onQuickSave,
  onOpenMatchday,
  onAdvanceDate,
  onOpenSeasonSummary,
}: TopBarProps) {
  return (
    <header className="h-16 bg-[#0E131E]/95 border-b border-slate-800/80 sticky top-0 z-20 backdrop-blur-sm">
      <div className="h-full px-4 sm:px-6 flex items-center justify-between gap-4">
        {/* Zone 1: Menu + Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Abrir menu lateral"
            className="lg:hidden p-2 -ml-2 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-500 hidden sm:inline truncate">{club.nome}</span>
            <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
              /
            </span>
            <h1 className="font-display font-semibold text-slate-100 truncate">
              {SECTION_TITLES[activeSection]}
            </h1>
          </div>
        </div>

        {/* Zone 2: Season Date & Cash (clean unboxed metadata) */}
        <div className="hidden md:flex items-center gap-6 text-xs text-slate-300 tabular-nums shrink-0">
          <div className="flex items-center gap-2">
            <Calendar className="w-3.5 h-3.5 text-slate-500" />
            <span className="font-mono">{formatDateBR(currentDate)}</span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-400">
              {seasonComplete ? 'Temporada Encerrada' : `Rodada ${currentRound}/38`}
            </span>
          </div>

          <div className="h-4 w-px bg-slate-800" aria-hidden="true" />

          <div className="flex items-center gap-2">
            <Wallet className="w-3.5 h-3.5 text-slate-500" />
            <span className="text-slate-400">Caixa</span>
            <span className="font-mono font-semibold text-emerald-400">
              {formatCurrencyBRL(club.orcamentoAtual, true)}
            </span>
          </div>
        </div>

        {/* Zone 3: Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          {seasonComplete ? (
            <button
              type="button"
              onClick={onOpenSeasonSummary}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5" />
              Virada de Temporada
            </button>
          ) : activeSection !== 'matchday' ? (
            <>
              <button
                type="button"
                onClick={onAdvanceDate}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CalendarClock className="w-3.5 h-3.5 text-emerald-400" />
                Avançar Data
              </button>
              <button
                type="button"
                onClick={onOpenMatchday}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Dia de Jogo
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onQuickSave}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-emerald-400" />
              Salvar
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
