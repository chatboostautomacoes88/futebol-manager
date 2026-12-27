import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  FileJson,
  Image,
  Loader2,
  LogOut,
  Play,
  PlusCircle,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { CareerSave, Club } from '../../types';
import { detectClubFromSquadJson, exportClubSquadToJson } from '../../engine/squadGenerator';
import { downloadJsonFile, exportCareerToJson } from '../../engine/storage';
import { formatCurrencyBRL, formatDateBR, formatDateTimeBR } from '../../engine/formatters';
import { prepareImageUrlForSave, useDebouncedImagePreview } from '../../engine/imageResolver';
import { CloudCareerSummary, CloudUser } from '../../services/cloudSync';
import { ClubBadge } from '../ClubBadge';
import { PlayerAvatar } from '../PlayerAvatar';

interface SaveLoadViewProps {
  career: CareerSave;
  userClub: Club;
  initialTargetClubId?: string | null;
  cloudUser: CloudUser | null;
  cloudCareers: CloudCareerSummary[];
  cloudBusy: boolean;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onSaveCareerCloud: () => Promise<void>;
  onLoadCloudCareer: (careerId: string) => Promise<void>;
  onDeleteCloudCareer: (careerId: string) => Promise<void>;
  onPublishGlobalDb: () => Promise<void>;
  onReloadGlobalDb: () => Promise<void>;
  onManualSave: () => void;
  onImportCareerJson: (rawJson: string) => { ok: boolean; message: string };
  onImportClubSquadJson: (
    clubId: string,
    rawJson: string
  ) => { ok: boolean; message: string; warnings?: string[] };
  onRegenerateClubSquad: (clubId: string) => void;
  onUpdateClubLogoUrl: (clubId: string, logoUrl: string) => void;
  onUpdatePlayerPhotoUrl: (playerId: string, photoUrl: string) => void;
  onRequestNewGame: () => void;
}

export function SaveLoadView({
  career,
  userClub,
  initialTargetClubId,
  cloudUser,
  cloudCareers,
  cloudBusy,
  onOpenAuth,
  onSignOut,
  onSaveCareerCloud,
  onLoadCloudCareer,
  onDeleteCloudCareer,
  onPublishGlobalDb,
  onReloadGlobalDb,
  onManualSave,
  onImportCareerJson,
  onImportClubSquadJson,
  onRegenerateClubSquad,
  onUpdateClubLogoUrl,
  onUpdatePlayerPhotoUrl,
  onRequestNewGame,
}: SaveLoadViewProps) {
  const isAdmin = Boolean(cloudUser?.isAdmin);
  const [selectedClubId, setSelectedClubId] = useState<string>(
    initialTargetClubId || userClub.id
  );
  const [squadJsonText, setSquadJsonText] = useState<string>('');
  const [confirmDeleteCloudId, setConfirmDeleteCloudId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    warnings?: string[];
  } | null>(null);

  const careerFileRef = useRef<HTMLInputElement>(null);
  const squadFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialTargetClubId) {
      setSelectedClubId(initialTargetClubId);
    }
  }, [initialTargetClubId]);

  const sortedClubs = useMemo(
    () =>
      [...career.clubes].sort(
        (a, b) => a.divisao.localeCompare(b.divisao) || a.nome.localeCompare(b.nome, 'pt-BR')
      ),
    [career.clubes]
  );

  const targetClub: Club = useMemo(
    () => career.clubes.find((c) => c.id === selectedClubId) ?? userClub,
    [career.clubes, selectedClubId, userClub]
  );

  const targetClubPlayers = useMemo(
    () =>
      career.jogadores
        .filter((p) => p.clubId === targetClub.id)
        .sort((a, b) => b.overall - a.overall || a.nome.localeCompare(b.nome, 'pt-BR')),
    [career.jogadores, targetClub.id]
  );

  const [clubLogoDraft, setClubLogoDraft] = useState<string>(targetClub.logoUrl ?? '');
  const [selectedVisualPlayerId, setSelectedVisualPlayerId] = useState<string>(
    targetClubPlayers[0]?.id ?? ''
  );
  const selectedVisualPlayer = useMemo(
    () =>
      targetClubPlayers.find((p) => p.id === selectedVisualPlayerId) ??
      targetClubPlayers[0] ??
      null,
    [targetClubPlayers, selectedVisualPlayerId]
  );
  const [playerPhotoDraft, setPlayerPhotoDraft] = useState<string>(
    selectedVisualPlayer?.photoUrl ?? ''
  );
  const [savingClubLogo, setSavingClubLogo] = useState(false);
  const [savingPlayerPhoto, setSavingPlayerPhoto] = useState(false);

  const debouncedClubLogoPreview = useDebouncedImagePreview(clubLogoDraft);
  const debouncedPlayerPhotoPreview = useDebouncedImagePreview(playerPhotoDraft);

  useEffect(() => {
    setClubLogoDraft(targetClub.logoUrl ?? '');
  }, [targetClub.id, targetClub.logoUrl]);

  useEffect(() => {
    if (selectedVisualPlayer) {
      setPlayerPhotoDraft(selectedVisualPlayer.photoUrl ?? '');
    } else {
      setPlayerPhotoDraft('');
    }
  }, [selectedVisualPlayer?.id, selectedVisualPlayer?.photoUrl]);

  const isTargetCustomized = career.elencosCustomizadosIds.includes(targetClub.id);

  const handleSaveClubLogo = async () => {
    setSavingClubLogo(true);
    try {
      const res = await prepareImageUrlForSave(clubLogoDraft);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text:
            res.error ??
            'URL de escudo inválida. Use um link http:// ou https:// (imagens base64 não são permitidas).',
        });
        return;
      }
      setClubLogoDraft(res.url);
      onUpdateClubLogoUrl(targetClub.id, res.url);
      setFeedback({
        type: 'success',
        text: res.url
          ? res.wasResolved
            ? `Link resolvido e escudo de ${targetClub.nome} salvo na carreira.`
            : `URL do escudo de ${targetClub.nome} salva na carreira.`
          : `Escudo de ${targetClub.nome} restaurado para o modelo vetorial padrão.`,
      });
    } finally {
      setSavingClubLogo(false);
    }
  };

  const handleSavePlayerPhoto = async () => {
    if (!selectedVisualPlayer) return;
    setSavingPlayerPhoto(true);
    try {
      const res = await prepareImageUrlForSave(playerPhotoDraft);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text:
            res.error ??
            'URL de foto inválida. Use um link http:// ou https:// (imagens base64 não são permitidas).',
        });
        return;
      }
      setPlayerPhotoDraft(res.url);
      onUpdatePlayerPhotoUrl(selectedVisualPlayer.id, res.url);
      setFeedback({
        type: 'success',
        text: res.url
          ? res.wasResolved
            ? `Link resolvido automaticamente e foto de ${selectedVisualPlayer.nome} atualizada.`
            : `Foto de ${selectedVisualPlayer.nome} atualizada via URL.`
          : `Foto de ${selectedVisualPlayer.nome} restaurada para o avatar estilizado.`,
      });
    } finally {
      setSavingPlayerPhoto(false);
    }
  };

  const handleExportCareer = () => {
    const content = exportCareerToJson(career);
    const filename = `brazuka-manager-${userClub.id}-${career.temporada.ano}.json`;
    downloadJsonFile(filename, content);
    setFeedback({ type: 'success', text: `Save completo exportado como "${filename}".` });
  };

  const handleCareerFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const res = onImportCareerJson(content);
      setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDownloadClubSquadTemplate = () => {
    const json = exportClubSquadToJson(targetClub, targetClubPlayers);
    const filename = `elenco-${targetClub.id}.json`;
    downloadJsonFile(filename, json);
    setFeedback({
      type: 'success',
      text: `Modelo JSON do elenco de ${targetClub.nome} baixado (${targetClubPlayers.length} jogadores).`,
    });
  };

  const handleLoadCurrentIntoEditor = () => {
    const json = exportClubSquadToJson(targetClub, targetClubPlayers);
    setSquadJsonText(json);
    setFeedback({
      type: 'success',
      text: `Elenco atual de ${targetClub.nome} carregado no editor abaixo para modificação.`,
    });
  };

  const handleSquadTextChange = (text: string) => {
    setSquadJsonText(text);
    const detected = detectClubFromSquadJson(text, career.clubes);
    if (detected && detected.id !== selectedClubId) {
      setSelectedClubId(detected.id);
    }
  };

  const handleSquadFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const detected = detectClubFromSquadJson(content, career.clubes);
      const effectiveClubId = detected?.id ?? targetClub.id;
      if (detected) setSelectedClubId(detected.id);
      setSquadJsonText(content);
      const res = onImportClubSquadJson(effectiveClubId, content);
      setFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.message,
        warnings: res.warnings,
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleApplyPastedSquad = () => {
    if (!squadJsonText.trim()) {
      setFeedback({ type: 'error', text: 'Cole um JSON de elenco ou carregue um arquivo primeiro.' });
      return;
    }
    const detected = detectClubFromSquadJson(squadJsonText, career.clubes);
    const effectiveClubId = detected?.id ?? targetClub.id;
    if (detected) setSelectedClubId(detected.id);
    const res = onImportClubSquadJson(effectiveClubId, squadJsonText);
    setFeedback({
      type: res.ok ? 'success' : 'error',
      text: res.message,
      warnings: res.warnings,
    });
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`px-4 py-3.5 rounded-xl border text-sm ${
            feedback.type === 'error'
              ? 'bg-rose-950/40 border-rose-800/70 text-rose-200'
              : 'bg-emerald-950/35 border-emerald-800/70 text-emerald-200'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-medium">{feedback.text}</p>
              {feedback.warnings && feedback.warnings.length > 0 && (
                <ul className="mt-1.5 text-xs text-amber-300 space-y-0.5 list-disc list-inside">
                  {feedback.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs underline shrink-0 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Career Save Section */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div>
            <h2 className="text-base font-bold text-slate-100">Persistência da Carreira</h2>
            <p className="text-xs text-slate-400 mt-1">
              {isAdmin
                ? 'O progresso é salvo automaticamente no banco de dados (Supabase). Como administrador, você também pode exportar ou importar backups em JSON.'
                : 'O progresso da sua carreira é salvo automaticamente no banco de dados da sua conta.'}
            </p>
          </div>
          <div className="text-xs text-slate-400 font-mono tabular-nums shrink-0 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Último save: {formatDateTimeBR(career.atualizadoEm)}
          </div>
        </div>

        <div className={`grid grid-cols-1 gap-3 ${isAdmin ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2'}`}>
          <button
            type="button"
            disabled={cloudBusy}
            onClick={() => {
              onManualSave();
            }}
            className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
          >
            {cloudBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Salvar Agora
          </button>

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleExportCareer}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-medium text-xs transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                Exportar Carreira JSON
              </button>

              <div>
                <input
                  ref={careerFileRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleCareerFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => careerFileRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-medium text-xs transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-sky-400" />
                  Importar Carreira JSON
                </button>
              </div>
            </>
          )}

          <button
            type="button"
            onClick={onRequestNewGame}
            className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-rose-950/40 hover:bg-rose-950/70 border border-rose-900/70 text-rose-200 font-medium text-xs transition-colors cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            Iniciar Novo Jogo
          </button>
        </div>
      </section>

      {/* Conta & Sincronização na Nuvem (Supabase) */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div>
            <h2 className="text-base font-bold text-slate-100 inline-flex items-center gap-2">
              <Cloud className="w-4 h-4 text-sky-400" />
              Sincronização na Nuvem (Supabase)
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {isAdmin
                ? 'Modo Administrador: salve sua evolução na nuvem e publique a Base Oficial (escudos, fotos, elencos JSON e troféus) para todos os jogadores.'
                : 'Entre na sua conta para salvar e sincronizar a evolução das suas carreiras na nuvem.'}
            </p>
          </div>
          {cloudUser ? (
            <div className="flex items-center gap-2 shrink-0">
              <div className="text-right">
                <div className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
                  <span>{cloudUser.displayName}</span>
                  {isAdmin && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[9px] font-bold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500">{cloudUser.email}</div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-300 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5" />
                Entrar / Criar Conta
              </button>
            </div>
          )}
        </div>

        {cloudUser && (
          <>
            <div className={`grid grid-cols-1 gap-3 ${isAdmin ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2'}`}>
              <button
                type="button"
                disabled={cloudBusy}
                onClick={onSaveCareerCloud}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
              >
                {cloudBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CloudUpload className="w-4 h-4" />
                )}
                Salvar Evolução na Nuvem
              </button>

              {isAdmin ? (
                <>
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={onPublishGlobalDb}
                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 border border-emerald-500/35 text-emerald-300 font-semibold text-xs transition-colors cursor-pointer"
                  >
                    <CloudUpload className="w-4 h-4" />
                    Publicar Base Oficial
                  </button>

                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={onReloadGlobalDb}
                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-100 font-medium text-xs transition-colors cursor-pointer"
                  >
                    <CloudDownload className="w-4 h-4 text-sky-400" />
                    Recarregar Base Oficial
                  </button>

                  <a
                    href="/api/supabase/schema.sql"
                    download="brazuka-manager-supabase-schema.sql"
                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-medium text-xs transition-colors"
                  >
                    <Database className="w-4 h-4 text-slate-400" />
                    Baixar schema.sql
                  </a>
                </>
              ) : (
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={onReloadGlobalDb}
                  className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-100 font-medium text-xs transition-colors cursor-pointer"
                >
                  <CloudDownload className="w-4 h-4 text-sky-400" />
                  Sincronizar Dados do Jogo
                </button>
              )}
            </div>

            {cloudCareers.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <h3 className="text-xs font-semibold text-slate-300">
                  Slots Salvos na Nuvem ({cloudCareers.length})
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {cloudCareers.map((slot) => {
                    const isCurrent = slot.careerId === career.id;
                    const slotClub = career.clubes.find((c) => c.id === slot.clubId);
                    return (
                      <div
                        key={slot.careerId}
                        className={`bg-[#0E131E] border rounded-lg p-3.5 flex items-center justify-between gap-3 ${
                          isCurrent ? 'border-emerald-500/45' : 'border-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {slotClub && <ClubBadge club={slotClub} size="sm" />}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-100 truncate">
                              {slot.clubName} · {slot.seasonYear}
                              {isCurrent ? ' (Atual)' : ''}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              Téc. {slot.managerName} · Série {slot.division} ·{' '}
                              {formatDateBR(slot.currentDate)}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {formatCurrencyBRL(slot.budgetBRL, true)} ·{' '}
                              {formatDateTimeBR(slot.updatedAt)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {confirmDeleteCloudId === slot.careerId ? (
                            <>
                              <button
                                type="button"
                                disabled={cloudBusy}
                                onClick={() => {
                                  setConfirmDeleteCloudId(null);
                                  onDeleteCloudCareer(slot.careerId);
                                }}
                                className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Excluir
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCloudId(null)}
                                className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[11px] cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={cloudBusy}
                                onClick={() => onLoadCloudCareer(slot.careerId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[11px] font-semibold cursor-pointer"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                Carregar
                              </button>
                              <button
                                type="button"
                                disabled={cloudBusy}
                                onClick={() => setConfirmDeleteCloudId(slot.careerId)}
                                aria-label="Excluir slot na nuvem"
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Personalização Visual (Somente Administrador) */}
      {isAdmin && (
      <>
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div>
            <h2 className="text-base font-bold text-slate-100 inline-flex items-center gap-2">
              <Image className="w-4 h-4 text-emerald-400" />
              Personalização Visual — Escudos &amp; Fotos (URL)
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Cole URLs leves (<code className="text-slate-300">https://...</code>), links compartilhados do Google (<code className="text-slate-300">share.google/...</code>) ou Google Drive para exibir escudos reais e fotos dos jogadores. Apenas o endereço final é salvo no banco de dados (Supabase), com fallback automático.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Escudo do Clube (logoUrl) */}
          <div className="bg-[#0E131E] border border-slate-800 rounded-xl p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                Escudo do Clube ({targetClub.nome})
              </span>
              <span className="text-[11px] font-mono text-slate-500">logoUrl</span>
            </div>

            <div className="flex items-center gap-4">
              <ClubBadge
                club={{ ...targetClub, logoUrl: debouncedClubLogoPreview || undefined }}
                size="lg"
              />
              <div className="flex-1 space-y-2">
                <select
                  value={targetClub.id}
                  onChange={(e) => setSelectedClubId(e.target.value)}
                  aria-label="Selecionar clube para editar escudo"
                  className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  {sortedClubs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome} ({c.sigla} · Série {c.divisao}){c.logoUrl ? ' ✓' : ''}
                    </option>
                  ))}
                </select>
                <input
                  type="url"
                  value={clubLogoDraft}
                  onChange={(e) => setClubLogoDraft(e.target.value)}
                  placeholder="https://... ou https://share.google/..."
                  className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              {targetClub.logoUrl && (
                <button
                  type="button"
                  disabled={savingClubLogo}
                  onClick={() => {
                    setClubLogoDraft('');
                    onUpdateClubLogoUrl(targetClub.id, '');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-slate-300 cursor-pointer"
                >
                  Restaurar Padrão
                </button>
              )}
              <button
                type="button"
                disabled={savingClubLogo}
                onClick={handleSaveClubLogo}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                {savingClubLogo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {savingClubLogo ? 'Resolvendo...' : 'Salvar Escudo'}
              </button>
            </div>
          </div>

          {/* Foto do Jogador (photoUrl) */}
          <div className="bg-[#0E131E] border border-slate-800 rounded-xl p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-emerald-400" />
                Foto de Jogador ({targetClub.sigla})
              </span>
              <span className="text-[11px] font-mono text-slate-500">photoUrl</span>
            </div>

            {selectedVisualPlayer ? (
              <>
                <div className="flex items-center gap-4">
                  <PlayerAvatar
                    player={{
                      ...selectedVisualPlayer,
                      photoUrl: debouncedPlayerPhotoPreview || undefined,
                    }}
                    club={targetClub}
                    size="lg"
                  />
                  <div className="flex-1 space-y-2">
                    <select
                      value={selectedVisualPlayer.id}
                      onChange={(e) => setSelectedVisualPlayerId(e.target.value)}
                      aria-label="Selecionar jogador para editar foto"
                      className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      {targetClubPlayers.map((p) => (
                        <option key={p.id} value={p.id}>
                          #{p.numeroCamisa} {p.nome} ({p.posicao} · OVR {p.overall})
                          {p.photoUrl ? ' ✓' : ''}
                        </option>
                      ))}
                    </select>
                    <input
                      type="url"
                      value={playerPhotoDraft}
                      onChange={(e) => setPlayerPhotoDraft(e.target.value)}
                      placeholder="https://... ou https://share.google/..."
                      className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  {selectedVisualPlayer.photoUrl && (
                    <button
                      type="button"
                      disabled={savingPlayerPhoto}
                      onClick={() => {
                        setPlayerPhotoDraft('');
                        onUpdatePlayerPhotoUrl(selectedVisualPlayer.id, '');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-slate-300 cursor-pointer"
                    >
                      Restaurar Avatar
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingPlayerPhoto}
                    onClick={handleSavePlayerPhoto}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-xs cursor-pointer"
                  >
                    {savingPlayerPhoto ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    {savingPlayerPhoto ? 'Resolvendo...' : 'Salvar Foto'}
                  </button>
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-500 py-4 text-center">
                Nenhum jogador disponível neste clube.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* External Squad JSON Replacement Studio */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div>
            <h2 className="text-base font-bold text-slate-100">
              Importar / Substituir Elenco via JSON
            </h2>
            <p className="text-xs text-slate-400 mt-1 max-w-2xl">
              Substitua o elenco gerado de qualquer um dos 40 clubes por jogadores reais ou personalizados. Campos como overall, valor de mercado e salário são calculados automaticamente se omitidos.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
            {career.elencosCustomizadosIds.length} clube(s) customizado(s)
          </span>
        </div>

        {/* Target Club Selector */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-6">
            <label htmlFor="target-club-select" className="block text-xs text-slate-400 mb-1.5">
              Clube de destino
            </label>
            <div className="flex items-center gap-3">
              <ClubBadge club={targetClub} size="md" />
              <select
                id="target-club-select"
                value={targetClub.id}
                onChange={(e) => setSelectedClubId(e.target.value)}
                className="flex-1 bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                <optgroup label="Brasileirão Série A">
                  {sortedClubs
                    .filter((c) => c.divisao === 'A')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome} ({c.sigla} - {c.estado})
                        {career.elencosCustomizadosIds.includes(c.id) ? ' ★ Custom' : ''}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Brasileirão Série B">
                  {sortedClubs
                    .filter((c) => c.divisao === 'B')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome} ({c.sigla} - {c.estado})
                        {career.elencosCustomizadosIds.includes(c.id) ? ' ★ Custom' : ''}
                      </option>
                    ))}
                </optgroup>
              </select>
            </div>
          </div>

          <div className="md:col-span-6 flex flex-wrap items-center md:justify-end gap-2 pt-2 md:pt-5">
            <button
              type="button"
              onClick={handleDownloadClubSquadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-400" />
              Baixar Modelo JSON
            </button>
            <button
              type="button"
              onClick={handleLoadCurrentIntoEditor}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5 text-sky-400" />
              Editar Elenco Atual
            </button>
            <input
              ref={squadFileRef}
              type="file"
              accept="application/json,.json"
              onChange={handleSquadFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => squadFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Enviar Arquivo JSON
            </button>
          </div>
        </div>

        {/* JSON Paste Area */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="squad-json-textarea" className="text-slate-400">
              Cole o JSON do clube para <strong>{targetClub.nome}</strong> (se <code className="text-slate-300">"id"</code> ou <code className="text-slate-300">"shortName"</code> estiver presente, o clube é detectado automaticamente)
            </label>
            {isTargetCustomized && (
              <button
                type="button"
                onClick={() => {
                  onRegenerateClubSquad(targetClub.id);
                  setFeedback({
                    type: 'success',
                    text: `Elenco de ${targetClub.nome} restaurado com 24 jogadores gerados pelo motor.`,
                  });
                }}
                className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 cursor-pointer shrink-0 ml-2"
              >
                <RotateCcw className="w-3 h-3" />
                Regenerar elenco padrão
              </button>
            )}
          </div>
          <textarea
            id="squad-json-textarea"
            rows={11}
            value={squadJsonText}
            onChange={(e) => handleSquadTextChange(e.target.value)}
            placeholder={`{\n  "id": "${targetClub.id}",\n  "name": "${targetClub.nomeCompleto}",\n  "shortName": "${targetClub.sigla}",\n  "state": "${targetClub.estado}",\n  "division": "${targetClub.divisao}",\n  "reputation": ${targetClub.reputacao},\n  "stadium": "${targetClub.estadio}",\n  "capacity": ${targetClub.capacidade},\n  "squadValueEUR": 120000000,\n  "players": [\n    { "shirtNumber": 1, "name": "Carlos Miguel", "position": "GOL", "detailedPosition": "Goleiro", "age": 28, "nationality": ["Brasil"], "contractUntil": 2030, "marketValueEUR": 10000000, "overall": 81 }\n  ]\n}`}
            className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg p-3.5 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
          />
          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <span className="text-xs text-slate-500">
              Posições válidas: <code className="text-slate-300">GOL</code>,{' '}
              <code className="text-slate-300">ZAG</code>,{' '}
              <code className="text-slate-300">LAT</code>,{' '}
              <code className="text-slate-300">MEI</code>,{' '}
              <code className="text-slate-300">ATA</code> · <code className="text-slate-300">marketValueEUR</code> convertido automaticamente para R$.
            </span>
            <button
              type="button"
              onClick={handleApplyPastedSquad}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
            >
              Aplicar JSON em {targetClub.nome}
            </button>
          </div>
        </div>
      </section>
      </>
      )}
    </div>
  );
}
