import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  Info,
  Loader2,
  MapPin,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { CareerSave, Club, Competition, Fixture, Player } from '../../types';
import { usePersistedState } from '../../utils/uiPersistence';
import { buildAllClubsMap, resolveClubWithSquad } from '../../engine/clubResolver';
import {
  computeCompetitionGroupStandings,
  resolveKnockoutTieWinner,
} from '../../engine/tournamentEngine';
import {
  computeClubSquadSummary,
  formatCurrencyBRL,
  formatDateBR,
  formatDateShortBR,
  formatNumberBR,
  getOverallTextColor,
  getPositionTextColor,
  POSITION_ORDER,
} from '../../engine/formatters';
import { prepareImageUrlForSave } from '../../engine/imageResolver';
import { computeScopedLeaders } from '../../engine/competitionStats';
import { ClubBadge } from '../ClubBadge';
import { CompetitionBadge, CompetitionTrophyIcon } from '../CompetitionBadge';
import { PlayerAvatar } from '../PlayerAvatar';
import { ScrollableTabs } from '../ScrollableTabs';
import { AcronymLegend, GlossaryTerm } from '../GlossaryTerm';
import {
  buildOrderedCompetitionRail,
  ClubCompStatusTone,
  getUserClubCompetitionStatus,
} from './competitionRailHelpers';

interface CompetitionsViewProps {
  career: CareerSave;
  userClub: Club;
  isAdmin?: boolean;
  onUpdateClubLogoUrl: (clubId: string, logoUrl: string) => void;
  onJumpToImportClubSquad: (clubId: string) => void;
}

type CompetitionTab = 'standings' | 'knockout' | 'scorers' | 'matches' | 'history';

export function CompetitionsView({
  career,
  userClub,
  isAdmin = false,
  onUpdateClubLogoUrl,
  onJumpToImportClubSquad,
}: CompetitionsViewProps) {
  const defaultComp =
    career.temporada.competicoes.find(
      (c) => c.tipo === 'LEAGUE' && c.divisao === userClub.divisao
    ) ?? career.temporada.competicoes[0];

  const [activeCompId, setActiveCompId] = usePersistedState<string>(
    'competitions_comp_id',
    defaultComp.id
  );
  const [activeTab, setActiveTab] = usePersistedState<CompetitionTab>(
    'competitions_tab',
    'standings',
    ['standings', 'knockout', 'scorers', 'matches', 'history']
  );
  const [statsScope, setStatsScope] = useState<'COMP' | 'ALL'>('COMP');
  const [selectedRound, setSelectedRound] = useState<number>(defaultComp.rodadaAtual || 1);
  const [selectedPhase, setSelectedPhase] = useState<string>('ALL');
  const [expandedFixtureId, setExpandedFixtureId] = useState<string | null>(null);
  const [expandedStandingClubId, setExpandedStandingClubId] = useState<string | null>(null);
  const [expandedScorerId, setExpandedScorerId] = useState<string | null>(null);
  const [inspectedClubId, setInspectedClubId] = useState<string | null>(null);
  const [editingLogo, setEditingLogo] = useState(false);
  const [logoDraft, setLogoDraft] = useState('');
  const [logoError, setLogoError] = useState<string | null>(null);
  const [savingLogo, setSavingLogo] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [otherEstaduaisOpen, setOtherEstaduaisOpen] = useState(false);
  const [dismissedRegenBanner, setDismissedRegenBanner] = useState(false);
  const railCardRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

  const clubMap = useMemo(
    () => buildAllClubsMap(career.clubes, career.clubesAuxiliares),
    [career.clubes, career.clubesAuxiliares]
  );
  const playableClubIds = useMemo(
    () => new Set(career.clubes.map((c) => c.id)),
    [career.clubes]
  );

  const primaryComps = useMemo(
    () => career.temporada.competicoes.filter((c) => c.categoria !== 'ESTADUAL'),
    [career.temporada.competicoes]
  );

  const estadualComps = useMemo(
    () => career.temporada.competicoes.filter((c) => c.categoria === 'ESTADUAL'),
    [career.temporada.competicoes]
  );

  const userEstadualComp = useMemo(
    () => estadualComps.find((c) => c.clubIds.includes(userClub.id)) ?? estadualComps[0],
    [estadualComps, userClub.id]
  );

  const activeComp = useMemo(
    () =>
      career.temporada.competicoes.find((c) => c.id === activeCompId) ??
      career.temporada.competicoes.find(
        (c) => c.tipo === 'LEAGUE' && c.divisao === userClub.divisao
      ) ??
      career.temporada.competicoes[0],
    [career.temporada.competicoes, activeCompId, userClub.divisao]
  );

  // Competições exibidas diretamente no trilho horizontal (principais + estadual do clube + estadual escolhido em "Outros Estaduais")
  const railItems = useMemo(() => {
    const base = [...primaryComps];
    if (userEstadualComp && !base.some((c) => c.id === userEstadualComp.id)) {
      base.push(userEstadualComp);
    }
    if (
      activeComp.categoria === 'ESTADUAL' &&
      !base.some((c) => c.id === activeComp.id)
    ) {
      base.push(activeComp);
    }
    return buildOrderedCompetitionRail(base, career, userClub, userEstadualComp?.id);
  }, [primaryComps, userEstadualComp, activeComp, career, userClub]);

  const otherEstadualComps = useMemo(
    () => estadualComps.filter((c) => c.id !== userEstadualComp?.id),
    [estadualComps, userEstadualComp?.id]
  );

  // Ao selecionar uma competição, centraliza suavemente seu card no trilho horizontal
  useEffect(() => {
    const el = railCardRefs.current.get(activeComp.id);
    if (!el) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({
      behavior: reduced ? 'auto' : 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [activeComp.id]);

  // Trava scroll do fundo e fecha com ESC quando o seletor de Outros Estaduais abre
  useEffect(() => {
    if (!otherEstaduaisOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOtherEstaduaisOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [otherEstaduaisOpen]);

  const isGroupStageComp = Boolean(
    activeComp.grupos && Object.keys(activeComp.grupos).length > 0
  );
  const isSingleTableEstadual = activeComp.categoria === 'ESTADUAL' && !isGroupStageComp;
  const isPureKnockout =
    activeComp.categoria === 'COPA_BRASIL' ||
    activeComp.categoria === 'SUPERCOPA_BRASIL' ||
    activeComp.categoria === 'RECOPA_SULAMERICANA' ||
    activeComp.categoria === 'MUNDIAL' ||
    (activeComp.tipo === 'CUP' && !isGroupStageComp && !isSingleTableEstadual);
  const hasKnockoutPhase = activeComp.tipo === 'CUP';

  useEffect(() => {
    setSelectedRound(Math.max(1, Math.min(activeComp.totalRodadas, activeComp.rodadaAtual || 1)));
    setExpandedFixtureId(null);
    setSelectedPhase('ALL');
    setStatsScope('COMP');
    if (isPureKnockout && activeTab === 'standings') {
      setActiveTab('knockout');
    } else if (!isPureKnockout && activeTab === 'knockout' && !hasKnockoutPhase) {
      setActiveTab('standings');
    } else if (activeComp.tipo === 'CUP' && activeTab === 'matches' && !isGroupStageComp && !isSingleTableEstadual) {
      setActiveTab('knockout');
    }
  }, [activeComp.id, activeComp.temporada]);

  const standings = useMemo(
    () => career.temporada.classificacoes[activeComp.id] ?? [],
    [career.temporada.classificacoes, activeComp.id]
  );

  const groupStandings = useMemo(() => {
    if (!isGroupStageComp) return {};
    return computeCompetitionGroupStandings(activeComp, career.temporada.partidas, clubMap);
  }, [isGroupStageComp, activeComp, career.temporada.partidas, clubMap]);

  const compFixtures = useMemo(
    () => career.temporada.partidas.filter((f) => f.competitionId === activeComp.id),
    [career.temporada.partidas, activeComp.id]
  );

  const knockoutFixtures = useMemo(
    () => compFixtures.filter((f) => f.isMataMata || (f.fase && f.fase !== 'Fase de Grupos')),
    [compFixtures]
  );

  const availablePhases = useMemo(() => {
    const phases: string[] = [];
    for (const f of knockoutFixtures) {
      const ph = f.fase ?? `Fase ${f.rodada}`;
      if (!phases.includes(ph)) phases.push(ph);
    }
    return phases;
  }, [knockoutFixtures]);

  const groupedTies = useMemo(() => {
    const targetFixtures =
      selectedPhase === 'ALL'
        ? knockoutFixtures
        : knockoutFixtures.filter((f) => (f.fase ?? `Fase ${f.rodada}`) === selectedPhase);

    const byTie = new Map<string, Fixture[]>();
    for (const f of targetFixtures) {
      const key = f.tieId ?? f.id;
      const arr = byTie.get(key) ?? [];
      arr.push(f);
      byTie.set(key, arr);
    }

    return Array.from(byTie.entries()).map(([tieId, legs]) => {
      const ordered = [...legs].sort((a, b) => (a.perna ?? 1) - (b.perna ?? 1));
      const fase = ordered[0]?.fase ?? 'Mata-Mata';
      const result = resolveKnockoutTieWinner(ordered, clubMap);
      return { tieId, fase, legs: ordered, result };
    });
  }, [knockoutFixtures, selectedPhase, clubMap]);

  const roundFixtures = useMemo(
    () =>
      compFixtures
        .filter((f) => f.rodada === selectedRound)
        .sort((a, b) => a.data.localeCompare(b.data) || a.horario.localeCompare(b.horario)),
    [compFixtures, selectedRound]
  );

  const lastCompletedRound = useMemo(() => {
    let maxFinished = 0;
    for (const f of compFixtures) {
      if (f.status === 'FINALIZADO' && f.rodada > maxFinished) {
        maxFinished = f.rodada;
      }
    }
    return maxFinished;
  }, [compFixtures]);

  const finishedInRound = useMemo(
    () => roundFixtures.filter((f) => f.status === 'FINALIZADO'),
    [roundFixtures]
  );

  const upcomingInRound = useMemo(
    () => roundFixtures.filter((f) => f.status !== 'FINALIZADO'),
    [roundFixtures]
  );

  const inspectedResolved = useMemo(() => {
    if (!inspectedClubId) return null;
    return resolveClubWithSquad(inspectedClubId, career);
  }, [inspectedClubId, career]);

  const inspectedClub = inspectedResolved?.club ?? null;
  const inspectedPlayers: Player[] = useMemo(() => {
    if (!inspectedResolved) return [];
    return [...inspectedResolved.players].sort(
      (a, b) => POSITION_ORDER[a.posicao] - POSITION_ORDER[b.posicao] || b.overall - a.overall
    );
  }, [inspectedResolved]);

  const inspectedSummary = useMemo(() => {
    if (!inspectedClub) return null;
    return computeClubSquadSummary(inspectedClub, inspectedPlayers);
  }, [inspectedClub, inspectedPlayers]);

  const scopedLeaders = useMemo(() => {
    const scope = statsScope === 'ALL' ? 'ALL' : activeComp.id;
    return computeScopedLeaders(career, scope, {
      clubIdsFilter: statsScope === 'ALL' ? undefined : new Set(activeComp.clubIds),
      scorersLimit: 15,
      assistersLimit: 10,
      cardsLimit: 10,
    });
  }, [career, statsScope, activeComp.id, activeComp.clubIds]);

  const topScorers = scopedLeaders.topScorers;
  const topAssisters = scopedLeaders.topAssisters;
  const topCards = scopedLeaders.topCards;

  const historyList = career.historicoTemporadas ?? [];
  const championClub = activeComp.campeaoClubId
    ? clubMap.get(activeComp.campeaoClubId) ?? null
    : null;

  const getZoneMarker = (
    pos: number
  ): { label: string; colorClass: string; dotClass: string } | null => {
    if (activeComp.divisao === 'A') {
      if (pos <= 4) {
        return { label: 'Libertadores', colorClass: 'text-emerald-400', dotClass: 'bg-emerald-400' };
      }
      if (pos <= 6) {
        return { label: 'Pré-Lib.', colorClass: 'text-sky-400', dotClass: 'bg-sky-400' };
      }
      if (pos <= 12) {
        return { label: 'Sul-Americana', colorClass: 'text-indigo-400', dotClass: 'bg-indigo-400' };
      }
      if (pos >= 17) {
        return { label: 'Rebaixamento', colorClass: 'text-rose-400', dotClass: 'bg-rose-400' };
      }
    }
    if (activeComp.divisao === 'B') {
      if (pos <= 4) {
        return { label: 'Acesso Série A', colorClass: 'text-emerald-400', dotClass: 'bg-emerald-400' };
      }
      if (pos >= 17) {
        return { label: 'Rebaixamento', colorClass: 'text-rose-400', dotClass: 'bg-rose-400' };
      }
    }
    if (isSingleTableEstadual && pos <= 4) {
      return { label: 'Semifinal', colorClass: 'text-emerald-400', dotClass: 'bg-emerald-400' };
    }
    return null;
  };

  const renderFixtureRow = (fixture: Fixture) => {
    const home = clubMap.get(fixture.homeClubId);
    const away = clubMap.get(fixture.awayClubId);
    if (!home || !away) return null;

    const involvesUser = home.id === userClub.id || away.id === userClub.id;
    const isFinished = fixture.status === 'FINALIZADO';
    const isExpanded = expandedFixtureId === fixture.id;
    const goalEvents = (fixture.eventos ?? []).filter(
      (e) => e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI' || e.tipo === 'GOL_CONTRA'
    );
    const cardEvents = (fixture.eventos ?? []).filter(
      (e) => e.tipo === 'CARTAO_VERMELHO' || e.tipo === 'CARTAO_AMARELO'
    );
    const hasPenalties =
      fixture.penaltisHome !== null &&
      fixture.penaltisHome !== undefined &&
      fixture.penaltisAway !== null &&
      fixture.penaltisAway !== undefined;

    return (
      <div
        key={fixture.id}
        className={`transition-colors ${
          involvesUser ? 'bg-emerald-500/8' : 'bg-[#121824] hover:bg-slate-800/30'
        }`}
      >
        <div
          onClick={() => isFinished && setExpandedFixtureId(isExpanded ? null : fixture.id)}
          className={`px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isFinished ? 'cursor-pointer' : ''
          }`}
        >
          <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono tabular-nums sm:w-40 shrink-0">
            <span>{formatDateShortBR(fixture.data)}</span>
            <span className="text-slate-600">·</span>
            <span>{fixture.horario}</span>
            {fixture.grupo && (
              <span className="text-slate-500 font-sans truncate">({fixture.grupo})</span>
            )}
          </div>

          <div className="flex-1 grid grid-cols-11 items-center gap-2 min-w-0">
            <div className="col-span-5 flex items-center justify-end gap-2 min-w-0">
              <span
                className={`text-xs sm:text-sm truncate text-right ${
                  home.id === userClub.id ? 'font-bold text-emerald-300' : 'font-medium text-slate-100'
                }`}
              >
                {home.nome}
              </span>
              <ClubBadge club={home} size="xs" />
            </div>

            <div className="col-span-1 flex flex-col items-center justify-center">
              {isFinished ? (
                <>
                  <span className="font-mono text-sm font-bold text-slate-100 tabular-nums whitespace-nowrap px-2 py-0.5 rounded bg-[#0B0F17] border border-slate-800">
                    {fixture.homeGols} - {fixture.awayGols}
                  </span>
                  {hasPenalties && (
                    <span className="font-mono text-[10px] text-amber-400 font-semibold whitespace-nowrap mt-0.5">
                      ({fixture.penaltisHome}x{fixture.penaltisAway} pên.)
                    </span>
                  )}
                </>
              ) : (
                <span className="font-mono text-xs text-slate-500">vs</span>
              )}
            </div>

            <div className="col-span-5 flex items-center gap-2 min-w-0">
              <ClubBadge club={away} size="xs" />
              <span
                className={`text-xs sm:text-sm truncate ${
                  away.id === userClub.id ? 'font-bold text-emerald-300' : 'font-medium text-slate-100'
                }`}
              >
                {away.nome}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 sm:w-44 shrink-0 text-[11px] text-slate-500">
            <span className="truncate max-w-[150px]">{fixture.estadio}</span>
            {isFinished && (
              <span className="text-slate-400">
                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            )}
          </div>
        </div>

        {isFinished && isExpanded && (
          <div className="px-5 pb-4 pt-2 border-t border-slate-800/60 bg-[#0E131E] grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Gols da Partida
              </div>
              {goalEvents.length === 0 ? (
                <div className="text-slate-500">Empate sem gols (0 x 0).</div>
              ) : (
                <div className="space-y-1">
                  {goalEvents.map((ev) => {
                    const c = clubMap.get(ev.clubId);
                    return (
                      <div key={ev.id} className="flex items-center gap-2 text-slate-200">
                        <span className="font-mono text-emerald-400 w-7 tabular-nums">
                          {ev.minuto}&apos;
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 w-9">
                          {c?.sigla}
                        </span>
                        <span className="font-medium">{ev.playerNome}</span>
                        {ev.assistPlayerNome && (
                          <span className="text-slate-500 text-[11px]">
                            (assist. {ev.assistPlayerNome})
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Estatísticas &amp; Público
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300 font-mono tabular-nums">
                {fixture.stats && (
                  <>
                    <div>
                      Posse: {fixture.stats.posseHome}% / {fixture.stats.posseAway}%
                    </div>
                    <div>
                      Finaliz.: {fixture.stats.finalizacoesHome} / {fixture.stats.finalizacoesAway}
                    </div>
                    <div>
                      No alvo: {fixture.stats.chutesNoAlvoHome} / {fixture.stats.chutesNoAlvoAway}
                    </div>
                    <div>Cartões: {cardEvents.length}</div>
                  </>
                )}
                {fixture.publico && (
                  <div className="col-span-2 text-slate-400">
                    Público: {formatNumberBR(fixture.publico)} · Renda:{' '}
                    {formatCurrencyBRL(fixture.renda ?? 0, true)}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const regenNotice = career.temporada.tabelaEquilibradaRegenerada;

  const statusBadgeClass = (tone: ClubCompStatusTone, isActive: boolean): string => {
    if (tone === 'champion') {
      return 'bg-amber-500/20 text-amber-300 border border-amber-500/35';
    }
    if (tone === 'active') {
      return isActive
        ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
        : 'bg-emerald-500/12 text-emerald-300 border border-emerald-500/25';
    }
    if (tone === 'eliminated') {
      return 'bg-rose-500/15 text-rose-300 border border-rose-500/30';
    }
    if (tone === 'ended') {
      return 'bg-slate-800 text-slate-300 border border-slate-700/80';
    }
    return 'bg-slate-900/90 text-slate-400 border border-slate-800';
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Changelog da Tabela (aviso automático se save antigo não iniciado foi regenerado) */}
      {regenNotice && !dismissedRegenBanner && (
        <section
          role="status"
          className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
        >
          <p className="text-slate-300 leading-snug min-w-0">
            <strong className="text-emerald-300">Tabela {regenNotice.ano} atualizada:</strong>{' '}
            {regenNotice.competicoes.join(', ')} regenerada(s) com o calendário equilibrado de turno e returno.
          </p>
          <button
            type="button"
            onClick={() => setDismissedRegenBanner(true)}
            aria-label="Fechar aviso do changelog da tabela"
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {/* 1. TRILHO HORIZONTAL DE COMPETIÇÕES (encaixe suave, nomes inteiros, próximo card visível na borda) */}
      <section aria-label="Selecionar competição" className="min-w-0">
        <div className="flex items-stretch gap-2 overflow-x-auto scrollbar-none snap-x snap-mandatory scroll-pl-1 py-0.5">
          {railItems.map(({ comp, status }) => {
            const isActive = activeComp.id === comp.id;
            return (
              <button
                key={comp.id}
                ref={(node) => {
                  if (node) {
                    railCardRefs.current.set(comp.id, node);
                  } else {
                    railCardRefs.current.delete(comp.id);
                  }
                }}
                type="button"
                aria-pressed={isActive}
                onClick={() => setActiveCompId(comp.id)}
                className={`group w-[122px] sm:w-[136px] shrink-0 snap-start flex flex-col items-center justify-between gap-1.5 px-2 py-2.5 rounded-xl border text-center transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/15 border-emerald-400/75 ring-1 ring-emerald-500/35 shadow-sm'
                    : 'bg-[#121824] border-slate-800/90 hover:border-slate-700 hover:bg-[#161E2E]'
                }`}
              >
                <CompetitionTrophyIcon competition={comp} size="md" />
                <span
                  className={`text-[11px] leading-tight min-h-[26px] flex items-center justify-center break-words ${
                    isActive
                      ? 'font-bold text-emerald-200'
                      : 'font-semibold text-slate-200 group-hover:text-white'
                  }`}
                >
                  {comp.nomeCurto}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-medium leading-none whitespace-nowrap ${statusBadgeClass(
                    status.tone,
                    isActive
                  )}`}
                >
                  {status.label}
                </span>
              </button>
            );
          })}

          {/* Último item do trilho: Outros Estaduais (abre seletor discreto sem ocupar linha própria) */}
          {estadualComps.length > 1 && (
            <button
              type="button"
              onClick={() => setOtherEstaduaisOpen(true)}
              className="group w-[122px] sm:w-[136px] shrink-0 snap-start flex flex-col items-center justify-between gap-1.5 px-2 py-2.5 rounded-xl border border-dashed border-slate-700/90 bg-[#0E131E] hover:bg-[#151D2C] hover:border-slate-600 text-center transition-colors cursor-pointer"
            >
              <span className="w-9 h-9 rounded-lg bg-slate-800/90 border border-slate-700/80 flex items-center justify-center text-sky-400 shrink-0">
                <MapPin className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="text-[11px] font-semibold leading-tight text-slate-200 group-hover:text-white min-h-[26px] flex items-center justify-center">
                Outros Estaduais
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-slate-800/90 border border-slate-700/80 text-[10px] font-mono text-slate-300 leading-none whitespace-nowrap">
                {otherEstadualComps.length} torneios
              </span>
            </button>
          )}
        </div>
      </section>

      {/* 2. CABEÇALHO COMPACTO DA COMPETIÇÃO ATIVA + ABAS SEM CORTE */}
      <section className="bg-[#121824] border border-slate-800 rounded-2xl p-3 sm:p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="sm:hidden shrink-0">
              <CompetitionTrophyIcon competition={activeComp} size="md" />
            </div>
            <div className="hidden sm:block shrink-0">
              <CompetitionTrophyIcon competition={activeComp} size="lg" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-100 leading-snug break-words">
                {activeComp.nome}
              </h2>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs text-slate-400 mt-0.5 tabular-nums">
                {activeComp.formato && <span>{activeComp.formato}</span>}
                {activeComp.formato && <span aria-hidden="true">·</span>}
                <span>
                  {activeComp.faseAtual ??
                    `Rodada ${activeComp.rodadaAtual}/${activeComp.totalRodadas}`}
                </span>
                {activeComp.clubIds.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeComp.clubIds.length} clubes</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Notas da Tabela discreto no canto superior direito, sem competir com as abas */}
          <button
            type="button"
            onClick={() => setChangelogOpen((v) => !v)}
            aria-expanded={changelogOpen}
            aria-label="Notas da Tabela"
            title="Notas da Tabela"
            className={`min-h-[34px] px-2 sm:px-2.5 py-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
              changelogOpen
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-100 hover:border-slate-700'
            }`}
          >
            <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Notas da Tabela</span>
            <span className="sm:hidden">Notas</span>
          </button>
        </div>

        {changelogOpen && (
          <div className="rounded-xl bg-[#0B0F17] border border-slate-800 px-3.5 py-3 text-xs text-slate-300 space-y-1.5">
            <div className="font-semibold text-slate-100 flex items-center justify-between gap-2">
              <span>Notas da Tabela — Gerador Equilibrado (Berger)</span>
              <span className="text-[10px] font-mono text-emerald-400">Regra ativa</span>
            </div>
            <ul className="list-disc pl-4 space-y-1 text-slate-400 leading-relaxed">
              <li>
                <strong className="text-slate-200">Turno e returno espelhados:</strong> todos contra todos pelo método canônico de Berger, com mando invertido no 2º turno.
              </li>
              <li>
                <strong className="text-slate-200">Alternância garantida:</strong> nenhum clube faz 3 ou mais jogos seguidos em casa ou fora (inclusive na virada da 19ª para a 20ª rodada) — aplicado também a Estaduais e fases de grupos da Libertadores/Sul-Americana.
              </li>
              <li>
                <strong className="text-slate-200">Equilíbrio e clássicos:</strong> exatos 19 jogos em casa e 19 fora na Série A/B (diferença máx. de 1 em outros tamanhos), com distribuição determinística de clássicos estaduais/locais.
              </li>
              <li>
                <strong className="text-slate-200">Compatibilidade de saves:</strong> temporadas já em andamento preservam integralmente a tabela e resultados; ligas ainda com 0 rodadas jogadas e novas temporadas usam automaticamente a regra nova.
              </li>
            </ul>
          </div>
        )}

        {/* Abas da competição: rótulos curtos e inteiros em 360px, sem setas tampando texto */}
        <div
          role="tablist"
          aria-label="Abas da competição"
          className="border-t border-slate-800/80 pt-2.5 flex items-center gap-1 overflow-x-auto scrollbar-none"
        >
          {!isPureKnockout && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'standings'}
              onClick={() => setActiveTab('standings')}
              className={`flex-auto sm:flex-none min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'standings'
                  ? 'bg-emerald-500 text-slate-950 font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              {isGroupStageComp ? 'Grupos' : 'Classificação'}
            </button>
          )}

          {hasKnockoutPhase && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'knockout'}
              onClick={() => setActiveTab('knockout')}
              className={`flex-auto sm:flex-none min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'knockout'
                  ? 'bg-emerald-500 text-slate-950 font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              Mata-Mata
            </button>
          )}

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'scorers'}
            onClick={() => setActiveTab('scorers')}
            className={`flex-auto sm:flex-none min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'scorers'
                ? 'bg-emerald-500 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            Artilharia
          </button>

          {(activeComp.tipo === 'LEAGUE' || isGroupStageComp || isSingleTableEstadual) && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'matches'}
              onClick={() => setActiveTab('matches')}
              className={`flex-auto sm:flex-none min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'matches'
                  ? 'bg-emerald-500 text-slate-950 font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              Jogos
            </button>
          )}

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`flex-auto sm:flex-none min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'history'
                ? 'bg-emerald-500 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            Histórico{historyList.length > 0 ? ` (${historyList.length})` : ''}
          </button>
        </div>
      </section>

      {/* Champion Banner if competition is concluded */}
      {championClub && (
        <section className="bg-amber-500/10 border border-amber-500/35 rounded-xl px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CompetitionTrophyIcon competition={activeComp} size="md" />
            <ClubBadge club={championClub} size="sm" />
            <div>
              <div className="text-[11px] text-amber-400 font-semibold uppercase tracking-wider">
                Campeão — {activeComp.nome}
              </div>
              <div className="text-sm font-bold text-slate-100">{championClub.nome}</div>
            </div>
          </div>
          <span className="text-xs text-slate-300 font-mono">Temporada {activeComp.temporada}</span>
        </section>
      )}

      {/* ==================== TAB 1: CLASSIFICAÇÃO / FASE DE GRUPOS ==================== */}
      {activeTab === 'standings' &&
        (isGroupStageComp ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {Object.entries(groupStandings)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([groupName, rows]) => (
                <section
                  key={groupName}
                  className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between bg-[#151D2C]">
                    <h3 className="text-xs font-bold text-slate-100 uppercase tracking-wider">
                      {groupName}
                    </h3>
                    <span className="text-[11px] text-emerald-400">
                      Top 2 avançam ao Mata-Mata
                    </span>
                  </div>
                  <table className="w-full table-fixed text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800/80 text-slate-400">
                        <th className="w-8 py-2.5 pl-3 pr-1 font-medium">#</th>
                        <th className="py-2.5 px-1.5 font-medium">Clube</th>
                        <th className="w-8 py-2.5 px-1 font-medium text-right">
                          <GlossaryTerm term="P" />
                        </th>
                        <th className="w-8 py-2.5 px-1 font-medium text-right">
                          <GlossaryTerm term="J" />
                        </th>
                        <th className="w-8 py-2.5 px-1 font-medium text-right">
                          <GlossaryTerm term="V" />
                        </th>
                        <th className="w-10 py-2.5 pl-1 pr-3 sm:px-1.5 font-medium text-right">
                          <GlossaryTerm term="SG" />
                        </th>
                        <th className="hidden sm:table-cell w-12 py-2.5 pl-1.5 pr-3 font-medium text-right">
                          <GlossaryTerm term="%" />
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {rows.map((row) => {
                        const club = clubMap.get(row.clubId);
                        if (!club) return null;
                        const isUser = club.id === userClub.id;
                        const qualifies = row.posicao <= 2;
                        return (
                          <tr
                            key={row.clubId}
                            onClick={() => setInspectedClubId(club.id)}
                            className={`cursor-pointer transition-colors ${
                              isUser ? 'bg-emerald-500/12' : 'hover:bg-slate-800/35'
                            }`}
                          >
                            <td className="py-2.5 pl-3 pr-1 font-mono font-bold tabular-nums">
                              <span className={qualifies ? 'text-emerald-400' : 'text-slate-500'}>
                                {row.posicao}
                              </span>
                            </td>
                            <td className="py-2.5 px-1.5 min-w-0">
                              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                                <span className="shrink-0">
                                  <ClubBadge club={club} size="xs" />
                                </span>
                                <span
                                  className={`truncate ${
                                    isUser ? 'font-bold text-emerald-300' : 'font-medium text-slate-100'
                                  }`}
                                >
                                  {club.nome}
                                </span>
                                <span className="text-[10px] text-slate-500 shrink-0 hidden sm:inline">
                                  {club.estado}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-1 text-right font-mono font-bold text-slate-100 tabular-nums">
                              {row.pontos}
                            </td>
                            <td className="py-2.5 px-1 text-right font-mono text-slate-400 tabular-nums">
                              {row.jogos}
                            </td>
                            <td className="py-2.5 px-1 text-right font-mono text-slate-300 tabular-nums">
                              {row.vitorias}
                            </td>
                            <td className="py-2.5 pl-1 pr-3 sm:px-1.5 text-right font-mono text-slate-300 tabular-nums">
                              {row.saldoGols > 0 ? `+${row.saldoGols}` : row.saldoGols}
                            </td>
                            <td className="hidden sm:table-cell py-2.5 pl-1.5 pr-3 text-right font-mono text-slate-400 tabular-nums">
                              {Math.round(row.aproveitamento)}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </section>
              ))}
          </div>
        ) : (
          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100 leading-snug">{activeComp.nome}</h2>
              <span className="text-[11px] sm:text-xs text-slate-500">
                <span className="sm:hidden">Toque na linha para ver E, D, GP, GC e elenco</span>
                <span className="hidden sm:inline">
                  Clique em qualquer clube para inspecionar seu elenco
                </span>
              </span>
            </div>

            <table className="w-full table-fixed text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                  <th className="w-9 sm:w-11 py-3 pl-2.5 sm:pl-4 pr-1 font-medium">#</th>
                  <th className="py-3 px-1.5 font-medium">Clube</th>
                  <th className="w-8 sm:w-9 py-3 px-1 font-medium text-right">
                    <GlossaryTerm term="P" />
                  </th>
                  <th className="w-8 sm:w-9 py-3 px-1 font-medium text-right">
                    <GlossaryTerm term="J" />
                  </th>
                  <th className="w-8 sm:w-9 py-3 px-1 font-medium text-right">
                    <GlossaryTerm term="V" />
                  </th>
                  <th className="hidden sm:table-cell w-8 py-3 px-1 font-medium text-right">
                    <GlossaryTerm term="E" />
                  </th>
                  <th className="hidden sm:table-cell w-8 py-3 px-1 font-medium text-right">
                    <GlossaryTerm term="D" />
                  </th>
                  <th className="hidden md:table-cell w-9 py-3 px-1 font-medium text-right">
                    <GlossaryTerm term="GP" />
                  </th>
                  <th className="hidden md:table-cell w-9 py-3 px-1 font-medium text-right">
                    <GlossaryTerm term="GC" />
                  </th>
                  <th className="w-9 sm:w-10 py-3 px-1 font-medium text-right">
                    <GlossaryTerm term="SG" />
                  </th>
                  <th className="hidden lg:table-cell w-11 py-3 px-1 font-medium text-right">
                    <GlossaryTerm term="%" />
                  </th>
                  <th className="hidden xl:table-cell w-28 py-3 px-1.5 font-medium text-center">Últ. 5</th>
                  <th className="hidden 2xl:table-cell w-28 py-3 px-1.5 font-medium">Zona</th>
                  <th className="hidden sm:table-cell w-14 py-3 pl-1 pr-4 font-medium text-right">Elenco</th>
                  <th className="sm:hidden w-7 py-3 pl-0.5 pr-2.5 font-medium text-right">
                    <span className="sr-only">Detalhes</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {standings.map((row) => {
                  const club = clubMap.get(row.clubId);
                  if (!club) return null;
                  const isUser = club.id === userClub.id;
                  const zone = getZoneMarker(row.posicao);
                  const isExpanded = expandedStandingClubId === row.clubId;
                  return (
                    <Fragment key={row.clubId}>
                      <tr
                        onClick={() => {
                          if (window.innerWidth < 640) {
                            setExpandedStandingClubId(isExpanded ? null : row.clubId);
                          } else {
                            setInspectedClubId(club.id);
                          }
                        }}
                        className={`cursor-pointer transition-colors ${
                          isUser ? 'bg-emerald-500/12' : 'hover:bg-slate-800/35'
                        }`}
                      >
                        <td className="py-2.5 pl-2.5 sm:pl-4 pr-1 font-mono text-xs font-bold tabular-nums">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-1 h-4 rounded-full shrink-0 ${
                                zone?.dotClass ?? 'bg-slate-700/60'
                              }`}
                            />
                            <span className={zone?.colorClass ?? 'text-slate-400'}>
                              {row.posicao}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-1.5 min-w-0">
                          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                            <span className="shrink-0">
                              <ClubBadge club={club} size="xs" />
                            </span>
                            <span
                              className={`truncate ${
                                isUser ? 'font-bold text-emerald-300' : 'font-medium text-slate-100'
                              }`}
                            >
                              {club.nome}
                            </span>
                            <span className="text-[11px] text-slate-500 shrink-0 hidden md:inline">
                              {club.estado}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-1 text-right font-mono font-bold text-slate-100 tabular-nums">
                          {row.pontos}
                        </td>
                        <td className="py-2.5 px-1 text-right font-mono text-slate-400 tabular-nums">
                          {row.jogos}
                        </td>
                        <td className="py-2.5 px-1 text-right font-mono text-slate-300 tabular-nums">
                          {row.vitorias}
                        </td>
                        <td className="hidden sm:table-cell py-2.5 px-1 text-right font-mono text-slate-400 tabular-nums">
                          {row.empates}
                        </td>
                        <td className="hidden sm:table-cell py-2.5 px-1 text-right font-mono text-slate-400 tabular-nums">
                          {row.derrotas}
                        </td>
                        <td className="hidden md:table-cell py-2.5 px-1 text-right font-mono text-slate-400 tabular-nums">
                          {row.golsPro}
                        </td>
                        <td className="hidden md:table-cell py-2.5 px-1 text-right font-mono text-slate-400 tabular-nums">
                          {row.golsContra}
                        </td>
                        <td
                          className={`py-2.5 px-1 text-right font-mono tabular-nums ${
                            row.saldoGols > 0
                              ? 'text-emerald-400'
                              : row.saldoGols < 0
                                ? 'text-rose-400'
                                : 'text-slate-400'
                          }`}
                        >
                          {row.saldoGols > 0 ? `+${row.saldoGols}` : row.saldoGols}
                        </td>
                        <td className="hidden lg:table-cell py-2.5 px-1 text-right font-mono text-slate-300 tabular-nums">
                          {Math.round(row.aproveitamento)}%
                        </td>
                        <td className="hidden xl:table-cell py-2.5 px-1.5">
                          <div className="flex items-center justify-center gap-1 font-mono text-[10px] font-bold">
                            {row.ultimosJogos.length === 0 ? (
                              <span className="text-slate-600">—</span>
                            ) : (
                              row.ultimosJogos.map((res, i) => (
                                <span
                                  key={i}
                                  className={`w-4 h-4 rounded flex items-center justify-center ${
                                    res === 'V'
                                      ? 'bg-emerald-500/20 text-emerald-400'
                                      : res === 'D'
                                        ? 'bg-rose-500/20 text-rose-400'
                                        : 'bg-slate-700/60 text-slate-300'
                                  }`}
                                >
                                  {res}
                                </span>
                              ))
                            )}
                          </div>
                        </td>
                        <td
                          className={`hidden 2xl:table-cell py-2.5 px-1.5 text-xs truncate ${
                            zone?.colorClass ?? 'text-slate-600'
                          }`}
                        >
                          {zone?.label ?? '—'}
                        </td>
                        <td className="hidden sm:table-cell py-2.5 pl-1 pr-4 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInspectedClubId(club.id);
                            }}
                            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-emerald-400 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Ver
                          </button>
                        </td>
                        <td className="sm:hidden py-2.5 pl-0.5 pr-2.5 text-right text-slate-500">
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 inline" />
                          ) : (
                            <ChevronDown className="w-4 h-4 inline" />
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="sm:hidden bg-[#0E1420]">
                          <td colSpan={7} className="px-3.5 py-3 space-y-2.5">
                            <div className="grid grid-cols-5 gap-2 text-center font-mono text-[11px] tabular-nums">
                              <div className="bg-[#121824] rounded-lg py-1.5 border border-slate-800/80">
                                <div className="text-[10px] text-slate-500 font-sans">Emp.</div>
                                <div className="text-slate-200 font-semibold">{row.empates}</div>
                              </div>
                              <div className="bg-[#121824] rounded-lg py-1.5 border border-slate-800/80">
                                <div className="text-[10px] text-slate-500 font-sans">Der.</div>
                                <div className="text-slate-200 font-semibold">{row.derrotas}</div>
                              </div>
                              <div className="bg-[#121824] rounded-lg py-1.5 border border-slate-800/80">
                                <div className="text-[10px] text-slate-500 font-sans">GP</div>
                                <div className="text-slate-200 font-semibold">{row.golsPro}</div>
                              </div>
                              <div className="bg-[#121824] rounded-lg py-1.5 border border-slate-800/80">
                                <div className="text-[10px] text-slate-500 font-sans">GC</div>
                                <div className="text-slate-200 font-semibold">{row.golsContra}</div>
                              </div>
                              <div className="bg-[#121824] rounded-lg py-1.5 border border-slate-800/80">
                                <div className="text-[10px] text-slate-500 font-sans">%</div>
                                <div className="text-slate-200 font-semibold">
                                  {Math.round(row.aproveitamento)}%
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2">
                                {zone && (
                                  <span className={`text-[11px] font-semibold ${zone.colorClass}`}>
                                    {zone.label}
                                  </span>
                                )}
                                {row.ultimosJogos.length > 0 && (
                                  <div className="flex items-center gap-1 font-mono text-[10px] font-bold">
                                    {row.ultimosJogos.map((res, i) => (
                                      <span
                                        key={i}
                                        className={`w-4 h-4 rounded flex items-center justify-center ${
                                          res === 'V'
                                            ? 'bg-emerald-500/20 text-emerald-400'
                                            : res === 'D'
                                              ? 'bg-rose-500/20 text-rose-400'
                                              : 'bg-slate-700/60 text-slate-300'
                                        }`}
                                      >
                                        {res}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => setInspectedClubId(club.id)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 font-semibold text-xs cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Ver Elenco
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>

            <AcronymLegend
              items={[
                { term: 'P', meaning: 'Pontos' },
                { term: 'J', meaning: 'Jogos' },
                { term: 'V/E/D', meaning: 'Vitórias / Empates / Derrotas' },
                { term: 'GP/GC', meaning: 'Gols Pró / Contra' },
                { term: 'SG', meaning: 'Saldo de Gols' },
                { term: '%', meaning: 'Aproveitamento' },
              ]}
            />

            <div className="px-5 py-3 border-t border-slate-800/80 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-400">
              {activeComp.divisao === 'A' ? (
                <>
                  <span className="inline-flex items-center gap-1.5 text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    1º–4º Libertadores Direta
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-sky-400">
                    <span className="w-2 h-2 rounded-full bg-sky-400" />
                    5º–6º Pré-Libertadores
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-indigo-400">
                    <span className="w-2 h-2 rounded-full bg-indigo-400" />
                    7º–12º Copa Sul-Americana
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-rose-400">
                    <span className="w-2 h-2 rounded-full bg-rose-400" />
                    17º–20º Rebaixamento (Série B)
                  </span>
                </>
              ) : activeComp.divisao === 'B' ? (
                <>
                  <span className="inline-flex items-center gap-1.5 text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    1º–4º Acesso à Série A
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-rose-400">
                    <span className="w-2 h-2 rounded-full bg-rose-400" />
                    17º–20º Rebaixamento
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-emerald-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  1º–4º Classificados para a Semifinal do Estadual
                </span>
              )}
            </div>
          </section>
        ))}

      {/* ==================== TAB 1B: CHAVEAMENTO & MATA-MATA ==================== */}
      {activeTab === 'knockout' && (
        <div className="space-y-4">
          {availablePhases.length > 0 && (
            <section className="bg-[#121824] border border-slate-800 rounded-xl p-3.5 space-y-2">
              <ScrollableTabs fadeBgClass="from-[#121824]" ariaLabel="Fases do mata-mata">
                <div className="flex items-center gap-1 min-w-max">
                  <button
                    type="button"
                    onClick={() => setSelectedPhase('ALL')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedPhase === 'ALL'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                    }`}
                  >
                    Todas as Fases ({knockoutFixtures.length} jogos)
                  </button>
                  {availablePhases.map((ph) => (
                    <button
                      key={ph}
                      type="button"
                      onClick={() => setSelectedPhase(ph)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedPhase === ph
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                      }`}
                    >
                      {ph}
                    </button>
                  ))}
                </div>
              </ScrollableTabs>
              {activeComp.categoria === 'COPA_BRASIL' && (
                <div className="text-[11px] text-emerald-400">
                  Premiação crescente por fase até R$ 45M ao campeão
                </div>
              )}
              {activeComp.categoria === 'SUPERCOPA_BRASIL' && (
                <div className="text-[11px] text-amber-300">
                  Último domingo de Janeiro · Jogo único entre o Campeão do Brasileirão Série A e o Campeão da Copa do Brasil · Premiação de R$ 12M ao campeão
                </div>
              )}
              {activeComp.categoria === 'RECOPA_SULAMERICANA' && (
                <div className="text-[11px] text-teal-300">
                  Fevereiro · Decisão em ida e volta entre o Campeão da Libertadores e o Campeão da Sul-Americana · Premiação de R$ 10M ao campeão
                </div>
              )}
            </section>
          )}

          {groupedTies.length === 0 ? (
            <section className="bg-[#121824] border border-slate-800 rounded-xl p-10 text-center space-y-2">
              <h3 className="text-sm font-semibold text-slate-100">
                {activeComp.categoria === 'MUNDIAL'
                  ? 'Aguardando definição do Campeão da Libertadores'
                  : 'Mata-Mata ainda não iniciado'}
              </h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {activeComp.categoria === 'MUNDIAL'
                  ? 'Assim que a Final da Copa Libertadores for encerrada em Novembro, o campeão sul-americano entrará automaticamente nas Quartas do Mundial de Clubes em Dezembro contra clubes da UEFA, CONCACAF, AFC, CAF e OFC.'
                  : 'Os confrontos eliminatórios serão gerados automaticamente assim que a fase de grupos terminar.'}
              </p>
            </section>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {groupedTies.map(({ tieId, fase, legs, result }) => {
                const decider = legs[legs.length - 1];
                const leg1 = legs[0];
                const teamA = clubMap.get(decider.homeClubId);
                const teamB = clubMap.get(decider.awayClubId);
                if (!teamA || !teamB) return null;

                const involvesUser = teamA.id === userClub.id || teamB.id === userClub.id;
                const isTwoLeg = legs.length === 2;
                const deciderHasPenalties =
                  decider.penaltisHome !== null &&
                  decider.penaltisHome !== undefined &&
                  decider.penaltisAway !== null &&
                  decider.penaltisAway !== undefined;

                return (
                  <section
                    key={tieId}
                    className={`rounded-xl border overflow-hidden ${
                      involvesUser
                        ? 'bg-[#132024] border-emerald-500/40'
                        : 'bg-[#121824] border-slate-800'
                    }`}
                  >
                    <div className="px-4 py-2.5 border-b border-slate-800/80 flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-300">
                        {fase} {isTwoLeg ? '· Ida e Volta' : '· Jogo Único'}
                      </span>
                      {result ? (
                        <span className="text-emerald-400 font-semibold">
                          {fase === 'Final' ? 'Campeão:' : 'Avança:'}{' '}
                          {clubMap.get(result.winnerId)?.sigla}
                        </span>
                      ) : (
                        <span className="text-slate-500 font-mono">
                          {formatDateShortBR(leg1.data)}
                          {isTwoLeg ? ` / ${formatDateShortBR(decider.data)}` : ''}
                        </span>
                      )}
                    </div>

                    <div className="p-4 space-y-2.5">
                      {/* Team A (decider home) */}
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setInspectedClubId(teamA.id)}
                          className="flex items-center gap-2 min-w-0 hover:text-emerald-400 cursor-pointer"
                        >
                          <ClubBadge club={teamA} size="xs" />
                          <span
                            className={`truncate ${
                              result?.winnerId === teamA.id
                                ? 'font-bold text-emerald-300'
                                : teamA.id === userClub.id
                                  ? 'font-semibold text-slate-100'
                                  : 'text-slate-200'
                            }`}
                          >
                            {teamA.nome}
                          </span>
                          <span className="text-[10px] text-slate-500 shrink-0">
                            ({teamA.estado})
                          </span>
                        </button>
                        <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                          {isTwoLeg && (
                            <span className="text-[11px] text-slate-500">
                              {leg1.status === 'FINALIZADO' ? leg1.awayGols : '-'} /{' '}
                              {decider.status === 'FINALIZADO' ? decider.homeGols : '-'}
                            </span>
                          )}
                          <span className="text-sm font-bold text-slate-100 w-5 text-right">
                            {result
                              ? result.aggHome
                              : decider.status === 'FINALIZADO'
                                ? decider.homeGols
                                : isTwoLeg && leg1.status === 'FINALIZADO'
                                  ? leg1.awayGols
                                  : '-'}
                          </span>
                        </div>
                      </div>

                      {/* Team B */}
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setInspectedClubId(teamB.id)}
                          className="flex items-center gap-2 min-w-0 hover:text-emerald-400 cursor-pointer"
                        >
                          <ClubBadge club={teamB} size="xs" />
                          <span
                            className={`truncate ${
                              result?.winnerId === teamB.id
                                ? 'font-bold text-emerald-300'
                                : teamB.id === userClub.id
                                  ? 'font-semibold text-slate-100'
                                  : 'text-slate-200'
                            }`}
                          >
                            {teamB.nome}
                          </span>
                          <span className="text-[10px] text-slate-500 shrink-0">
                            ({teamB.estado})
                          </span>
                        </button>
                        <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                          {isTwoLeg && (
                            <span className="text-[11px] text-slate-500">
                              {leg1.status === 'FINALIZADO' ? leg1.homeGols : '-'} /{' '}
                              {decider.status === 'FINALIZADO' ? decider.awayGols : '-'}
                            </span>
                          )}
                          <span className="text-sm font-bold text-slate-100 w-5 text-right">
                            {result
                              ? result.aggAway
                              : decider.status === 'FINALIZADO'
                                ? decider.awayGols
                                : isTwoLeg && leg1.status === 'FINALIZADO'
                                  ? leg1.homeGols
                                  : '-'}
                          </span>
                        </div>
                      </div>

                      {deciderHasPenalties && (
                        <div className="pt-2 border-t border-slate-800/70 text-[11px] font-mono text-amber-400">
                          Pênaltis: {teamA.sigla} {decider.penaltisHome} x {decider.penaltisAway}{' '}
                          {teamB.sigla}
                        </div>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: ARTILHARIA & LÍDERES ==================== */}
      {activeTab === 'scorers' && (
        <div className="space-y-6">
          {/* Seletor explícito: Somente esta competição vs Soma de Todas as Competições */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-200">
                Recorte das estatísticas
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {statsScope === 'COMP'
                  ? `Exibindo somente partidas disputadas em ${activeComp.nome} (máx. ${scopedLeaders.maxClubMatchesInScope} jogo(s) por clube até agora).`
                  : `Soma acumulada de todas as competições da temporada ${career.temporada.ano} (Estadual + Série A/B + Copa do Brasil + Internacionais).`}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0B0F17] border border-slate-800 shrink-0 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setStatsScope('COMP')}
                className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  statsScope === 'COMP'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {activeComp.nomeCurto}
              </button>
              <button
                type="button"
                onClick={() => setStatsScope('ALL')}
                className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  statsScope === 'ALL'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Todas as competições (Soma)
              </button>
            </div>
          </section>

          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100 leading-snug">
                {statsScope === 'COMP'
                  ? `Artilharia — ${activeComp.nome}`
                  : `Artilharia — Todas as competições (Soma ${career.temporada.ano})`}
              </h2>
              <span className="text-xs text-slate-400">
                {statsScope === 'COMP' ? 'Somente esta competição · Top 15' : 'Soma da temporada · Top 15'}
              </span>
            </div>

            {topScorers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 leading-relaxed">
                {statsScope === 'COMP'
                  ? `Nenhum gol registrado ainda em ${activeComp.nome}. Dispute ou simule rodadas para acompanhar a artilharia.`
                  : 'Nenhum gol registrado ainda na temporada. Dispute ou simule rodadas para preencher o ranking.'}
              </div>
            ) : (
              <>
                <table className="w-full table-fixed text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                      <th className="w-8 sm:w-9 py-3 pl-3 sm:pl-4 pr-1 font-medium" title="Posição no ranking">#</th>
                      <th className="py-3 px-1.5 font-medium">Jogador</th>
                      <th className="hidden md:table-cell w-36 lg:w-44 py-3 px-1.5 font-medium">Clube</th>
                      <th className="hidden sm:table-cell w-11 py-3 px-1.5 font-medium" title="Posição em campo">Pos</th>
                      <th className="w-8 sm:w-9 py-3 px-1 font-medium text-right" title="Jogos disputados neste recorte">J</th>
                      <th className="hidden md:table-cell w-14 py-3 px-1.5 font-medium text-right" title="Assistências para gol">Assist.</th>
                      <th className="w-11 sm:w-12 py-3 px-1 font-medium text-right" title="Média de gols por jogo (Gols ÷ Jogos)">G/J</th>
                      <th className="hidden lg:table-cell w-12 py-3 px-1.5 font-medium text-right" title="Nota média nas partidas (4,0 a 10,0)">Nota</th>
                      <th className="w-11 sm:w-14 py-3 pl-1 pr-3 sm:pr-4 font-medium text-right" title="Total de gols marcados">Gols</th>
                      <th className="md:hidden w-7 py-3 pr-2.5"><span className="sr-only">Mais</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {topScorers.map((row, idx) => {
                      const p = row.player;
                      const s = row.stats;
                      const c = clubMap.get(p.clubId);
                      const isUserPlayer = p.clubId === userClub.id;
                      const isExp = expandedScorerId === p.id;
                      return (
                        <Fragment key={p.id}>
                          <tr
                            onClick={() => {
                              if (window.innerWidth < 768) {
                                setExpandedScorerId(isExp ? null : p.id);
                              }
                            }}
                            className={`${isUserPlayer ? 'bg-emerald-500/10' : 'hover:bg-slate-800/30'} md:cursor-default cursor-pointer`}
                          >
                            <td className="py-2.5 pl-3 sm:pl-4 pr-1 font-mono text-xs text-slate-400 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-1.5 font-medium text-slate-100 min-w-0">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="shrink-0">
                                  <PlayerAvatar player={p} club={c} size="xs" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="truncate">{p.nome}</div>
                                  <div className="md:hidden text-[10px] text-slate-400 truncate">
                                    <span className={`font-mono font-bold ${getPositionTextColor(p.posicao)}`}>
                                      {p.posicao}
                                    </span>
                                    {c ? ` · ${c.sigla}` : ''}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="hidden md:table-cell py-2.5 px-1.5 min-w-0">
                              {c && (
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="shrink-0">
                                    <ClubBadge club={c} size="xs" />
                                  </span>
                                  <span
                                    className={`text-xs truncate ${
                                      isUserPlayer ? 'text-emerald-300 font-semibold' : 'text-slate-300'
                                    }`}
                                  >
                                    {c.nome}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className={`hidden sm:table-cell py-2.5 px-1.5 font-mono text-xs font-bold ${getPositionTextColor(p.posicao)}`}>
                              {p.posicao}
                            </td>
                            <td className="py-2.5 px-1 text-right font-mono text-slate-400 tabular-nums">
                              {s.jogos}
                            </td>
                            <td className="hidden md:table-cell py-2.5 px-1.5 text-right font-mono text-sky-400 tabular-nums">
                              {s.assistencias}
                            </td>
                            <td className="py-2.5 px-1 text-right font-mono text-slate-300 tabular-nums">
                              {row.golsPorJogo.toFixed(2).replace('.', ',')}
                            </td>
                            <td className="hidden lg:table-cell py-2.5 px-1.5 text-right font-mono text-slate-400 tabular-nums">
                              {s.notaMedia > 0 ? s.notaMedia.toFixed(2).replace('.', ',') : '—'}
                            </td>
                            <td className="py-2.5 pl-1 pr-3 sm:pr-4 text-right font-mono text-sm sm:text-base font-bold text-emerald-400 tabular-nums">
                              {s.gols}
                            </td>
                            <td className="md:hidden py-2.5 pr-2.5 text-right text-slate-500">
                              {isExp ? (
                                <ChevronUp className="w-3.5 h-3.5 inline" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 inline" />
                              )}
                            </td>
                          </tr>
                          {isExp && (
                            <tr className="md:hidden bg-[#0E1420]">
                              <td colSpan={6} className="px-3.5 py-2.5 text-[11px] text-slate-300">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5">
                                    {c && <ClubBadge club={c} size="xs" />}
                                    <strong className="text-slate-100">{c?.nome ?? '—'}</strong>
                                  </span>
                                  <span className="font-mono tabular-nums text-slate-400">
                                    Assist.: <strong className="text-sky-400">{s.assistencias}</strong> · Nota:{' '}
                                    <strong className="text-slate-200">
                                      {s.notaMedia > 0 ? s.notaMedia.toFixed(2).replace('.', ',') : '—'}
                                    </strong>
                                  </span>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
                <div className="px-4 sm:px-5 py-2.5 border-t border-slate-800/70 bg-[#0E1420] text-[11px] text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
                  <span><strong className="text-slate-300">Jogos</strong> = partidas no recorte</span>
                  <span>·</span>
                  <span><strong className="text-slate-300">Assist.</strong> = assistências</span>
                  <span>·</span>
                  <span><strong className="text-slate-300">G/J</strong> = média de gols por jogo</span>
                  <span>·</span>
                  <span><strong className="text-slate-300">Nota</strong> = nota média nas partidas (4,0–10,0)</span>
                </div>
              </>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Líderes em Assistências</h3>
                  <div className="text-[11px] text-slate-400">
                    {statsScope === 'COMP' ? activeComp.nomeCurto : 'Todas as competições (Soma)'}
                  </div>
                </div>
                <span className="text-xs text-slate-400">Assist. · A/J · Jogos</span>
              </div>
              {topAssisters.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 leading-relaxed">
                  Nenhuma assistência registrada ainda neste recorte. As estatísticas atualizam após cada rodada.
                </div>
              ) : (
                <>
                  <div className="divide-y divide-slate-800/60">
                    {topAssisters.map((row, idx) => {
                      const p = row.player;
                      const s = row.stats;
                      const c = clubMap.get(p.clubId);
                      return (
                        <div key={p.id} className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono text-slate-500 w-4 tabular-nums">{idx + 1}</span>
                            <PlayerAvatar player={p} club={c} size="xs" />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-100 truncate">{p.nome}</div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {c?.nome} · {p.posicao}
                              </div>
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0 flex items-baseline gap-2">
                            <span className="text-sm font-bold text-sky-400">
                              {s.assistencias}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              {row.assistenciasPorJogo.toFixed(2).replace('.', ',')} A/J
                            </span>
                            <span className="text-slate-500 text-[11px]">
                              ({s.jogos}j)
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="px-4 sm:px-5 py-2 border-t border-slate-800/70 bg-[#0E1420] text-[11px] text-slate-400">
                    <strong className="text-slate-300">A/J</strong> = assistências por jogo · <strong className="text-slate-300">(j)</strong> = jogos no recorte
                  </div>
                </>
              )}
            </section>

            <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Disciplina &amp; Cartões</h3>
                  <div className="text-[11px] text-slate-400">
                    {statsScope === 'COMP' ? activeComp.nomeCurto : 'Todas as competições (Soma)'}
                  </div>
                </div>
                <span className="text-xs text-slate-400">Jogos · CA · CV</span>
              </div>
              {topCards.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 leading-relaxed">
                  Nenhum cartão aplicado ainda neste recorte. Acúmulo de amarelos e expulsões aparecerão aqui.
                </div>
              ) : (
                <>
                  <div className="divide-y divide-slate-800/60">
                    {topCards.map((row, idx) => {
                      const p = row.player;
                      const s = row.stats;
                      const c = clubMap.get(p.clubId);
                      return (
                        <div key={p.id} className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono text-slate-500 w-4 tabular-nums">{idx + 1}</span>
                            <PlayerAvatar player={p} club={c} size="xs" />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-100 truncate">{p.nome}</div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {c?.nome} · {p.posicao}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 font-mono tabular-nums shrink-0">
                            <span className="text-slate-500 text-[11px]">({s.jogos}j)</span>
                            <span className="text-amber-400 font-semibold">
                              {s.cartoesAmarelos} CA
                            </span>
                            <span className="text-rose-400 font-semibold">
                              {s.cartoesVermelhos} CV
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="px-4 sm:px-5 py-2 border-t border-slate-800/70 bg-[#0E1420] text-[11px] text-slate-400">
                    <strong className="text-slate-300">CA</strong> = cartões amarelos · <strong className="text-slate-300">CV</strong> = cartões vermelhos (3º CA na competição = 1 jogo de gancho)
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: JOGOS DA RODADA ==================== */}
      {activeTab === 'matches' && (
        <div className="space-y-4">
          <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedRound <= 1}
                onClick={() => setSelectedRound((r) => Math.max(1, r - 1))}
                aria-label="Rodada anterior"
                className="p-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <select
                value={selectedRound}
                onChange={(e) => setSelectedRound(Number(e.target.value))}
                className="bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-xs font-semibold text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                {Array.from({ length: activeComp.totalRodadas }, (_, i) => i + 1).map((r) => (
                  <option key={r} value={r}>
                    Rodada {r}
                    {activeComp.tipo === 'LEAGUE' ? (r <= 19 ? ' (1º Turno)' : ' (2º Turno)') : ''}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={selectedRound >= activeComp.totalRodadas}
                onClick={() =>
                  setSelectedRound((r) => Math.min(activeComp.totalRodadas, r + 1))
                }
                aria-label="Próxima rodada"
                className="p-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {lastCompletedRound > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedRound(lastCompletedRound)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  Última Concluída (R{lastCompletedRound})
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedRound(activeComp.rodadaAtual)}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-semibold text-emerald-300 cursor-pointer whitespace-nowrap"
              >
                Rodada Atual (R{activeComp.rodadaAtual})
              </button>
            </div>
          </section>

          {finishedInRound.length > 0 && (
            <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-800/80 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">
                  Resultados — Rodada {selectedRound} ({activeComp.nomeCurto})
                </h3>
                <span className="text-xs text-slate-500">
                  Clique em uma partida para ver gols e estatísticas
                </span>
              </div>
              <div className="divide-y divide-slate-800/60">
                {finishedInRound.map(renderFixtureRow)}
              </div>
            </section>
          )}

          {upcomingInRound.length > 0 && (
            <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-800/80 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">
                  Próximos Jogos — Rodada {selectedRound} ({activeComp.nomeCurto})
                </h3>
                <span className="text-xs text-slate-400 font-mono tabular-nums">
                  {upcomingInRound[0] ? formatDateBR(upcomingInRound[0].data) : ''}
                </span>
              </div>
              <div className="divide-y divide-slate-800/60">
                {upcomingInRound.map(renderFixtureRow)}
              </div>
            </section>
          )}

          {finishedInRound.length === 0 && upcomingInRound.length === 0 && (
            <div className="bg-[#121824] border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
              Esta rodada pertence ao mata-mata e será definida conforme o avanço da fase anterior.
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 4: SALA DE TROFÉUS & HISTÓRICO ==================== */}
      {activeTab === 'history' && (
        <div className="space-y-5">
          {/* Sala de Troféus do Clube */}
          {(() => {
            const wonTrophies: Array<{
              key: string;
              year: number;
              label: string;
              comp?: Competition;
              categoria: Competition['categoria'];
            }> = [];
            const findCompByCat = (cat: Competition['categoria']) =>
              career.temporada.competicoes.find((c) => c.categoria === cat);

            for (const c of career.temporada.competicoes) {
              if (c.campeaoClubId === userClub.id) {
                wonTrophies.push({
                  key: `cur-${c.id}`,
                  year: c.temporada,
                  label: c.nomeCurto,
                  comp: c,
                  categoria: c.categoria,
                });
              }
            }
            for (const h of historyList) {
              if (h.campeaoSerieAId === userClub.id) {
                wonTrophies.push({
                  key: `h-a-${h.ano}`,
                  year: h.ano,
                  label: 'Brasileirão Série A',
                  comp: career.temporada.competicoes.find(
                    (c) => c.categoria === 'BRASILEIRAO' && c.divisao === 'A'
                  ),
                  categoria: 'BRASILEIRAO',
                });
              }
              if (h.campeaoSerieBId === userClub.id) {
                wonTrophies.push({
                  key: `h-b-${h.ano}`,
                  year: h.ano,
                  label: 'Brasileirão Série B',
                  comp: career.temporada.competicoes.find(
                    (c) => c.categoria === 'BRASILEIRAO' && c.divisao === 'B'
                  ),
                  categoria: 'BRASILEIRAO',
                });
              }
              if (h.campeaoCopaBrasilNome === userClub.nome) {
                wonTrophies.push({
                  key: `h-cb-${h.ano}`,
                  year: h.ano,
                  label: 'Copa do Brasil',
                  comp: findCompByCat('COPA_BRASIL'),
                  categoria: 'COPA_BRASIL',
                });
              }
              if (h.campeaoSupercopaBrasilNome === userClub.nome) {
                wonTrophies.push({
                  key: `h-sc-${h.ano}`,
                  year: h.ano,
                  label: 'Supercopa do Brasil',
                  comp: findCompByCat('SUPERCOPA_BRASIL'),
                  categoria: 'SUPERCOPA_BRASIL',
                });
              }
              if (h.campeaoLibertadoresNome === userClub.nome) {
                wonTrophies.push({
                  key: `h-lib-${h.ano}`,
                  year: h.ano,
                  label: 'Copa Libertadores',
                  comp: findCompByCat('LIBERTADORES'),
                  categoria: 'LIBERTADORES',
                });
              }
              if (h.campeaoSulAmericanaNome === userClub.nome) {
                wonTrophies.push({
                  key: `h-sula-${h.ano}`,
                  year: h.ano,
                  label: 'Copa Sul-Americana',
                  comp: findCompByCat('SUL_AMERICANA'),
                  categoria: 'SUL_AMERICANA',
                });
              }
              if (h.campeaoRecopaSulAmericanaNome === userClub.nome) {
                wonTrophies.push({
                  key: `h-rec-${h.ano}`,
                  year: h.ano,
                  label: 'Recopa Sul-Americana',
                  comp: findCompByCat('RECOPA_SULAMERICANA'),
                  categoria: 'RECOPA_SULAMERICANA',
                });
              }
              if (h.campeaoMundialNome === userClub.nome) {
                wonTrophies.push({
                  key: `h-mun-${h.ano}`,
                  year: h.ano,
                  label: 'Mundial de Clubes',
                  comp: findCompByCat('MUNDIAL'),
                  categoria: 'MUNDIAL',
                });
              }
            }

            return (
              <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-amber-400" />
                    Sala de Troféus — {userClub.nome}
                  </h2>
                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                    {wonTrophies.length} título(s) na carreira
                  </span>
                </div>
                {wonTrophies.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Nenhum troféu conquistado ainda nesta carreira. Vença estaduais, copas ou o Brasileirão para preencher sua galeria.
                  </div>
                ) : (
                  <div className="p-5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                    {wonTrophies.map((t) => (
                      <div
                        key={t.key}
                        className="bg-[#0B0F17] border border-slate-800 rounded-xl p-3.5 flex flex-col items-center text-center gap-2"
                      >
                        <CompetitionTrophyIcon
                          competition={
                            t.comp ?? {
                              id: t.key,
                              nome: t.label,
                              nomeCurto: t.label,
                              categoria: t.categoria,
                            }
                          }
                          size="lg"
                          showFallbackLabel
                        />
                        <div className="text-xs font-semibold text-slate-100 leading-tight">
                          {t.label}
                        </div>
                        <div className="font-mono text-[11px] text-amber-400 tabular-nums">
                          {t.year}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })()}

          {historyList.length > 0 && (
        <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" />
              Galeria de Campeões &amp; Histórico da Carreira
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {historyList.length} temporada(s) encerrada(s)
            </span>
          </div>
          <div className="divide-y divide-slate-800/60">
            {[...historyList].reverse().map((h) => (
              <div key={h.ano} className="p-5 grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
                <div>
                  <div className="font-mono text-lg font-bold text-slate-100 tabular-nums">
                    {h.ano}
                  </div>
                  <div className="text-slate-400 mt-0.5">
                    Sua campanha: <strong className="text-emerald-400">{h.posicaoUsuario}º</strong>{' '}
                    (Série {h.divisaoUsuario}, {h.pontosUsuario} pts)
                  </div>
                </div>
                <div className="space-y-1">
                  <div>
                    <span className="text-slate-500">Série A: </span>
                    <strong className="text-slate-100">{h.campeaoSerieANome}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Série B: </span>
                    <strong className="text-slate-200">{h.campeaoSerieBNome}</strong>
                  </div>
                  {h.campeaoCopaBrasilNome && (
                    <div>
                      <span className="text-slate-500">Copa do Brasil: </span>
                      <strong className="text-emerald-400">{h.campeaoCopaBrasilNome}</strong>
                    </div>
                  )}
                  {h.campeaoSupercopaBrasilNome && (
                    <div>
                      <span className="text-slate-500">Supercopa: </span>
                      <strong className="text-yellow-300">{h.campeaoSupercopaBrasilNome}</strong>
                    </div>
                  )}
                </div>
                <div className="space-y-1">
                  {h.campeaoLibertadoresNome && (
                    <div>
                      <span className="text-slate-500">Libertadores: </span>
                      <strong className="text-amber-400">{h.campeaoLibertadoresNome}</strong>
                    </div>
                  )}
                  {h.campeaoSulAmericanaNome && (
                    <div>
                      <span className="text-slate-500">Sul-Americana: </span>
                      <strong className="text-indigo-400">{h.campeaoSulAmericanaNome}</strong>
                    </div>
                  )}
                  {h.campeaoRecopaSulAmericanaNome && (
                    <div>
                      <span className="text-slate-500">Recopa: </span>
                      <strong className="text-teal-300">{h.campeaoRecopaSulAmericanaNome}</strong>
                    </div>
                  )}
                  {h.campeaoMundialNome && (
                    <div>
                      <span className="text-slate-500">Mundial: </span>
                      <strong className="text-pink-400">{h.campeaoMundialNome}</strong>
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-slate-500">Acesso / Rebaixamento</div>
                  <div className="text-emerald-400 mt-0.5 truncate">
                    Subiram: {h.promovidosIds.map((id) => clubMap.get(id)?.sigla ?? id).join(', ')}
                  </div>
                  <div className="text-rose-400 mt-0.5 truncate">
                    Caíram: {h.rebaixadosIds.map((id) => clubMap.get(id)?.sigla ?? id).join(', ')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
          )}
        </div>
      )}

      {/* Club Squad Inspector Modal */}
      {inspectedClub && inspectedSummary && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="p-5 border-b border-slate-800 space-y-3 bg-[#151D2B]">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <ClubBadge club={inspectedClub} size="lg" />
                  <div className="min-w-0">
                    <div className="text-xs text-slate-400">
                      {inspectedClub.pais && inspectedClub.pais !== 'Brasil'
                        ? `${inspectedClub.pais} (${inspectedClub.confederacao ?? 'INT'})`
                        : `Série ${inspectedClub.divisao}`}{' '}
                      · {inspectedClub.cidade}/{inspectedClub.estado} · REP {inspectedClub.reputacao}
                    </div>
                    <h3 className="text-lg font-bold text-slate-100 truncate">
                      {inspectedClub.nomeCompleto}
                    </h3>
                    <div className="text-xs text-slate-400 mt-0.5 tabular-nums">
                      {inspectedClub.estadio} ({formatNumberBR(inspectedClub.capacidade)}) · Força dos titulares{' '}
                      {inspectedSummary.mediaTitulares.toFixed(1)} · Elenco{' '}
                      {inspectedSummary.mediaOverall.toFixed(1)}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                  {isAdmin && playableClubIds.has(inspectedClub.id) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setLogoDraft(inspectedClub.logoUrl ?? '');
                          setEditingLogo((v) => !v);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5 text-emerald-400" />
                        Escudo (URL)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = inspectedClub.id;
                          setInspectedClubId(null);
                          setEditingLogo(false);
                          onJumpToImportClubSquad(targetId);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-emerald-400" />
                        Substituir Elenco JSON
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setInspectedClubId(null);
                      setEditingLogo(false);
                    }}
                    aria-label="Fechar inspeção"
                    className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {editingLogo && playableClubIds.has(inspectedClub.id) && (
                <div className="pt-2 border-t border-slate-800 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="url"
                      value={logoDraft}
                      onChange={(e) => {
                        setLogoDraft(e.target.value);
                        setLogoError(null);
                      }}
                      placeholder="https://... ou https://share.google/... (vazio restaura padrão)"
                      className="flex-1 min-w-[220px] bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={savingLogo}
                      onClick={async () => {
                        setSavingLogo(true);
                        setLogoError(null);
                        try {
                          const res = await prepareImageUrlForSave(logoDraft);
                          if (!res.ok) {
                            setLogoError(res.error ?? 'Link de imagem inválido.');
                            return;
                          }
                          onUpdateClubLogoUrl(inspectedClub.id, res.url);
                          setEditingLogo(false);
                        } finally {
                          setSavingLogo(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-xs cursor-pointer"
                    >
                      {savingLogo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      {savingLogo ? 'Resolvendo...' : 'Salvar Escudo'}
                    </button>
                  </div>
                  {logoError && <p className="text-[11px] text-rose-400">{logoError}</p>}
                </div>
              )}
            </div>

            <div className="overflow-y-auto flex-1">
              <table className="w-full table-fixed text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-[#121824] border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="hidden sm:table-cell w-10 py-2.5 pl-4 pr-1 font-medium">#</th>
                    <th className="w-11 py-2.5 pl-3 sm:pl-1.5 pr-1 font-medium">
                      <GlossaryTerm term="Pos" />
                    </th>
                    <th className="py-2.5 px-1.5 font-medium">Jogador</th>
                    <th className="hidden sm:table-cell w-11 py-2.5 px-1.5 font-medium text-right">Id</th>
                    <th className="w-11 py-2.5 px-1.5 font-medium text-right">
                      <GlossaryTerm term="OVR" />
                    </th>
                    <th className="hidden sm:table-cell w-11 py-2.5 px-1.5 font-medium text-right">
                      <GlossaryTerm term="POT" />
                    </th>
                    <th className="w-[74px] sm:w-20 py-2.5 pl-1 pr-3 sm:pr-1.5 font-medium text-right">Valor</th>
                    <th className="hidden md:table-cell w-24 py-2.5 pl-1.5 pr-4 font-medium text-right">Salário/mês</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {inspectedPlayers.map((p) => {
                    return (
                      <tr key={p.id} className="hover:bg-slate-800/30">
                        <td className="hidden sm:table-cell py-2 pl-4 pr-1 font-mono text-slate-500 tabular-nums">{p.numeroCamisa}</td>
                        <td className={`py-2 pl-3 sm:pl-1.5 pr-1 font-mono font-bold ${getPositionTextColor(p.posicao)}`}>{p.posicao}</td>
                        <td className="py-2 px-1.5 font-medium text-slate-100 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="shrink-0">
                              <PlayerAvatar player={p} club={inspectedClub} size="xs" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate">
                                {p.nome}
                                {p.ehBaseOuCoringa && <span className="text-[10px] text-emerald-400"> · Base</span>}
                              </div>
                              <div className="sm:hidden text-[10px] text-slate-400 font-mono tabular-nums truncate">
                                #{p.numeroCamisa} · {p.idade}a · POT {p.potencial}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden sm:table-cell py-2 px-1.5 text-right font-mono text-slate-400 tabular-nums">{p.idade}</td>
                        <td className={`py-2 px-1.5 text-right font-mono font-bold tabular-nums ${getOverallTextColor(p.overall)}`}>
                          {p.overall}
                        </td>
                        <td className="hidden sm:table-cell py-2 px-1.5 text-right font-mono text-slate-400 tabular-nums">{p.potencial}</td>
                        <td className="py-2 pl-1 pr-3 sm:pr-1.5 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                          {formatCurrencyBRL(p.valorMercado, true)}
                        </td>
                        <td className="hidden md:table-cell py-2 pl-1.5 pr-4 text-right font-mono text-slate-400 tabular-nums whitespace-nowrap">
                          {formatCurrencyBRL(p.salarioMensal, true)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Folha deslizante: Outros Estaduais (acessível no fim do trilho horizontal) */}
      {otherEstaduaisOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="other-estaduais-title"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
            onClick={() => setOtherEstaduaisOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full sm:max-w-md bg-[#0E131E] border-t sm:border border-slate-700/90 rounded-t-3xl sm:rounded-2xl max-h-[84dvh] flex flex-col overflow-hidden shadow-2xl">
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
              <div className="w-10 h-1 rounded-full bg-slate-700" />
            </div>

            <div className="px-4 pt-1.5 sm:pt-4 pb-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                <h3 id="other-estaduais-title" className="text-sm font-bold text-slate-100">
                  Campeonatos Estaduais ({estadualComps.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOtherEstaduaisOpen(false)}
                aria-label="Fechar estaduais"
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pb-4 space-y-1.5">
              {estadualComps.map((est) => {
                const estStatus = getUserClubCompetitionStatus(
                  est,
                  career.temporada.partidas,
                  userClub
                );
                const isSelected = activeComp.id === est.id;
                return (
                  <button
                    key={est.id}
                    type="button"
                    onClick={() => {
                      setActiveCompId(est.id);
                      setOtherEstaduaisOpen(false);
                    }}
                    className={`w-full min-h-[54px] px-3 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-400/60'
                        : 'bg-[#121824] border-slate-800/90 hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CompetitionTrophyIcon competition={est} size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 leading-snug">
                          {est.nomeCurto}
                        </div>
                        <div className="text-[11px] text-slate-400 leading-tight">
                          {est.clubIds.length} clubes · {est.faseAtual ?? `Rodada ${est.rodadaAtual}/${est.totalRodadas}`}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-medium whitespace-nowrap shrink-0 ${statusBadgeClass(
                        estStatus.tone,
                        isSelected
                      )}`}
                    >
                      {estStatus.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
