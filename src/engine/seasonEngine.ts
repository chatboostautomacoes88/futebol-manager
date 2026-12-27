import {
  CareerSave,
  Club,
  Division,
  Fixture,
  Player,
  PlayerAttributes,
  PlayerPosition,
  SeasonHistoryEntry,
  StandingRow,
} from '../types';
import { FIRST_NAMES, LAST_NAMES } from '../data/brazilianNames';
import { buildSeasonState, SeasonQualificationContext } from './fixtureGenerator';
import { buildAllClubsMap, resolveClubWithSquad } from './clubResolver';
import { advanceAllTournaments } from './tournamentEngine';
import {
  MAX_BENCH_SIZE,
  autoReplaceUnavailableStarters,
  calculateMarketValue,
  calculateMonthlySalary,
  calculateOverall,
  selectBestBench,
  selectBestStartingXI,
} from './squadGenerator';
import {
  LiveMatchState,
  commitMatchdayToCareer,
  diffDaysISO,
  recalculateStandings,
  recoverPlayersForRestDays,
  simulateFullMatch,
} from './matchEngine';
import { processMarketInterestTick } from './transferWindow';
import {
  calculateBrasileiraoSeasonPrize,
  computeAwayMatchTravelCost,
  inferCompetitionCategoryFromId,
  processMonthlyFinancesTick,
  syncClubFinancialHealth,
} from './financeEngine';
import {
  applyMatchToPlayerStats,
  buildEffectiveCompetitionStatsIndex,
  computeScopedLeaders,
} from './competitionStats';
import {
  applyCompetitionSuspension,
  computeRealisticMorale,
  computeRestDayEnergyGain,
  generateInjuryDetails,
  serveCompetitionSuspension,
} from './playerCondition';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

/**
 * Verifica se a temporada anual completa (Séries A/B + Estaduais + Copa do Brasil + Libertadores/Sul-Americana + Mundial)
 * foi integralmente concluída.
 */
export function isSeasonComplete(career: CareerSave): boolean {
  const leagueCompIds = new Set(
    career.temporada.competicoes
      .filter((c) => c.tipo === 'LEAGUE')
      .map((c) => c.id)
  );
  const leagueFixtures = career.temporada.partidas.filter((f) =>
    leagueCompIds.has(f.competitionId)
  );
  if (leagueFixtures.length === 0 || !leagueFixtures.every((f) => f.status === 'FINALIZADO')) {
    return false;
  }

  // Se houver partidas agendadas em qualquer copa/mundial, ainda não concluiu
  const hasAnyPending = career.temporada.partidas.some((f) => f.status === 'AGENDADO');
  if (hasAnyPending) return false;

  // Se o Mundial existir no calendário, aguarda seu encerramento (exceto saves legados sem Mundial)
  const mundial = career.temporada.competicoes.find((c) => c.categoria === 'MUNDIAL');
  if (mundial && !mundial.campeaoClubId) {
    const lib = career.temporada.competicoes.find((c) => c.categoria === 'LIBERTADORES');
    if (lib?.campeaoClubId) return false;
  }

  return true;
}

/**
 * Simula em segundo plano um conjunto específico de partidas (sem envolver o jogo do usuário)
 * e atualiza jogadores, bilheterias, tabelas e avanços de mata-mata.
 */
function simulateBackgroundFixtures(
  career: CareerSave,
  fixturesToSim: Fixture[],
  newDate: string
): CareerSave {
  const effectiveNewDate =
    newDate > career.temporada.dataAtual ? newDate : career.temporada.dataAtual;
  const daysElapsed = diffDaysISO(career.temporada.dataAtual, effectiveNewDate);

  if (fixturesToSim.length === 0) {
    const afterT = advanceAllTournaments({
      ...career,
      atualizadoEm: new Date().toISOString(),
      jogadores: recoverPlayersForRestDays(career.jogadores, daysElapsed),
      temporada: {
        ...career.temporada,
        dataAtual: effectiveNewDate,
      },
    });
    return processMarketInterestTick(afterT, afterT.temporada.dataAtual);
  }

  const orderedToSim = [...fixturesToSim].sort(
    (a, b) => a.data.localeCompare(b.data) || (a.perna ?? 1) - (b.perna ?? 1)
  );
  const workingFixtures: Fixture[] = career.temporada.partidas.map((f) => ({ ...f }));
  const resultsByFixtureId = new Map<string, LiveMatchState>();

  for (const f of orderedToSim) {
    const homeResolved = resolveClubWithSquad(f.homeClubId, career);
    const awayResolved = resolveClubWithSquad(f.awayClubId, career);
    if (!homeResolved || !awayResolved) continue;
    const result = simulateFullMatch(
      f,
      homeResolved.club,
      awayResolved.club,
      homeResolved.players,
      awayResolved.players,
      workingFixtures
    );
    resultsByFixtureId.set(f.id, result);
    const idx = workingFixtures.findIndex((wf) => wf.id === f.id);
    if (idx >= 0) {
      workingFixtures[idx] = {
        ...workingFixtures[idx],
        homeGols: result.homeGols,
        awayGols: result.awayGols,
        penaltisHome: result.penaltisHome ?? null,
        penaltisAway: result.penaltisAway ?? null,
        status: 'FINALIZADO',
      };
    }
  }

  const updatedFixtures = career.temporada.partidas.map((f) => {
    const res = resultsByFixtureId.get(f.id);
    if (!res) return f;
    return {
      ...f,
      homeGols: res.homeGols,
      awayGols: res.awayGols,
      penaltisHome: res.penaltisHome ?? null,
      penaltisAway: res.penaltisAway ?? null,
      status: 'FINALIZADO' as const,
      publico: res.publico,
      renda: res.renda,
      stats: res.stats,
      eventos: res.eventos,
    };
  });

  const clubMatchInfo = new Map<
    string,
    { competitionId: string; matchDate: string; result: 'WIN' | 'DRAW' | 'LOSS' }
  >();
  const cashDeltaByClub = new Map<string, number>();
  const compById = new Map(career.temporada.competicoes.map((comp) => [comp.id, comp]));
  const clubById = new Map(career.clubes.map((c) => [c.id, c]));
  const playerDeltas = new Map<
    string,
    {
      competitionId: string;
      matchDate: string;
      minutes: number;
      energy: number;
      gols: number;
      assistencias: number;
      amarelos: number;
      vermelhos: number;
      rating: number;
      rawInjury?: 'LEVE' | 'GRAVE';
      suspendedRounds: number;
    }
  >();

  for (const res of resultsByFixtureId.values()) {
    clubMatchInfo.set(res.home.clubId, {
      competitionId: res.competitionId,
      matchDate: res.data,
      result: res.homeGols > res.awayGols ? 'WIN' : res.homeGols < res.awayGols ? 'LOSS' : 'DRAW',
    });
    clubMatchInfo.set(res.away.clubId, {
      competitionId: res.competitionId,
      matchDate: res.data,
      result: res.awayGols > res.homeGols ? 'WIN' : res.awayGols < res.homeGols ? 'LOSS' : 'DRAW',
    });
    cashDeltaByClub.set(res.home.clubId, (cashDeltaByClub.get(res.home.clubId) ?? 0) + res.renda);

    const awayClubObj = clubById.get(res.away.clubId);
    const homeClubObj = clubById.get(res.home.clubId);
    if (awayClubObj) {
      const comp = compById.get(res.competitionId);
      const travelCost = computeAwayMatchTravelCost(
        awayClubObj,
        homeClubObj ?? { estado: '', pais: 'Exterior' },
        comp ?? { categoria: inferCompetitionCategoryFromId(res.competitionId), nomeCurto: '' }
      );
      if (travelCost > 0) {
        cashDeltaByClub.set(
          res.away.clubId,
          (cashDeltaByClub.get(res.away.clubId) ?? 0) - travelCost
        );
      }
    }

    const processSide = (team: LiveMatchState['home']) => {
      const participated = Array.from(
        new Set([...team.onPitchIds, ...team.subbedOutIds, ...team.sentOffIds])
      );
      for (const pid of participated) {
        const mins = res.minutesPlayed[pid] ?? 0;
        if (mins <= 0) continue;
        const gols = res.eventos.filter(
          (e) => (e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI') && e.playerId === pid
        ).length;
        const assistencias = res.eventos.filter(
          (e) => (e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI') && e.assistPlayerId === pid
        ).length;
        const amarelos = team.yellowCards[pid] ?? 0;
        const vermelhos = team.sentOffIds.includes(pid) ? 1 : 0;
        const isDirectRed = (team.directRedSentOffIds ?? []).includes(pid);
        const rawInjury = team.injuredIds[pid];
        const rating = res.ratings[pid] ?? 6.3;

        playerDeltas.set(pid, {
          competitionId: res.competitionId,
          matchDate: res.data,
          minutes: mins,
          energy: clamp(Math.round(res.liveEnergy[pid] ?? 75), 15, 100),
          gols,
          assistencias,
          amarelos,
          vermelhos,
          rating,
          rawInjury,
          suspendedRounds: isDirectRed ? 2 : vermelhos > 0 ? 1 : 0,
        });
      }
    };

    processSide(res.home);
    processSide(res.away);
  }

  const needsLegacyBackfill = career.jogadores.some(
    (p) => p.estatisticas.jogos > 0 && !p.estatisticas.porCompeticao
  );
  const legacyCompStatsIndex = needsLegacyBackfill
    ? buildEffectiveCompetitionStatsIndex(career).byPlayerId
    : null;

  const clubSquadMetrics = new Map<string, { avgStarterOvr: number; avgSquadSalary: number }>();
  for (const club of career.clubes) {
    const squad = career.jogadores.filter((p) => p.clubId === club.id);
    if (squad.length === 0) continue;
    const starterSet = new Set(club.tatica.titularesIds);
    const starters = squad.filter((p) => starterSet.has(p.id));
    const avgStarterOvr =
      starters.length > 0
        ? starters.reduce((s, p) => s + p.overall, 0) / starters.length
        : squad.reduce((s, p) => s + p.overall, 0) / squad.length;
    const avgSquadSalary = squad.reduce((s, p) => s + p.salarioMensal, 0) / squad.length;
    clubSquadMetrics.set(club.id, { avgStarterOvr, avgSquadSalary });
  }

  const updatedPlayers = career.jogadores.map((p) => {
    const clubMatch = clubMatchInfo.get(p.clubId);
    if (!clubMatch) {
      if (p.atributos.energia >= 100) return p;
      const idleGain = computeRestDayEnergyGain(p, Math.max(1, daysElapsed));
      return {
        ...p,
        atributos: {
          ...p.atributos,
          energia: clamp(p.atributos.energia + idleGain, 15, 100),
        },
      };
    }

    const clubObj = clubById.get(p.clubId);
    const metrics = clubSquadMetrics.get(p.clubId) ?? { avgStarterOvr: 72, avgSquadSalary: 100_000 };
    const moraleCtx = {
      club: clubObj ?? career.clubes[0],
      avgStarterOvr: metrics.avgStarterOvr,
      avgSquadSalary: metrics.avgSquadSalary,
      seasonYear: career.temporada.ano,
      teamResult: clubMatch.result,
    };

    const delta = playerDeltas.get(p.id);
    if (!delta) {
      const nextInjuryRounds = Math.max(0, p.lesionadoRodadas - 1);
      const servedSusp = serveCompetitionSuspension(p, clubMatch.competitionId);
      const unusedGain = Math.max(12, computeRestDayEnergyGain(p, Math.max(2, daysElapsed + 1)));
      const nextMorale = computeRealisticMorale(p, moraleCtx, {
        played: false,
        minutes: 0,
        gols: 0,
        assistencias: 0,
        vermelhos: 0,
        rating: 6.3,
        injuredThisMatch: false,
      });

      return {
        ...p,
        lesionadoRodadas: nextInjuryRounds,
        lesaoGravidade: nextInjuryRounds > 0 ? p.lesaoGravidade : undefined,
        lesaoDescricao: nextInjuryRounds > 0 ? p.lesaoDescricao : undefined,
        lesaoRetornoData: nextInjuryRounds > 0 ? p.lesaoRetornoData : undefined,
        suspensoRodadas: servedSusp.suspensoRodadas,
        suspensoPorCompeticao: servedSusp.suspensoPorCompeticao,
        atributos: {
          ...p.atributos,
          energia: clamp(p.atributos.energia + unusedGain, 15, 100),
          moral: nextMorale,
        },
      };
    }

    const { estatisticas, yellowSuspension } = applyMatchToPlayerStats(
      p.estatisticas,
      delta.competitionId,
      {
        gols: delta.gols,
        assistencias: delta.assistencias,
        amarelos: delta.amarelos,
        vermelhos: delta.vermelhos,
        rating: delta.rating,
      },
      legacyCompStatsIndex?.get(p.id)
    );

    let nextInjuryRounds = p.lesionadoRodadas;
    let nextInjurySeverity = p.lesaoGravidade;
    let nextInjuryDesc = p.lesaoDescricao;
    let nextInjuryReturn = p.lesaoRetornoData;

    if (delta.rawInjury) {
      const details = generateInjuryDetails(
        delta.rawInjury,
        p,
        delta.energy,
        delta.matchDate
      );
      if (details.rodadas >= nextInjuryRounds) {
        nextInjuryRounds = details.rodadas;
        nextInjurySeverity = details.gravidade;
        nextInjuryDesc = details.descricao;
        nextInjuryReturn = details.retornoData;
      }
    }

    const newBanRounds = Math.max(delta.suspendedRounds, yellowSuspension);
    const nextSusp = applyCompetitionSuspension(p, delta.competitionId, newBanRounds);
    const nextMorale = computeRealisticMorale(p, moraleCtx, {
      played: true,
      minutes: delta.minutes,
      gols: delta.gols,
      assistencias: delta.assistencias,
      vermelhos: delta.vermelhos,
      rating: delta.rating,
      injuredThisMatch: Boolean(delta.rawInjury),
    });

    return {
      ...p,
      lesionadoRodadas: nextInjuryRounds,
      lesaoGravidade: nextInjuryRounds > 0 ? nextInjurySeverity : undefined,
      lesaoDescricao: nextInjuryRounds > 0 ? nextInjuryDesc : undefined,
      lesaoRetornoData: nextInjuryRounds > 0 ? nextInjuryReturn : undefined,
      suspensoRodadas: nextSusp.suspensoRodadas,
      suspensoPorCompeticao: nextSusp.suspensoPorCompeticao,
      atributos: {
        ...p.atributos,
        energia: clamp(delta.energy + 2, 15, 100),
        moral: nextMorale,
      },
      estatisticas,
    };
  });

  const updatedClubs = career.clubes.map((c) => {
    const delta = cashDeltaByClub.get(c.id) ?? 0;
    if (c.id === career.clubIdUsuario) {
      return {
        ...c,
        orcamentoAtual: delta !== 0 ? c.orcamentoAtual + delta : c.orcamentoAtual,
      };
    }
    const squad = updatedPlayers.filter((p) => p.clubId === c.id);
    const { tactics } = autoReplaceUnavailableStarters(c, squad);
    return {
      ...c,
      orcamentoAtual: delta !== 0 ? c.orcamentoAtual + delta : c.orcamentoAtual,
      tatica: tactics,
    };
  });

  const updatedStandings: Record<string, StandingRow[]> = {
    ...career.temporada.classificacoes,
  };
  let nextRodadaA = career.temporada.rodadaAtualSerieA;
  let nextRodadaB = career.temporada.rodadaAtualSerieB;

  const updatedCompetitions = career.temporada.competicoes.map((comp) => {
    const compFixtures = updatedFixtures.filter((f) => f.competitionId === comp.id);
    if (comp.tipo === 'LEAGUE') {
      const compClubs = updatedClubs.filter((c) => comp.clubIds.includes(c.id));
      updatedStandings[comp.id] = recalculateStandings(compClubs, compFixtures);
    }
    const nextPending = compFixtures
      .filter((f) => f.status === 'AGENDADO')
      .sort((a, b) => a.rodada - b.rodada)[0];
    const rodadaAtual = nextPending ? nextPending.rodada : comp.totalRodadas;
    if (comp.divisao === 'A') nextRodadaA = rodadaAtual;
    if (comp.divisao === 'B') nextRodadaB = rodadaAtual;
    return { ...comp, rodadaAtual };
  });

  const afterTournaments = advanceAllTournaments({
    ...career,
    atualizadoEm: new Date().toISOString(),
    clubes: updatedClubs,
    jogadores: updatedPlayers,
    temporada: {
      ...career.temporada,
      dataAtual: newDate > career.temporada.dataAtual ? newDate : career.temporada.dataAtual,
      rodadaAtualSerieA: nextRodadaA,
      rodadaAtualSerieB: nextRodadaB,
      competicoes: updatedCompetitions,
      partidas: updatedFixtures,
      classificacoes: updatedStandings,
    },
  });
  return processMarketInterestTick(afterTournaments, afterTournaments.temporada.dataAtual);
}

export interface AdvanceDateResult {
  career: CareerSave;
  simulatedBackgroundMatches: number;
  reachedUserMatchday: boolean;
  userMatchScoreText?: string;
  seasonCompleted: boolean;
}

/**
 * Avança a data no Dashboard:
 * - Modo 'to-matchday': avança a data até o próximo dia de jogo do usuário, simulando automaticamente
 *   todas as outras partidas das Séries A e B que ocorrerem nesse intervalo. Se já estiver no dia
 *   do jogo do usuário, simula as partidas pendentes da rodada dos outros clubes naquela data e sinaliza Dia de Jogo.
 * - Modo 'sim-round': simula rapidamente o jogo do usuário + toda a rodada das Séries A e B em segundo plano.
 */
export function advanceDateOrRound(
  career: CareerSave,
  mode: 'to-matchday' | 'sim-round'
): AdvanceDateResult {
  const userClubId = career.clubIdUsuario;
  const nextUserFixture = career.temporada.partidas
    .filter(
      (f) =>
        f.status === 'AGENDADO' &&
        (f.homeClubId === userClubId || f.awayClubId === userClubId)
    )
    .sort((a, b) => a.data.localeCompare(b.data))[0];

  // Se o usuário já concluiu seus jogos mas ainda existem jogos pendentes (ex: Mundial em Dezembro ou última rodada)
  if (!nextUserFixture) {
    let working = advanceAllTournaments(career);
    let totalSim = 0;
    for (let pass = 0; pass < 6; pass++) {
      // Para imediatamente se o usuário entrou em uma nova fase gerada (ex: Mundial)
      const userNewMatch = working.temporada.partidas.find(
        (f) =>
          f.status === 'AGENDADO' &&
          (f.homeClubId === userClubId || f.awayClubId === userClubId)
      );
      if (userNewMatch) {
        return {
          career: working,
          simulatedBackgroundMatches: totalSim,
          reachedUserMatchday: true,
          seasonCompleted: isSeasonComplete(working),
        };
      }

      const remaining = working.temporada.partidas.filter((f) => f.status === 'AGENDADO');
      if (remaining.length === 0) break;
      const nextDate = [...remaining].sort((a, b) => a.data.localeCompare(b.data))[0].data;
      const batch = remaining.filter((f) => f.data <= nextDate);
      totalSim += batch.length;
      working = simulateBackgroundFixtures(working, batch, nextDate);
    }

    return {
      career: working,
      simulatedBackgroundMatches: totalSim,
      reachedUserMatchday: false,
      seasonCompleted: isSeasonComplete(working),
    };
  }

  if (mode === 'sim-round') {
    const homeResolved = resolveClubWithSquad(nextUserFixture.homeClubId, career);
    const awayResolved = resolveClubWithSquad(nextUserFixture.awayClubId, career);
    if (!homeResolved || !awayResolved) {
      return {
        career,
        simulatedBackgroundMatches: 0,
        reachedUserMatchday: false,
        seasonCompleted: isSeasonComplete(career),
      };
    }

    const userMatchResult = simulateFullMatch(
      nextUserFixture,
      homeResolved.club,
      awayResolved.club,
      homeResolved.players,
      awayResolved.players,
      career.temporada.partidas,
      career.clubIdUsuario,
      career.dificuldade ?? 'FACIL'
    );

    const pendingBefore = career.temporada.partidas.filter((f) => f.status === 'AGENDADO').length;
    let updated = commitMatchdayToCareer(career, userMatchResult);

    // Se o usuário não tem mais partidas agendadas mas restam jogos de fim de ano (ex: Mundial sem o usuário), conclui
    let extraSimulated = 0;
    for (let pass = 0; pass < 6; pass++) {
      const userHasMore = updated.temporada.partidas.some(
        (f) =>
          f.status === 'AGENDADO' &&
          (f.homeClubId === userClubId || f.awayClubId === userClubId)
      );
      if (userHasMore) break;
      const leftover = updated.temporada.partidas.filter((f) => f.status === 'AGENDADO');
      if (leftover.length === 0) break;
      const nextDate = [...leftover].sort((a, b) => a.data.localeCompare(b.data))[0].data;
      const batch = leftover.filter((f) => f.data <= nextDate);
      extraSimulated += batch.length;
      updated = simulateBackgroundFixtures(updated, batch, nextDate);
    }

    const pendingAfter = updated.temporada.partidas.filter((f) => f.status === 'AGENDADO').length;
    const simulatedOthers = Math.max(extraSimulated, pendingBefore - pendingAfter - 1);
    const penSuffix =
      userMatchResult.penaltisHome !== null &&
      userMatchResult.penaltisHome !== undefined &&
      userMatchResult.penaltisAway !== null &&
      userMatchResult.penaltisAway !== undefined
        ? ` (${userMatchResult.penaltisHome}x${userMatchResult.penaltisAway} pên.)`
        : '';

    return {
      career: updated,
      simulatedBackgroundMatches: simulatedOthers,
      reachedUserMatchday: false,
      userMatchScoreText: `${homeResolved.club.sigla} ${userMatchResult.homeGols} x ${userMatchResult.awayGols} ${awayResolved.club.sigla}${penSuffix}`,
      seasonCompleted: isSeasonComplete(updated),
    };
  }

  // Modo 'to-matchday': avança data até nextUserFixture.data simulando todos os outros jogos no caminho
  const targetDate = nextUserFixture.data;
  let working = career;
  let totalBg = 0;

  // Simula cronologicamente data a data até a véspera/dia do jogo do usuário (para avançar mata-matas intermediários!)
  for (let pass = 0; pass < 10; pass++) {
    const bgFixtures = working.temporada.partidas
      .filter(
        (f) =>
          f.status === 'AGENDADO' &&
          f.id !== nextUserFixture.id &&
          f.homeClubId !== userClubId &&
          f.awayClubId !== userClubId &&
          f.data <= targetDate
      )
      .sort((a, b) => a.data.localeCompare(b.data));

    if (bgFixtures.length === 0) break;
    const earliestDate = bgFixtures[0].data;
    const dayBatch = bgFixtures.filter((f) => f.data === earliestDate);
    totalBg += dayBatch.length;
    working = simulateBackgroundFixtures(working, dayBatch, earliestDate);

    // Se algum mata-mata intermediário gerou um jogo do usuário ANTES de targetDate, interrompe!
    const earlierUserMatch = working.temporada.partidas.find(
      (f) =>
        f.status === 'AGENDADO' &&
        (f.homeClubId === userClubId || f.awayClubId === userClubId) &&
        f.data < targetDate
    );
    if (earlierUserMatch) {
      const nextDate =
        earlierUserMatch.data > working.temporada.dataAtual
          ? earlierUserMatch.data
          : working.temporada.dataAtual;
      const restDays = diffDaysISO(working.temporada.dataAtual, nextDate);
      const restedCareer: CareerSave = processMarketInterestTick(
        {
          ...working,
          jogadores: recoverPlayersForRestDays(working.jogadores, restDays),
          temporada: {
            ...working.temporada,
            dataAtual: nextDate,
          },
        },
        nextDate
      );
      return {
        career: restedCareer,
        simulatedBackgroundMatches: totalBg,
        reachedUserMatchday: true,
        seasonCompleted: isSeasonComplete(restedCareer),
      };
    }
  }

  const finalDate =
    targetDate > working.temporada.dataAtual ? targetDate : working.temporada.dataAtual;
  const finalRestDays = diffDaysISO(working.temporada.dataAtual, finalDate);
  working = processMarketInterestTick(
    {
      ...working,
      jogadores: recoverPlayersForRestDays(working.jogadores, finalRestDays),
      temporada: {
        ...working.temporada,
        dataAtual: finalDate,
      },
    },
    finalDate
  );

  return {
    career: working,
    simulatedBackgroundMatches: totalBg,
    reachedUserMatchday: true,
    seasonCompleted: isSeasonComplete(working),
  };
}

export interface TopScorerSummary {
  playerId: string;
  playerNome: string;
  club: Club;
  gols: number;
  jogos: number;
}

export interface SeasonSummaryData {
  ano: number;
  campeaoSerieA: { club: Club; row: StandingRow };
  campeaoSerieB: { club: Club; row: StandingRow };
  campeaoCopaBrasil: Club | null;
  campeaoLibertadores: Club | null;
  campeaoSulAmericana: Club | null;
  campeaoMundial: Club | null;
  estadualUsuario: { compNome: string; campeao: Club | null } | null;
  artilheiroSerieA: TopScorerSummary | null;
  artilheiroSerieB: TopScorerSummary | null;
  rebaixadosSerieA: Array<{ club: Club; row: StandingRow }>;
  promovidosSerieB: Array<{ club: Club; row: StandingRow }>;
  userClub: Club;
  userStanding: StandingRow;
  userDivision: Division;
  userOutcomeLabel: string;
  prizeMoney: number;
  retiringUserPlayers: Player[];
  evolvingUserPlayersCount: number;
  decliningUserPlayersCount: number;
}

function calculateSeasonPrize(divisao: Division, posicao: number): number {
  return calculateBrasileiraoSeasonPrize(divisao, posicao);
}

/**
 * Monta o resumo completo de encerramento da temporada após a 38ª rodada.
 */
export function buildSeasonSummary(career: CareerSave): SeasonSummaryData | null {
  const compA = career.temporada.competicoes.find((c) => c.tipo === 'LEAGUE' && c.divisao === 'A');
  const compB = career.temporada.competicoes.find((c) => c.tipo === 'LEAGUE' && c.divisao === 'B');
  if (!compA || !compB) return null;

  const standingsA = career.temporada.classificacoes[compA.id] ?? [];
  const standingsB = career.temporada.classificacoes[compB.id] ?? [];
  if (standingsA.length < 20 || standingsB.length < 20) return null;

  const clubMap = new Map(career.clubes.map((c) => [c.id, c]));

  const findTopScorer = (compId: string, clubIds: string[]): TopScorerSummary | null => {
    const leaders = computeScopedLeaders(career, compId, {
      clubIdsFilter: new Set(clubIds),
      scorersLimit: 1,
    });
    const bestRow = leaders.topScorers[0];
    if (!bestRow) return null;
    const club = clubMap.get(bestRow.player.clubId);
    if (!club) return null;
    return {
      playerId: bestRow.player.id,
      playerNome: bestRow.player.nome,
      club,
      gols: bestRow.stats.gols,
      jogos: bestRow.stats.jogos,
    };
  };

  const champARow = standingsA[0];
  const champBRow = standingsB[0];
  const rebaixadosSerieA = standingsA.slice(16, 20).map((row) => ({
    club: clubMap.get(row.clubId)!,
    row,
  }));
  const promovidosSerieB = standingsB.slice(0, 4).map((row) => ({
    club: clubMap.get(row.clubId)!,
    row,
  }));

  const userClub = clubMap.get(career.clubIdUsuario) ?? career.clubes[0];
  const userDivision = userClub.divisao;
  const userTable = userDivision === 'A' ? standingsA : standingsB;
  const userStanding = userTable.find((r) => r.clubId === userClub.id) ?? userTable[0];

  let userOutcomeLabel = 'Permanência na divisão';
  if (userDivision === 'A') {
    if (userStanding.posicao === 1) userOutcomeLabel = 'Campeão Brasileiro da Série A!';
    else if (userStanding.posicao <= 4) userOutcomeLabel = 'Classificado direto para a Libertadores (G-4)';
    else if (userStanding.posicao <= 6) userOutcomeLabel = 'Classificado para a Pré-Libertadores (G-6)';
    else if (userStanding.posicao <= 12) userOutcomeLabel = 'Classificado para a Copa Sul-Americana';
    else if (userStanding.posicao >= 17) userOutcomeLabel = 'Rebaixado para a Série B';
    else userOutcomeLabel = 'Permanência garantida na Série A';
  } else {
    if (userStanding.posicao === 1) userOutcomeLabel = 'Campeão da Série B e promovido à Série A!';
    else if (userStanding.posicao <= 4) userOutcomeLabel = 'Promovido para o Brasileirão Série A (G-4)!';
    else if (userStanding.posicao >= 17) userOutcomeLabel = 'Zona de alerta na parte inferior da Série B';
    else userOutcomeLabel = 'Permanência na Série B';
  }

  const userPlayers = career.jogadores.filter((p) => p.clubId === userClub.id);
  const retiringUserPlayers = userPlayers.filter((p) => p.idade + 1 >= 38);
  const evolvingUserPlayersCount = userPlayers.filter((p) => p.idade + 1 <= 23).length;
  const decliningUserPlayersCount = userPlayers.filter(
    (p) => p.idade + 1 >= 32 && p.idade + 1 < 38
  ).length;

  const allClubsMap = buildAllClubsMap(career.clubes);
  const compCopaBr = career.temporada.competicoes.find((c) => c.categoria === 'COPA_BRASIL');
  const compLib = career.temporada.competicoes.find((c) => c.categoria === 'LIBERTADORES');
  const compSul = career.temporada.competicoes.find((c) => c.categoria === 'SUL_AMERICANA');
  const compMundial = career.temporada.competicoes.find((c) => c.categoria === 'MUNDIAL');
  const compEstUsuario = career.temporada.competicoes.find(
    (c) => c.categoria === 'ESTADUAL' && c.clubIds.includes(userClub.id)
  );

  return {
    ano: career.temporada.ano,
    campeaoSerieA: { club: clubMap.get(champARow.clubId)!, row: champARow },
    campeaoSerieB: { club: clubMap.get(champBRow.clubId)!, row: champBRow },
    campeaoCopaBrasil: compCopaBr?.campeaoClubId ? allClubsMap.get(compCopaBr.campeaoClubId) ?? null : null,
    campeaoLibertadores: compLib?.campeaoClubId ? allClubsMap.get(compLib.campeaoClubId) ?? null : null,
    campeaoSulAmericana: compSul?.campeaoClubId ? allClubsMap.get(compSul.campeaoClubId) ?? null : null,
    campeaoMundial: compMundial?.campeaoClubId ? allClubsMap.get(compMundial.campeaoClubId) ?? null : null,
    estadualUsuario: compEstUsuario
      ? {
          compNome: compEstUsuario.nomeCurto,
          campeao: compEstUsuario.campeaoClubId
            ? allClubsMap.get(compEstUsuario.campeaoClubId) ?? null
            : null,
        }
      : null,
    artilheiroSerieA: findTopScorer(compA.id, compA.clubIds),
    artilheiroSerieB: findTopScorer(compB.id, compB.clubIds),
    rebaixadosSerieA,
    promovidosSerieB,
    userClub,
    userStanding,
    userDivision,
    userOutcomeLabel,
    prizeMoney: calculateSeasonPrize(userDivision, userStanding.posicao),
    retiringUserPlayers,
    evolvingUserPlayersCount,
    decliningUserPlayersCount,
  };
}

function createYouthAcademyPlayer(
  club: Club,
  posicao: PlayerPosition,
  seasonYear: number,
  usedShirts: Set<number>,
  idx: number
): Player {
  const first = FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)];
  const last = LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)];
  const idade = 17 + Math.floor(Math.random() * 3); // 17 a 19 anos
  const baseTarget = clamp(Math.round(38 + club.reputacao * 0.34 + (Math.random() * 6 - 3)), 52, 74);

  const attr: PlayerAttributes = {
    ataque: clamp(posicao === 'ATA' ? baseTarget + 3 : posicao === 'GOL' ? 24 : baseTarget - 6, 18, 86),
    defesa: clamp(posicao === 'ZAG' ? baseTarget + 3 : posicao === 'ATA' ? baseTarget - 18 : baseTarget - 3, 22, 86),
    passe: clamp(posicao === 'MEI' ? baseTarget + 3 : baseTarget - 5, 30, 86),
    fisico: clamp(baseTarget + 1, 45, 88),
    goleiro: clamp(posicao === 'GOL' ? baseTarget + 3 : 15, 10, 86),
    moral: 82,
    energia: 98,
  };

  const overall = calculateOverall(posicao, attr);
  const potencial = clamp(overall + 9 + Math.floor(Math.random() * 9), overall + 6, 92);
  let shirt = 30 + idx;
  while (usedShirts.has(shirt)) shirt++;
  usedShirts.add(shirt);

  return {
    id: `${club.id}-base-${seasonYear}-${Date.now()}-${idx}`,
    clubId: club.id,
    nome: `${first} ${last}`,
    idade,
    nacionalidade: 'Brasil',
    pePreferido: Math.random() < 0.75 ? 'Direito' : 'Esquerdo',
    posicao,
    posicoesSecundarias: [],
    numeroCamisa: shirt,
    ehBaseOuCoringa: true,
    atributos: attr,
    overall,
    potencial,
    valorMercado: calculateMarketValue(overall, idade, potencial),
    salarioMensal: calculateMonthlySalary(overall, idade, club.reputacao),
    contratoAteAno: seasonYear + 4,
    listadoTransferencia: false,
    lesionadoRodadas: 0,
    suspensoRodadas: 0,
    estatisticas: {
      jogos: 0,
      gols: 0,
      assistencias: 0,
      cartoesAmarelos: 0,
      cartoesVermelhos: 0,
      notaMedia: 0,
    },
  };
}

export interface SeasonRolloverReport {
  previousYear: number;
  nextYear: number;
  retiredCount: number;
  userRetiredNames: string[];
  evolvedCount: number;
  declinedCount: number;
  academyPromotedCount: number;
}

/**
 * Executa a virada completa de temporada:
 * - Registra histórico da temporada concluída e credita premiação
 * - Rebaixa 4 da Série A e promove 4 da Série B
 * - Envelhece todos os jogadores (+1 ano)
 * - Evolui jovens (<= 23 anos), decai veteranos (>= 32 anos) e aposenta >= 38 anos
 * - Repõe vagas da base se algum clube ficar curto após aposentadorias
 * - Gera novo calendário round-robin de 38 rodadas para o ano seguinte
 */
export function executeSeasonRollover(
  career: CareerSave
): { career: CareerSave; report: SeasonRolloverReport } {
  const summary = buildSeasonSummary(career);
  if (!summary) {
    throw new Error('Não foi possível calcular o resumo da temporada para realizar a virada.');
  }

  const previousYear = career.temporada.ano;
  const nextYear = previousYear + 1;

  // Fecha dezembro (e eventuais meses restantes do ano encerrado) antes de iniciar a nova temporada
  const settledCareer = processMonthlyFinancesTick(career, `${previousYear}-12-31`, {
    forceCloseMonthKey: `${previousYear}-12`,
  });

  const relegatedIds = new Set(summary.rebaixadosSerieA.map((r) => r.club.id));
  const promotedIds = new Set(summary.promovidosSerieB.map((p) => p.club.id));

  // 1. Atualiza divisões, expectativas, reputação leve e premiação
  const clubsWithNewDivisions: Club[] = settledCareer.clubes.map((c) => {
    let nextDiv = c.divisao;
    let nextExp = c.expectativaDiretoria;
    let nextRep = c.reputacao;

    if (relegatedIds.has(c.id)) {
      nextDiv = 'B';
      nextExp = 'Acesso imediato à Série A (G-4)';
      nextRep = clamp(c.reputacao - 3, 55, 98);
    } else if (promotedIds.has(c.id)) {
      nextDiv = 'A';
      nextExp = 'Permanência na Série A';
      nextRep = clamp(c.reputacao + 3, 55, 98);
    } else if (c.id === summary.campeaoSerieA.club.id) {
      nextRep = clamp(c.reputacao + 2, 55, 99);
    } else if (c.id === summary.campeaoSerieB.club.id) {
      nextRep = clamp(c.reputacao + 2, 55, 98);
    }

    const prizeBonus = c.id === career.clubIdUsuario ? summary.prizeMoney : 0;
    const activeSponsor = career.patrocinioAtivo;
    const wonSponsorBonus =
      c.id === career.clubIdUsuario &&
      activeSponsor &&
      previousYear <= activeSponsor.anoFim &&
      activeSponsor.bonusTituloBRL > 0 &&
      (summary.userStanding.posicao === 1 ||
        summary.campeaoCopaBrasil?.id === c.id ||
        summary.campeaoLibertadores?.id === c.id ||
        summary.campeaoSulAmericana?.id === c.id ||
        (summary.userDivision === 'B' && summary.userStanding.posicao <= 4));
    const sponsorBonus = wonSponsorBonus ? activeSponsor.bonusTituloBRL : 0;

    return {
      ...c,
      divisao: nextDiv,
      reputacao: nextRep,
      expectativaDiretoria: nextExp,
      orcamentoAtual: c.orcamentoAtual + prizeBonus + sponsorBonus,
    };
  });

  const clubMap = new Map(clubsWithNewDivisions.map((c) => [c.id, c]));

  // 2. Envelhecimento (+1), evolução jovens (<=23), declínio veteranos (>=32) e aposentadoria (>=38)
  let retiredCount = 0;
  let evolvedCount = 0;
  let declinedCount = 0;
  const userRetiredNames: string[] = [];
  const survivingPlayers: Player[] = [];

  for (const player of career.jogadores) {
    const newAge = player.idade + 1;

    // Aposenta jogadores com 38 anos ou mais
    if (newAge >= 38) {
      retiredCount++;
      if (player.clubId === career.clubIdUsuario) {
        userRetiredNames.push(`${player.nome} (${player.posicao}, ${newAge} anos)`);
      }
      continue;
    }

    const club = clubMap.get(player.clubId);
    const clubRep = club?.reputacao ?? 70;
    const nextAttr: PlayerAttributes = {
      ...player.atributos,
      energia: clamp(96 + Math.floor(Math.random() * 5), 95, 100),
      moral: clamp(Math.round(player.atributos.moral * 0.5 + 78 * 0.5), 62, 92),
    };

    if (newAge <= 23) {
      // Evolução de jovens (<= 23 anos)
      const room = Math.max(0, player.potencial - player.overall);
      const gainBase = room >= 8 ? 3 : room >= 4 ? 2 : 1;
      const gainSecondary = room >= 6 ? 2 : 1;

      if (player.posicao === 'GOL') {
        nextAttr.goleiro = clamp(nextAttr.goleiro + gainBase, 40, 96);
        nextAttr.defesa = clamp(nextAttr.defesa + gainSecondary, 30, 92);
        nextAttr.fisico = clamp(nextAttr.fisico + gainSecondary, 40, 92);
      } else if (player.posicao === 'ZAG') {
        nextAttr.defesa = clamp(nextAttr.defesa + gainBase, 40, 96);
        nextAttr.fisico = clamp(nextAttr.fisico + gainSecondary, 40, 95);
        nextAttr.passe = clamp(nextAttr.passe + 1, 35, 92);
      } else if (player.posicao === 'LAT') {
        nextAttr.defesa = clamp(nextAttr.defesa + gainSecondary, 40, 94);
        nextAttr.passe = clamp(nextAttr.passe + gainBase, 40, 94);
        nextAttr.fisico = clamp(nextAttr.fisico + gainSecondary, 45, 95);
        nextAttr.ataque = clamp(nextAttr.ataque + 1, 35, 90);
      } else if (player.posicao === 'MEI') {
        nextAttr.passe = clamp(nextAttr.passe + gainBase, 42, 96);
        nextAttr.ataque = clamp(nextAttr.ataque + gainSecondary, 38, 94);
        nextAttr.fisico = clamp(nextAttr.fisico + gainSecondary, 40, 94);
        nextAttr.defesa = clamp(nextAttr.defesa + 1, 35, 90);
      } else {
        // ATA
        nextAttr.ataque = clamp(nextAttr.ataque + gainBase, 42, 96);
        nextAttr.fisico = clamp(nextAttr.fisico + gainSecondary, 40, 95);
        nextAttr.passe = clamp(nextAttr.passe + gainSecondary, 38, 92);
      }
      evolvedCount++;
    } else if (newAge >= 32) {
      // Declínio de veteranos (>= 32 anos)
      const physDrop = newAge >= 35 ? 3 : 2;
      const skillDrop = newAge >= 35 ? 2 : 1;

      nextAttr.fisico = clamp(nextAttr.fisico - physDrop, 32, 95);
      if (player.posicao === 'GOL') {
        nextAttr.goleiro = clamp(nextAttr.goleiro - (newAge >= 35 ? 2 : 1), 40, 96);
      } else {
        nextAttr.ataque = clamp(nextAttr.ataque - skillDrop, 20, 95);
        nextAttr.defesa = clamp(nextAttr.defesa - skillDrop, 20, 95);
        nextAttr.passe = clamp(nextAttr.passe - (newAge >= 35 ? 1 : 0), 25, 95);
      }
      declinedCount++;
    }

    const nextOverall = calculateOverall(player.posicao, nextAttr);
    const nextPotential = Math.max(nextOverall, player.potencial);

    survivingPlayers.push({
      ...player,
      idade: newAge,
      atributos: nextAttr,
      overall: nextOverall,
      potencial: nextPotential,
      valorMercado: calculateMarketValue(nextOverall, newAge, nextPotential),
      salarioMensal: calculateMonthlySalary(nextOverall, newAge, clubRep),
      contratoAteAno:
        player.clubId === career.clubIdUsuario
          ? player.contratoAteAno < nextYear
            ? nextYear
            : player.contratoAteAno
          : player.contratoAteAno <= nextYear
            ? nextYear + 2
            : player.contratoAteAno,
      lesionadoRodadas: 0,
      lesaoGravidade: undefined,
      lesaoDescricao: undefined,
      lesaoRetornoData: undefined,
      suspensoRodadas: 0,
      suspensoPorCompeticao: undefined,
      estatisticas: {
        jogos: 0,
        gols: 0,
        assistencias: 0,
        cartoesAmarelos: 0,
        cartoesVermelhos: 0,
        notaMedia: 0,
        amarelosAcumulados: 0,
        porCompeticao: {},
      },
    });
  }

  // 3. Reposição automática da base para clubes que perderam jogadores por aposentadoria
  let academyPromotedCount = 0;
  const playersByClub = new Map<string, Player[]>();
  for (const p of survivingPlayers) {
    const arr = playersByClub.get(p.clubId) ?? [];
    arr.push(p);
    playersByClub.set(p.clubId, arr);
  }

  for (const club of clubsWithNewDivisions) {
    const squad = playersByClub.get(club.id) ?? [];
    const usedShirts = new Set(squad.map((p) => p.numeroCamisa));

    // Garante pelo menos 2 goleiros
    while (squad.filter((p) => p.posicao === 'GOL').length < 2) {
      const gk = createYouthAcademyPlayer(club, 'GOL', nextYear, usedShirts, academyPromotedCount++);
      squad.push(gk);
      survivingPlayers.push(gk);
    }

    // Garante elenco saudável mínimo de 22 atletas
    const refillOrder: PlayerPosition[] = ['MEI', 'ZAG', 'ATA', 'LAT'];
    let k = 0;
    while (squad.length < 22) {
      const pos = refillOrder[k % refillOrder.length];
      k++;
      const youth = createYouthAcademyPlayer(club, pos, nextYear, usedShirts, academyPromotedCount++);
      squad.push(youth);
      survivingPlayers.push(youth);
    }

    playersByClub.set(club.id, squad);
  }

  // 4. Atualiza titulares e reservas de todos os clubes (removendo aposentados)
  const finalClubs: Club[] = clubsWithNewDivisions.map((club) => {
    const squad = playersByClub.get(club.id) ?? [];
    const squadIds = new Set(squad.map((p) => p.id));
    const keptStarters = club.tatica.titularesIds.filter((id) => squadIds.has(id));
    const nextXI =
      keptStarters.length === 11
        ? keptStarters
        : selectBestStartingXI(squad, club.tatica.formacao);
    const keptBench = (club.tatica.reservasIds ?? []).filter(
      (id) => squadIds.has(id) && !nextXI.includes(id)
    );
    const nextBench =
      keptBench.length >= MAX_BENCH_SIZE
        ? keptBench.slice(0, MAX_BENCH_SIZE)
        : [
            ...keptBench,
            ...selectBestBench(squad, [...nextXI, ...keptBench], MAX_BENCH_SIZE - keptBench.length),
          ];
    const nextCaptain =
      club.tatica.capitaoId && squadIds.has(club.tatica.capitaoId)
        ? club.tatica.capitaoId
        : nextXI[0];

    return {
      ...club,
      tatica: {
        ...club.tatica,
        titularesIds: nextXI,
        reservasIds: nextBench,
        capitaoId: nextCaptain,
      },
    };
  });

  // 5. Gera o novo calendário completo do ano seguinte (com vagas CONMEBOL baseadas no desempenho da temporada encerrada!)
  const prevCompA = career.temporada.competicoes.find((c) => c.tipo === 'LEAGUE' && c.divisao === 'A');
  const prevStandingsA = prevCompA ? career.temporada.classificacoes[prevCompA.id] ?? [] : [];
  const qualificationContext: SeasonQualificationContext = {
    previousSerieAOrder: prevStandingsA.map((r) => r.clubId),
    previousCopaBrasilWinnerId: summary.campeaoCopaBrasil?.id,
    previousLibertadoresWinnerId: summary.campeaoLibertadores?.id,
  };

  const rawNextSeasonState = buildSeasonState(finalClubs, nextYear, qualificationContext);
  const previousTrophiesByKey = new Map<string, string>();
  for (const comp of career.temporada.competicoes) {
    if (comp.trophyUrl) {
      previousTrophiesByKey.set(comp.id.replace(/-\d{4}$/, '').toLowerCase(), comp.trophyUrl);
    }
  }
  const nextSeasonState = {
    ...rawNextSeasonState,
    competicoes: rawNextSeasonState.competicoes.map((comp) => {
      const savedTrophy = previousTrophiesByKey.get(comp.id.replace(/-\d{4}$/, '').toLowerCase());
      return savedTrophy ? { ...comp, trophyUrl: savedTrophy } : comp;
    }),
  };

  // 6. Grava histórico da temporada encerrada e premiação financeira
  const historyEntry: SeasonHistoryEntry = {
    ano: previousYear,
    campeaoSerieAId: summary.campeaoSerieA.club.id,
    campeaoSerieANome: summary.campeaoSerieA.club.nome,
    campeaoSerieBId: summary.campeaoSerieB.club.id,
    campeaoSerieBNome: summary.campeaoSerieB.club.nome,
    campeaoCopaBrasilId: summary.campeaoCopaBrasil?.id,
    campeaoCopaBrasilNome: summary.campeaoCopaBrasil?.nome,
    campeaoLibertadoresId: summary.campeaoLibertadores?.id,
    campeaoLibertadoresNome: summary.campeaoLibertadores?.nome,
    campeaoSulAmericanaId: summary.campeaoSulAmericana?.id,
    campeaoSulAmericanaNome: summary.campeaoSulAmericana?.nome,
    campeaoMundialId: summary.campeaoMundial?.id,
    campeaoMundialNome: summary.campeaoMundial?.nome,
    artilheiroSerieANome: summary.artilheiroSerieA?.playerNome ?? '—',
    artilheiroSerieAClubId: summary.artilheiroSerieA?.club.id ?? '',
    artilheiroSerieAGols: summary.artilheiroSerieA?.gols ?? 0,
    artilheiroSerieBNome: summary.artilheiroSerieB?.playerNome ?? '—',
    artilheiroSerieBClubId: summary.artilheiroSerieB?.club.id ?? '',
    artilheiroSerieBGols: summary.artilheiroSerieB?.gols ?? 0,
    rebaixadosIds: summary.rebaixadosSerieA.map((r) => r.club.id),
    promovidosIds: summary.promovidosSerieB.map((p) => p.club.id),
    posicaoUsuario: summary.userStanding.posicao,
    divisaoUsuario: summary.userDivision,
    pontosUsuario: summary.userStanding.pontos,
  };

  const activeSponsor = career.patrocinioAtivo ?? null;
  const sponsorBonusEarned =
    activeSponsor &&
    previousYear <= activeSponsor.anoFim &&
    activeSponsor.bonusTituloBRL > 0 &&
    (summary.userStanding.posicao === 1 ||
      summary.campeaoCopaBrasil?.id === career.clubIdUsuario ||
      summary.campeaoLibertadores?.id === career.clubIdUsuario ||
      summary.campeaoSulAmericana?.id === career.clubIdUsuario ||
      (summary.userDivision === 'B' && summary.userStanding.posicao <= 4))
      ? activeSponsor.bonusTituloBRL
      : 0;

  const rolloverTransactions = [
    {
      id: `tx-prize-${previousYear}-${Date.now()}`,
      data: nextSeasonState.dataAtual,
      descricao: `Premiação final Série ${summary.userDivision} ${previousYear} (${summary.userStanding.posicao}º lugar)`,
      categoria: 'PREMIACAO' as const,
      valor: summary.prizeMoney,
    },
    ...(sponsorBonusEarned > 0 && activeSponsor
      ? [
          {
            id: `tx-spon-bonus-${previousYear}-${Date.now()}`,
            data: nextSeasonState.dataAtual,
            descricao: `Bônus por conquista/meta Patrocínio Master — ${activeSponsor.empresa} (${previousYear})`,
            categoria: 'PATROCINIO' as const,
            valor: sponsorBonusEarned,
          },
        ]
      : []),
  ];

  const rolloverUserClub = finalClubs.find((c) => c.id === settledCareer.clubIdUsuario);
  const nextFinancialState = syncClubFinancialHealth(
    rolloverUserClub?.orcamentoAtual ?? 0,
    settledCareer.financasEstado,
    nextSeasonState.dataAtual
  );

  const nextCareer: CareerSave = {
    ...settledCareer,
    atualizadoEm: new Date().toISOString(),
    clubes: finalClubs,
    jogadores: survivingPlayers,
    temporada: nextSeasonState,
    patrocinioAtivo:
      activeSponsor && sponsorBonusEarned > 0
        ? {
            ...activeSponsor,
            totalRecebidoBRL: activeSponsor.totalRecebidoBRL + sponsorBonusEarned,
          }
        : activeSponsor,
    financasEstado: nextFinancialState,
    financasHistorico: [...settledCareer.financasHistorico, ...rolloverTransactions],
    historicoTemporadas: [...(settledCareer.historicoTemporadas ?? []), historyEntry],
  };

  return {
    career: nextCareer,
    report: {
      previousYear,
      nextYear,
      retiredCount,
      userRetiredNames,
      evolvedCount,
      declinedCount,
      academyPromotedCount,
    },
  };
}
