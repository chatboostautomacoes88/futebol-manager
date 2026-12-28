import {
  Calendar,
  CalendarClock,
  Menu,
  Play,
  Save,
  Trophy,
  Volume2,
  VolumeX,
  Wallet,
} from 'lucide-react';
import { Club, NavSection } from '../types';
import { formatCurrencyBRL, formatDateBR } from '../engine/formatters';
import { useSoundSettings } from '../hooks/useSoundSettings';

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
  training: 'Treino & Categorias de Base',
  calendar: 'Calendário',
  competitions: 'Competições',
  market: 'Mercado de Transferências',
  finances: 'Finanças do Clube',
  board: 'Diretoria & Metas',
  editor: 'Editor de Base (40 Clubes)',
  save: 'Salvar / Carregar',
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
  const { muted, toggleMute } = useSoundSettings();

  return (
    <header className="min-h-16 bg-[#0E131E]/95 border-b border-slate-800/80 sticky top-0 z-20 backdrop-blur-sm">
      <div className="min-h-16 px-3 sm:px-6 py-2 flex items-center justify-between gap-2 sm:gap-4">
        {/* Zone 1: Menu + Breadcrumb */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Abrir menu lateral"
            className="lg:hidden min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center text-slate-200 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-slate-400 hidden sm:inline truncate text-sm">{club.nome}</span>
            <span className="text-slate-500 hidden sm:inline text-sm" aria-hidden="true">
              /
            </span>
            <h1 className="font-display font-semibold text-slate-100 text-[13px] sm:text-sm leading-tight line-clamp-2">
              {SECTION_TITLES[activeSection]}
            </h1>
          </div>
        </div>

        {/* Zone 2: Season Date & Cash (clean unboxed metadata) */}
        <div className="hidden md:flex items-center gap-6 text-xs text-slate-300 tabular-nums shrink-0">
          <div className="flex items-center gap-2">
            <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span className="font-mono">{formatDateBR(currentDate)}</span>
            <span className="text-slate-500" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-300">
              {seasonComplete ? 'Temporada Encerrada' : `Rodada ${currentRound}/38`}
            </span>
          </div>

          <div className="h-4 w-px bg-slate-800" aria-hidden="true" />

          <div className="flex items-center gap-2">
            <Wallet className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span className="text-slate-300">Caixa</span>
            <span
              className={`font-mono font-semibold ${
                club.orcamentoAtual < 0 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {formatCurrencyBRL(club.orcamentoAtual, true)}
            </span>
          </div>
        </div>

        {/* Zone 3: Audio Toggle & Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleMute}
            aria-pressed={!muted}
            title={muted ? 'Ativar efeitos sonoros' : 'Silenciar efeitos sonoros'}
            aria-label={muted ? 'Ativar efeitos sonoros' : 'Silenciar efeitos sonoros'}
            className={`min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-lg border transition-colors cursor-pointer shrink-0 ${
              muted
                ? 'bg-[#0B0F17] border-slate-700 text-slate-300 hover:text-white hover:border-slate-600'
                : 'bg-slate-800/80 border-slate-700 text-emerald-400 hover:bg-slate-700'
            }`}
          >
            {muted ? (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {seasonComplete ? (
            <button
              type="button"
              onClick={onOpenSeasonSummary}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
              Virada de Temporada
            </button>
          ) : activeSection !== 'matchday' ? (
            <>
              <button
                type="button"
                onClick={onAdvanceDate}
                className="hidden sm:inline-flex min-h-[38px] items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CalendarClock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Avançar Data
              </button>
              <button
                type="button"
                onClick={onOpenMatchday}
                className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                Dia de Jogo
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onQuickSave}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              Salvar
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
