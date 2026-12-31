import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Dumbbell,
  GraduationCap,
  Minus,
  Trash2,
  Users,
} from 'lucide-react';
import { usePersistedState } from '../../utils/uiPersistence';
import { CareerSave, Club, Player, TrainingFocus, YouthProspect } from '../../types';
import {
  TRAINING_FOCUS_ORDER,
  TRAINING_FOCUS_PROFILES,
  getLoanDestinationsForPlayer,
  getLoanRecallBreakFeeBRL,
  getPlayerDevelopmentTrend,
  getPlayerMinutesPlayed,
  getScoutedPotentialRange,
} from '../../engine/developmentEngine';
import { getTransferWindowStatus } from '../../engine/transferWindow';
import { formatCurrencyBRL, formatDateBR } from '../../engine/formatters';
import { ScrollableTabs } from '../ScrollableTabs';
import { EmptyStateCard } from '../EmptyStateCard';
import { AcronymLegend, GlossaryTerm } from '../GlossaryTerm';
import { PlayerAvatar } from '../PlayerAvatar';
import { ClubBadge } from '../ClubBadge';

interface TrainingBaseViewProps {
  career: CareerSave;
  userClub: Club;
  onChangeTrainingFocus: (focus: TrainingFocus) => void;
  onPromoteYouthProspect: (prospectId: string) => void;
  onReleaseYouthProspect: (prospectId: string) => void;
  onLoanOutPlayer: (playerId: string, destinationClubId: string, wageCoveragePct: number) => void;
  onRecallLoanedPlayer: (playerId: string) => void;
  onNavigateToSquad: () => void;
}

type TrainingSubTab = 'weekly' | 'evolution' | 'academy';
type EvolutionFilter = 'ALL' | 'RISING' | 'DECLINING' | 'YOUTH' | 'VETERANS' | 'ACADEMY';
type EvolutionSort = 'DELTA' | 'OVR' | 'AGE' | 'MINUTES';

const TRAINING_TABS: readonly TrainingSubTab[] = ['weekly', 'evolution', 'academy'];

function formatSigned(value: number, suffix = ''): string {
  if (value > 0) return `+${value}${suffix}`;
  if (value < 0) return `${value}${suffix}`;
  return `0${suffix}`;
}

export function TrainingBaseView({
  career,
  userClub,
  onChangeTrainingFocus,
  onPromoteYouthProspect,
  onReleaseYouthProspect,
  onLoanOutPlayer,
  onRecallLoanedPlayer,
  onNavigateToSquad,
}: TrainingBaseViewProps) {
  const [activeTab, setActiveTab] = usePersistedState<TrainingSubTab>(
    'training_tab',
    'weekly',
    TRAINING_TABS
  );
  const [evolutionFilter, setEvolutionFilter] = useState<EvolutionFilter>('ALL');
  const [evolutionSort, setEvolutionSort] = useState<EvolutionSort>('DELTA');
  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(null);
  const [loanPickerPlayerId, setLoanPickerPlayerId] = useState<string | null>(null);
  const [confirmReleaseId, setConfirmReleaseId] = useState<string | null>(null);
  const [confirmRecallId, setConfirmRecallId] = useState<string | null>(null);

  const windowStatus = useMemo(
    () => getTransferWindowStatus(career.temporada.dataAtual),
    [career.temporada.dataAtual]
  );

  const clubById = useMemo(
    () => new Map(career.clubes.map((c) => [c.id, c])),
    [career.clubes]
  );

  const trainingState = career.treino ?? {
    focoSemanal: 'TECNICO' as TrainingFocus,
    ultimaSemanaProcessada: career.temporada.dataAtual,
    historicoRecente: [],
  };
  const lastProcessedDate =
    trainingState.ultimaSemanaProcessada ?? career.temporada.dataAtual;
  const recentReports = trainingState.historicoRecente ?? [];
  const activeFocusProfile = TRAINING_FOCUS_PROFILES[trainingState.focoSemanal];

  const squadPlayers = useMemo(
    () => career.jogadores.filter((p) => p.clubId === userClub.id),
    [career.jogadores, userClub.id]
  );

  const loanedOutPlayers = useMemo(
    () =>
      career.jogadores.filter(
        (p) => p.emprestimo?.clubeOrigemId === userClub.id && p.clubId !== userClub.id
      ),
    [career.jogadores, userClub.id]
  );

  const allManagedPlayers = useMemo(
    () => [...squadPlayers, ...loanedOutPlayers],
    [squadPlayers, loanedOutPlayers]
  );

  const youthProspects = useMemo<YouthProspect[]>(
    () => career.baseJogadores ?? [],
    [career.baseJogadores]
  );

  const loanEligiblePlayers = useMemo(
    () =>
      squadPlayers
        .filter((p) => p.idade <= 23 && !p.emprestimo)
        .sort((a, b) => a.idade - b.idade || b.potencial - a.potencial),
    [squadPlayers]
  );

  const summaryMetrics = useMemo(() => {
    const avgEnergy =
      squadPlayers.length > 0
        ? Math.round(
            squadPlayers.reduce((sum, p) => sum + p.atributos.energia, 0) / squadPlayers.length
          )
        : 0;
    const avgMorale =
      squadPlayers.length > 0
        ? Math.round(
            squadPlayers.reduce((sum, p) => sum + p.atributos.moral, 0) / squadPlayers.length
          )
        : 0;
    const evolvedSeasonCount = allManagedPlayers.filter(
      (p) => (p.evolucaoTemporada ?? 0) > 0
    ).length;
    const declinedSeasonCount = allManagedPlayers.filter(
      (p) => (p.evolucaoTemporada ?? 0) < 0
    ).length;

    return {
      avgEnergy,
      avgMorale,
      evolvedSeasonCount,
      declinedSeasonCount,
    };
  }, [squadPlayers, allManagedPlayers]);

  const filteredEvolutionPlayers = useMemo(() => {
    const filtered = allManagedPlayers.filter((p) => {
      const trend = getPlayerDevelopmentTrend(p);
      const delta = p.evolucaoTemporada ?? 0;
      if (evolutionFilter === 'RISING') return delta > 0 || trend === 'SUBINDO';
      if (evolutionFilter === 'DECLINING') return delta < 0 || trend === 'DECLINIO';
      if (evolutionFilter === 'YOUTH') return p.idade <= 23;
      if (evolutionFilter === 'VETERANS') return p.idade >= 31;
      if (evolutionFilter === 'ACADEMY') return Boolean(p.ehBaseOuCoringa);
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (evolutionSort === 'DELTA') {
        const diff = (b.evolucaoTemporada ?? 0) - (a.evolucaoTemporada ?? 0);
        if (diff !== 0) return diff;
        return b.overall - a.overall;
      }
      if (evolutionSort === 'OVR') return b.overall - a.overall || a.idade - b.idade;
      if (evolutionSort === 'AGE') return a.idade - b.idade || b.overall - a.overall;
      return getPlayerMinutesPlayed(b) - getPlayerMinutesPlayed(a) || b.overall - a.overall;
    });
  }, [allManagedPlayers, evolutionFilter, evolutionSort]);

  const loanPickerPlayer = useMemo(
    () => loanEligiblePlayers.find((p) => p.id === loanPickerPlayerId) ?? null,
    [loanEligiblePlayers, loanPickerPlayerId]
  );

  const loanOptions = useMemo(() => {
    if (!loanPickerPlayer) return [];
    return getLoanDestinationsForPlayer(career, loanPickerPlayer);
  }, [career, loanPickerPlayer]);

  return (
    <div className="space-y-5">
      {/* Resumo superior compacto */}
      <div className="bg-[#121824] border border-slate-800/80 rounded-xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs text-slate-400 truncate">
              Centro de Treinamento &amp; Base · {userClub.nome}
            </div>
            <h2 className="mt-1 text-lg sm:text-xl font-bold text-white tracking-tight">
              Foco ativo: <span className="text-emerald-400">{activeFocusProfile.label}</span>
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-400">
              {activeFocusProfile.resumo}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
            <div className="bg-[#0D121C] border border-slate-800/80 rounded-lg px-3 py-2">
              <p className="text-[11px] text-slate-400">
                <GlossaryTerm term="ENE" /> / <GlossaryTerm term="MOR" /> média
              </p>
              <p className="mt-0.5 text-sm font-bold text-white tabular-nums">
                {summaryMetrics.avgEnergy}%{' '}
                <span className="text-slate-500 font-normal">·</span>{' '}
                <span className="text-sky-300">{summaryMetrics.avgMorale}%</span>
              </p>
            </div>
            <div className="bg-[#0D121C] border border-slate-800/80 rounded-lg px-3 py-2">
              <p className="text-[11px] text-slate-400">Evolução no ano</p>
              <p className="mt-0.5 text-sm font-bold tabular-nums">
                <span className="text-emerald-400">+{summaryMetrics.evolvedSeasonCount}</span>
                <span className="text-slate-500 mx-1.5 font-normal">/</span>
                <span className="text-rose-400">-{summaryMetrics.declinedSeasonCount}</span>
              </p>
            </div>
            <div className="bg-[#0D121C] border border-slate-800/80 rounded-lg px-3 py-2">
              <p className="text-[11px] text-slate-400">Base Sub-20</p>
              <p className="mt-0.5 text-sm font-bold text-white tabular-nums">
                {youthProspects.length}{' '}
                <span className="text-xs font-normal text-slate-400">talentos</span>
              </p>
            </div>
            <div className="bg-[#0D121C] border border-slate-800/80 rounded-lg px-3 py-2">
              <p className="text-[11px] text-slate-400">Emprestados</p>
              <p className="mt-0.5 text-sm font-bold text-amber-300 tabular-nums">
                {loanedOutPlayers.length}{' '}
                <span className="text-xs font-normal text-slate-400">em rodagem</span>
              </p>
            </div>
          </div>
        </div>

        {/* Abas roláveis mobile-safe */}
        <div className="mt-4 pt-3 border-t border-slate-800/70">
          <ScrollableTabs ariaLabel="Seções de Treino e Base">
            <div role="tablist" aria-label="Seções de Treino e Base" className="flex items-center gap-2 min-w-max">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'weekly'}
                onClick={() => setActiveTab('weekly')}
                className={`min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'weekly'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                    : 'text-slate-300 hover:text-white border border-transparent hover:bg-slate-800/60'
                }`}
              >
                Treino Semanal
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'evolution'}
                onClick={() => setActiveTab('evolution')}
                className={`min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'evolution'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                    : 'text-slate-300 hover:text-white border border-transparent hover:bg-slate-800/60'
                }`}
              >
                Evolução do Elenco ({allManagedPlayers.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'academy'}
                onClick={() => setActiveTab('academy')}
                className={`min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'academy'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                    : 'text-slate-300 hover:text-white border border-transparent hover:bg-slate-800/60'
                }`}
              >
                Categorias de Base & Empréstimos ({youthProspects.length})
              </button>
            </div>
          </ScrollableTabs>
        </div>
      </div>

      {/* ABA 1: TREINO SEMANAL */}
      {activeTab === 'weekly' && (
        <div className="space-y-5">
          <div className="bg-[#121824] border border-slate-800/80 rounded-xl p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-white">
                  Foco de Treinamento da Semana
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Aplicado automaticamente a cada 7 dias de calendário. Afeta energia, moral e ritmo de evolução dos atributos.
                </p>
              </div>
              <div className="text-xs text-slate-400 tabular-nums shrink-0">
                Última semana processada:{' '}
                <span className="text-slate-200 font-medium">
                  {formatDateBR(lastProcessedDate)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {TRAINING_FOCUS_ORDER.map((focusId) => {
                const profile = TRAINING_FOCUS_PROFILES[focusId];
                const isSelected = trainingState.focoSemanal === focusId;

                return (
                  <button
                    key={focusId}
                    type="button"
                    onClick={() => onChangeTrainingFocus(focusId)}
                    aria-pressed={isSelected}
                    className={`text-left rounded-xl p-4 border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'bg-emerald-500/[0.07] border-emerald-500/70'
                        : 'bg-[#0D121C] border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-white">{profile.label}</span>
                        {isSelected && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                            <Check className="w-3.5 h-3.5" />
                            Ativo
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-xs text-slate-400 leading-relaxed">
                        {profile.resumo}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-slate-800/80 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">Energia semanal</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            profile.energiaSemanalDelta > 0
                              ? 'text-emerald-400'
                              : profile.energiaSemanalDelta <= -4
                                ? 'text-amber-400'
                                : 'text-slate-200'
                          }`}
                        >
                          {formatSigned(profile.energiaSemanalDelta, '%')}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">Moral semanal</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            profile.moralSemanalDelta > 0
                              ? 'text-emerald-400'
                              : profile.moralSemanalDelta < 0
                                ? 'text-amber-400'
                                : 'text-slate-300'
                          }`}
                        >
                          {formatSigned(profile.moralSemanalDelta, '%')}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">Evolução</span>
                        <span className="font-semibold text-slate-200 tabular-nums">
                          {Math.round(profile.evolucaoMultiplicador * 100)}%
                        </span>
                      </div>
                      <p className="pt-1 text-[11px] text-slate-400">
                        Alvo: <span className="text-slate-300">{profile.atributosLabel}</span>
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Relatório semanal */}
          <div className="bg-[#121824] border border-slate-800/80 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Histórico Semanal de Treinos</h3>
                <p className="text-xs text-slate-400">
                  Alterações reais de <GlossaryTerm term="OVR" /> e atributos registradas nas últimas semanas
                </p>
              </div>
              <span className="text-xs text-slate-400 tabular-nums">
                {recentReports.length} semana(s)
              </span>
            </div>

            {recentReports.length === 0 ? (
              <EmptyStateCard
                compact
                icon={Dumbbell}
                title="Nenhuma semana de treino concluída ainda"
                description="Escolha o foco semanal acima e avance o calendário ou jogue partidas: a cada 7 dias o relatório de evolução de atributos aparece aqui."
              />
            ) : (
              <div className="divide-y divide-slate-800/70">
                {recentReports.map((report, reportIdx) => {
                  const focusLabel =
                    TRAINING_FOCUS_PROFILES[report.foco]?.label ?? report.foco;
                  const reportKey = `${report.semanaData}-${reportIdx}`;
                  return (
                    <div key={reportKey} className="px-4 sm:px-5 py-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-semibold text-white tabular-nums">
                            {formatDateBR(report.semanaData)}
                          </span>
                          <span className="text-slate-600">·</span>
                          <span className="text-emerald-300 font-medium">{focusLabel}</span>
                        </div>
                        <div className="flex items-center gap-3 text-slate-400 tabular-nums">
                          <span>
                            Energia:{' '}
                            <strong
                              className={
                                report.energiaMediaDelta >= 0
                                  ? 'text-emerald-400'
                                  : 'text-amber-300'
                              }
                            >
                              {formatSigned(report.energiaMediaDelta, '%')}
                            </strong>
                          </span>
                          <span>
                            Moral:{' '}
                            <strong
                              className={
                                report.moralMediaDelta >= 0 ? 'text-sky-300' : 'text-amber-300'
                              }
                            >
                              {formatSigned(report.moralMediaDelta, '%')}
                            </strong>
                          </span>
                        </div>
                      </div>

                      {report.evolucoes.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          Semana de manutenção de carga e progresso acumulado sem mudança de ponto inteiro nos atributos.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {report.evolucoes.map((ev) => (
                            <div
                              key={`${reportKey}-${ev.playerId}`}
                              className="flex items-center justify-between gap-2 bg-[#0D121C] border border-slate-800/70 rounded-lg px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-slate-100 truncate">
                                  {ev.playerNome}
                                  <span className="text-slate-500 ml-1.5 font-normal">
                                    {ev.posicao} · {ev.idade}a
                                  </span>
                                </p>
                                <p className="text-[11px] text-slate-400 truncate">
                                  {ev.atributosAlterados.join(' · ') || 'Ajuste de ritmo'}
                                </p>
                              </div>
                              <div className="text-right shrink-0 tabular-nums">
                                <span
                                  className={`font-bold ${
                                    ev.direcao === 'SUBIU'
                                      ? 'text-emerald-400'
                                      : 'text-rose-400'
                                  }`}
                                >
                                  {ev.deltaOvr !== 0
                                    ? `${formatSigned(ev.deltaOvr)} OVR`
                                    : ev.direcao === 'SUBIU'
                                      ? '+Atrib'
                                      : '-Atrib'}
                                </span>
                                <p className="text-[11px] text-slate-400">
                                  OVR {ev.newOverall}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 2: EVOLUÇÃO DO ELENCO */}
      {activeTab === 'evolution' && (
        <div className="bg-[#121824] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-800/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                Progresso & Declínio de Atributos
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                A evolução depende da idade, minutos em campo, nota média, foco de treino e potencial oculto de cada atleta.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs text-slate-400 flex items-center gap-1.5">
                <span>Ordenar:</span>
                <select
                  value={evolutionSort}
                  onChange={(e) => setEvolutionSort(e.target.value as EvolutionSort)}
                  className="bg-[#0D121C] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  <option value="DELTA">Maior evolução no ano</option>
                  <option value="OVR">Maior Overall</option>
                  <option value="AGE">Mais jovens primeiro</option>
                  <option value="MINUTES">Mais minutos jogados</option>
                </select>
              </label>
            </div>
          </div>

          {/* Filtros rápidos */}
          <div className="px-4 sm:px-5 py-2.5 border-b border-slate-800/70 bg-[#0D121C]">
            <ScrollableTabs fadeBgClass="from-[#0D121C]" ariaLabel="Filtros de evolução do elenco">
              <div className="flex items-center gap-1.5 min-w-max">
                {(
                  [
                    { id: 'ALL', label: 'Todos' },
                    { id: 'RISING', label: 'Em Evolução' },
                    { id: 'DECLINING', label: 'Em Declínio' },
                    { id: 'YOUTH', label: 'Jovens (≤ 23)' },
                    { id: 'VETERANS', label: 'Veteranos (≥ 31)' },
                    { id: 'ACADEMY', label: 'Revelados na Base' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setEvolutionFilter(f.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      evolutionFilter === f.id
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </ScrollableTabs>
          </div>

          {/* Tabela responsiva de evolução */}
          <table className="w-full table-fixed text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 text-[11px] uppercase tracking-wider text-slate-400 bg-[#0F1520]">
                <th className="py-2.5 pl-3 sm:pl-4 pr-1.5 font-semibold">Jogador</th>
                <th className="hidden sm:table-cell w-10 py-2.5 px-1.5 font-semibold text-center">
                  <GlossaryTerm term="Id" />
                </th>
                <th className="w-14 sm:w-16 py-2.5 px-1.5 font-semibold text-center">
                  <GlossaryTerm term="OVR" />
                </th>
                <th className="hidden sm:table-cell w-28 md:w-32 py-2.5 px-1.5 font-semibold text-center">
                  Projeção (<GlossaryTerm term="POT" />)
                </th>
                <th className="hidden md:table-cell w-28 py-2.5 px-1.5 font-semibold text-right">
                  Minutos / Nota
                </th>
                <th className="w-[78px] sm:w-24 py-2.5 px-1.5 sm:px-2 font-semibold text-center">Tendência</th>
                <th className="hidden lg:table-cell w-11 py-2.5 px-1 font-semibold text-center">
                  <GlossaryTerm term="ATA" />
                </th>
                <th className="hidden lg:table-cell w-11 py-2.5 px-1 font-semibold text-center">
                  <GlossaryTerm term="DEF" />
                </th>
                <th className="hidden lg:table-cell w-11 py-2.5 px-1 font-semibold text-center">
                  <GlossaryTerm term="PAS" />
                </th>
                <th className="hidden lg:table-cell w-11 py-2.5 px-1 font-semibold text-center">
                  <GlossaryTerm term="FIS" />
                </th>
                <th className="lg:hidden w-8 py-2.5 px-1 font-semibold text-center">
                  <span className="sr-only">Detalhes</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-xs">
              {filteredEvolutionPlayers.length === 0 ? (
                <tr>
                  <td colSpan={11}>
                    <EmptyStateCard
                      compact
                      icon={Users}
                      title="Nenhum atleta corresponde a este filtro"
                      description="Limpe o filtro para visualizar a curva de evolução de todo o elenco."
                      actions={[
                        {
                          label: 'Ver Todos os Atletas',
                          onClick: () => setEvolutionFilter('ALL'),
                          variant: 'primary',
                        },
                      ]}
                    />
                  </td>
                </tr>
              ) : (
                filteredEvolutionPlayers.map((player) => {
                  const delta = player.evolucaoTemporada ?? 0;
                  const scout = getScoutedPotentialRange(player);
                  const minutes = getPlayerMinutesPlayed(player);
                  const trend = getPlayerDevelopmentTrend(player);
                  const isLoaned = player.emprestimo?.clubeOrigemId === userClub.id;
                  const destClub = isLoaned
                    ? clubById.get(player.emprestimo!.clubeDestinoId)
                    : null;
                  const isExpanded = expandedPlayerId === player.id;

                  return (
                    <PlayerEvolutionRow
                      key={player.id}
                      player={player}
                      userClub={userClub}
                      delta={delta}
                      scout={scout}
                      minutes={minutes}
                      trend={trend}
                      destClubName={destClub?.sigla ?? null}
                      isExpanded={isExpanded}
                      onToggleExpand={() =>
                        setExpandedPlayerId(isExpanded ? null : player.id)
                      }
                    />
                  );
                })
              )}
            </tbody>
          </table>

          <AcronymLegend
            items={[
              { term: 'Id', meaning: 'Idade' },
              { term: 'OVR', meaning: 'Overall atual e variação na temporada' },
              { term: 'POT', meaning: 'Faixa de potencial estimada pela comissão técnica' },
              { term: 'ATA/DEF/PAS/FIS', meaning: 'Atributos técnicos e físicos' },
            ]}
          />
        </div>
      )}

      {/* ABA 3: CATEGORIAS DE BASE & EMPRÉSTIMOS */}
      {activeTab === 'academy' && (
        <div className="space-y-5">
          {/* Fornada Anual Sub-20 */}
          <div className="bg-[#121824] border border-slate-800/80 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-white">
                  Categorias de Base · Fornada {career.ultimoAnoFornadaBase ?? career.temporada.ano}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Novos jovens chegam todos os anos na virada de temporada. Promova ao elenco principal ou empreste após assinar para ganhar rodagem.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateToSquad}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer self-start sm:self-auto"
              >
                Escalar em Elenco &amp; Tática
              </button>
            </div>

            {youthProspects.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <p className="text-sm text-slate-300 font-medium">
                  Todos os talentos desta fornada já foram promovidos ou dispensados.
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Uma nova fornada anual de jovens chegará automaticamente no início da próxima temporada ({career.temporada.ano + 1}).
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {youthProspects.map((prospect) => (
                  <div
                    key={prospect.id}
                    className="px-4 sm:px-5 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 hover:bg-slate-800/20 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-xs font-mono font-bold text-emerald-400">
                          {prospect.posicao}
                        </span>
                        <span className="text-sm font-bold text-white">{prospect.nome}</span>
                        <span className="text-xs text-slate-400 tabular-nums">
                          {prospect.idade} anos · Pé {prospect.pePreferido.toLowerCase()}
                        </span>
                        <span className="text-xs text-slate-500">·</span>
                        <span className="text-xs text-amber-300 font-medium">
                          {prospect.destaque}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 tabular-nums">
                        <span>
                          <GlossaryTerm term="OVR" />{' '}
                          <strong className="text-white">{prospect.overall}</strong>
                        </span>
                        <span>
                          <GlossaryTerm term="POT" /> estimado:{' '}
                          <strong className="text-emerald-300">
                            {prospect.potencialEstimadoMin}–{prospect.potencialEstimadoMax}
                          </strong>
                        </span>
                        <span className="hidden sm:inline text-slate-600">|</span>
                        {prospect.posicao === 'GOL' ? (
                          <span>
                            GOL <strong className="text-slate-200">{prospect.atributos.goleiro}</strong> · DEF{' '}
                            <strong className="text-slate-200">{prospect.atributos.defesa}</strong> · FIS{' '}
                            <strong className="text-slate-200">{prospect.atributos.fisico}</strong>
                          </span>
                        ) : (
                          <span>
                            ATA <strong className="text-slate-200">{prospect.atributos.ataque}</strong> · DEF{' '}
                            <strong className="text-slate-200">{prospect.atributos.defesa}</strong> · PAS{' '}
                            <strong className="text-slate-200">{prospect.atributos.passe}</strong> · FIS{' '}
                            <strong className="text-slate-200">{prospect.atributos.fisico}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPromoteYouthProspect(prospect.id)}
                        className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Promover ao Profissional
                      </button>

                      {confirmReleaseId === prospect.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onReleaseYouthProspect(prospect.id);
                              setConfirmReleaseId(null);
                            }}
                            className="px-2.5 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmReleaseId(null)}
                            className="px-2.5 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmReleaseId(prospect.id)}
                          aria-label={`Dispensar ${prospect.nome}`}
                          title="Dispensar das categorias de base"
                          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Dispensar</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Jovens atualmente emprestados */}
          <div className="bg-[#121824] border border-slate-800/80 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Atletas Emprestados ({loanedOutPlayers.length})
                </h3>
                <p className="text-xs text-slate-400">
                  Jovens cedidos para somar minutos em outros clubes brasileiros. Retornam automaticamente na virada de temporada.
                </p>
              </div>
            </div>

            {loanedOutPlayers.length === 0 ? (
              <div className="px-5 py-6 text-xs text-slate-400">
                Você não possui atletas emprestados no momento. Selecione um jovem de até 23 anos abaixo para buscar rodagem.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {loanedOutPlayers.map((player) => {
                  const destClub = player.emprestimo
                    ? clubById.get(player.emprestimo.clubeDestinoId)
                    : null;
                  const delta = player.evolucaoTemporada ?? 0;
                  const minutes = getPlayerMinutesPlayed(player);
                  const breakFeeBRL = getLoanRecallBreakFeeBRL(player);
                  const canAffordBreakFee = userClub.orcamentoAtual >= breakFeeBRL;
                  const isConfirmingRecall = confirmRecallId === player.id;

                  return (
                    <div key={player.id} className="px-4 sm:px-5 py-3.5 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <PlayerAvatar player={player} club={destClub ?? userClub} size="sm" />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-xs font-mono font-bold text-slate-300">
                                {player.posicao}
                              </span>
                              <span className="text-sm font-semibold text-white truncate">
                                {player.nome}
                              </span>
                              <span className="text-xs text-slate-400 tabular-nums">
                                {player.idade}a · OVR <strong className="text-white">{player.overall}</strong>
                                {delta !== 0 && (
                                  <span
                                    className={`ml-1 font-bold ${
                                      delta > 0 ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    ({formatSigned(delta)})
                                  </span>
                                )}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 tabular-nums">
                              {destClub && (
                                <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium">
                                  <ClubBadge club={destClub} size="xs" />
                                  {destClub.nome} (Série {destClub.divisao})
                                </span>
                              )}
                              <span>·</span>
                              <span>
                                {player.estatisticas.jogos} jogos ({minutes} min)
                              </span>
                              {player.estatisticas.notaMedia > 0 && (
                                <>
                                  <span>·</span>
                                  <span>Nota {player.estatisticas.notaMedia.toFixed(2)}</span>
                                </>
                              )}
                              <span>·</span>
                              <span>
                                Retorno: fim de {player.emprestimo?.ateTemporada ?? career.temporada.ano}
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={!windowStatus.isMarketOpen}
                          title={
                            !windowStatus.isMarketOpen
                              ? `Retorno antecipado só é permitido durante a janela (${windowStatus.nextWindowLabel}).`
                              : `Taxa de quebra contratual: ${formatCurrencyBRL(breakFeeBRL, true)}`
                          }
                          onClick={() =>
                            setConfirmRecallId(isConfirmingRecall ? null : player.id)
                          }
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer self-start sm:self-auto shrink-0"
                        >
                          {!windowStatus.isMarketOpen
                            ? 'Janela Fechada'
                            : `Chamar de Volta (${formatCurrencyBRL(breakFeeBRL, true)})`}
                        </button>
                      </div>

                      {isConfirmingRecall && (
                        <div className="rounded-lg bg-[#0B0F17] border border-amber-500/40 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                          <div className="text-slate-300 font-mono text-[11px] tabular-nums">
                            Taxa de quebra contratual:{' '}
                            <strong className="text-amber-300">
                              {formatCurrencyBRL(breakFeeBRL, true)}
                            </strong>{' '}
                            para {destClub?.nome ?? 'clube destino'}.
                            {!canAffordBreakFee && (
                              <span className="text-rose-400 ml-1">Caixa insuficiente.</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmRecallId(null)}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={!canAffordBreakFee}
                              onClick={() => {
                                onRecallLoanedPlayer(player.id);
                                setConfirmRecallId(null);
                              }}
                              className="px-3 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs disabled:opacity-40 cursor-pointer"
                            >
                              Confirmar Retorno
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Emprestar jovem do elenco principal */}
          <div className="bg-[#121824] border border-slate-800/80 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80">
              <h3 className="text-sm font-bold text-white">
                Emprestar Jovem para Ganhar Minutos (até 23 anos)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Escolha um jovem do elenco principal (incluindo recém-promovidos da base) para ceder até o fim da temporada a um clube onde ele jogue com regularidade.
              </p>
            </div>

            {loanEligiblePlayers.length === 0 ? (
              <EmptyStateCard
                compact
                icon={GraduationCap}
                title="Nenhum jovem até 23 anos disponível para empréstimo"
                description="Promova uma promessa da fornada Sub-20 acima ou contrate jovens no Mercado para cedê-los por empréstimo e acelerar a evolução."
              />
            ) : (
              <div className="divide-y divide-slate-800/70">
                {loanEligiblePlayers.map((player) => {
                  const isPickerOpen = loanPickerPlayerId === player.id;
                  const scout = getScoutedPotentialRange(player);
                  const minutes = getPlayerMinutesPlayed(player);

                  return (
                    <div key={player.id} className="px-4 sm:px-5 py-3">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <PlayerAvatar player={player} club={userClub} size="sm" />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-xs font-mono font-bold text-slate-300">
                                {player.posicao}
                              </span>
                              <span className="text-sm font-semibold text-white truncate">
                                {player.nome}
                              </span>
                              {player.ehBaseOuCoringa && (
                                <span className="text-[11px] font-medium text-emerald-400">
                                  · Base
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-400 tabular-nums mt-0.5">
                              {player.idade} anos · OVR <strong className="text-white">{player.overall}</strong> · POT{' '}
                              <span className="text-emerald-300">
                                {scout.min}–{scout.max}
                              </span>{' '}
                              · {minutes} min jogados · Salário {formatCurrencyBRL(player.salarioMensal, true)}/mês
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setLoanPickerPlayerId(isPickerOpen ? null : player.id)
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer self-start sm:self-auto shrink-0 ${
                            isPickerOpen
                              ? 'bg-slate-700 text-white'
                              : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35'
                          }`}
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          {isPickerOpen ? 'Fechar propostas' : 'Emprestar'}
                        </button>
                      </div>

                      {isPickerOpen && (
                        <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-2">
                          <p className="text-xs font-semibold text-slate-300">
                            Clubes interessados em receber {player.nome} até o fim de {career.temporada.ano}:
                          </p>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {loanOptions.map((opt) => (
                              <div
                                key={opt.club.id}
                                className="flex items-center justify-between gap-2 bg-[#0D121C] border border-slate-800/80 rounded-lg px-3 py-2.5"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <ClubBadge club={opt.club} size="sm" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-white truncate">
                                      {opt.club.nome}
                                    </p>
                                    <p className="text-[11px] text-slate-400">
                                      Série {opt.club.divisao} ·{' '}
                                      <span className="text-emerald-300">
                                        {opt.expectedRoleLabel}
                                      </span>{' '}
                                      · Paga {opt.wageCoveragePct}% salário
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onLoanOutPlayer(
                                      player.id,
                                      opt.club.id,
                                      opt.wageCoveragePct
                                    );
                                    setLoanPickerPlayerId(null);
                                  }}
                                  className="px-2.5 py-1.5 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer shrink-0"
                                >
                                  Confirmar
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface PlayerEvolutionRowProps {
  player: Player;
  userClub: Club;
  delta: number;
  scout: { min: number; max: number; tierLabel: string };
  minutes: number;
  trend: 'SUBINDO' | 'ESTAVEL' | 'DECLINIO';
  destClubName: string | null;
  isExpanded: boolean;
  onToggleExpand: () => void;
}

function PlayerEvolutionRow({
  player,
  userClub,
  delta,
  scout,
  minutes,
  trend,
  destClubName,
  isExpanded,
  onToggleExpand,
}: PlayerEvolutionRowProps) {
  return (
    <>
      <tr className="hover:bg-slate-800/25 transition-colors">
        <td className="py-2.5 pl-3 sm:pl-4 pr-1.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="shrink-0">
              <PlayerAvatar player={player} club={userClub} size="xs" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-mono text-[10px] sm:text-[11px] text-slate-400 shrink-0">{player.posicao}</span>
                <span className="font-semibold text-slate-100 truncate">{player.nome}</span>
              </div>
              <div className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                <span className="sm:hidden">{player.idade}a</span>
                {player.ehBaseOuCoringa && (
                  <span className="text-emerald-400">
                    <span className="sm:hidden"> · </span>Base
                  </span>
                )}
                {destClubName && (
                  <span className="text-amber-300">
                    <span className={player.ehBaseOuCoringa ? '' : 'sm:hidden'}> · </span>
                    Emp. ({destClubName})
                  </span>
                )}
              </div>
            </div>
          </div>
        </td>
        <td className="hidden sm:table-cell py-2.5 px-1.5 text-center text-slate-300 tabular-nums">{player.idade}</td>
        <td className="py-2.5 px-1.5 text-center tabular-nums whitespace-nowrap">
          <span className="font-bold text-white">{player.overall}</span>
          {delta !== 0 && (
            <span
              className={`ml-0.5 text-[10px] sm:text-[11px] font-bold ${
                delta > 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {formatSigned(delta)}
            </span>
          )}
        </td>
        <td className="hidden sm:table-cell py-2.5 px-1.5 text-center tabular-nums truncate">
          <span className="text-slate-200 font-medium">
            {scout.min}–{scout.max}
          </span>
          <span className="text-slate-500 text-[11px] ml-1 hidden md:inline">{scout.tierLabel}</span>
        </td>
        <td className="hidden md:table-cell py-2.5 px-1.5 text-right tabular-nums text-slate-300 whitespace-nowrap">
          {minutes}m
          <span className="text-slate-500 mx-1">·</span>
          <span className="text-slate-200">
            {player.estatisticas.notaMedia > 0
              ? player.estatisticas.notaMedia.toFixed(1)
              : '—'}
          </span>
        </td>
        <td className="py-2.5 px-1 sm:px-2 text-center">
          {trend === 'SUBINDO' ? (
            <span className="inline-flex items-center gap-0.5 text-emerald-400 font-semibold text-[11px] sm:text-xs">
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              <span>Subindo</span>
            </span>
          ) : trend === 'DECLINIO' ? (
            <span className="inline-flex items-center gap-0.5 text-rose-400 font-semibold text-[11px] sm:text-xs">
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
              <span>Declínio</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-0.5 text-slate-400 text-[11px] sm:text-xs">
              <Minus className="w-3.5 h-3.5 shrink-0" />
              <span>Estável</span>
            </span>
          )}
        </td>
        <td className="hidden lg:table-cell py-2.5 px-1 text-center tabular-nums text-slate-300">
          {player.posicao === 'GOL' ? `G ${player.atributos.goleiro}` : player.atributos.ataque}
        </td>
        <td className="hidden lg:table-cell py-2.5 px-1 text-center tabular-nums text-slate-300">
          {player.atributos.defesa}
        </td>
        <td className="hidden lg:table-cell py-2.5 px-1 text-center tabular-nums text-slate-300">
          {player.atributos.passe}
        </td>
        <td className="hidden lg:table-cell py-2.5 px-1 text-center tabular-nums text-slate-300">
          {player.atributos.fisico}
        </td>
        <td className="lg:hidden py-2.5 px-1 text-center">
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={`Ver detalhes de ${player.nome}`}
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-[#0D121C] lg:hidden">
          <td colSpan={11} className="px-4 py-2.5 text-xs text-slate-300">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 tabular-nums">
              <span>
                POT: <strong className="text-emerald-300">{scout.min}–{scout.max}</strong> ({scout.tierLabel})
              </span>
              <span>
                Minutos: <strong className="text-white">{minutes}</strong> ({player.estatisticas.jogos} jogos)
              </span>
              <span>
                Nota:{' '}
                <strong className="text-white">
                  {player.estatisticas.notaMedia > 0
                    ? player.estatisticas.notaMedia.toFixed(2)
                    : '—'}
                </strong>
              </span>
              <span>
                {player.posicao === 'GOL'
                  ? `GOL ${player.atributos.goleiro} · DEF ${player.atributos.defesa} · PAS ${player.atributos.passe} · FIS ${player.atributos.fisico}`
                  : `ATA ${player.atributos.ataque} · DEF ${player.atributos.defesa} · PAS ${player.atributos.passe} · FIS ${player.atributos.fisico}`}
              </span>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
