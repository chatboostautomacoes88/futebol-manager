import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Crown,
  Download,
  HeartPulse,
  Info,
  Pencil,
  Sliders,
  Sparkles,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  Club,
  ClubTactics,
  Competition,
  Player,
  PlayerPosition,
  SavedTacticSlot,
} from '../../types';
import {
  getActiveSuspensions,
  getSuspensionRoundsForCompetition,
  isPlayerSuspendedForCompetition,
} from '../../engine/playerCondition';
import { formatDateShortBR } from '../../engine/formatters';
import { PlayerAvatar } from '../PlayerAvatar';
import { PlayerJersey } from '../PlayerJersey';
import { TacticsControlPanel } from './TacticsControlPanel';
import {
  getAttributeTextColor,
  getOverallTextColor,
  getPositionFullName,
  getPositionTextColor,
} from './squadViewHelpers';
import { normalizeSavedTacticSlots } from './tacticsImpact';

export interface StarterIssueItem {
  player: Player;
  kind: 'injured' | 'suspended' | 'critical';
  reason: string;
  replacement: Player | null;
}

/**
 * Ícone de cartão disciplinar (usado no botão "Suspensão" e no cabeçalho da folha de Suspensões).
 */
export const SuspensionCardIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect
      x="5"
      y="2.5"
      width="10"
      height="14.5"
      rx="2"
      transform="rotate(-8 10 10)"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.7"
    />
  </svg>
);

function useBodyScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [locked]);
}

/* ============================================================================
 * 1. Tactics Sheet / Overlay (Formação, Estilo, Personalizar, Projeção,
 *    Táticas Salvas, Poupar Cansados e Opções Avançadas Admin)
 * ========================================================================== */
interface TacticsDrawerSheetProps {
  open: boolean;
  club: Club;
  players: Player[];
  nextCompetitionId?: string;
  hasStartersToRest: boolean;
  isAdmin: boolean;
  isCustomSquad: boolean;
  onUpdateTactics: (tactics: ClubTactics) => void;
  onSaveToSlot: (slotId: string, name: string) => void;
  onRenameSlot: (slotId: string, newName: string) => void;
  onApplySlot: (slot: SavedTacticSlot) => void;
  onRestTiredStarters: () => void;
  onExportSquad: () => void;
  onOpenSquadImport: () => void;
  onClose: () => void;
}

export const TacticsDrawerSheet: React.FC<TacticsDrawerSheetProps> = ({
  open,
  club,
  players,
  nextCompetitionId,
  hasStartersToRest,
  isAdmin,
  isCustomSquad,
  onUpdateTactics,
  onSaveToSlot,
  onRenameSlot,
  onApplySlot,
  onRestTiredStarters,
  onExportSquad,
  onOpenSquadImport,
  onClose,
}) => {
  const [savedOpen, setSavedOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [slotFeedback, setSlotFeedback] = useState<string | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) {
      setSavedOpen(false);
      setAdvancedOpen(false);
      setEditingSlotId(null);
      setSlotFeedback(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const savedSlots = normalizeSavedTacticSlots(club.tatica.taticasSalvas);
  const savedCount = (club.tatica.taticasSalvas ?? []).length;

  const commitRename = (slotId: string) => {
    if (editingName.trim()) {
      onRenameSlot(slotId, editingName.trim());
    }
    setEditingSlotId(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tactics-drawer-title"
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full md:max-w-lg bg-[#0E131E] border-t md:border border-slate-700/90 rounded-t-3xl md:rounded-2xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Indicador mobile */}
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        {/* Cabeçalho fixo (não rola) */}
        <div className="px-4 pt-1.5 md:pt-3.5 pb-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ClipboardList className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <h3 id="tactics-drawer-title" className="text-sm font-bold text-slate-100 leading-snug">
              Formação &amp; Tática
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar tática e voltar ao campinho"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo com rolagem interna própria (min-h-0 evita esmagamento/sobreposição em flex) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] flex flex-col gap-3">
          <TacticsControlPanel
            club={club}
            players={players}
            nextCompetitionId={nextCompetitionId}
            onUpdateTactics={onUpdateTactics}
          />

          {/* Táticas Salvas (recolhível) */}
          <div className="rounded-2xl bg-[#121824] border border-slate-800 overflow-hidden shrink-0">
            <button
              type="button"
              onClick={() => setSavedOpen((v) => !v)}
              aria-expanded={savedOpen}
              className="h-auto min-h-[46px] w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-slate-200 hover:bg-slate-800/60 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <Bookmark className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Táticas Salvas</span>
                <span className="font-mono text-[11px] font-normal text-slate-400">
                  ({savedCount}/3)
                </span>
              </span>
              {savedOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              )}
            </button>

            {savedOpen && (
              <div className="px-3.5 pb-3.5 pt-2.5 flex flex-col gap-2.5 border-t border-slate-800/80">
                {slotFeedback && (
                  <div className="text-[11px] text-emerald-400 font-medium leading-snug">
                    {slotFeedback}
                  </div>
                )}
                {savedSlots.map((slot) => {
                  const isEmpty = 'empty' in slot;
                  const isEditing = editingSlotId === slot.id;

                  return (
                    <div
                      key={slot.id}
                      className="rounded-xl bg-[#0B0F17] border border-slate-800 p-3 flex flex-col gap-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5 flex-1">
                            <input
                              type="text"
                              value={editingName}
                              maxLength={24}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitRename(slot.id);
                                if (e.key === 'Escape') setEditingSlotId(null);
                              }}
                              aria-label="Nome da tática salva"
                              className="flex-1 min-w-0 bg-[#121824] border border-emerald-500/60 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => commitRename(slot.id)}
                              aria-label="Salvar nome"
                              className="min-w-[36px] min-h-[36px] rounded-lg bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                              <div className="text-xs font-bold text-slate-100 leading-snug whitespace-normal break-words">
                                {slot.nome}
                              </div>
                              {isEmpty ? (
                                <div className="text-[11px] text-slate-500 leading-snug">
                                  Vazio — salve a tática atual aqui
                                </div>
                              ) : (
                                <div className="text-[11px] text-slate-400 leading-snug whitespace-normal break-words">
                                  <span className="font-mono font-semibold text-emerald-400">
                                    {slot.formacao}
                                  </span>{' '}
                                  · {slot.mentalidade} · {slot.estiloPasse} · {slot.marcacao}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSlotId(slot.id);
                                setEditingName(slot.nome);
                              }}
                              aria-label={`Renomear ${slot.nome}`}
                              className="min-w-[36px] min-h-[36px] rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSaveToSlot(slot.id, slot.nome);
                            setSlotFeedback(`Salvo em "${slot.nome}"`);
                          }}
                          className="h-auto min-h-[40px] px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 leading-tight transition-colors cursor-pointer"
                        >
                          Salvar atual
                        </button>
                        <button
                          type="button"
                          disabled={isEmpty}
                          onClick={() => {
                            if (!isEmpty) {
                              onApplySlot(slot);
                              onClose();
                            }
                          }}
                          className={`h-auto min-h-[40px] px-2.5 py-2 rounded-lg border text-[11px] font-semibold leading-tight transition-colors ${
                            isEmpty
                              ? 'bg-slate-900/50 border-slate-800 text-slate-600 cursor-not-allowed'
                              : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/45 text-emerald-300 cursor-pointer'
                          }`}
                        >
                          Aplicar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Poupar Titulares Cansados (somente quando aplicável) */}
          {hasStartersToRest && (
            <button
              type="button"
              onClick={() => {
                onRestTiredStarters();
                onClose();
              }}
              className="w-full h-auto min-h-[46px] px-3.5 py-2.5 rounded-2xl bg-[#121824] hover:bg-slate-800/80 border border-slate-800 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-left text-xs font-semibold text-amber-200 transition-colors shrink-0 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>Poupar Titulares Cansados</span>
              </span>
              <span className="text-[11px] font-normal text-slate-400">Com Desfazer</span>
            </button>
          )}

          {/* Opções Avançadas (Admin somente — recolhido) */}
          {isAdmin && (
            <div className="rounded-2xl bg-[#121824] border border-slate-800 overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                aria-expanded={advancedOpen}
                className="h-auto min-h-[44px] w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-slate-300 hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Sliders className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <span>Opções avançadas</span>
                  <span className="text-[10px] font-mono uppercase text-slate-500">Admin</span>
                </span>
                {advancedOpen ? (
                  <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                )}
              </button>

              {advancedOpen && (
                <div className="px-3.5 pb-3.5 pt-2 flex flex-col gap-2 border-t border-slate-800/80">
                  {isCustomSquad && (
                    <div className="text-[11px] text-slate-400 leading-snug">
                      Elenco carregado via JSON personalizado
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onExportSquad();
                        onClose();
                      }}
                      className="h-auto min-h-[42px] px-3 py-2 rounded-xl bg-[#0B0F17] hover:bg-slate-800 border border-slate-800 flex items-center justify-center gap-1.5 text-xs text-slate-200 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      <span>Exportar JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenSquadImport();
                        onClose();
                      }}
                      className="h-auto min-h-[42px] px-3 py-2 rounded-xl bg-[#0B0F17] hover:bg-slate-800 border border-slate-800 flex items-center justify-center gap-1.5 text-xs text-slate-200 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      <span>Importar JSON</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. Medical Department Only Bottom Sheet (SOMENTE Lesionados)
 * ========================================================================== */
interface MedicalOnlySheetProps {
  open: boolean;
  injured: Player[];
  injuredStarterIssues: StarterIssueItem[];
  onSelectPlayer: (playerId: string) => void;
  onReplaceStarter: (starter: Player, replacement: Player) => void;
  onReplaceAllInjured: () => void;
  onClose: () => void;
}

export const MedicalOnlySheet: React.FC<MedicalOnlySheetProps> = ({
  open,
  injured,
  injuredStarterIssues,
  onSelectPlayer,
  onReplaceStarter,
  onReplaceAllInjured,
  onClose,
}) => {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="medical-only-sheet-title"
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full md:max-w-lg bg-[#0E131E] border-t md:border border-slate-700/90 rounded-t-3xl md:rounded-2xl max-h-[86dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        <div className="px-4 pt-1.5 md:pt-3.5 pb-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <HeartPulse className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
            <h3 id="medical-only-sheet-title" className="text-sm font-bold text-slate-100 leading-snug">
              Departamento Médico
            </h3>
            {injured.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-rose-500/20 text-rose-300 font-mono text-[11px] font-bold">
                {injured.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Departamento Médico"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] flex flex-col gap-3.5">
          {injuredStarterIssues.length > 0 && (
            <div className="rounded-xl bg-rose-950/25 border border-rose-500/40 p-3 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-rose-200 leading-snug">
                  Titulares lesionados na escalação ({injuredStarterIssues.length})
                </span>
                {injuredStarterIssues.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      onReplaceAllInjured();
                      onClose();
                    }}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-emerald-300 cursor-pointer"
                  >
                    Substituir todos
                  </button>
                )}
              </div>
              {injuredStarterIssues.map((issue) => (
                <div
                  key={issue.player.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0B0F17]/80 border border-slate-800 px-2.5 py-2 text-xs"
                >
                  <span className="text-slate-100 leading-snug min-w-0 flex-1">
                    {issue.reason}
                  </span>
                  {issue.replacement && (
                    <button
                      type="button"
                      onClick={() => onReplaceStarter(issue.player, issue.replacement!)}
                      className="min-h-[38px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Trocar p/ {issue.replacement.nome.split(' ')[0]} ({issue.replacement.overall})
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {injured.length === 0 ? (
            <div className="py-8 text-center flex flex-col items-center gap-2">
              <HeartPulse className="w-7 h-7 text-emerald-500/50" aria-hidden="true" />
              <p className="text-xs text-slate-400 leading-relaxed">
                Nenhum atleta lesionado no momento. Elenco fisicamente liberado.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {injured.map((p) => {
                const gravLabel =
                  p.lesaoGravidade === 'GRAVE'
                    ? 'Grave'
                    : p.lesaoGravidade === 'MODERADA'
                      ? 'Moderada'
                      : 'Leve';
                const gravTone =
                  p.lesaoGravidade === 'GRAVE'
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    : p.lesaoGravidade === 'MODERADA'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35'
                      : 'bg-slate-800 text-slate-300 border border-slate-700';
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onSelectPlayer(p.id);
                      onClose();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl bg-rose-950/20 hover:bg-rose-950/35 border border-rose-900/50 flex items-start justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-100 leading-snug">
                        <span className={`font-mono text-[10px] ${getPositionTextColor(p.posicao)}`}>
                          {p.posicao}
                        </span>
                        <span className="whitespace-normal break-words">{p.nome}</span>
                        <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded leading-none ${gravTone}`}>
                          {gravLabel}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300 leading-snug whitespace-normal break-words">
                        {p.lesaoDescricao ?? 'Lesão muscular'}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0 text-xs flex flex-col gap-0.5">
                      <span className="text-rose-300 font-semibold">
                        {p.lesionadoRodadas} {p.lesionadoRodadas === 1 ? 'jogo' : 'jogos'}
                      </span>
                      {p.lesaoRetornoData && (
                        <span className="text-[10px] text-slate-400">
                          Prev. {formatDateShortBR(p.lesaoRetornoData)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. Suspensions Only Bottom Sheet (SOMENTE Suspensos)
 * ========================================================================== */
interface SuspensionsOnlySheetProps {
  open: boolean;
  suspended: Player[];
  suspendedStarterIssues: StarterIssueItem[];
  competitions?: Competition[];
  nextCompetitionId?: string;
  onSelectPlayer: (playerId: string) => void;
  onReplaceStarter: (starter: Player, replacement: Player) => void;
  onReplaceAllSuspended: () => void;
  onClose: () => void;
}

export const SuspensionsOnlySheet: React.FC<SuspensionsOnlySheetProps> = ({
  open,
  suspended,
  suspendedStarterIssues,
  competitions,
  nextCompetitionId,
  onSelectPlayer,
  onReplaceStarter,
  onReplaceAllSuspended,
  onClose,
}) => {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="suspensions-only-sheet-title"
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full md:max-w-lg bg-[#0E131E] border-t md:border border-slate-700/90 rounded-t-3xl md:rounded-2xl max-h-[86dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        <div className="px-4 pt-1.5 md:pt-3.5 pb-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <SuspensionCardIcon className="w-4 h-4 text-amber-400 shrink-0" />
            <h3
              id="suspensions-only-sheet-title"
              className="text-sm font-bold text-slate-100 leading-snug"
            >
              Suspensões
            </h3>
            {suspended.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-mono text-[11px] font-bold">
                {suspended.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Suspensões"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] flex flex-col gap-3.5">
          {suspendedStarterIssues.length > 0 && (
            <div className="rounded-xl bg-amber-950/30 border border-amber-500/45 p-3 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-200 leading-snug">
                  Titulares suspensos no próximo jogo ({suspendedStarterIssues.length})
                </span>
                {suspendedStarterIssues.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      onReplaceAllSuspended();
                      onClose();
                    }}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-emerald-300 cursor-pointer"
                  >
                    Substituir todos
                  </button>
                )}
              </div>
              {suspendedStarterIssues.map((issue) => (
                <div
                  key={issue.player.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0B0F17]/80 border border-slate-800 px-2.5 py-2 text-xs"
                >
                  <span className="text-slate-100 leading-snug min-w-0 flex-1">
                    {issue.reason}
                  </span>
                  {issue.replacement && (
                    <button
                      type="button"
                      onClick={() => onReplaceStarter(issue.player, issue.replacement!)}
                      className="min-h-[38px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Trocar p/ {issue.replacement.nome.split(' ')[0]} ({issue.replacement.overall})
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {suspended.length === 0 ? (
            <div className="py-8 text-center flex flex-col items-center gap-2">
              <SuspensionCardIcon className="w-7 h-7 text-emerald-500/50" />
              <p className="text-xs text-slate-400 leading-relaxed">
                Nenhum atleta suspenso no momento. Todos disponíveis disciplinarmente.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {suspended.map((p) => {
                const susps = getActiveSuspensions(p, competitions);
                const blocksNext = isPlayerSuspendedForCompetition(p, nextCompetitionId);
                const totalJogos = susps.reduce((sum, s) => sum + s.jogos, 0);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onSelectPlayer(p.id);
                      onClose();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl bg-amber-950/20 hover:bg-amber-950/35 border border-amber-900/50 flex items-start justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-100 leading-snug">
                        <span className={`font-mono text-[10px] ${getPositionTextColor(p.posicao)}`}>
                          {p.posicao}
                        </span>
                        <span className="whitespace-normal break-words">{p.nome}</span>
                        {blocksNext ? (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 leading-none shrink-0">
                            Fora próx. jogo
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 leading-none shrink-0">
                            Liberado próx. jogo
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-amber-200/85 leading-snug whitespace-normal break-words">
                        {susps
                          .map(
                            (s) =>
                              `${s.compNomeCurto}: ${s.jogos} ${s.jogos === 1 ? 'jogo restante' : 'jogos restantes'}`
                          )
                          .join(' · ')}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums text-amber-300 font-semibold shrink-0 text-xs">
                      {totalJogos} {totalJogos === 1 ? 'jogo' : 'jogos'}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. Player Swap Bottom Sheet (Same Position -> Nearby Positions -> Others)
 * ========================================================================== */
type PlayerSquadRole = 'Titular' | 'Reserva' | 'Fora';

const NEARBY_POSITIONS: Record<PlayerPosition, PlayerPosition[]> = {
  GOL: [],
  ZAG: ['LAT', 'MEI'],
  LAT: ['ZAG', 'MEI'],
  MEI: ['LAT', 'ATA', 'ZAG'],
  ATA: ['MEI', 'LAT'],
};

function getSwapProximityTier(target: Player, candidate: Player): 0 | 1 | 2 {
  if (candidate.posicao === target.posicao) return 0;
  if (
    candidate.posicoesSecundarias.includes(target.posicao) ||
    NEARBY_POSITIONS[target.posicao].includes(candidate.posicao)
  ) {
    return 1;
  }
  return 2;
}

function getRoleBadgeMeta(role: PlayerSquadRole): { label: string; cls: string } {
  if (role === 'Titular') {
    return { label: 'Titular', cls: 'bg-emerald-500 text-slate-950' };
  }
  if (role === 'Reserva') {
    return { label: 'Reserva', cls: 'bg-sky-500/20 text-sky-300 border border-sky-500/40' };
  }
  return { label: 'Fora', cls: 'bg-slate-800 text-slate-400 border border-slate-700/70' };
}

interface PlayerSwapSheetProps {
  open: boolean;
  targetPlayer: Player | null;
  club: Club;
  players: Player[];
  titularesIds: string[];
  reservasIds: string[];
  competitions?: Competition[];
  nextCompetitionId?: string;
  nextCompShortName?: string;
  onConfirmSwap: (sourceId: string, candidateId: string) => void;
  onOpenPlayerDetails: (player: Player) => void;
  onClose: () => void;
}

export const PlayerSwapSheet: React.FC<PlayerSwapSheetProps> = ({
  open,
  targetPlayer,
  club,
  players,
  titularesIds,
  reservasIds,
  competitions,
  nextCompetitionId,
  nextCompShortName,
  onConfirmSwap,
  onOpenPlayerDetails,
  onClose,
}) => {
  const [pendingUnavailableSwap, setPendingUnavailableSwap] = useState<{
    candidate: Player;
    enteringStarter: Player;
    reasonTitle: string;
    consequence: string;
  } | null>(null);

  useBodyScrollLock(open && Boolean(targetPlayer));

  useEffect(() => {
    if (!open) {
      setPendingUnavailableSwap(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingUnavailableSwap) {
          setPendingUnavailableSwap(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, pendingUnavailableSwap, onClose]);

  const starterSet = useMemo(() => new Set(titularesIds), [titularesIds]);
  const benchSet = useMemo(() => new Set(reservasIds), [reservasIds]);

  const getRole = (id: string): PlayerSquadRole => {
    if (starterSet.has(id)) return 'Titular';
    if (benchSet.has(id)) return 'Reserva';
    return 'Fora';
  };

  const targetRole: PlayerSquadRole = targetPlayer ? getRole(targetPlayer.id) : 'Fora';

  const groupedCandidates = useMemo(() => {
    if (!targetPlayer) return { same: [] as Player[], nearby: [] as Player[], other: [] as Player[] };

    const pool = players.filter((p) => {
      if (p.id === targetPlayer.id) return false;
      const role = getRole(p.id);
      if (targetRole === 'Titular') return role === 'Reserva' || role === 'Fora';
      if (targetRole === 'Reserva') return role === 'Titular' || role === 'Fora';
      return role === 'Titular' || role === 'Reserva';
    });

    const sortCandidates = (list: Player[]) =>
      [...list].sort((a, b) => {
        const aUnavail =
          a.lesionadoRodadas > 0 || isPlayerSuspendedForCompetition(a, nextCompetitionId) ? 1 : 0;
        const bUnavail =
          b.lesionadoRodadas > 0 || isPlayerSuspendedForCompetition(b, nextCompetitionId) ? 1 : 0;
        if (aUnavail !== bUnavail) return aUnavail - bUnavail;

        if (targetRole === 'Titular') {
          const aBench = benchSet.has(a.id) ? 0 : 1;
          const bBench = benchSet.has(b.id) ? 0 : 1;
          if (aBench !== bBench) return aBench - bBench;
        } else {
          const roleOrder = (id: string) => (starterSet.has(id) ? 0 : benchSet.has(id) ? 1 : 2);
          const rDiff = roleOrder(a.id) - roleOrder(b.id);
          if (rDiff !== 0) return rDiff;
        }

        const aSecondary = a.posicoesSecundarias.includes(targetPlayer.posicao) ? 0 : 1;
        const bSecondary = b.posicoesSecundarias.includes(targetPlayer.posicao) ? 0 : 1;
        if (aSecondary !== bSecondary) return aSecondary - bSecondary;

        if (b.overall !== a.overall) return b.overall - a.overall;
        return b.atributos.energia - a.atributos.energia;
      });

    const same: Player[] = [];
    const nearby: Player[] = [];
    const other: Player[] = [];

    for (const cand of pool) {
      const tier = getSwapProximityTier(targetPlayer, cand);
      if (tier === 0) same.push(cand);
      else if (tier === 1) nearby.push(cand);
      else other.push(cand);
    }

    return {
      same: sortCandidates(same),
      nearby: sortCandidates(nearby),
      other: sortCandidates(other),
    };
  }, [targetPlayer, targetRole, players, starterSet, benchSet, nextCompetitionId]);

  if (!open || !targetPlayer) return null;

  const targetRoleMeta = getRoleBadgeMeta(targetRole);
  const targetIsCaptain = club.tatica.capitaoId === targetPlayer.id;

  const handleCandidateTap = (candidate: Player) => {
    const candidateRole = getRole(candidate.id);
    const enteringStarter: Player | null =
      targetRole === 'Titular' ? candidate : candidateRole === 'Titular' ? targetPlayer : null;

    if (enteringStarter) {
      const isInjured = enteringStarter.lesionadoRodadas > 0;
      const isSuspendedNext = isPlayerSuspendedForCompetition(enteringStarter, nextCompetitionId);

      if (isInjured || isSuspendedNext) {
        const suspRounds = getSuspensionRoundsForCompetition(enteringStarter, nextCompetitionId);
        const compLabel = nextCompShortName ?? 'próxima competição';
        const reasonTitle = isInjured
          ? `${enteringStarter.nome} está lesionado`
          : `${enteringStarter.nome} está suspenso na ${compLabel}`;
        const consequence = isInjured
          ? `Retorno previsto em ${enteringStarter.lesionadoRodadas} ${
              enteringStarter.lesionadoRodadas === 1 ? 'jogo' : 'jogos'
            }. Como titular, atuará muito abaixo do nível e corre risco de agravar a lesão.`
          : `Cumpre ${suspRounds} ${
              suspRounds === 1 ? 'jogo' : 'jogos'
            } de suspensão nesta competição. Escalar um titular suspenso penaliza severamente o rendimento da equipe no início da partida.`;

        setPendingUnavailableSwap({
          candidate,
          enteringStarter,
          reasonTitle,
          consequence,
        });
        return;
      }
    }

    onConfirmSwap(targetPlayer.id, candidate.id);
    onClose();
  };

  const renderCandidateRow = (cand: Player) => {
    const role = getRole(cand.id);
    const roleMeta = getRoleBadgeMeta(role);
    const isInjured = cand.lesionadoRodadas > 0;
    const isSuspendedNext = isPlayerSuspendedForCompetition(cand, nextCompetitionId);
    const activeSusps = getActiveSuspensions(cand, competitions);
    const hasOtherCompSusp = !isSuspendedNext && activeSusps.length > 0;
    const isUnavailable = isInjured || isSuspendedNext;
    const isTired = cand.atributos.energia < 65;

    return (
      <button
        key={cand.id}
        type="button"
        onClick={() => handleCandidateTap(cand)}
        className={`w-full min-h-[56px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
          isUnavailable
            ? 'bg-rose-950/20 hover:bg-rose-950/35 border-rose-800/50'
            : 'bg-[#121824] hover:bg-slate-800/80 border-slate-800/90'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="shrink-0">
            <PlayerJersey player={cand} club={club} size="xs" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold shrink-0 leading-none ${roleMeta.cls}`}
              >
                {roleMeta.label}
              </span>
              <span
                className={`font-mono text-[10.5px] font-bold shrink-0 ${getPositionTextColor(
                  cand.posicao
                )}`}
              >
                {cand.posicao}
              </span>
              <span className="text-xs font-semibold text-slate-100 truncate">
                {cand.nome}
              </span>
              {club.tatica.capitaoId === cand.id && (
                <span className="font-mono text-[10px] text-amber-400 shrink-0">(C)</span>
              )}
            </div>

            {isInjured && (
              <div className="text-[10.5px] font-medium text-rose-400 truncate mt-0.5">
                Lesionado · {cand.lesionadoRodadas}{' '}
                {cand.lesionadoRodadas === 1 ? 'jogo' : 'jogos'}
              </div>
            )}
            {!isInjured && isSuspendedNext && (
              <div className="text-[10.5px] font-medium text-rose-400 truncate mt-0.5">
                Suspenso{nextCompShortName ? ` (${nextCompShortName})` : ''} · fora do próx. jogo
              </div>
            )}
            {!isInjured && hasOtherCompSusp && (
              <div className="text-[10.5px] font-medium text-amber-400 truncate mt-0.5">
                Susp. {activeSusps.map((s) => `${s.jogos}j ${s.compNomeCurto}`).join(', ')} ·
                liberado
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums text-right">
          <div>
            <div className={`text-xs font-bold leading-none ${getOverallTextColor(cand.overall)}`}>
              {cand.overall}
            </div>
            <div className="text-[9px] text-slate-500 mt-0.5">OVR</div>
          </div>
          <div className="w-9">
            <div
              className={`text-xs font-semibold leading-none ${
                cand.atributos.energia < 48
                  ? 'text-rose-400'
                  : isTired
                    ? 'text-amber-400'
                    : 'text-sky-400'
              }`}
            >
              {cand.atributos.energia}%
            </div>
            <div className="text-[9px] text-slate-500 mt-0.5">ENE</div>
          </div>
          <div className="w-7">
            <div
              className={`text-xs font-semibold leading-none ${
                cand.atributos.moral >= 75
                  ? 'text-emerald-400'
                  : cand.atributos.moral < 55
                    ? 'text-rose-400'
                    : 'text-slate-300'
              }`}
            >
              {cand.atributos.moral}
            </div>
            <div className="text-[9px] text-slate-500 mt-0.5">MOR</div>
          </div>
        </div>
      </button>
    );
  };

  const renderGroup = (title: string, items: Player[]) => {
    if (items.length === 0) return null;
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <span>{title}</span>
          <span className="font-mono text-slate-500">{items.length}</span>
        </div>
        <div className="flex flex-col gap-1.5">{items.map(renderCandidateRow)}</div>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-swap-sheet-title"
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full md:max-w-lg bg-[#0E131E] border-t md:border border-slate-700/90 rounded-t-3xl md:rounded-2xl max-h-[86dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        <div className="px-4 pt-2 md:pt-3.5 pb-3 border-b border-slate-800 flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="shrink-0">
              <PlayerJersey player={targetPlayer} club={club} size="sm" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold shrink-0 leading-none ${targetRoleMeta.cls}`}
                >
                  {targetRoleMeta.label}
                </span>
                <span
                  className={`font-mono text-[11px] font-bold shrink-0 ${getPositionTextColor(
                    targetPlayer.posicao
                  )}`}
                >
                  {targetPlayer.posicao}
                </span>
                <h3
                  id="player-swap-sheet-title"
                  className="text-sm font-bold text-slate-100 truncate"
                >
                  {targetPlayer.nome}
                  {targetIsCaptain ? ' (C)' : ''}
                </h3>
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                OVR <strong className={getOverallTextColor(targetPlayer.overall)}>{targetPlayer.overall}</strong> · ENE{' '}
                <strong className="text-sky-300">{targetPlayer.atributos.energia}%</strong> · MOR{' '}
                <strong className="text-slate-200">{targetPlayer.atributos.moral}</strong>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPlayerDetails(targetPlayer);
              }}
              className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <Info className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <span>Ficha</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela de troca"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {pendingUnavailableSwap ? (
          <div className="p-4 flex flex-col gap-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className="rounded-2xl bg-rose-950/35 border border-rose-500/45 p-4 flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <h4 className="text-sm font-bold text-rose-100 leading-snug">
                  {pendingUnavailableSwap.reasonTitle}
                </h4>
                <p className="text-xs text-rose-200/90 leading-relaxed">
                  {pendingUnavailableSwap.consequence}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPendingUnavailableSwap(null)}
                className="min-h-[46px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  onConfirmSwap(targetPlayer.id, pendingUnavailableSwap.candidate.id);
                  setPendingUnavailableSwap(null);
                  onClose();
                }}
                className="min-h-[46px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Escalar mesmo assim
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] flex flex-col gap-4">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 px-1">
              <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                Toque no jogador para trocar imediatamente com{' '}
                <strong className="text-slate-200">{targetPlayer.nome.split(' ')[0]}</strong>:
              </span>
            </div>

            {renderGroup(`Mesma posição (${targetPlayer.posicao})`, groupedCandidates.same)}
            {renderGroup('Posições próximas', groupedCandidates.nearby)}
            {renderGroup('Outras posições', groupedCandidates.other)}

            {groupedCandidates.same.length === 0 &&
              groupedCandidates.nearby.length === 0 &&
              groupedCandidates.other.length === 0 && (
                <p className="text-xs text-slate-400 text-center py-6">
                  Nenhum candidato disponível para troca no momento.
                </p>
              )}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 5. Player Details Bottom Sheet (Ficha completa, Capitão, Lista de Transf.)
 * ========================================================================== */
interface PlayerDetailsSheetProps {
  player: Player | null;
  club: Club;
  competitions?: Competition[];
  onOpenSwap: (player: Player) => void;
  onSetCaptain: (playerId: string) => void;
  onToggleTransferList: (playerId: string) => void;
  onClose: () => void;
}

export const PlayerDetailsSheet: React.FC<PlayerDetailsSheetProps> = ({
  player,
  club,
  competitions,
  onOpenSwap,
  onSetCaptain,
  onToggleTransferList,
  onClose,
}) => {
  useBodyScrollLock(Boolean(player));

  useEffect(() => {
    if (!player) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player, onClose]);

  if (!player) return null;

  const activeSusps = getActiveSuspensions(player, competitions);
  const accum =
    player.estatisticas.amarelosAcumulados ?? player.estatisticas.cartoesAmarelos % 3;
  const isCaptain = club.tatica.capitaoId === player.id;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-details-sheet-title"
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full md:max-w-md bg-[#0E131E] border-t md:border border-slate-700/90 rounded-t-3xl md:rounded-2xl max-h-[86dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        <div className="px-4 pt-2 md:pt-4 pb-3 border-b border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="shrink-0">
              <PlayerAvatar player={player} club={club} size="lg" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs">
                <span className={`font-mono font-bold ${getPositionTextColor(player.posicao)}`}>
                  {player.posicao}
                </span>
                <span className="text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-400 truncate">
                  {player.posicaoDetalhada || getPositionFullName(player.posicao)}
                </span>
                {player.ehBaseOuCoringa && (
                  <span className="text-emerald-400 inline-flex items-center gap-0.5 shrink-0">
                    <Sparkles className="w-3 h-3" /> Base
                  </span>
                )}
              </div>
              <h3
                id="player-details-sheet-title"
                className="text-base font-bold text-slate-100 mt-0.5 truncate"
              >
                #{player.numeroCamisa} {player.nome}
              </h3>
              <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap gap-x-1.5 gap-y-0.5">
                <span>{player.idade} anos</span>
                <span aria-hidden="true">·</span>
                <span>{player.nacionalidade}</span>
                <span aria-hidden="true">·</span>
                <span>Pé {player.pePreferido}</span>
                <span aria-hidden="true">·</span>
                <span>Até {player.contratoAteAno}</span>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 shrink-0">
            <div className="text-right">
              <div
                className={`font-mono text-2xl font-bold tabular-nums leading-none ${getOverallTextColor(
                  player.overall
                )}`}
              >
                {player.overall}
              </div>
              <div className="font-mono text-[10px] text-slate-500 mt-1 tabular-nums">
                POT {player.potencial}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar ficha do jogador"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] flex flex-col gap-4">
          {(player.lesionadoRodadas > 0 || activeSusps.length > 0) && (
            <div className="px-3 py-2.5 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200 flex flex-col gap-1.5 leading-snug">
              {player.lesionadoRodadas > 0 && (
                <div>
                  <strong>
                    DM (
                    {player.lesaoGravidade === 'GRAVE'
                      ? 'Grave'
                      : player.lesaoGravidade === 'MODERADA'
                        ? 'Moderada'
                        : 'Leve'}
                    ):
                  </strong>{' '}
                  {player.lesaoDescricao ?? 'Lesão muscular'} — fora por {player.lesionadoRodadas}{' '}
                  jogo(s)
                  {player.lesaoRetornoData
                    ? ` (prev. ${formatDateShortBR(player.lesaoRetornoData)})`
                    : '.'}
                </div>
              )}
              {activeSusps.length > 0 && (
                <div className="text-amber-200">
                  <strong>Suspenso:</strong>{' '}
                  {activeSusps.map((s) => `${s.jogos} jogo(s) na ${s.compNomeCurto}`).join(' · ')}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-[11px] tabular-nums">
            <span className="text-slate-400">
              Cartões:{' '}
              <strong className="text-amber-300 font-mono">
                {player.estatisticas.cartoesAmarelos}A
              </strong>{' '}
              ·{' '}
              <strong className="text-rose-400 font-mono">
                {player.estatisticas.cartoesVermelhos}V
              </strong>
            </span>
            <span
              className={`font-mono font-semibold ${
                accum === 2 ? 'text-amber-300' : 'text-slate-400'
              }`}
            >
              {accum === 2 ? 'PENDURADO (2/3)' : `Amarelos: ${accum}/3`}
            </span>
          </div>

          <div className="flex flex-col gap-2">
            {(
              [
                { label: 'Ataque', value: player.atributos.ataque, max: 99 },
                { label: 'Defesa', value: player.atributos.defesa, max: 99 },
                { label: 'Passe', value: player.atributos.passe, max: 99 },
                { label: 'Físico', value: player.atributos.fisico, max: 99 },
                { label: 'Goleiro', value: player.atributos.goleiro, max: 99 },
                { label: 'Moral', value: player.atributos.moral, max: 100 },
                { label: 'Energia', value: player.atributos.energia, max: 100 },
              ] as const
            ).map((attr) => (
              <div key={attr.label} className="grid grid-cols-12 items-center gap-2 text-xs">
                <span className="col-span-3 text-slate-400">{attr.label}</span>
                <div className="col-span-7 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      attr.value >= 80
                        ? 'bg-emerald-500'
                        : attr.value >= 65
                          ? 'bg-sky-500'
                          : attr.value >= 50
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                    }`}
                    style={{ width: `${Math.min(100, (attr.value / attr.max) * 100)}%` }}
                  />
                </div>
                <span
                  className={`col-span-2 text-right font-mono font-semibold tabular-nums ${getAttributeTextColor(
                    attr.value
                  )}`}
                >
                  {attr.value}
                </span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-800/80 text-xs tabular-nums">
            <div>
              <div className="text-slate-500">Jogos</div>
              <div className="font-mono font-semibold text-slate-200">
                {player.estatisticas.jogos}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Gols / Ass.</div>
              <div className="font-mono font-semibold text-slate-200">
                {player.estatisticas.gols} / {player.estatisticas.assistencias}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Nota Média</div>
              <div className="font-mono font-semibold text-emerald-400">
                {player.estatisticas.jogos > 0 ? player.estatisticas.notaMedia.toFixed(1) : '—'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSwap(player);
              }}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Trocar vaga
            </button>
            <button
              type="button"
              onClick={() => onSetCaptain(player.id)}
              disabled={isCaptain}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-45 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5 text-amber-400" />
              {isCaptain ? 'Capitão atual' : 'Capitão'}
            </button>
            <button
              type="button"
              onClick={() => onToggleTransferList(player.id)}
              className={`w-full min-h-[42px] px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                player.listadoTransferencia
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-transparent border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800/50'
              }`}
            >
              {player.listadoTransferencia
                ? 'Remover da Lista de Transferências'
                : 'Colocar na Lista de Transferências'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
