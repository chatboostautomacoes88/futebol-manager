import {
  AlertCircle,
  Check,
  Loader2,
  Play,
  Save,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Club, NavSection } from '../types';
import { formatCurrencyBRL, formatDateBR } from '../engine/formatters';
import { useSoundSettings } from '../hooks/useSoundSettings';
import { ClubBadge } from './ClubBadge';
import { SaveSyncStatus } from './MobileBottomNav';

interface TopBarProps {
  club: Club;
  seasonYear: number;
  activeSection: NavSection;
  currentDate: string;
  currentRound: number;
  seasonComplete: boolean;
  saveStatus: SaveSyncStatus;
  saveError?: string | null;
  onQuickSave: () => void;
  onOpenMatchday: () => void;
  onAdvanceDate: () => void;
  onOpenSeasonSummary: () => void;
}

export const SECTION_TITLES: Record<NavSection, string> = {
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
  online: 'Amistoso Online',
  save: 'Salvar / Carregar',
};

function formatCompactDateBR(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return formatDateBR(isoDate);
  return `${parts[2]}/${parts[1]}/${parts[0].slice(-2)}`;
}

export function TopBar({
  club,
  seasonYear,
  activeSection,
  currentDate,
  currentRound,
  seasonComplete,
  saveStatus,
  saveError,
  onQuickSave,
  onOpenMatchday,
  onAdvanceDate,
  onOpenSeasonSummary,
}: TopBarProps) {
  const { muted, toggleMute } = useSoundSettings();

  return (
    <header className="bg-[#0E131E]/95 border-b border-slate-800/80 sticky top-0 z-20 backdrop-blur-sm">
      {/* Compact Mobile Top Bar (< md): strictly crest + club + season | date + Salvo ✓ */}
      <div className="md:hidden min-h-[52px] px-3 py-2 flex items-center justify-between gap-2.5">
        {/* Left: Crest + Club Name · Season */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <ClubBadge club={club} size="xs" />
          <div className="min-w-0 flex items-baseline gap-1.5">
            <span className="font-display font-bold text-[13px] text-slate-100 truncate">
              {club.nome}
            </span>
            <span className="text-slate-500 text-xs shrink-0" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-xs text-slate-300 tabular-nums shrink-0">
              {seasonYear}
            </span>
          </div>
        </div>

        {/* Right: Current Game Date + Save Status */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[11px] text-slate-300 tabular-nums">
            {formatCompactDateBR(currentDate)}
          </span>
          <span className="h-3 w-px bg-slate-800" aria-hidden="true" />
          {saveStatus === 'error' ? (
            <button
              type="button"
              onClick={onQuickSave}
              title={saveError ?? 'Toque para tentar salvar novamente'}
              aria-label={`Erro ao salvar${saveError ? `: ${saveError}` : ''}. Toque para tentar novamente.`}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400 hover:text-rose-300 underline decoration-rose-400/60 underline-offset-2 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
            >
              <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Erro ao salvar</span>
            </button>
          ) : (
            <span
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                saveStatus === 'saving' ? 'text-amber-300' : 'text-emerald-400'
              }`}
            >
              {saveStatus === 'saving' ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <span>Salvo</span>
                  <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                </>
              )}
            </span>
          )}
        </div>
      </div>

      {/* Tablet & Desktop Top Bar (md+) */}
      <div className="hidden md:flex min-h-16 px-4 lg:px-6 py-2 items-center justify-between gap-4">
        {/* Zone 1: Breadcrumb */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="text-slate-400 truncate text-sm">{club.nome}</span>
          <span className="text-slate-500 text-sm" aria-hidden="true">
            /
          </span>
          <h1 className="font-display font-semibold text-slate-100 text-sm leading-tight truncate">
            {SECTION_TITLES[activeSection]}
          </h1>
        </div>

        {/* Zone 2: Season Date & Cash */}
        <div className="flex items-center gap-4 lg:gap-5 text-xs text-slate-300 tabular-nums shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-mono">{formatDateBR(currentDate)}</span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-300">
              {seasonComplete ? 'Temporada Encerrada' : `Rodada ${currentRound}/38`}
            </span>
          </div>

          <div className="h-3.5 w-px bg-slate-800" aria-hidden="true" />

          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Caixa</span>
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
          {saveStatus === 'error' && (
            <button
              type="button"
              onClick={onQuickSave}
              title={saveError ?? 'Clique para tentar salvar novamente'}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Erro ao salvar</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleMute}
            aria-pressed={!muted}
            title={muted ? 'Ativar efeitos sonoros' : 'Silenciar efeitos sonoros'}
            aria-label={muted ? 'Ativar efeitos sonoros' : 'Silenciar efeitos sonoros'}
            className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg border transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-400 ${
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
              className="min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
              Virada de Temporada
            </button>
          ) : activeSection !== 'matchday' ? (
            <>
              <button
                type="button"
                onClick={onAdvanceDate}
                className="min-h-[38px] inline-flex items-center px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                Avançar Data
              </button>
              <button
                type="button"
                onClick={onOpenMatchday}
                className="min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                Dia de Jogo
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onQuickSave}
              className="min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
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
