import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Database,
  FileSpreadsheet,
  History,
  Link2,
  Loader2,
  Rocket,
  Shield,
  Trophy,
  Undo2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  applySeasonTransitions,
  deletePackClub,
  deletePackPlayer,
  duplicateSeasonPack,
  EditableClubRecord,
  EditableCompetitionRecord,
  EditablePlayerRecord,
  publishSeasonPack,
  SeasonDataPack,
  SeasonPackRegistry,
  SeasonTransitionConfig,
  upsertPackClub,
  upsertPackCompetition,
  upsertPackPlayer,
  validateSeasonPack,
} from '../../engine/dataPackEngine';
import { formatDateTimeBR } from '../../engine/formatters';
import { ClubsEditorTab } from './editor/ClubsEditorTab';
import { PlayersEditorTab } from './editor/PlayersEditorTab';
import { CompetitionsSeasonTab } from './editor/CompetitionsSeasonTab';
import { LinksMaintenanceTab } from './editor/LinksMaintenanceTab';
import { ImportExportTab } from './editor/ImportExportTab';

type EditorTab = 'clubs' | 'players' | 'competitions' | 'links' | 'import-export';

interface DatabaseEditorViewProps {
  mode: 'pre-game' | 'in-career';
  registry: SeasonPackRegistry;
  authorName: string;
  isAdmin?: boolean;
  cloudPublishBusy?: boolean;
  currentCareerPackInfo?: {
    packId?: string;
    packName?: string;
    packVersion?: string;
  };
  onChangeRegistry: (nextRegistry: SeasonPackRegistry) => void;
  onApplyPackToCurrentCareer?: (pack: SeasonDataPack) => void;
  onPublishGlobalCloud?: (registry: SeasonPackRegistry) => Promise<{ ok: boolean; message: string }>;
  onClose?: () => void;
}

export function DatabaseEditorView({
  mode,
  registry,
  authorName,
  isAdmin = false,
  cloudPublishBusy = false,
  currentCareerPackInfo,
  onChangeRegistry,
  onApplyPackToCurrentCareer,
  onPublishGlobalCloud,
  onClose,
}: DatabaseEditorViewProps) {
  const [activeTab, setActiveTab] = useState<EditorTab>('clubs');
  const [selectedPackId, setSelectedPackId] = useState<string>(
    () => registry.activePackId || registry.packs[0]?.id || ''
  );
  const [undoStack, setUndoStack] = useState<SeasonDataPack[]>([]);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [showValidationModal, setShowValidationModal] = useState(false);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [dupName, setDupName] = useState('');
  const [dupYear, setDupYear] = useState<number>(2027);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  const activePack = useMemo<SeasonDataPack>(() => {
    return (
      registry.packs.find((p) => p.id === selectedPackId) ??
      registry.packs.find((p) => p.id === registry.activePackId) ??
      registry.packs[0]
    );
  }, [registry, selectedPackId]);

  const validationIssues = useMemo(
    () => (activePack ? validateSeasonPack(activePack) : []),
    [activePack]
  );
  const errorIssues = useMemo(
    () => validationIssues.filter((i) => i.severity === 'error'),
    [validationIssues]
  );
  const warningIssues = useMemo(
    () => validationIssues.filter((i) => i.severity === 'warning'),
    [validationIssues]
  );

  const commitPackUpdate = (nextPack: SeasonDataPack, recordUndo = true) => {
    if (recordUndo && activePack) {
      setUndoStack((prev) => [activePack, ...prev].slice(0, 25));
    }
    const nextPacks = registry.packs.map((p) => (p.id === nextPack.id ? nextPack : p));
    onChangeRegistry({
      ...registry,
      activePackId: nextPack.id,
      packs: nextPacks,
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const [previous, ...rest] = undoStack;
    setUndoStack(rest);
    const nextPacks = registry.packs.map((p) => (p.id === previous.id ? previous : p));
    onChangeRegistry({
      ...registry,
      activePackId: previous.id,
      packs: nextPacks,
    });
    setBanner({ type: 'info', text: 'Última alteração desfeita.' });
  };

  const handleSelectPack = (packId: string) => {
    setSelectedPackId(packId);
    setUndoStack([]);
    onChangeRegistry({
      ...registry,
      activePackId: packId,
    });
    setBanner(null);
  };

  const handleOpenDuplicateModal = () => {
    const nextYear = (activePack?.seasonYear ?? 2026) + 1;
    setDupName(`Brasil ${nextYear}`);
    setDupYear(nextYear);
    setShowDuplicateModal(true);
  };

  const handleConfirmDuplicate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePack || !dupName.trim()) return;
    const { registry: nextRegistry, createdPack: cloned } = duplicateSeasonPack(
      registry,
      activePack.id,
      {
        name: dupName.trim(),
        seasonYear: Math.max(2020, Math.min(2099, Number(dupYear) || activePack.seasonYear + 1)),
        author: authorName,
      }
    );
    onChangeRegistry(nextRegistry);
    setSelectedPackId(cloned.id);
    setUndoStack([]);
    setShowDuplicateModal(false);
    setBanner({
      type: 'success',
      text: `Pacote "${cloned.name}" criado como rascunho. Carreiras já iniciadas permanecem intactas no pacote original.`,
    });
  };

  const handlePublishVersion = () => {
    if (!activePack) return;
    if (errorIssues.length > 0) {
      setShowValidationModal(true);
      setBanner({
        type: 'error',
        text: `Corrija ${errorIssues.length} erro(s) de validação antes de publicar esta versão.`,
      });
      return;
    }
    setUndoStack((prev) => [activePack, ...prev].slice(0, 25));
    const nextRegistry = publishSeasonPack(registry, activePack.id, authorName);
    const published = nextRegistry.packs.find((p) => p.id === activePack.id) ?? activePack;
    onChangeRegistry(nextRegistry);
    setBanner({
      type: 'success',
      text: `Pacote "${published.name}" publicado na versão v${published.version}. Novas carreiras poderão escolher este pacote; carreiras em andamento continuam fixadas na versão original.`,
    });
  };

  const handlePublishCloud = async () => {
    if (!onPublishGlobalCloud) return;
    setBanner(null);
    const res = await onPublishGlobalCloud(registry);
    setBanner({ type: res.ok ? 'success' : 'error', text: res.message });
  };

  const handleSaveClub = (club: EditableClubRecord) => {
    if (!activePack) return;
    commitPackUpdate(upsertPackClub(activePack, club, authorName));
  };

  const handleDeleteClub = (clubId: string) => {
    if (!activePack) return;
    commitPackUpdate(deletePackClub(activePack, clubId, authorName));
    setBanner({
      type: 'info',
      text: 'Clube removido do pacote. Jogadores vinculados foram transferidos para Agente Livre.',
    });
  };

  const handleSavePlayer = (player: EditablePlayerRecord) => {
    if (!activePack) return;
    commitPackUpdate(upsertPackPlayer(activePack, player, authorName));
  };

  const handleDeletePlayer = (playerId: string) => {
    if (!activePack) return;
    commitPackUpdate(deletePackPlayer(activePack, playerId, authorName));
  };

  const handleSaveCompetition = (comp: EditableCompetitionRecord) => {
    if (!activePack) return;
    commitPackUpdate(upsertPackCompetition(activePack, comp, authorName));
  };

  const handleApplySeasonTransitions = (config: SeasonTransitionConfig) => {
    if (!activePack) return;
    commitPackUpdate(applySeasonTransitions(activePack, config, authorName));
  };

  if (!activePack) {
    return (
      <div className="p-8 text-center text-sm text-slate-400">
        Nenhum pacote de temporada encontrado.
      </div>
    );
  }

  return (
    <div className={mode === 'pre-game' ? 'min-h-screen bg-[#0B0F17] text-slate-100' : 'space-y-5'}>
      {/* Top Shell Header */}
      <div
        className={
          mode === 'pre-game'
            ? 'border-b border-slate-800 bg-[#0E131E] sticky top-0 z-30'
            : 'bg-[#121824] border border-slate-800 rounded-xl p-4 sm:p-5'
        }
      >
        <div
          className={
            mode === 'pre-game'
              ? 'max-w-[1440px] mx-auto px-4 sm:px-6 py-4 space-y-4'
              : 'space-y-4'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {mode === 'pre-game' && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  Voltar
                </button>
              )}
              <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0">
                <Database className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-bold tracking-tight text-slate-100 truncate">
                  Editor de Dados — Pacotes de Temporada
                </h1>
                <p className="text-xs text-slate-400 truncate">
                  Clubes, jogadores (camiseta SVG), competições, escudos, logos e troféus por link externo
                </p>
              </div>
            </div>

            {/* Action Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Desfazer última alteração"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                Desfazer
                {undoStack.length > 0 && (
                  <span className="font-mono text-[10px] text-slate-400">({undoStack.length})</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowValidationModal(true)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  errorIssues.length > 0
                    ? 'bg-rose-950/50 border-rose-700/70 text-rose-200'
                    : warningIssues.length > 0
                      ? 'bg-amber-950/40 border-amber-700/60 text-amber-200'
                      : 'bg-emerald-950/35 border-emerald-700/60 text-emerald-300'
                }`}
              >
                {errorIssues.length > 0 ? (
                  <XCircle className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                ) : warningIssues.length > 0 ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                )}
                Validação ({errorIssues.length}E / {warningIssues.length}A)
              </button>

              <button
                type="button"
                onClick={() => setShowAuditModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                Histórico ({activePack.auditLog.length})
              </button>

              {mode === 'in-career' && onApplyPackToCurrentCareer && (
                <button
                  type="button"
                  onClick={() => {
                    onApplyPackToCurrentCareer(activePack);
                    setBanner({
                      type: 'success',
                      text: `Alterações visuais e de clubes de "${activePack.name}" aplicadas à carreira aberta.`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Aplicar na Carreira Atual
                </button>
              )}

              {isAdmin && onPublishGlobalCloud && (
                <button
                  type="button"
                  disabled={cloudPublishBusy}
                  onClick={handlePublishCloud}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  {cloudPublishBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  Publicar Oficial (Nuvem)
                </button>
              )}
            </div>
          </div>

          {/* Pack Selector & Versioning Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/80">
            <div className="flex flex-wrap items-center gap-2.5">
              <label htmlFor="pack-selector" className="text-xs font-medium text-slate-400">
                Pacote:
              </label>
              <select
                id="pack-selector"
                value={activePack.id}
                onChange={(e) => handleSelectPack(e.target.value)}
                className="min-h-[36px] bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-100"
              >
                {registry.packs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — v{p.version} ({p.status === 'published' ? 'Publicado' : 'Rascunho'})
                  </option>
                ))}
              </select>

              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {activePack.clubs.length} clubes · {activePack.players.length} jogadores ·{' '}
                {activePack.competitions.length} competições
              </span>

              {currentCareerPackInfo?.packName && (
                <span className="text-[11px] text-slate-400 border-l border-slate-800 pl-2.5">
                  Carreira atual fixada em{' '}
                  <strong className="text-slate-200">
                    {currentCareerPackInfo.packName} v{currentCareerPackInfo.packVersion ?? '1.0.0'}
                  </strong>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleOpenDuplicateModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                Duplicar Pacote
              </button>
              <button
                type="button"
                onClick={handlePublishVersion}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                <Rocket className="w-3.5 h-3.5" aria-hidden="true" />
                Publicar Nova Versão
              </button>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {(
              [
                { id: 'clubs', label: 'Clubes', icon: Shield },
                { id: 'players', label: 'Jogadores', icon: Users },
                { id: 'competitions', label: 'Competições & Temporada', icon: Trophy },
                { id: 'links', label: 'Manutenção de Links', icon: Link2 },
                { id: 'import-export', label: 'Importar / Exportar', icon: FileSpreadsheet },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                      : 'bg-[#0B0F17] text-slate-400 border border-slate-800 hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div
        className={
          mode === 'pre-game'
            ? 'max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5'
            : 'space-y-5'
        }
      >
        {banner && (
          <div
            role="status"
            className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              banner.type === 'error'
                ? 'bg-rose-950/40 border-rose-800/70 text-rose-200'
                : banner.type === 'info'
                  ? 'bg-sky-950/40 border-sky-800/70 text-sky-200'
                  : 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {activeTab === 'clubs' && (
          <ClubsEditorTab
            key={`clubs-${activePack.id}`}
            pack={activePack}
            onSaveClub={handleSaveClub}
            onDeleteClub={handleDeleteClub}
          />
        )}

        {activeTab === 'players' && (
          <PlayersEditorTab
            key={`players-${activePack.id}`}
            pack={activePack}
            onSavePlayer={handleSavePlayer}
            onDeletePlayer={handleDeletePlayer}
          />
        )}

        {activeTab === 'competitions' && (
          <CompetitionsSeasonTab
            key={`comps-${activePack.id}`}
            pack={activePack}
            onSaveCompetition={handleSaveCompetition}
            onApplySeasonTransitions={handleApplySeasonTransitions}
          />
        )}

        {activeTab === 'links' && (
          <LinksMaintenanceTab
            pack={activePack}
            author={authorName}
            onUpdatePack={(next) => commitPackUpdate(next, true)}
          />
        )}

        {activeTab === 'import-export' && (
          <ImportExportTab
            pack={activePack}
            author={authorName}
            onApplyImportedPack={(next) => commitPackUpdate(next, true)}
          />
        )}
      </div>

      {/* Duplicate Pack Modal */}
      {showDuplicateModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmDuplicate}
            className="bg-[#121824] border border-slate-700 rounded-xl max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">
                Duplicar Pacote "{activePack.name}"
              </h3>
              <button
                type="button"
                onClick={() => setShowDuplicateModal(false)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Cria uma nova temporada independente para editar elencos, participantes e acessos sem alterar carreiras já iniciadas.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Nome do Novo Pacote
                </label>
                <input
                  type="text"
                  required
                  value={dupName}
                  onChange={(e) => setDupName(e.target.value)}
                  placeholder="Ex: Brasil 2027"
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Ano da Temporada
                </label>
                <input
                  type="number"
                  required
                  min={2020}
                  max={2099}
                  value={dupYear}
                  onChange={(e) => setDupYear(Number(e.target.value))}
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums text-slate-100"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowDuplicateModal(false)}
                className="px-3 py-2 rounded-lg bg-slate-800 text-xs text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Criar Pacote
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Validation Modal */}
      {showValidationModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#121824] border border-slate-700 rounded-xl max-w-lg w-full p-5 space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">
                Relatório de Integridade — {activePack.name}
              </h3>
              <button
                type="button"
                onClick={() => setShowValidationModal(false)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-2 flex-1">
              {validationIssues.length === 0 ? (
                <div className="p-4 rounded-lg bg-emerald-950/35 border border-emerald-700/60 text-xs text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Nenhum erro ou aviso encontrado. Pacote íntegro e pronto para publicação!</span>
                </div>
              ) : (
                validationIssues.map((issue, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                      issue.severity === 'error'
                        ? 'bg-rose-950/40 border-rose-800/70 text-rose-200'
                        : 'bg-amber-950/35 border-amber-700/60 text-amber-200'
                    }`}
                  >
                    {issue.severity === 'error' ? (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div>
                      <div className="font-mono text-[10px] opacity-80">{issue.code}</div>
                      <div>{issue.message}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Audit Log Modal */}
      {showAuditModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#121824] border border-slate-700 rounded-xl max-w-xl w-full p-5 space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">
                Histórico de Alterações — {activePack.name}
              </h3>
              <button
                type="button"
                onClick={() => setShowAuditModal(false)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-slate-800/80 flex-1">
              {activePack.auditLog.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Nenhuma alteração registrada ainda.
                </div>
              ) : (
                activePack.auditLog.map((entry) => (
                  <div key={entry.id} className="py-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">
                        {entry.targetLabel} ·{' '}
                        <span className="font-mono text-[10px] text-emerald-400">
                          {entry.action}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                        {formatDateTimeBR(entry.at)}
                      </span>
                    </div>
                    <p className="text-slate-300">{entry.summary}</p>
                    <p className="text-[10px] text-slate-500">Por {entry.author}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
