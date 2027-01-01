import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Award,
  CheckCircle2,
  FastForward,
  HeartPulse,
  Pause,
  Play,
  ShieldAlert,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  CareerSave,
  Club,
  FormationId,
  MatchEvent,
  Mentality,
  NavSection,
  PassingStyle,
  Player,
  PressingStyle,
} from '../../types';
import {
  LiveMatchState,
  MAX_SUBSTITUTIONS,
  MAX_SUB_WINDOWS,
  buildPostMatchReport,
  canMakeLiveSubstitution,
  computeTeamMatchPower,
  createLiveMatchState,
  makeLiveSubstitution,
  simulateFullMatch,
  simulateNextMinute,
  updateLiveTactics,
} from '../../engine/matchEngine';
import {
  formatCurrencyBRL,
  formatDateBR,
  formatNumberBR,
  getOverallTextColor,
  getPositionTextColor,
} from '../../engine/formatters';
import {
  calculateMatchdayFinance,
  inferCompetitionCategoryFromId,
} from '../../engine/financeEngine';
import {
  computeMatchAdjustedStrength,
  computePreMatchProbabilities,
} from '../../engine/teamStrength';
import { isPlayerSuspendedForCompetition } from '../../engine/playerCondition';
import { resolveClubWithSquad } from '../../engine/clubResolver';
import { soundEngine } from '../../engine/soundEffects';
import { useSoundSettings } from '../../hooks/useSoundSettings';
import { ClubBadge } from '../ClubBadge';
import { CompetitionBadge } from '../CompetitionBadge';
import { GlossaryTerm } from '../GlossaryTerm';
import { PlayerAvatar } from '../PlayerAvatar';

interface MatchdayViewProps {
  career: CareerSave;
  userClub: Club;
  seasonComplete?: boolean;
  onCommitMatchResult: (result: LiveMatchState) => void;
  onAdvanceDate?: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenSeasonSummary?: () => void;
}

type SpeedOption = 1 | 2 | 4;

const SPEED_MS: Record<SpeedOption, number> = {
  1: 620,
  2: 290,
  4: 115,
};

const FORMATIONS: FormationId[] = ['4-4-2', '4-3-3', '3-5-2', '4-2-3-1', '5-3-2'];
const MENTALITIES: Mentality[] = ['Retranca', 'Equilibrado', 'Ofensivo'];
const PASSING_STYLES: PassingStyle[] = ['Curto', 'Misto', 'Longo'];
const PRESSING_STYLES: PressingStyle[] = ['Leve', 'Normal', 'Pressão Alta'];

export function MatchdayView({
  career,
  userClub,
  seasonComplete,
  onCommitMatchResult,
  onAdvanceDate,
  onNavigate,
  onOpenSeasonSummary,
}: MatchdayViewProps) {
  const [liveMatch, setLiveMatch] = useState<LiveMatchState | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<SpeedOption>(2);
  const [halfTimePaused, setHalfTimePaused] = useState(false);
  const [selectedOutId, setSelectedOutId] = useState<string | null>(null);
  const [narrationFilter, setNarrationFilter] = useState<'ALL' | 'KEY'>('ALL');
  const { muted: soundMuted, volume: soundVolume, toggleMute, setVolume } = useSoundSettings();

  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const suppressEventAudioRef = useRef(false);
  const prevFixtureIdRef = useRef<string | null>(null);
  const prevFinalizadoRef = useRef(false);

  const nextFixture = useMemo(() => {
    return career.temporada.partidas
      .filter(
        (f) =>
          f.status === 'AGENDADO' &&
          (f.homeClubId === userClub.id || f.awayClubId === userClub.id)
      )
      .sort((a, b) => a.data.localeCompare(b.data))[0];
  }, [career.temporada.partidas, userClub.id]);

  const homeResolved = useMemo(
    () => (nextFixture ? resolveClubWithSquad(nextFixture.homeClubId, career) : null),
    [nextFixture, career]
  );
  const awayResolved = useMemo(
    () => (nextFixture ? resolveClubWithSquad(nextFixture.awayClubId, career) : null),
    [nextFixture, career]
  );

  const homeClub = homeResolved?.club;
  const awayClub = awayResolved?.club;
  const homePlayers = homeResolved?.players ?? [];
  const awayPlayers = awayResolved?.players ?? [];

  const nextComp = nextFixture
    ? career.temporada.competicoes.find((c) => c.id === nextFixture.competitionId)
    : undefined;

  const userSide: 'home' | 'away' =
    nextFixture && nextFixture.homeClubId === userClub.id ? 'home' : 'away';

  // Pré-jogo: alertas de titulares do usuário indisponíveis (na competição do jogo) ou cansados
  const preMatchWarnings = useMemo(() => {
    const userPlayersMap = new Map(
      career.jogadores
        .filter((p) => p.clubId === userClub.id)
        .map((p) => [p.id, p])
    );
    const unavailable: Player[] = [];
    const tired: Player[] = [];
    for (const id of userClub.tatica.titularesIds) {
      const p = userPlayersMap.get(id);
      if (!p) continue;
      if (
        p.lesionadoRodadas > 0 ||
        isPlayerSuspendedForCompetition(p, nextFixture?.competitionId)
      ) {
        unavailable.push(p);
      } else if (p.atributos.energia < 65) {
        tired.push(p);
      }
    }
    return { unavailable, tired };
  }, [career.jogadores, userClub, nextFixture?.competitionId]);

  // Pré-jogo memoizado e determinístico (evita oscilar público a cada render e usa fonte única de força)
  const preMatchPreview = useMemo(() => {
    if (liveMatch || !nextFixture || !homeClub || !awayClub) return null;

    const previewState = createLiveMatchState(
      nextFixture,
      homeClub,
      awayClub,
      homePlayers,
      awayPlayers,
      userClub.id,
      career.temporada.partidas,
      career.dificuldade ?? 'FACIL'
    );

    const homeStrength = computeMatchAdjustedStrength(homeClub, homePlayers, {
      isHome: true,
      activeLineupIds: previewState.home.onPitchIds,
    });
    const awayStrength = computeMatchAdjustedStrength(awayClub, awayPlayers, {
      isHome: false,
      activeLineupIds: previewState.away.onPitchIds,
    });
    const probabilities = computePreMatchProbabilities(
      homeStrength.forcaAjustada,
      awayStrength.forcaAjustada
    );
    const expectedFinance = calculateMatchdayFinance(
      homeClub,
      awayClub,
      { categoria: inferCompetitionCategoryFromId(nextFixture.competitionId) },
      { isKnockout: Boolean(nextFixture.isMataMata), deterministic: true }
    );

    const homeXI = previewState.home.onPitchIds
      .map((id) => previewState.playersById[id])
      .filter((p): p is Player => Boolean(p));
    const awayXI = previewState.away.onPitchIds
      .map((id) => previewState.playersById[id])
      .filter((p): p is Player => Boolean(p));

    return {
      homeStrength,
      awayStrength,
      probabilities,
      expectedFinance,
      homeXI,
      awayXI,
    };
  }, [
    liveMatch,
    nextFixture,
    homeClub,
    awayClub,
    homePlayers,
    awayPlayers,
    userClub.id,
    career.temporada.partidas,
    career.dificuldade,
  ]);

  // Controla som ambiente contínuo da torcida durante a partida ao vivo
  useEffect(() => {
    if (!liveMatch) {
      soundEngine.stopCrowdAmbience();
      return;
    }

    if (liveMatch.finalizado) {
      soundEngine.setCrowdIntensity(0.08, 0.9);
      return;
    }

    if (isPlaying) {
      soundEngine.startCrowdAmbience(0.24);
    } else if (halfTimePaused) {
      soundEngine.setCrowdIntensity(0.09, 0.5);
    } else {
      soundEngine.setCrowdIntensity(0.11, 0.4);
    }
  }, [liveMatch?.fixtureId, liveMatch?.finalizado, isPlaying, halfTimePaused]);

  // Garante limpeza da torcida ao sair da tela de jogo
  useEffect(() => {
    return () => {
      soundEngine.stopCrowdAmbience();
    };
  }, []);

  // Dispara efeitos sonoros para cada novo evento da partida ao vivo
  useEffect(() => {
    if (!liveMatch) {
      seenEventIdsRef.current.clear();
      prevFixtureIdRef.current = null;
      prevFinalizadoRef.current = false;
      return;
    }

    if (prevFixtureIdRef.current !== liveMatch.fixtureId) {
      prevFixtureIdRef.current = liveMatch.fixtureId;
      seenEventIdsRef.current = new Set(liveMatch.eventos.map((e) => e.id));
      prevFinalizadoRef.current = liveMatch.finalizado;
      return;
    }

    const newEvents = liveMatch.eventos.filter((e) => !seenEventIdsRef.current.has(e.id));
    newEvents.forEach((e) => seenEventIdsRef.current.add(e.id));

    if (!suppressEventAudioRef.current && newEvents.length > 0) {
      // Prioriza eventos de maior impacto no mesmo minuto para evitar excesso de som em 4x
      const hasGoal = newEvents.find(
        (e) => e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI' || e.tipo === 'GOL_CONTRA'
      );
      const hasRed = newEvents.find((e) => e.tipo === 'CARTAO_VERMELHO');
      const hasYellow = newEvents.find((e) => e.tipo === 'CARTAO_AMARELO');
      const hasInjury = newEvents.find((e) => e.tipo === 'LESAO');
      const hasSave = newEvents.find((e) => e.tipo === 'DEFESA_DIFICIL');
      const hasSub = newEvents.find((e) => e.tipo === 'SUBSTITUICAO');
      const hasPenalty = newEvents.find((e) => e.tipo === 'PENALTI_DISPUTA');

      if (hasGoal) {
        soundEngine.playGoal(hasGoal.clubId === userClub.id);
      } else if (hasRed) {
        soundEngine.playRedCard();
      } else if (hasYellow) {
        soundEngine.playYellowCard();
      } else if (hasInjury) {
        soundEngine.playInjury();
      } else if (hasSave) {
        soundEngine.playBigSave();
      } else if (hasSub) {
        soundEngine.playSubstitution();
      } else if (hasPenalty) {
        soundEngine.playWhistle('penalty', 0.9);
      }
    }

    if (liveMatch.finalizado && !prevFinalizadoRef.current) {
      prevFinalizadoRef.current = true;
      const userGoals = userSide === 'home' ? liveMatch.homeGols : liveMatch.awayGols;
      const oppGoals = userSide === 'home' ? liveMatch.awayGols : liveMatch.homeGols;
      const userPens =
        userSide === 'home' ? liveMatch.penaltisHome : liveMatch.penaltisAway;
      const oppPens =
        userSide === 'home' ? liveMatch.penaltisAway : liveMatch.penaltisHome;
      const outcome: 'win' | 'draw' | 'loss' =
        userGoals > oppGoals ||
        (userGoals === oppGoals &&
          userPens !== null &&
          userPens !== undefined &&
          oppPens !== null &&
          oppPens !== undefined &&
          userPens > oppPens)
          ? 'win'
          : userGoals < oppGoals ||
              (userGoals === oppGoals &&
                userPens !== null &&
                userPens !== undefined &&
                oppPens !== null &&
                oppPens !== undefined &&
                userPens < oppPens)
            ? 'loss'
            : 'draw';
      soundEngine.playFullTimeReaction(outcome);
    }

    suppressEventAudioRef.current = false;
  }, [liveMatch, userClub.id, userSide]);

  // Loop de simulação ao vivo minuto a minuto
  useEffect(() => {
    if (!liveMatch || !isPlaying || liveMatch.finalizado || !homeClub || !awayClub) return;

    const timer = window.setInterval(() => {
      setLiveMatch((prev) => {
        if (!prev || prev.finalizado) return prev;
        const next = simulateNextMinute(
          prev,
          homeClub.reputacao,
          awayClub.reputacao,
          userClub.id
        );

        // Pausa automática no intervalo (45') para o técnico ajustar tática/substituições
        if (next.minuto === 45 && prev.minuto === 44) {
          setIsPlaying(false);
          setHalfTimePaused(true);
          soundEngine.playWhistle('halftime', 0.95);
        }

        // Pausa automática se jogador do usuário sofrer lesão
        if (next.requiresUserAttention) {
          setIsPlaying(false);
        }

        if (next.finalizado) {
          setIsPlaying(false);
        }

        return next;
      });
    }, SPEED_MS[speed]);

    return () => window.clearInterval(timer);
  }, [liveMatch?.fixtureId, liveMatch?.finalizado, isPlaying, speed, homeClub, awayClub, userClub.id]);

  const handleStartLive = () => {
    if (!nextFixture || !homeClub || !awayClub) return;
    soundEngine.unlock();
    soundEngine.startCrowdAmbience(0.24);
    soundEngine.playWhistle('kickoff', 1.0);
    const initial = createLiveMatchState(
      nextFixture,
      homeClub,
      awayClub,
      homePlayers,
      awayPlayers,
      userClub.id,
      career.temporada.partidas,
      career.dificuldade ?? 'FACIL'
    );
    seenEventIdsRef.current.clear();
    prevFixtureIdRef.current = initial.fixtureId;
    prevFinalizadoRef.current = false;
    suppressEventAudioRef.current = false;
    setLiveMatch(initial);
    setHalfTimePaused(false);
    setSelectedOutId(null);
    setNarrationFilter('ALL');
    setIsPlaying(true);
  };

  const handleQuickSim = () => {
    if (!nextFixture || !homeClub || !awayClub) return;
    soundEngine.unlock();
    const finalState = simulateFullMatch(
      nextFixture,
      homeClub,
      awayClub,
      homePlayers,
      awayPlayers,
      career.temporada.partidas,
      userClub.id,
      career.dificuldade ?? 'FACIL'
    );
    seenEventIdsRef.current = new Set(finalState.eventos.map((e) => e.id));
    prevFixtureIdRef.current = finalState.fixtureId;
    prevFinalizadoRef.current = true;
    suppressEventAudioRef.current = true;
    setLiveMatch(finalState);
    setIsPlaying(false);
    setHalfTimePaused(false);
    setSelectedOutId(null);
    setNarrationFilter('ALL');

    const userGoals = userSide === 'home' ? finalState.homeGols : finalState.awayGols;
    const oppGoals = userSide === 'home' ? finalState.awayGols : finalState.homeGols;
    soundEngine.playFullTimeReaction(
      userGoals > oppGoals ? 'win' : userGoals < oppGoals ? 'loss' : 'draw'
    );
  };

  const handleFinishRemainingInstant = () => {
    if (!liveMatch || !homeClub || !awayClub) return;
    soundEngine.unlock();
    suppressEventAudioRef.current = true;
    setIsPlaying(false);
    setHalfTimePaused(false);
    let current = liveMatch;
    while (!current.finalizado && current.minuto < 90) {
      current = simulateNextMinute(current, homeClub.reputacao, awayClub.reputacao, userClub.id);
    }
    seenEventIdsRef.current = new Set(current.eventos.map((e) => e.id));
    setLiveMatch(current);
  };

  const findBestLiveBenchReplacement = (
    match: LiveMatchState,
    outPlayer: Player
  ): Player | null => {
    const team = match[userSide];
    const bench = team.benchIds
      .map((id) => match.playersById[id])
      .filter((p): p is Player => Boolean(p));
    if (bench.length === 0) return null;

    const rankScore = (p: Player) => {
      const fit =
        p.posicao === outPlayer.posicao
          ? 60
          : p.posicoesSecundarias.includes(outPlayer.posicao)
            ? 38
            : outPlayer.posicao === 'GOL' || p.posicao === 'GOL'
              ? -100
              : 0;
      const en = match.liveEnergy[p.id] ?? p.atributos.energia;
      return fit + p.overall * 0.7 + en * 0.3;
    };

    return [...bench].sort((a, b) => rankScore(b) - rankScore(a))[0] ?? null;
  };

  const handleApplySubstitution = (inPlayerId: string) => {
    if (!liveMatch || !selectedOutId) return;
    const updated = makeLiveSubstitution(liveMatch, userSide, selectedOutId, inPlayerId);
    setLiveMatch(updated);
    setSelectedOutId(null);
  };

  const handleInstantAutoSub = (outPlayerId: string) => {
    if (!liveMatch) return;
    if (!canMakeLiveSubstitution(liveMatch, userSide).allowed) return;
    const outPlayer = liveMatch.playersById[outPlayerId];
    if (!outPlayer) return;
    const bestIn = findBestLiveBenchReplacement(liveMatch, outPlayer);
    if (!bestIn) return;
    const updated = makeLiveSubstitution(liveMatch, userSide, outPlayerId, bestIn.id);
    setLiveMatch(updated);
    setSelectedOutId(null);
  };

  const handleLiveTacticsPatch = (
    patch: Partial<{
      formacao: FormationId;
      mentalidade: Mentality;
      estiloPasse: PassingStyle;
      marcacao: PressingStyle;
    }>
  ) => {
    if (!liveMatch) return;
    setLiveMatch(updateLiveTactics(liveMatch, userSide, patch));
  };

  const handleConfirmAndAdvance = () => {
    if (!liveMatch || !liveMatch.finalizado) return;
    const finished = liveMatch;
    soundEngine.stopCrowdAmbience();
    setLiveMatch(null);
    setIsPlaying(false);
    setHalfTimePaused(false);
    setSelectedOutId(null);
    setNarrationFilter('ALL');
    onCommitMatchResult(finished);
  };

  // Sem mais jogos agendados na temporada
  if (!nextFixture || !homeClub || !awayClub) {
    return (
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-10 text-center space-y-3">
        <h2 className="text-xl font-bold text-slate-100">
          Temporada {career.temporada.ano} Concluída
        </h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Todas as partidas agendadas do {userClub.nome} nesta temporada já foram disputadas. Confira o resumo completo e faça a virada para {career.temporada.ano + 1}.
        </p>
        <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
          {seasonComplete && onOpenSeasonSummary && (
            <button
              type="button"
              onClick={onOpenSeasonSummary}
              className="px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs cursor-pointer"
            >
              Ver Resumo &amp; Iniciar {career.temporada.ano + 1}
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('competitions')}
            className="px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
          >
            Ver Classificação Final
          </button>
        </div>
      </section>
    );
  }

  // ==================== TELA PRÉ-JOGO ====================
  if (!liveMatch) {
    if (!preMatchPreview) return null;
    const {
      homeStrength,
      awayStrength,
      probabilities,
      expectedFinance,
      homeXI,
      awayXI,
    } = preMatchPreview;

    const formatSignedDelta = (delta: number) =>
      `${delta > 0 ? '+' : ''}${delta.toFixed(1)}`;

    const stageLabel = nextFixture.fase
      ? `${nextFixture.fase}${nextFixture.grupo ? ` · ${nextFixture.grupo}` : ''}${
          nextFixture.perna === 1 ? ' · Ida' : nextFixture.perna === 2 ? ' · Volta' : ''
        }`
      : `Rodada ${nextFixture.rodada}`;

    return (
      <div className="space-y-6">
        {/* Hero Matchup Banner */}
        <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-800/80 bg-[#151D2C] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span className="font-medium text-slate-200 inline-flex items-center gap-2">
              <CompetitionBadge competition={nextComp} size="xs" />
              <span>
                {nextComp?.nome} · {stageLabel}
              </span>
            </span>
            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
              <span>
                {formatDateBR(nextFixture.data)} · {nextFixture.horario}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="font-sans">{nextFixture.estadio}</span>
            </div>
          </div>

          <div className="p-4 sm:p-6 space-y-4">
            {/* Confronto */}
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-6">
              {/* Home Team */}
              <div className="min-w-0 flex flex-col items-center text-center gap-1.5">
                <ClubBadge club={homeClub} size="md" className="sm:hidden" />
                <ClubBadge club={homeClub} size="lg" className="hidden sm:block" />
                <div className="min-w-0 w-full space-y-0.5">
                  <div className="text-[10px] uppercase tracking-wider text-emerald-400/90 font-semibold">
                    Mandante
                  </div>
                  <h2 className="text-sm sm:text-lg font-bold text-slate-100 leading-tight truncate">
                    {homeClub.nome}
                  </h2>
                  <div className="text-[11px] sm:text-xs text-slate-400 truncate">
                    {homeClub.tatica.formacao} · {homeClub.tatica.mentalidade}
                  </div>
                </div>
              </div>

              {/* Center VS */}
              <div className="shrink-0 flex flex-col items-center justify-center text-center px-1.5 sm:px-3">
                <div className="font-mono text-xl sm:text-3xl font-bold text-slate-500 tracking-widest">
                  VS
                </div>
              </div>

              {/* Away Team */}
              <div className="min-w-0 flex flex-col items-center text-center gap-1.5">
                <ClubBadge club={awayClub} size="md" className="sm:hidden" />
                <ClubBadge club={awayClub} size="lg" className="hidden sm:block" />
                <div className="min-w-0 w-full space-y-0.5">
                  <div className="text-[10px] uppercase tracking-wider text-sky-400/90 font-semibold">
                    Visitante
                  </div>
                  <h2 className="text-sm sm:text-lg font-bold text-slate-100 leading-tight truncate">
                    {awayClub.nome}
                  </h2>
                  <div className="text-[11px] sm:text-xs text-slate-400 truncate">
                    {awayClub.tatica.formacao} · {awayClub.tatica.mentalidade}
                  </div>
                </div>
              </div>
            </div>

            {/* Comparação de Força: Base do XI Titular (fonte única) + Força Ajustada para a Partida */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
              {[
                {
                  key: 'home',
                  club: homeClub,
                  strength: homeStrength,
                  accentText: 'text-emerald-400',
                  accentDeltaPos: 'text-emerald-300',
                },
                {
                  key: 'away',
                  club: awayClub,
                  strength: awayStrength,
                  accentText: 'text-sky-400',
                  accentDeltaPos: 'text-sky-300',
                },
              ].map((side) => (
                <div
                  key={side.key}
                  className="rounded-xl bg-[#0D1320] border border-slate-800/80 px-3 py-2.5 space-y-1 text-center"
                >
                  <div className="text-[10px] sm:text-[11px] text-slate-400 leading-tight">
                    Força ajustada para a partida
                  </div>
                  <div className="flex flex-wrap items-baseline justify-center gap-x-1.5 gap-y-0.5 font-mono tabular-nums">
                    <span className={`text-base sm:text-lg font-bold ${side.accentText}`}>
                      {side.strength.forcaAjustada.toFixed(1)}
                    </span>
                    <span
                      className={`text-[11px] font-semibold ${
                        side.strength.deltaTotal >= 0 ? side.accentDeltaPos : 'text-rose-400'
                      }`}
                    >
                      ({formatSignedDelta(side.strength.deltaTotal)})
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-300 font-mono tabular-nums">
                    Força dos titulares:{' '}
                    <strong className={getOverallTextColor(side.strength.forcaBaseXI)}>
                      {side.strength.forcaBaseXI.toFixed(1)}
                    </strong>
                  </div>
                  <div className="text-[10px] text-slate-500 leading-snug">
                    {side.strength.fatores.length > 0
                      ? side.strength.fatores
                          .map((f) => `${f.label} ${formatSignedDelta(f.delta)}`)
                          .join(' · ')
                      : 'Sem ajustes ativos'}
                  </div>
                </div>
              ))}
            </div>

            {/* Público Esperado, Renda Estimada e Probabilidades — todos explicitamente rotulados */}
            <div className="rounded-xl bg-[#0D1320]/80 border border-slate-800/80 p-3 sm:p-3.5 space-y-3">
              <div className="grid grid-cols-2 gap-2.5 text-center sm:text-left sm:flex sm:flex-wrap sm:items-center sm:justify-between">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">
                    Público esperado
                  </div>
                  <div className="font-mono text-xs sm:text-sm font-semibold text-slate-100 tabular-nums mt-0.5">
                    ~{formatNumberBR(expectedFinance.publico)} torcedores
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">
                    Renda líquida estimada
                  </div>
                  <div className="font-mono text-xs sm:text-sm font-semibold text-emerald-400 tabular-nums mt-0.5">
                    {formatCurrencyBRL(expectedFinance.rendaLiquida, true)}
                  </div>
                </div>
              </div>

              <div className="pt-2.5 border-t border-slate-800/70 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-400">
                  <span className="font-medium text-slate-300">Probabilidades pré-jogo</span>
                  <span className="text-[10px] text-slate-500">
                    Com base na força ajustada
                  </span>
                </div>
                <div className="h-2 rounded-full overflow-hidden bg-slate-800 flex">
                  <div
                    className="bg-emerald-500 h-full transition-all"
                    style={{ width: `${probabilities.homeWinPct}%` }}
                  />
                  <div
                    className="bg-slate-500 h-full transition-all"
                    style={{ width: `${probabilities.drawPct}%` }}
                  />
                  <div
                    className="bg-sky-500 h-full transition-all"
                    style={{ width: `${probabilities.awayWinPct}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono tabular-nums">
                  <div className="text-left text-emerald-400 truncate">
                    {homeClub.sigla}: <strong>{probabilities.homeWinPct}%</strong>
                  </div>
                  <div className="text-center text-slate-300 truncate">
                    Empate: <strong>{probabilities.drawPct}%</strong>
                  </div>
                  <div className="text-right text-sky-400 truncate">
                    {awayClub.sigla}: <strong>{probabilities.awayWinPct}%</strong>
                  </div>
                </div>
              </div>
            </div>

            {onAdvanceDate && career.temporada.dataAtual < nextFixture.data && (
              <div className="pt-2 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">
                  Próximo compromisso em{' '}
                  <strong className="font-mono text-slate-200">{formatDateBR(nextFixture.data)}</strong>
                </span>
                <button
                  type="button"
                  onClick={onAdvanceDate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-semibold transition-colors cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
                  Avançar data
                </button>
              </div>
            )}

            <div className="pt-2 border-t border-slate-800/70 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleStartLive}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Jogar ao Vivo
              </button>
              <button
                type="button"
                onClick={handleQuickSim}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                <Zap className="w-4 h-4 text-amber-400" />
                Simular Rápido
              </button>
            </div>
          </div>
        </section>

        {/* Pre-Match Lineup Warnings */}
        {(preMatchWarnings.unavailable.length > 0 || preMatchWarnings.tired.length > 0) && (
          <div className="bg-amber-950/30 border border-amber-800/50 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-amber-200 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>
                {preMatchWarnings.unavailable.length > 0 && (
                  <strong>
                    {preMatchWarnings.unavailable.length} titular(es) indisponível(is) (
                    {preMatchWarnings.unavailable
                      .map((p) =>
                        p.lesionadoRodadas > 0
                          ? `${p.nome} - DM ${p.lesionadoRodadas}j`
                          : `${p.nome} - Suspenso`
                      )
                      .join(', ')}
                    ){' '}
                  </strong>
                )}
                {preMatchWarnings.tired.length > 0 && (
                  <strong>
                    {preMatchWarnings.tired.length} titular(es) cansado(s) (&lt;65%)
                  </strong>
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('squad')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-medium whitespace-nowrap cursor-pointer"
            >
              Ajustar Elenco
            </button>
          </div>
        )}

        {/* Probable Lineups Side-by-Side */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[
            {
              club: homeClub,
              xi: homeXI,
              strength: homeStrength,
              label: 'Escalação Mandante',
            },
            {
              club: awayClub,
              xi: awayXI,
              strength: awayStrength,
              label: 'Escalação Visitante',
            },
          ].map((side) => (
            <section
              key={side.club.id}
              className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="px-5 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <ClubBadge club={side.club} size="xs" />
                  <h3 className="text-sm font-semibold text-slate-100 truncate">
                    {side.club.nome} ({side.club.tatica.formacao})
                  </h3>
                </div>
                <span className="text-xs text-slate-400 whitespace-nowrap shrink-0 font-mono tabular-nums">
                  Força {side.strength.forcaBaseXI.toFixed(1)} · {side.club.tatica.estiloPasse ?? 'Misto'} ·{' '}
                  {side.club.tatica.marcacao ?? 'Normal'}
                </span>
              </div>
              <div className="px-5 py-1.5 border-b border-slate-800/50 bg-[#0F1522] flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-500">
                <span>
                  <GlossaryTerm term="Pos" /> · Jogador
                </span>
                <div className="flex items-center gap-3">
                  <span>Energia</span>
                  <GlossaryTerm term="OVR" />
                </div>
              </div>
              <div className="divide-y divide-slate-800/50">
                {side.xi.map((p) => (
                  <div
                    key={p.id}
                    className="px-5 py-2 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`font-mono font-bold w-7 ${getPositionTextColor(p.posicao)}`}>
                        {p.posicao}
                      </span>
                      <PlayerAvatar player={p} club={side.club} size="xs" />
                      <span className="text-slate-100 font-medium truncate">{p.nome}</span>
                      {p.lesionadoRodadas > 0 && (
                        <span className="text-[10px] text-rose-400 font-semibold">Lesionado</span>
                      )}
                      {p.suspensoRodadas > 0 && (
                        <span className="text-[10px] text-amber-400 font-semibold">Suspenso</span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                      <span className={p.atributos.energia < 65 ? 'text-amber-400' : 'text-sky-400'}>
                        {p.atributos.energia}%
                      </span>
                      <span className={`font-bold w-6 text-right ${getOverallTextColor(p.overall)}`}>
                        {p.overall}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    );
  }

  // ==================== TELA AO VIVO / PÓS-JOGO ====================
  const userLiveTeam = liveMatch[userSide];
  const userOnPitchPlayers = userLiveTeam.onPitchIds
    .map((id) => liveMatch.playersById[id])
    .filter((p): p is Player => Boolean(p));
  const selectedOutPlayer = selectedOutId ? liveMatch.playersById[selectedOutId] ?? null : null;
  const userBenchPlayers = userLiveTeam.benchIds
    .map((id) => liveMatch.playersById[id])
    .filter((p): p is Player => Boolean(p))
    .sort((a, b) => {
      if (selectedOutPlayer) {
        const fitA =
          a.posicao === selectedOutPlayer.posicao
            ? 2
            : a.posicoesSecundarias.includes(selectedOutPlayer.posicao)
              ? 1
              : 0;
        const fitB =
          b.posicao === selectedOutPlayer.posicao
            ? 2
            : b.posicoesSecundarias.includes(selectedOutPlayer.posicao)
              ? 1
              : 0;
        if (fitB !== fitA) return fitB - fitA;
      }
      const enA = liveMatch.liveEnergy[a.id] ?? a.atributos.energia;
      const enB = liveMatch.liveEnergy[b.id] ?? b.atributos.energia;
      return b.overall * 0.7 + enB * 0.3 - (a.overall * 0.7 + enA * 0.3);
    });
  const injuredUserOnPitchId = userLiveTeam.onPitchIds.find(
    (id) => Boolean(userLiveTeam.injuredIds[id])
  );

  const subAvailability = canMakeLiveSubstitution(liveMatch, userSide);
  const canSubNow = subAvailability.allowed;

  const userLivePower = computeTeamMatchPower(
    userLiveTeam,
    liveMatch.playersById,
    liveMatch.liveEnergy,
    userSide === 'home',
    userClub.reputacao
  );
  const userTacticalChangesCount = liveMatch.eventos.filter(
    (e) => e.tipo === 'TATICA' && e.clubId === userClub.id
  ).length;

  const postMatchReport = liveMatch.finalizado
    ? buildPostMatchReport(liveMatch, career, userClub.id)
    : null;

  const filteredEvents =
    narrationFilter === 'KEY'
      ? liveMatch.eventos.filter((ev) => ev.tipo !== 'LANCE' && ev.tipo !== 'MARCO')
      : liveMatch.eventos;
  const reversedEvents = [...filteredEvents].reverse();

  const homeGoalEvents = liveMatch.eventos.filter(
    (e) =>
      e.clubId === liveMatch.home.clubId &&
      (e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI' || e.tipo === 'GOL_CONTRA')
  );
  const awayGoalEvents = liveMatch.eventos.filter(
    (e) =>
      e.clubId === liveMatch.away.clubId &&
      (e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI' || e.tipo === 'GOL_CONTRA')
  );

  const renderEventLabel = (ev: MatchEvent) => {
    switch (ev.tipo) {
      case 'GOL':
        return { tag: 'GOL', cls: 'text-emerald-400 font-bold' };
      case 'GOL_PENALTI':
        return { tag: 'GOL (P)', cls: 'text-emerald-400 font-bold' };
      case 'GOL_CONTRA':
        return { tag: 'GOL CONTRA', cls: 'text-emerald-300 font-bold' };
      case 'CARTAO_AMARELO':
        return { tag: 'AMARELO', cls: 'text-amber-400 font-semibold' };
      case 'CARTAO_VERMELHO':
        return { tag: 'VERMELHO', cls: 'text-rose-400 font-bold' };
      case 'LESAO':
        return {
          tag: ev.gravidadeLesao === 'GRAVE' ? 'LESÃO GRAVE' : 'LESÃO LEVE',
          cls: 'text-rose-400 font-semibold',
        };
      case 'SUBSTITUICAO':
        return { tag: 'TROCA', cls: 'text-sky-400 font-semibold' };
      case 'TATICA':
        return { tag: 'TÁTICA', cls: 'text-indigo-400 font-semibold' };
      case 'DEFESA_DIFICIL':
        return { tag: 'DEFESA', cls: 'text-cyan-400 font-semibold' };
      case 'PENALTI_DISPUTA':
        return { tag: 'PÊNALTIS', cls: 'text-amber-400 font-bold' };
      case 'MARCO':
        return { tag: 'APITO', cls: 'text-slate-300 font-semibold' };
      default:
        return { tag: 'LANCE', cls: 'text-slate-400 font-medium' };
    }
  };

  const hasPenaltyShootout =
    liveMatch.penaltisHome !== null &&
    liveMatch.penaltisHome !== undefined &&
    liveMatch.penaltisAway !== null &&
    liveMatch.penaltisAway !== undefined;

  return (
    <div className="space-y-5">
      {/* Live Scoreboard */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-800/80 bg-[#151D2C] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span className="inline-flex items-center gap-2 text-slate-200 font-medium">
            <CompetitionBadge competition={nextComp} size="xs" />
            <span>
              {nextComp?.nome} · {nextFixture.fase ?? `Rodada ${liveMatch.rodada}`}
              {nextFixture.perna === 1 ? ' (Ida)' : nextFixture.perna === 2 ? ' (Volta)' : ''} ·{' '}
              {liveMatch.estadio}
            </span>
          </span>
          <span className="font-mono tabular-nums">
            Público: {formatNumberBR(liveMatch.publico)} · Renda:{' '}
            {formatCurrencyBRL(liveMatch.renda, true)}
          </span>
        </div>

        <div className="p-4 sm:p-6">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start sm:items-center gap-2 sm:gap-5">
            {/* Home */}
            <div className="min-w-0 flex flex-col sm:flex-row items-center sm:justify-end gap-1.5 sm:gap-3 text-center sm:text-right">
              <div className="order-2 sm:order-1 min-w-0 w-full sm:w-auto">
                <div className="text-xs sm:text-lg lg:text-xl font-bold text-slate-100 leading-tight truncate">
                  {homeClub.nome}
                </div>
                <div className="text-[10px] sm:text-xs text-slate-400 font-mono truncate">
                  {liveMatch.home.tatica.formacao} · {liveMatch.home.tatica.mentalidade}
                </div>
              </div>
              <div className="order-1 sm:order-2 shrink-0">
                <ClubBadge club={homeClub} size="md" />
              </div>
            </div>

            {/* Score & Clock */}
            <div className="shrink-0 min-w-[76px] sm:min-w-[116px] px-1 sm:px-2 flex flex-col items-center justify-center text-center">
              <div className="font-mono text-2xl sm:text-4xl font-extrabold text-slate-100 tabular-nums tracking-tight whitespace-nowrap leading-none">
                {liveMatch.homeGols} <span className="text-slate-600">-</span> {liveMatch.awayGols}
              </div>
              {nextFixture.perna === 2 && (
                <div className="font-mono text-[9px] sm:text-[10px] text-slate-400 tabular-nums mt-1 whitespace-nowrap">
                  Agr: {liveMatch.homeGols + (liveMatch.firstLegHomeAgg ?? 0)} -{' '}
                  {liveMatch.awayGols + (liveMatch.firstLegAwayAgg ?? 0)}
                </div>
              )}
              {hasPenaltyShootout && (
                <div className="font-mono text-[10px] sm:text-xs font-bold text-amber-400 tabular-nums mt-0.5 whitespace-nowrap">
                  Pên: {liveMatch.penaltisHome} - {liveMatch.penaltisAway}
                </div>
              )}
              <div className="mt-1 font-mono text-[10px] sm:text-xs font-bold tabular-nums text-emerald-400 whitespace-nowrap">
                {liveMatch.finalizado
                  ? 'ENCERRADO'
                  : halfTimePaused
                    ? "INT (45')"
                    : `${String(liveMatch.minuto).padStart(2, '0')}'`}
              </div>
            </div>

            {/* Away */}
            <div className="min-w-0 flex flex-col sm:flex-row items-center gap-1.5 sm:gap-3 text-center sm:text-left">
              <div className="shrink-0">
                <ClubBadge club={awayClub} size="md" />
              </div>
              <div className="min-w-0 w-full sm:w-auto">
                <div className="text-xs sm:text-lg lg:text-xl font-bold text-slate-100 leading-tight truncate">
                  {awayClub.nome}
                </div>
                <div className="text-[10px] sm:text-xs text-slate-400 font-mono truncate">
                  {liveMatch.away.tatica.formacao} · {liveMatch.away.tatica.mentalidade}
                </div>
              </div>
            </div>
          </div>

          {/* Goalscorers Row (aligned left/right so badges stay level) */}
          {(homeGoalEvents.length > 0 || awayGoalEvents.length > 0) && (
            <div className="mt-3 pt-2.5 border-t border-slate-800/60 grid grid-cols-2 gap-3 text-[11px] text-emerald-400/90">
              <div className="space-y-0.5 text-left sm:text-right min-w-0">
                {homeGoalEvents.map((g) => (
                  <div key={g.id} className="truncate">
                    {g.playerNome} {g.minuto}&apos;
                    {g.tipo === 'GOL_PENALTI' ? ' (P)' : g.tipo === 'GOL_CONTRA' ? ' (GC)' : ''}
                  </div>
                ))}
              </div>
              <div className="space-y-0.5 text-right sm:text-left min-w-0">
                {awayGoalEvents.map((g) => (
                  <div key={g.id} className="truncate">
                    {g.playerNome} {g.minuto}&apos;
                    {g.tipo === 'GOL_PENALTI' ? ' (P)' : g.tipo === 'GOL_CONTRA' ? ' (GC)' : ''}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 90-minute Progress Bar */}
          <div className="mt-5 h-1.5 bg-[#0B0F17] rounded-full overflow-hidden border border-slate-800/80">
            <div
              className="h-full bg-emerald-500 transition-all duration-150"
              style={{ width: `${(liveMatch.minuto / 90) * 100}%` }}
            />
          </div>

          {/* Match Playback Bar */}
          <div className="mt-4 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            {!liveMatch.finalizado ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.unlock();
                      const resumingSecondHalf = halfTimePaused && !isPlaying;
                      setHalfTimePaused(false);
                      setIsPlaying((p) => {
                        const nextPlaying = !p;
                        if (resumingSecondHalf && nextPlaying) {
                          soundEngine.playWhistle('kickoff', 0.95);
                        }
                        return nextPlaying;
                      });
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5 fill-current" />
                        Pausar (Tática / Trocas)
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        {halfTimePaused
                          ? 'Iniciar 2º Tempo'
                          : liveMatch.minuto === 0
                            ? 'Iniciar Partida'
                            : 'Continuar'}
                      </>
                    )}
                  </button>

                  {/* Speed 1x / 2x / 4x */}
                  <div className="flex items-center gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800">
                    {([1, 2, 4] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSpeed(s)}
                        className={`px-2.5 py-1 rounded text-xs font-mono font-semibold transition-colors cursor-pointer ${
                          speed === s
                            ? 'bg-slate-800 text-emerald-400'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {s}x
                      </button>
                    ))}
                  </div>

                  {/* Stadium Sound Toggle & Volume */}
                  <div className="flex items-center gap-2 px-2.5 py-1 bg-[#0B0F17] rounded-lg border border-slate-800">
                    <button
                      type="button"
                      onClick={toggleMute}
                      title={soundMuted ? 'Ativar som do estádio' : 'Silenciar som do estádio'}
                      aria-label={soundMuted ? 'Ativar som do estádio' : 'Silenciar som do estádio'}
                      className={`p-1 rounded transition-colors cursor-pointer ${
                        soundMuted
                          ? 'text-slate-500 hover:text-slate-200'
                          : 'text-emerald-400 hover:text-emerald-300'
                      }`}
                    >
                      {soundMuted ? (
                        <VolumeX className="w-3.5 h-3.5" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={soundMuted ? 0 : Math.round(soundVolume * 100)}
                      onChange={(e) => setVolume(Number(e.target.value) / 100)}
                      aria-label="Volume do estádio"
                      className="w-16 h-1 accent-emerald-500 cursor-pointer hidden sm:block"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleFinishRemainingInstant}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 whitespace-nowrap cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5 text-amber-400" />
                  Simular Restante
                </button>
              </>
            ) : (
              <div className="w-full flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Fim de jogo! Clique abaixo para registrar estatísticas, atualizar energia, moral, artilharia e simular o restante da rodada.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleConfirmAndAdvance}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
                >
                  Confirmar Resultado &amp; Avançar Rodada
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Live Injury Attention Alert */}
      {liveMatch.requiresUserAttention && !liveMatch.finalizado && (
        <div className="bg-rose-950/40 border border-rose-800/70 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{liveMatch.requiresUserAttention}</span>
          </div>
          {injuredUserOnPitchId && canSubNow && userBenchPlayers.length > 0 && (
            <button
              type="button"
              onClick={() => handleInstantAutoSub(injuredUserOnPitchId)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-semibold text-xs whitespace-nowrap cursor-pointer shrink-0"
            >
              <Zap className="w-3.5 h-3.5" />
              Trocar Lesionado Agora
            </button>
          )}
        </div>
      )}

      {/* Main Matchday 12-Col Body */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left (7 cols): Live Stats + Play-by-Play Narration */}
        <div className="xl:col-span-7 space-y-5">
          {/* Match Statistics Panel */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">Estatísticas da Partida</h3>
              <span className="text-[11px] text-slate-500 font-mono">
                {liveMatch.home.clubSigla} vs {liveMatch.away.clubSigla}
              </span>
            </div>
            {(
              [
                {
                  key: 'posse',
                  label: <span>Posse de Bola</span>,
                  home: liveMatch.stats.posseHome,
                  away: liveMatch.stats.posseAway,
                  homeText: `${liveMatch.stats.posseHome}%`,
                  awayText: `${liveMatch.stats.posseAway}%`,
                },
                {
                  key: 'xg',
                  label: (
                    <span>
                      Gols Esperados (<GlossaryTerm term="xG" />)
                    </span>
                  ),
                  home: liveMatch.stats.xgHome ?? 0,
                  away: liveMatch.stats.xgAway ?? 0,
                  homeText: (liveMatch.stats.xgHome ?? 0).toFixed(2),
                  awayText: (liveMatch.stats.xgAway ?? 0).toFixed(2),
                },
                {
                  key: 'finalizacoes',
                  label: <span>Finalizações</span>,
                  home: liveMatch.stats.finalizacoesHome,
                  away: liveMatch.stats.finalizacoesAway,
                  homeText: String(liveMatch.stats.finalizacoesHome),
                  awayText: String(liveMatch.stats.finalizacoesAway),
                },
                {
                  key: 'chutesNoAlvo',
                  label: <span>Chutes no Alvo</span>,
                  home: liveMatch.stats.chutesNoAlvoHome,
                  away: liveMatch.stats.chutesNoAlvoAway,
                  homeText: String(liveMatch.stats.chutesNoAlvoHome),
                  awayText: String(liveMatch.stats.chutesNoAlvoAway),
                },
                {
                  key: 'escanteios',
                  label: <span>Escanteios</span>,
                  home: liveMatch.stats.escanteiosHome,
                  away: liveMatch.stats.escanteiosAway,
                  homeText: String(liveMatch.stats.escanteiosHome),
                  awayText: String(liveMatch.stats.escanteiosAway),
                },
                {
                  key: 'faltas',
                  label: <span>Faltas Cometidas</span>,
                  home: liveMatch.stats.faltasHome,
                  away: liveMatch.stats.faltasAway,
                  homeText: String(liveMatch.stats.faltasHome),
                  awayText: String(liveMatch.stats.faltasAway),
                },
                {
                  key: 'amarelos',
                  label: <span>Cartões Amarelos</span>,
                  home: liveMatch.stats.cartoesAmarelosHome,
                  away: liveMatch.stats.cartoesAmarelosAway,
                  homeText: String(liveMatch.stats.cartoesAmarelosHome),
                  awayText: String(liveMatch.stats.cartoesAmarelosAway),
                },
                {
                  key: 'vermelhos',
                  label: <span>Cartões Vermelhos</span>,
                  home: liveMatch.stats.cartoesVermelhosHome,
                  away: liveMatch.stats.cartoesVermelhosAway,
                  homeText: String(liveMatch.stats.cartoesVermelhosHome),
                  awayText: String(liveMatch.stats.cartoesVermelhosAway),
                },
              ]
            ).map((row) => {
              const total = row.home + row.away;
              const homePct = total > 0 ? Math.round((row.home / total) * 100) : 50;
              return (
                <div key={row.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-mono font-semibold text-slate-100 w-14">
                      {row.homeText}
                    </span>
                    <span className="text-slate-400">{row.label}</span>
                    <span className="font-mono font-semibold text-slate-100 w-14 text-right">
                      {row.awayText}
                    </span>
                  </div>
                  <div className="h-1.5 bg-[#0B0F17] rounded-full overflow-hidden flex gap-0.5">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-200"
                      style={{ width: `${homePct}%` }}
                    />
                    <div
                      className="h-full bg-sky-500/80 transition-all duration-200"
                      style={{ width: `${100 - homePct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </section>

          {/* Live Narration Feed */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h3 className="text-sm font-semibold text-slate-100">Narração Lance a Lance</h3>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {reversedEvents.length} lance(s)
                </span>
              </div>
              <div className="flex items-center gap-1 p-0.5 bg-[#0B0F17] rounded-lg border border-slate-800 text-[11px]">
                <button
                  type="button"
                  onClick={() => setNarrationFilter('ALL')}
                  className={`px-2 py-0.5 rounded font-medium transition-colors cursor-pointer ${
                    narrationFilter === 'ALL'
                      ? 'bg-slate-800 text-emerald-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Todos
                </button>
                <button
                  type="button"
                  onClick={() => setNarrationFilter('KEY')}
                  className={`px-2 py-0.5 rounded font-medium transition-colors cursor-pointer ${
                    narrationFilter === 'KEY'
                      ? 'bg-slate-800 text-emerald-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Decisivos
                </button>
              </div>
            </div>

            <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-800/60">
              {reversedEvents.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {liveMatch.minuto === 0
                    ? 'Aguardando o apito inicial...'
                    : 'Partida estudada no meio-campo — nenhum lance registrado neste filtro até o momento.'}
                </div>
              ) : (
                reversedEvents.map((ev) => {
                  const meta = renderEventLabel(ev);
                  const isUserEvent = ev.clubId === userClub.id && ev.tipo !== 'MARCO';
                  return (
                    <div
                      key={ev.id}
                      className={`px-5 py-3 flex items-start gap-3 text-xs ${
                        ev.tipo === 'GOL' || ev.tipo === 'GOL_PENALTI'
                          ? 'bg-emerald-500/8'
                          : ev.tipo === 'TATICA'
                            ? 'bg-indigo-500/8'
                            : ev.tipo === 'MARCO'
                              ? 'bg-slate-800/30'
                              : ''
                      }`}
                    >
                      <span className="font-mono font-bold text-slate-400 w-8 shrink-0 tabular-nums">
                        {ev.minuto}&apos;
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={`font-mono text-[11px] ${meta.cls}`}>{meta.tag}</span>
                          {isUserEvent && (
                            <span className="text-[10px] text-slate-500">· {userClub.sigla}</span>
                          )}
                        </div>
                        <p className="text-slate-200 mt-0.5 leading-relaxed">{ev.descricao}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Right (5 cols): Live Tactics & 5 Substitutions (3 Windows) OR Full Post-Match Report */}
        <div className="xl:col-span-5 space-y-5">
          {!liveMatch.finalizado ? (
            <>
              {/* Live Tactics Editor */}
              <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                    Tática em Tempo Real ({userClub.sigla})
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    {userTacticalChangesCount > 0
                      ? `${userTacticalChangesCount} ajuste(s) no jogo`
                      : 'Efeito imediato no motor'}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800/80">
                  {FORMATIONS.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => handleLiveTacticsPatch({ formacao: f })}
                      className={`py-1 rounded font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                        userLiveTeam.tatica.formacao === f
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Mentalidade</label>
                    <select
                      value={userLiveTeam.tatica.mentalidade}
                      onChange={(e) =>
                        handleLiveTacticsPatch({ mentalidade: e.target.value as Mentality })
                      }
                      className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      {MENTALITIES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Passe</label>
                    <select
                      value={userLiveTeam.tatica.estiloPasse}
                      onChange={(e) =>
                        handleLiveTacticsPatch({ estiloPasse: e.target.value as PassingStyle })
                      }
                      className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      {PASSING_STYLES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Marcação</label>
                    <select
                      value={userLiveTeam.tatica.marcacao}
                      onChange={(e) =>
                        handleLiveTacticsPatch({ marcacao: e.target.value as PressingStyle })
                      }
                      className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      {PRESSING_STYLES.map((pr) => (
                        <option key={pr} value={pr}>
                          {pr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Live Engine Tactical Effect Readout */}
                <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-800/70 text-center">
                  <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg py-1.5 px-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">Ataque</div>
                    <div className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                      {userLivePower.attack.toFixed(1)}
                    </div>
                  </div>
                  <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg py-1.5 px-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">Meio</div>
                    <div className="font-mono text-xs font-bold text-sky-400 tabular-nums">
                      {userLivePower.midfield.toFixed(1)}
                    </div>
                  </div>
                  <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg py-1.5 px-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">Defesa</div>
                    <div className="font-mono text-xs font-bold text-indigo-300 tabular-nums">
                      {userLivePower.defense.toFixed(1)}
                    </div>
                  </div>
                  <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg py-1.5 px-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">Desgaste</div>
                    <div
                      className={`font-mono text-xs font-bold tabular-nums ${
                        userLivePower.staminaDrainFactor >= 1.2
                          ? 'text-rose-400'
                          : userLivePower.staminaDrainFactor <= 0.88
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                      }`}
                    >
                      {Math.round(userLivePower.staminaDrainFactor * 100)}%
                    </div>
                  </div>
                </div>
              </section>

              {/* Live Substitutions Panel (up to 5 subs in 3 windows + free halftime) */}
              <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800/80 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-2 whitespace-nowrap">
                      <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-400" />
                      Substituições ({userLiveTeam.substitutionsUsed}/{MAX_SUBSTITUTIONS})
                    </h3>
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums ${
                        subAvailability.windowsRemaining === 0 && !subAvailability.isSameOpenWindow && !subAvailability.isHalftimeFree
                          ? 'text-rose-400'
                          : 'text-sky-400'
                      }`}
                    >
                      Janelas: {subAvailability.windowsUsed}/{MAX_SUB_WINDOWS}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {!canSubNow ? (
                      <span className="text-amber-400 font-medium">{subAvailability.reason}.</span>
                    ) : subAvailability.isHalftimeFree ? (
                      <span className="text-emerald-400">
                        Intervalo: substituições feitas agora não gastam janela.
                      </span>
                    ) : subAvailability.isSameOpenWindow ? (
                      <span className="text-sky-300">
                        Janela aberta aos {liveMatch.minuto}&apos; — faça mais trocas agora sem gastar outra janela.
                      </span>
                    ) : selectedOutPlayer ? (
                      <span className="text-amber-300">
                        Escolha nos reservas quem entra por {selectedOutPlayer.nome.split(' ')[0]}
                      </span>
                    ) : (
                      <span>
                        Clique em um titular ou em ⚡ p/ troca rápida (5 trocas em até 3 janelas + intervalo livre).
                      </span>
                    )}
                  </div>
                </div>

                {/* Players on Pitch */}
                <div className="divide-y divide-slate-800/50 max-h-[250px] overflow-y-auto">
                  {userOnPitchPlayers.map((p) => {
                    const en = Math.round(liveMatch.liveEnergy[p.id] ?? p.atributos.energia);
                    const rating = liveMatch.ratings[p.id] ?? 6.3;
                    const isSelectedOut = selectedOutId === p.id;
                    const isInjured = Boolean(userLiveTeam.injuredIds[p.id]);
                    const hasYellow = (userLiveTeam.yellowCards[p.id] ?? 0) > 0;
                    const bestAutoIn = canSubNow ? findBestLiveBenchReplacement(liveMatch, p) : null;

                    return (
                      <div
                        key={p.id}
                        onClick={() => {
                          if (!canSubNow) return;
                          setSelectedOutId(isSelectedOut ? null : p.id);
                        }}
                        className={`px-4 py-2 flex items-center justify-between gap-2 text-xs transition-colors ${
                          canSubNow ? 'cursor-pointer' : 'cursor-default'
                        } ${
                          isSelectedOut
                            ? 'bg-amber-500/18'
                            : isInjured
                              ? 'bg-rose-950/35 hover:bg-rose-950/50'
                              : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`font-mono font-bold w-7 shrink-0 ${getPositionTextColor(p.posicao)}`}>
                            {p.posicao}
                          </span>
                          <PlayerAvatar player={p} club={userClub} size="xs" />
                          <span className="font-medium text-slate-100 truncate">{p.nome}</span>
                          {hasYellow && (
                            <span className="font-mono text-[10px] font-bold text-amber-400 shrink-0">
                              <GlossaryTerm term="CA" />
                            </span>
                          )}
                          {isInjured && (
                            <span className="font-mono text-[10px] font-bold text-rose-400 shrink-0">
                              <GlossaryTerm term="LES" />
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                          <span className={en < 52 ? 'text-rose-400 font-semibold' : en < 68 ? 'text-amber-400' : 'text-sky-400'}>
                            {en}%
                          </span>
                          <span className="text-slate-300 w-6 text-right">{rating.toFixed(1)}</span>
                          {canSubNow && bestAutoIn && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleInstantAutoSub(p.id);
                              }}
                              title={`Troca rápida em 1 clique: entra ${bestAutoIn.nome} (${bestAutoIn.posicao}, Overall ${bestAutoIn.overall})`}
                              aria-label={`Substituir ${p.nome} por ${bestAutoIn.nome}`}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-sans text-[10px] font-semibold transition-colors cursor-pointer ${
                                isInjured || en < 65
                                  ? 'bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/45 text-amber-200'
                                  : 'bg-slate-800 hover:bg-emerald-500/20 border border-slate-700 hover:border-emerald-500/40 text-slate-300 hover:text-emerald-300'
                              }`}
                            >
                              <Zap className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Bench (up to 12) */}
                <div className="px-4 py-2 bg-[#0E131E] border-y border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-400">
                  <span>Reservas ({userBenchPlayers.length} disponíveis)</span>
                  {selectedOutPlayer && (
                    <span className="text-emerald-400 font-normal">
                      Ordenado p/ {selectedOutPlayer.posicao}
                    </span>
                  )}
                </div>
                <div className="divide-y divide-slate-800/50 max-h-[260px] overflow-y-auto">
                  {userBenchPlayers.map((p) => {
                    const en = Math.round(liveMatch.liveEnergy[p.id] ?? p.atributos.energia);
                    const isNaturalFit = Boolean(
                      selectedOutPlayer && p.posicao === selectedOutPlayer.posicao
                    );
                    const isSecondaryFit = Boolean(
                      selectedOutPlayer &&
                        !isNaturalFit &&
                        p.posicoesSecundarias.includes(selectedOutPlayer.posicao)
                    );
                    const canEnter = Boolean(selectedOutId && canSubNow);

                    return (
                      <div
                        key={p.id}
                        onClick={() => {
                          if (canEnter) handleApplySubstitution(p.id);
                        }}
                        className={`px-4 py-2 flex items-center justify-between gap-2 text-xs transition-colors ${
                          canEnter ? 'cursor-pointer' : ''
                        } ${
                          isNaturalFit
                            ? 'bg-emerald-500/10 hover:bg-emerald-500/20'
                            : isSecondaryFit
                              ? 'bg-sky-500/8 hover:bg-sky-500/15'
                              : 'hover:bg-slate-800/35'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`font-mono font-bold w-7 shrink-0 ${getPositionTextColor(p.posicao)}`}>
                            {p.posicao}
                          </span>
                          <PlayerAvatar player={p} club={userClub} size="xs" />
                          <span className="text-slate-200 truncate">{p.nome}</span>
                          <span className={`font-mono text-[11px] font-bold shrink-0 ${getOverallTextColor(p.overall)}`}>
                            {p.overall}
                          </span>
                          {isNaturalFit && (
                            <span className="text-[10px] font-semibold text-emerald-400 shrink-0">
                              Ideal
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="font-mono text-sky-400 tabular-nums">{en}%</span>
                          <button
                            type="button"
                            disabled={!canEnter}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleApplySubstitution(p.id);
                            }}
                            className={`px-2.5 py-1 rounded font-semibold text-[11px] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer ${
                              isNaturalFit && canEnter
                                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                                : 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300'
                            }`}
                          >
                            Entrar
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          ) : (
            postMatchReport && (
              /* Comprehensive Post-Match Report */
              <div className="space-y-4">
                {/* 1. Melhor em Campo (MVP) */}
                {postMatchReport.mvp && (
                  <section className="bg-gradient-to-br from-emerald-950/45 via-[#121824] to-[#121824] border border-emerald-500/35 rounded-xl p-4">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
                        <Award className="w-4 h-4" />
                        Melhor em Campo
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {postMatchReport.mvp.clubNome}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <PlayerAvatar
                          player={postMatchReport.mvp.player}
                          club={postMatchReport.mvp.clubId === homeClub.id ? homeClub : awayClub}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-100 truncate">
                            {postMatchReport.mvp.player.nome}
                          </div>
                          <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                            <span className={`font-mono font-bold ${getPositionTextColor(postMatchReport.mvp.player.posicao)}`}>
                              {postMatchReport.mvp.player.posicao}
                            </span>
                            <span>· {postMatchReport.mvp.minutes}&apos; em campo</span>
                            {postMatchReport.mvp.gols > 0 && (
                              <span className="text-emerald-400 font-semibold">
                                · {postMatchReport.mvp.gols} gol(s)
                              </span>
                            )}
                            {postMatchReport.mvp.assistencias > 0 && (
                              <span className="text-sky-400 font-semibold">
                                · {postMatchReport.mvp.assistencias} assist.
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono text-2xl font-extrabold text-emerald-400 tabular-nums leading-none">
                          {postMatchReport.mvp.rating.toFixed(1)}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">Nota</div>
                      </div>
                    </div>
                  </section>
                )}

                {/* 2. Impacto no Elenco (Energia, Moral, Desfalques) + Decisões do Técnico */}
                <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Relatório Pós-Jogo — {userClub.sigla}
                    </h3>
                    <span
                      className={`text-[11px] font-bold uppercase tracking-wider ${
                        postMatchReport.userResult === 'WIN'
                          ? 'text-emerald-400'
                          : postMatchReport.userResult === 'LOSS'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {postMatchReport.userResult === 'WIN'
                        ? 'Vitória'
                        : postMatchReport.userResult === 'LOSS'
                          ? 'Derrota'
                          : 'Empate'}
                    </span>
                  </div>

                  {/* Energy & Morale Impact KPIs */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-3">
                      <div className="text-[11px] text-slate-400 flex items-center justify-between">
                        <span>Energia média</span>
                        <HeartPulse className="w-3.5 h-3.5 text-sky-400" />
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
                        <span className="text-xs text-slate-500">
                          {postMatchReport.avgEnergyBefore}% →
                        </span>
                        <span className="text-base font-bold text-sky-400">
                          {postMatchReport.avgEnergyAfter}%
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            postMatchReport.avgEnergyDelta < 0 ? 'text-amber-400' : 'text-emerald-400'
                          }`}
                        >
                          ({postMatchReport.avgEnergyDelta > 0 ? '+' : ''}
                          {postMatchReport.avgEnergyDelta}%)
                        </span>
                      </div>
                    </div>

                    <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-3">
                      <div className="text-[11px] text-slate-400 flex items-center justify-between">
                        <span>Moral média</span>
                        {postMatchReport.avgMoraleDelta >= 0 ? (
                          <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
                        )}
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
                        <span className="text-xs text-slate-500">
                          {postMatchReport.avgMoraleBefore}% →
                        </span>
                        <span className="text-base font-bold text-slate-100">
                          {postMatchReport.avgMoraleAfter}%
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            postMatchReport.avgMoraleDelta > 0
                              ? 'text-emerald-400'
                              : postMatchReport.avgMoraleDelta < 0
                                ? 'text-rose-400'
                                : 'text-slate-400'
                          }`}
                        >
                          ({postMatchReport.avgMoraleDelta > 0 ? '+' : ''}
                          {postMatchReport.avgMoraleDelta}%)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* New Injuries / Suspensions generated in this match */}
                  {(postMatchReport.newInjuries.length > 0 ||
                    postMatchReport.newSuspensions.length > 0) && (
                    <div className="bg-rose-950/35 border border-rose-800/60 rounded-lg p-3 space-y-1 text-xs">
                      <div className="font-semibold text-rose-300 flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        Ocorrências Médicas e Disciplinares
                      </div>
                      {postMatchReport.newInjuries.map((inj, idx) => (
                        <div key={`inj-${idx}`} className="text-rose-200/90">
                          • {inj.playerName}: lesão {inj.severity === 'GRAVE' ? 'grave' : 'leve'} (avaliada no Departamento Médico).
                        </div>
                      ))}
                      {postMatchReport.newSuspensions.map((susp, idx) => (
                        <div key={`susp-${idx}`} className="text-amber-200/90">
                          • {susp.playerName}: suspenso por {susp.rounds} jogo(s) ({susp.reason}).
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Manager Decisions Summary */}
                  <div className="pt-2.5 border-t border-slate-800/70 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-300">
                      <span className="font-semibold">Decisões do Técnico</span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {postMatchReport.substitutionsUsed}/{postMatchReport.maxSubstitutions} trocas ·{' '}
                        {postMatchReport.subWindowsUsed}/{postMatchReport.maxSubWindows} janelas
                      </span>
                    </div>
                    {postMatchReport.substitutionsList.length === 0 &&
                    postMatchReport.tacticalChangesList.length === 0 ? (
                      <p className="text-[11px] text-slate-500">
                        Nenhuma substituição ou ajuste tático realizado durante os 90 minutos.
                      </p>
                    ) : (
                      <div className="space-y-1 text-[11px] text-slate-300">
                        {postMatchReport.substitutionsList.map((sub, i) => (
                          <div key={`sub-sum-${i}`} className="flex items-start gap-2">
                            <span className="font-mono text-sky-400 w-7 shrink-0 tabular-nums">
                              {sub.minute}&apos;
                            </span>
                            <span className="text-slate-300">
                              Entra <strong className="text-slate-100">{sub.inName}</strong> · Sai{' '}
                              <span className="text-slate-400">{sub.outName}</span>
                            </span>
                          </div>
                        ))}
                        {postMatchReport.tacticalChangesList.map((tac, i) => (
                          <div key={`tac-sum-${i}`} className="flex items-start gap-2">
                            <span className="font-mono text-indigo-400 w-7 shrink-0 tabular-nums">
                              {tac.minute}&apos;
                            </span>
                            <span className="text-slate-300">{tac.description}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* 3. Full Squad Ratings & Individual Energy/Morale Impact */}
                <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Notas e Impacto Individual
                    </h3>
                    <span className="text-[11px] text-slate-400 font-mono">
                      <GlossaryTerm term="ENE" /> · <GlossaryTerm term="MOR" /> · Nota
                    </span>
                  </div>
                  <div className="divide-y divide-slate-800/60 max-h-[420px] overflow-y-auto">
                    {postMatchReport.userPlayers.map((item, idx) => (
                      <div
                        key={item.player.id}
                        className={`px-4 py-2.5 flex items-center justify-between gap-2 text-xs ${
                          idx === 0 ? 'bg-emerald-500/8' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`font-mono font-bold w-7 shrink-0 ${getPositionTextColor(item.player.posicao)}`}>
                            {item.player.posicao}
                          </span>
                          <PlayerAvatar player={item.player} club={userClub} size="xs" />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-100 truncate flex flex-wrap items-center gap-x-1.5">
                              <span className="truncate">{item.player.nome}</span>
                              {item.cameOffBench && (
                                <span className="text-[10px] text-sky-400 font-semibold">Reserva</span>
                              )}
                              {item.gols > 0 && (
                                <span className="text-[10px] text-emerald-400 font-mono font-bold">
                                  {item.gols}G
                                </span>
                              )}
                              {item.assistencias > 0 && (
                                <span className="text-[10px] text-cyan-400 font-mono font-bold">
                                  {item.assistencias}A
                                </span>
                              )}
                              {item.amarelos > 0 && !item.sentOff && (
                                <span className="text-[10px] text-amber-400 font-mono font-bold">
                                  <GlossaryTerm term="CA" />
                                </span>
                              )}
                              {item.sentOff && (
                                <span className="text-[10px] text-rose-400 font-mono font-bold">
                                  <GlossaryTerm term="CV" />
                                </span>
                              )}
                              {item.injured && (
                                <span className="text-[10px] text-rose-400 font-semibold">
                                  <GlossaryTerm term="LES" />
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono tabular-nums">
                              {item.minutes}&apos; · ENE {item.beforeEnergy}→{item.afterEnergy}% · MOR{' '}
                              {item.beforeMorale}→{item.afterMorale}%
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                          <span
                            className={`text-[11px] ${
                              item.moraleDelta > 0
                                ? 'text-emerald-400'
                                : item.moraleDelta < 0
                                  ? 'text-rose-400'
                                  : 'text-slate-500'
                            }`}
                            title={`Variação de moral: ${item.beforeMorale}% → ${item.afterMorale}%`}
                          >
                            {item.moraleDelta > 0 ? `+${item.moraleDelta}` : item.moraleDelta}
                          </span>
                          <span
                            className={`text-sm font-bold w-8 text-right ${
                              item.rating >= 7.5
                                ? 'text-emerald-400'
                                : item.rating >= 6.5
                                  ? 'text-sky-400'
                                  : item.rating < 5.8
                                    ? 'text-rose-400'
                                    : 'text-slate-200'
                            }`}
                          >
                            {item.rating.toFixed(1)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
