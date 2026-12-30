import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  Cloud,
  Compass,
  Database,
  FolderOpen,
  Loader2,
  LogOut,
  Play,
  Search,
  Shield,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { CareerSave, Club, Division, GameDifficulty, SponsorOffer } from '../types';
import { INITIAL_CLUBS } from '../data/clubs';
import { formatCurrencyBRL, formatDateBR, formatDateTimeBR, formatNumberBR } from '../engine/formatters';
import { generateInitialSponsorOffers } from '../engine/sponsorshipEngine';
import { CloudCareerSummary, CloudUser } from '../services/cloudSync';
import { ClubBadge } from './ClubBadge';
import { PreGameTutorialBanner } from './OnboardingTutorial';
import { editableClubToRuntimeClub, SeasonDataPack } from '../engine/dataPackEngine';

interface NewGameScreenProps {
  existingSave: CareerSave | null;
  seasonPacks: SeasonDataPack[];
  selectedPackId: string;
  onSelectPackId: (packId: string) => void;
  customDbCount: number;
  customClubLogos: Record<string, string>;
  cloudUser: CloudUser | null;
  cloudCareers: CloudCareerSummary[];
  cloudBusy: boolean;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onLoadCloudCareer: (careerId: string) => void;
  onDeleteCloudCareer: (careerId: string) => void;
  onOpenDatabaseEditor: () => void;
  onContinueCareer: () => void;
  onStartNewCareer: (
    managerName: string,
    clubId: string,
    difficulty: GameDifficulty,
    selectedSponsor: SponsorOffer,
    packId?: string
  ) => void;
  onImportCareerJson: (rawJson: string) => { ok: boolean; message: string };
  showTutorialStep1?: boolean;
  onDismissTutorial?: () => void;
  onRestartTutorial?: () => void;
}

export function NewGameScreen({
  existingSave,
  seasonPacks,
  selectedPackId,
  onSelectPackId,
  customDbCount,
  customClubLogos,
  cloudUser,
  cloudCareers,
  cloudBusy,
  onOpenAuth,
  onSignOut,
  onLoadCloudCareer,
  onDeleteCloudCareer,
  onOpenDatabaseEditor,
  onContinueCareer,
  onStartNewCareer,
  onImportCareerJson,
  showTutorialStep1 = false,
  onDismissTutorial,
  onRestartTutorial,
}: NewGameScreenProps) {
  const [managerName, setManagerName] = useState(
    () => cloudUser?.displayName?.trim() || 'Carlos Alberto'
  );
  const [difficulty, setDifficulty] = useState<GameDifficulty>('FACIL');
  const [divisionFilter, setDivisionFilter] = useState<'ALL' | Division>('A');
  const [stateFilter, setStateFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClubId, setSelectedClubId] = useState<string>(INITIAL_CLUBS[0].id);
  const [selectedSponsorId, setSelectedSponsorId] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [preGameTutorialVisible, setPreGameTutorialVisible] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isTutorialShown = preGameTutorialVisible || showTutorialStep1;

  const activePack = useMemo(
    () => seasonPacks.find((p) => p.id === selectedPackId) ?? seasonPacks[0],
    [seasonPacks, selectedPackId]
  );

  const clubsWithCustomLogos = useMemo(() => {
    if (activePack) {
      const playable = activePack.clubs
        .filter((c) => !c.ehClubeAuxiliar)
        .map((rec) => {
          const rt = editableClubToRuntimeClub(rec);
          const fallbackLogo = customClubLogos[rec.id];
          if (!rt.escudoUrl && !rt.logoUrl && fallbackLogo) {
            return { ...rt, escudoUrl: fallbackLogo, logoUrl: fallbackLogo };
          }
          return rt;
        });
      if (playable.length > 0) return playable;
    }
    return INITIAL_CLUBS.map((club) =>
      customClubLogos[club.id]
        ? { ...club, escudoUrl: customClubLogos[club.id], logoUrl: customClubLogos[club.id] }
        : club
    );
  }, [activePack, customClubLogos]);

  const availableStates = useMemo(() => {
    const states = Array.from(new Set(clubsWithCustomLogos.map((c) => c.estado))).sort();
    return states;
  }, [clubsWithCustomLogos]);

  const filteredClubs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clubsWithCustomLogos.filter((club) => {
      if (divisionFilter !== 'ALL' && club.divisao !== divisionFilter) return false;
      if (stateFilter !== 'ALL' && club.estado !== stateFilter) return false;
      if (q) {
        return (
          club.nome.toLowerCase().includes(q) ||
          club.nomeCompleto.toLowerCase().includes(q) ||
          club.sigla.toLowerCase().includes(q) ||
          club.cidade.toLowerCase().includes(q) ||
          club.estado.toLowerCase().includes(q)
        );
      }
      return true;
    }).sort((a, b) => b.reputacao - a.reputacao);
  }, [clubsWithCustomLogos, divisionFilter, stateFilter, searchQuery]);

  const selectedClub: Club = useMemo(() => {
    return clubsWithCustomLogos.find((c) => c.id === selectedClubId) ?? clubsWithCustomLogos[0];
  }, [clubsWithCustomLogos, selectedClubId]);

  const sponsorOffers = useMemo(
    () => generateInitialSponsorOffers(selectedClub, difficulty),
    [selectedClub, difficulty]
  );

  const selectedSponsor: SponsorOffer = useMemo(() => {
    return sponsorOffers.find((o) => o.id === selectedSponsorId) ?? sponsorOffers[0];
  }, [sponsorOffers, selectedSponsorId]);

  const existingClub = useMemo(() => {
    if (!existingSave) return null;
    return existingSave.clubes.find((c) => c.id === existingSave.clubIdUsuario) ?? null;
  }, [existingSave]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const res = onImportCareerJson(content);
      setImportFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = managerName.trim();
    if (!cleaned || !selectedSponsor) return;
    onStartNewCareer(cleaned, selectedClub.id, difficulty, selectedSponsor, activePack?.id);
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-800/80 bg-[#0E131E]/95 sticky top-0 z-30 backdrop-blur-sm">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap min-w-0">
            <img
              src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
              alt="Brazuka Manager"
              className="w-11 h-11 object-contain shrink-0 drop-shadow-sm"
            />
            <span className="font-display font-bold text-base sm:text-lg tracking-tight text-slate-100 truncate">
              Brazuka Manager
            </span>
          </div>

          <div className="hidden md:flex items-center gap-6 text-xs text-slate-400">
            <span>40 Clubes</span>
            <span aria-hidden="true">·</span>
            <span>Séries A e B</span>
            <span aria-hidden="true">·</span>
            <span>960 Jogadores Gerados</span>
            <span aria-hidden="true">·</span>
            <span>Salvamento Automático na Nuvem</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {cloudUser ? (
              <div className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg bg-[#121824] border border-slate-700/80 text-xs text-slate-200 max-w-[155px] sm:max-w-[220px]">
                <Cloud className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">{cloudUser.displayName}</span>
                {cloudUser.isAdmin && (
                  <span className="px-1 py-0.5 rounded bg-amber-500/20 text-[10px] font-bold uppercase text-amber-300 shrink-0">
                    Admin
                  </span>
                )}
                <button
                  type="button"
                  onClick={onSignOut}
                  title="Sair da conta"
                  aria-label="Sair da conta"
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md text-slate-300 hover:text-rose-300 hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-sky-300 bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/35 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Entrar</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenDatabaseEditor}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg text-xs font-semibold text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5 shrink-0" />
              <span>
                Editor<span className="hidden sm:inline"> de Dados</span>
              </span>
              {customDbCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 font-mono text-[10px] font-bold leading-none">
                  {customDbCount}
                </span>
              )}
            </button>
            {cloudUser?.isAdmin && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg text-xs font-medium text-slate-200 bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-slate-400" />
                  <span className="hidden xs:inline">
                    Importar<span className="hidden md:inline"> JSON</span>
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {isTutorialShown && (
          <PreGameTutorialBanner
            selectedClub={selectedClub}
            onDismiss={() => {
              setPreGameTutorialVisible(false);
              onDismissTutorial?.();
            }}
          />
        )}

        {importFeedback && (
          <div
            role="status"
            className={`mb-6 px-4 py-3 rounded-lg border text-sm flex items-center justify-between ${
              importFeedback.type === 'error'
                ? 'bg-rose-950/40 border-rose-800/70 text-rose-200'
                : 'bg-emerald-950/40 border-emerald-800/70 text-emerald-200'
            }`}
          >
            <span>{importFeedback.text}</span>
            <button
              type="button"
              onClick={() => setImportFeedback(null)}
              className="min-h-[40px] px-2 text-xs underline ml-4 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Existing Career Banner */}
        {existingSave && existingClub && (
          <section className="mb-8 bg-[#121824] border border-slate-800 rounded-xl p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <ClubBadge club={existingClub} size="lg" />
              <div>
                <p className="text-xs font-medium text-emerald-400 mb-0.5">Carreira Salva Encontrada</p>
                <h2 className="text-lg font-bold text-slate-100">
                  {existingClub.nome} — Técnico {existingSave.nomeTecnico}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1 tabular-nums">
                  <span>Série {existingClub.divisao}</span>
                  <span aria-hidden="true">·</span>
                  <span>Temporada {existingSave.temporada.ano}</span>
                  <span aria-hidden="true">·</span>
                  <span>Data: {formatDateBR(existingSave.temporada.dataAtual)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Caixa: {formatCurrencyBRL(existingClub.orcamentoAtual, true)}</span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onContinueCareer}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Continuar Carreira
            </button>
          </section>
        )}

        {/* Cloud Careers List when signed in */}
        {cloudUser && cloudCareers.length > 0 && (
          <section className="mb-8 bg-[#121824] border border-sky-500/30 rounded-xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Cloud className="w-4 h-4 text-sky-400 shrink-0" />
                <h2 className="text-sm font-bold text-slate-100">
                  Suas Carreiras na Nuvem ({cloudCareers.length})
                </h2>
              </div>
              <span className="text-xs text-slate-400 truncate">{cloudUser.email}</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {cloudCareers.map((item) => {
                const clubInfo = clubsWithCustomLogos.find((c) => c.id === item.clubId);
                return (
                  <div
                    key={item.careerId}
                    className="bg-[#0E131E] border border-slate-800 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {clubInfo && <ClubBadge club={clubInfo} size="md" />}
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-100 truncate">
                          {item.clubName} · {item.seasonYear}
                        </div>
                        <div className="text-xs text-slate-300 truncate">
                          Téc. {item.managerName} · Série {item.division} · {formatDateBR(item.currentDate)}
                        </div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                          Caixa {formatCurrencyBRL(item.budgetBRL, true)} · {formatDateTimeBR(item.updatedAt)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 shrink-0">
                      {confirmDeleteId === item.careerId ? (
                        <>
                          <button
                            type="button"
                            disabled={cloudBusy}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDeleteCloudCareer(item.careerId);
                            }}
                            className="min-h-[40px] px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[40px] px-3 py-1.5 rounded-md bg-slate-800 text-slate-200 text-xs cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={cloudBusy}
                            onClick={() => onLoadCloudCareer(item.careerId)}
                            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer"
                          >
                            {cloudBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                            )}
                            Carregar
                          </button>
                          <button
                            type="button"
                            disabled={cloudBusy}
                            onClick={() => setConfirmDeleteId(item.careerId)}
                            aria-label={`Excluir carreira com ${item.clubName}`}
                            className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-md text-slate-300 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Intro Heading */}
        <div className="mb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-100">
              Nova Carreira de Treinador
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl">
              Defina seu nome na área técnica e escolha um dos 40 clubes das Séries A e B do futebol brasileiro.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300 tabular-nums">
            {!isTutorialShown && (
              <button
                type="button"
                onClick={() => {
                  setPreGameTutorialVisible(true);
                  onRestartTutorial?.();
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#121824] hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium transition-colors cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Guia rápido
              </button>
            )}
            <button
              type="button"
              onClick={onOpenDatabaseEditor}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#121824] hover:bg-slate-800 border border-emerald-500/35 text-emerald-300 font-semibold transition-colors cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Editor de Dados (Clubes, Elencos, Escudos &amp; Troféus)
              </span>
            </button>
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <FolderOpen className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              Exibindo {filteredClubs.length} de {clubsWithCustomLogos.length} clubes
            </span>
          </div>
        </div>

        {/* Season Data Pack Picker */}
        {seasonPacks.length > 0 && (
          <div className="mb-5 bg-[#121824] border border-slate-800 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Database className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  Pacote de Temporada para esta Carreira
                </div>
                <div className="text-[11px] text-slate-400">
                  Novas carreiras usam o pacote escolhido abaixo; carreiras antigas ficam fixadas no pacote original.
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <select
                value={activePack?.id ?? ''}
                onChange={(e) => onSelectPackId(e.target.value)}
                aria-label="Escolher pacote de temporada"
                className="min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-100 cursor-pointer"
              >
                {seasonPacks.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · v{p.version} ({p.clubs.length} clubes)
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Main 12-col Split: Club Browser (8 cols) + Selected Club Dossier & Start Form (4 cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Filters + Club Grid */}
          <div className="lg:col-span-8 space-y-4">
            {/* Filter Toolbar */}
            <div className="bg-[#121824] border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div
                role="group"
                aria-label="Filtrar por divisão"
                className="grid grid-cols-3 sm:flex items-center gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800/80 w-full sm:w-auto shrink-0"
              >
                {(
                  [
                    { id: 'A', label: 'Série A (20)' },
                    { id: 'B', label: 'Série B (20)' },
                    { id: 'ALL', label: 'Todos (40)' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={divisionFilter === tab.id}
                    onClick={() => setDivisionFilter(tab.id)}
                    className={`min-h-[42px] sm:min-h-[36px] px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap text-center cursor-pointer ${
                      divisionFilter === tab.id
                        ? 'bg-slate-800 text-slate-100'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Buscar clube, cidade ou sigla"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar clube, cidade ou sigla..."
                  className="min-h-[44px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500/70"
                />
              </div>

              <select
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                aria-label="Filtrar por estado"
                className="min-h-[44px] bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500/70 shrink-0 cursor-pointer"
              >
                <option value="ALL">Todos os Estados</option>
                {availableStates.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf}
                  </option>
                ))}
              </select>
            </div>

            {/* Clubs List Grid */}
            {filteredClubs.length === 0 ? (
              <div className="bg-[#121824] border border-slate-800 rounded-xl p-10 text-center">
                <p className="text-sm text-slate-300 font-medium">Nenhum clube encontrado com esses filtros.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStateFilter('ALL');
                    setDivisionFilter('ALL');
                  }}
                  className="mt-3 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                >
                  Limpar Filtros
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredClubs.map((club) => {
                  const isSelected = club.id === selectedClub.id;
                  return (
                    <button
                      key={club.id}
                      type="button"
                      onClick={() => setSelectedClubId(club.id)}
                      className={`text-left rounded-xl p-3.5 border transition-colors flex items-center gap-3.5 cursor-pointer ${
                        isSelected
                          ? 'bg-[#182234] border-emerald-500/80 ring-1 ring-emerald-500/30'
                          : 'bg-[#121824] border-slate-800/90 hover:border-slate-700 hover:bg-[#151D2B]'
                      }`}
                    >
                      <ClubBadge club={club} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-slate-100 truncate">
                            {club.nome}
                          </span>
                          <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums shrink-0">
                            Reputação {club.reputacao}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5 truncate">
                          <span>Série {club.divisao}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {club.cidade}/{club.estado}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs mt-1.5 pt-1.5 border-t border-slate-800/70 tabular-nums">
                          <span className="text-slate-400 truncate pr-2">{club.estadio}</span>
                          <span className="font-mono text-slate-200 shrink-0">
                            {formatCurrencyBRL(club.orcamentoInicial, true)}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Manager Form & Selected Club Dossier */}
          <aside className="lg:col-span-4 lg:sticky lg:top-24">
            <form
              onSubmit={handleSubmit}
              className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden"
            >
              {/* Selected Club Header */}
              <div className="p-6 border-b border-slate-800/80 bg-[#151D2C]">
                <div className="flex items-center gap-4">
                  <ClubBadge club={selectedClub} size="xl" />
                  <div className="min-w-0">
                    <div className="text-xs text-slate-400 flex items-center gap-1.5">
                      <span>Série {selectedClub.divisao}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {selectedClub.cidade}, {selectedClub.estado}
                      </span>
                    </div>
                    <h2 className="text-xl font-bold text-slate-100 mt-0.5 leading-tight">
                      {selectedClub.nome}
                    </h2>
                    <p className="text-xs text-slate-400 mt-1 truncate">{selectedClub.nomeCompleto}</p>
                  </div>
                </div>
              </div>

              {/* Club Profile Stats */}
              <div className="p-6 space-y-5">
                <div className="grid grid-cols-2 gap-4 pb-5 border-b border-slate-800/80">
                  <div>
                    <div className="text-xs text-slate-400">Orçamento Inicial</div>
                    <div className="font-mono text-base font-semibold text-emerald-400 mt-0.5 tabular-nums">
                      {formatCurrencyBRL(
                        Math.round(selectedClub.orcamentoInicial * (difficulty === 'DIFICIL' ? 0.85 : 1.2)),
                        true
                      )}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {difficulty === 'DIFICIL' ? '-15% (Nível Difícil)' : '+20% (Nível Fácil)'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Reputação Nacional</div>
                    <div className="font-mono text-base font-semibold text-slate-100 mt-0.5 tabular-nums">
                      {selectedClub.reputacao} / 100
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full mt-1.5 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${selectedClub.reputacao}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-3 text-sm pb-5 border-b border-slate-800/80">
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-slate-400 flex items-center gap-1.5 shrink-0">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      Estádio
                    </span>
                    <span className="text-slate-200 text-right font-medium">{selectedClub.estadio}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-400">Capacidade</span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {formatNumberBR(selectedClub.capacidade)} lugares
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-400">Esquema Base</span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {selectedClub.tatica.formacao} · {selectedClub.tatica.mentalidade}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-slate-400 flex items-center gap-1.5 shrink-0">
                      <Shield className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      Meta da Diretoria
                    </span>
                    <span className="text-slate-200 text-right">{selectedClub.expectativaDiretoria}</span>
                  </div>
                </div>

                {/* Difficulty Selector */}
                <div>
                  <span className="block text-xs font-medium text-slate-200 mb-2">
                    Nível do Jogo
                  </span>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Nível de dificuldade">
                    <button
                      type="button"
                      aria-pressed={difficulty === 'FACIL'}
                      onClick={() => setDifficulty('FACIL')}
                      className={`min-h-[48px] p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        difficulty === 'FACIL'
                          ? 'bg-emerald-500/15 border-emerald-500/70 text-emerald-200'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold">Fácil</div>
                      <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                        +20% caixa · Mercado mais flexível
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-pressed={difficulty === 'DIFICIL'}
                      onClick={() => setDifficulty('DIFICIL')}
                      className={`min-h-[48px] p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        difficulty === 'DIFICIL'
                          ? 'bg-rose-500/15 border-rose-500/70 text-rose-200'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold">Difícil</div>
                      <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                        -15% caixa · IA e diretoria exigentes
                      </div>
                    </button>
                  </div>
                </div>

                {/* Master Sponsor Picker (4 proposals based on club reputation) */}
                <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                      <Briefcase className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      Patrocínio Master (4 propostas)
                    </span>
                    <span className="text-xs font-mono text-slate-400 tabular-nums">
                      Reputação {selectedClub.reputacao}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-snug">
                    Escolha seu patrocinador inicial. Você poderá renovar ou trocar se surgir proposta melhor.
                  </p>
                  <div className="space-y-2">
                    {sponsorOffers.map((offer) => {
                      const active = selectedSponsor?.id === offer.id;
                      return (
                        <button
                          key={offer.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedSponsorId(offer.id)}
                          className={`w-full text-left rounded-lg border p-3 transition-colors cursor-pointer ${
                            active
                              ? 'bg-emerald-500/10 border-emerald-500/75 ring-1 ring-emerald-500/25'
                              : 'bg-[#0B0F17] border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-7 h-7 rounded-md flex items-center justify-center font-mono text-[11px] font-bold text-slate-950 shrink-0"
                                style={{ backgroundColor: offer.corMarca }}
                              >
                                {offer.sigla}
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-100 truncate flex items-center gap-1.5">
                                  <span>{offer.empresa}</span>
                                  {active && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />}
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {offer.setorLabel} · {offer.duracaoAnos}{' '}
                                  {offer.duracaoAnos === 1 ? 'ano' : 'anos'}
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                                {formatCurrencyBRL(offer.valorAnualBRL, true)}/ano
                              </div>
                              <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                                {formatCurrencyBRL(offer.valorMensalBRL, true)}/mês
                              </div>
                            </div>
                          </div>
                          <div className="mt-2 pt-1.5 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-300 font-mono tabular-nums">
                            <span>Luvas {formatCurrencyBRL(offer.luvasAssinaturaBRL, true)}</span>
                            <span>Bônus título {formatCurrencyBRL(offer.bonusTituloBRL, true)}</span>
                            <span className="text-slate-400">
                              Multa {formatCurrencyBRL(offer.multaRescisoriaBRL, true)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Manager Name Input */}
                <div>
                  <label htmlFor="manager-name" className="block text-xs font-medium text-slate-200 mb-2">
                    Nome do Técnico
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="manager-name"
                      type="text"
                      required
                      maxLength={36}
                      value={managerName}
                      onChange={(e) => setManagerName(e.target.value)}
                      placeholder="Ex: Abel Ferreira, Dorival Júnior..."
                      className="min-h-[44px] w-full bg-[#0B0F17] border border-slate-700 rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <p className="text-xs text-slate-400 mt-2">
                    Serão gerados automaticamente 24 jogadores por clube (960 no total) e o calendário completo de 38 rodadas.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={!managerName.trim()}
                  className="min-h-[48px] w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
                >
                  Assumir o {selectedClub.nome}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </form>
          </aside>
        </div>
      </main>
    </div>
  );
}
