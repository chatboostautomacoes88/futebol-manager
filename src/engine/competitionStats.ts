import type { CareerSave, Player, PlayerCompetitionStats, PlayerSeasonStats } from '../types/index.ts';

export interface MatchStatDelta {
  gols: number;
  assistencias: number;
  amarelos: number;
  vermelhos: number;
  rating: number;
  minutes?: number;
}

export interface PlayerScopedStatRow {
  player: Player;
  stats: PlayerCompetitionStats;
  golsPorJogo: number;
  assistenciasPorJogo: number;
}

export interface ScopedLeadersResult {
  scope: string | 'ALL';
  maxClubMatchesInScope: number;
  topScorers: PlayerScopedStatRow[];
  topAssisters: PlayerScopedStatRow[];
  topCards: PlayerScopedStatRow[];
}

function emptyCompStats(): PlayerCompetitionStats {
  return {
    jogos: 0,
    gols: 0,
    assistencias: 0,
    cartoesAmarelos: 0,
    cartoesVermelhos: 0,
    notaMedia: 0,
    amarelosAcumulados: 0,
  };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * FONTE ÚNICA DE VERDADE para atualizar estatísticas de um jogador ao final de uma partida,
 * registrando tanto o acumulado geral da temporada quanto o recorte exato da competição.
 * O acúmulo de 3 cartões amarelos para suspensão passa a ser contabilizado por competição.
 */
export function applyMatchToPlayerStats(
  prev: PlayerSeasonStats,
  competitionId: string,
  delta: MatchStatDelta,
  legacyBackfillForPlayer?: Record<string, PlayerCompetitionStats>
): { estatisticas: PlayerSeasonStats; yellowSuspension: number } {
  const prevJogos = prev.jogos ?? 0;
  const nextJogos = prevJogos + 1;
  const nextNotaMedia = round2(((prev.notaMedia ?? 0) * prevJogos + delta.rating) / nextJogos);
  const nextYellowsTotal = (prev.cartoesAmarelos ?? 0) + delta.amarelos;
  const nextRedsTotal = (prev.cartoesVermelhos ?? 0) + delta.vermelhos;

  // Preserva mapa por competição existente (ou usa backfill reconstruído de saves antigos)
  const existingMap: Record<string, PlayerCompetitionStats> = {
    ...(legacyBackfillForPlayer ?? {}),
    ...(prev.porCompeticao ?? {}),
  };

  const prevComp = existingMap[competitionId] ?? emptyCompStats();
  const nextCompJogos = prevComp.jogos + 1;
  const nextCompNota = round2(
    ((prevComp.notaMedia ?? 0) * prevComp.jogos + delta.rating) / nextCompJogos
  );
  const prevCompAccum = prevComp.amarelosAcumulados ?? (prevComp.cartoesAmarelos % 3);

  let nextCompAccum = prevCompAccum;
  let yellowSuspension = 0;

  // Cartão amarelo simples acumula dentro da competição; ao atingir 3 gera 1 jogo de suspensão e zera
  if (delta.amarelos === 1 && delta.vermelhos === 0) {
    const candidate = prevCompAccum + 1;
    if (candidate >= 3) {
      yellowSuspension = 1;
      nextCompAccum = 0;
    } else {
      nextCompAccum = candidate;
    }
  }

  existingMap[competitionId] = {
    jogos: nextCompJogos,
    gols: prevComp.gols + delta.gols,
    assistencias: prevComp.assistencias + delta.assistencias,
    cartoesAmarelos: prevComp.cartoesAmarelos + delta.amarelos,
    cartoesVermelhos: prevComp.cartoesVermelhos + delta.vermelhos,
    notaMedia: nextCompNota,
    amarelosAcumulados: nextCompAccum,
  };

  const prevMinutos = prev.minutos ?? prevJogos * 72;
  const addedMinutes = delta.minutes ?? 75;

  return {
    estatisticas: {
      jogos: nextJogos,
      minutos: prevMinutos + addedMinutes,
      gols: (prev.gols ?? 0) + delta.gols,
      assistencias: (prev.assistencias ?? 0) + delta.assistencias,
      cartoesAmarelos: nextYellowsTotal,
      cartoesVermelhos: nextRedsTotal,
      notaMedia: nextNotaMedia,
      amarelosAcumulados: nextCompAccum,
      porCompeticao: existingMap,
    },
    yellowSuspension,
  };
}

/**
 * Reconstrói de forma determinística e retrocompatível o mapa `porCompeticao` para saves antigos
 * (onde `p.estatisticas.porCompeticao` ainda não existia ou cobre apenas parte da temporada),
 * usando as partidas finalizadas em `career.temporada.partidas`:
 * - Gols, assistências e cartões são contabilizados diretamente dos eventos daquela competição.
 * - Jogos na competição ficam estritamente limitados às partidas finalizadas pelo clube naquela competição.
 */
export function buildEffectiveCompetitionStatsIndex(
  career: CareerSave
): {
  byPlayerId: Map<string, Record<string, PlayerCompetitionStats>>;
  clubMatchesByComp: Map<string, Map<string, number>>;
} {
  const clubMatchesByComp = new Map<string, Map<string, number>>();

  // Contagens exatas extraídas de eventos por (playerId -> compId)
  const eventCounts = new Map<
    string,
    Map<
      string,
      {
        gols: number;
        assistencias: number;
        amarelos: number;
        vermelhos: number;
        fixtureIds: Set<string>;
      }
    >
  >();

  const getPlayerCompEvents = (playerId: string, compId: string) => {
    let compMap = eventCounts.get(playerId);
    if (!compMap) {
      compMap = new Map();
      eventCounts.set(playerId, compMap);
    }
    let entry = compMap.get(compId);
    if (!entry) {
      entry = {
        gols: 0,
        assistencias: 0,
        amarelos: 0,
        vermelhos: 0,
        fixtureIds: new Set<string>(),
      };
      compMap.set(compId, entry);
    }
    return entry;
  };

  const incClubComp = (clubId: string, compId: string) => {
    let m = clubMatchesByComp.get(clubId);
    if (!m) {
      m = new Map();
      clubMatchesByComp.set(clubId, m);
    }
    m.set(compId, (m.get(compId) ?? 0) + 1);
  };

  for (const fixture of career.temporada.partidas) {
    if (fixture.status !== 'FINALIZADO') continue;
    incClubComp(fixture.homeClubId, fixture.competitionId);
    incClubComp(fixture.awayClubId, fixture.competitionId);

    if (!Array.isArray(fixture.eventos)) continue;
    for (const ev of fixture.eventos) {
      if (ev.tipo === 'GOL' || ev.tipo === 'GOL_PENALTI') {
        if (ev.playerId) {
          const rec = getPlayerCompEvents(ev.playerId, fixture.competitionId);
          rec.gols += 1;
          rec.fixtureIds.add(fixture.id);
        }
        if (ev.assistPlayerId) {
          const rec = getPlayerCompEvents(ev.assistPlayerId, fixture.competitionId);
          rec.assistencias += 1;
          rec.fixtureIds.add(fixture.id);
        }
      } else if (ev.tipo === 'CARTAO_AMARELO' && ev.playerId) {
        const rec = getPlayerCompEvents(ev.playerId, fixture.competitionId);
        rec.amarelos += 1;
        rec.fixtureIds.add(fixture.id);
      } else if (ev.tipo === 'CARTAO_VERMELHO' && ev.playerId) {
        const rec = getPlayerCompEvents(ev.playerId, fixture.competitionId);
        rec.vermelhos += 1;
        rec.fixtureIds.add(fixture.id);
      }
    }
  }

  const byPlayerId = new Map<string, Record<string, PlayerCompetitionStats>>();

  for (const player of career.jogadores) {
    const existing = player.estatisticas.porCompeticao;
    const totalJogos = player.estatisticas.jogos ?? 0;

    if (existing) {
      const trackedJogos = Object.values(existing).reduce((acc, s) => acc + (s?.jogos ?? 0), 0);
      // Se já está completo/sincronizado, usa diretamente a fonte exata gravada partida a partida
      if (trackedJogos >= totalJogos) {
        byPlayerId.set(player.id, existing);
        continue;
      }
    }

    // Fallback/migração determinística para saves legados (ou parcialmente legados)
    const clubComps = clubMatchesByComp.get(player.clubId);
    const pEvents = eventCounts.get(player.id);
    const compIds = new Set<string>([
      ...(clubComps ? Array.from(clubComps.keys()) : []),
      ...(pEvents ? Array.from(pEvents.keys()) : []),
      ...(existing ? Object.keys(existing) : []),
    ]);

    const result: Record<string, PlayerCompetitionStats> = {};
    if (compIds.size === 0 || totalJogos === 0) {
      byPlayerId.set(player.id, result);
      continue;
    }

    // Passo 1: define limites mínimos (jogos com eventos / já gravados) e máximos (partidas do clube na competição)
    const allocations: Array<{
      compId: string;
      minJogos: number;
      maxJogos: number;
      jogos: number;
      weight: number;
    }> = [];

    let totalClubMatches = 0;
    for (const compId of compIds) {
      const clubPlayed = clubComps?.get(compId) ?? 0;
      const ev = pEvents?.get(compId);
      const ex = existing?.[compId];
      const minFromEvents = ev ? ev.fixtureIds.size : 0;
      const minFromExisting = ex ? ex.jogos : 0;
      // Para clubes onde o jogador atuou antes de uma transferência, maxJogos permite ao menos minFromEvents
      const maxJogos = Math.max(clubPlayed, minFromEvents, minFromExisting);
      const minJogos = Math.min(maxJogos, Math.max(minFromEvents, minFromExisting));

      totalClubMatches += maxJogos;
      allocations.push({
        compId,
        minJogos,
        maxJogos,
        jogos: minJogos,
        weight: maxJogos,
      });
    }

    // Passo 2: distribui jogos restantes proporcionalmente sem nunca ultrapassar maxJogos da competição
    const sumMin = allocations.reduce((acc, a) => acc + a.jogos, 0);
    let remaining = Math.max(0, Math.min(totalJogos, totalClubMatches) - sumMin);

    if (remaining > 0) {
      // Alocação proporcional inicial pelo espaço livre em cada competição
      const totalRoom = allocations.reduce(
        (acc, a) => acc + Math.max(0, a.maxJogos - a.jogos),
        0
      );
      if (totalRoom > 0) {
        const remainders: Array<{ item: (typeof allocations)[number]; frac: number }> = [];
        let assigned = 0;
        for (const item of allocations) {
          const room = Math.max(0, item.maxJogos - item.jogos);
          const exactShare = (remaining * room) / totalRoom;
          const whole = Math.min(room, Math.floor(exactShare));
          item.jogos += whole;
          assigned += whole;
          remainders.push({ item, frac: exactShare - whole });
        }
        let leftover = remaining - assigned;
        remainders.sort((a, b) => b.frac - a.frac || b.item.maxJogos - a.item.maxJogos);
        for (const r of remainders) {
          if (leftover <= 0) break;
          if (r.item.jogos < r.item.maxJogos) {
            r.item.jogos += 1;
            leftover -= 1;
          }
        }
      }
    }

    for (const alloc of allocations) {
      const ev = pEvents?.get(alloc.compId);
      const ex = existing?.[alloc.compId];
      const jogos = alloc.jogos;
      const gols = Math.max(ev?.gols ?? 0, ex?.gols ?? 0);
      const assistencias = Math.max(ev?.assistencias ?? 0, ex?.assistencias ?? 0);
      const cartoesAmarelos = Math.max(ev?.amarelos ?? 0, ex?.cartoesAmarelos ?? 0);
      const cartoesVermelhos = Math.max(ev?.vermelhos ?? 0, ex?.cartoesVermelhos ?? 0);

      if (jogos > 0 || gols > 0 || assistencias > 0 || cartoesAmarelos > 0 || cartoesVermelhos > 0) {
        result[alloc.compId] = {
          jogos,
          gols,
          assistencias,
          cartoesAmarelos,
          cartoesVermelhos,
          notaMedia: ex && ex.jogos > 0 ? ex.notaMedia : player.estatisticas.notaMedia,
          amarelosAcumulados: ex?.amarelosAcumulados ?? (cartoesAmarelos % 3),
        };
      }
    }

    byPlayerId.set(player.id, result);
  }

  return { byPlayerId, clubMatchesByComp };
}

/**
 * Consulta estatísticas de um jogador para uma competição específica ou para todas as competições ('ALL').
 */
export function getPlayerStatsForScope(
  player: Player,
  scope: string | 'ALL',
  competitionStatsIndex: Map<string, Record<string, PlayerCompetitionStats>>
): PlayerCompetitionStats {
  if (scope === 'ALL') {
    return {
      jogos: player.estatisticas.jogos ?? 0,
      gols: player.estatisticas.gols ?? 0,
      assistencias: player.estatisticas.assistencias ?? 0,
      cartoesAmarelos: player.estatisticas.cartoesAmarelos ?? 0,
      cartoesVermelhos: player.estatisticas.cartoesVermelhos ?? 0,
      notaMedia: player.estatisticas.notaMedia ?? 0,
      amarelosAcumulados: player.estatisticas.amarelosAcumulados,
    };
  }

  const map = competitionStatsIndex.get(player.id);
  return map?.[scope] ?? emptyCompStats();
}

/**
 * Calcula rankings de Artilharia, Assistências e Disciplina para uma competição específica
 * ou para a soma explícita de todas as competições ('ALL').
 */
export function computeScopedLeaders(
  career: CareerSave,
  scope: string | 'ALL',
  options?: {
    clubIdsFilter?: Set<string>;
    scorersLimit?: number;
    assistersLimit?: number;
    cardsLimit?: number;
  }
): ScopedLeadersResult {
  const { byPlayerId, clubMatchesByComp } = buildEffectiveCompetitionStatsIndex(career);

  const eligiblePlayers =
    scope === 'ALL' || !options?.clubIdsFilter
      ? career.jogadores
      : career.jogadores.filter(
          (p) =>
            options.clubIdsFilter!.has(p.clubId) ||
            Boolean(byPlayerId.get(p.id)?.[scope]?.jogos)
        );

  let maxClubMatchesInScope = 0;
  if (scope === 'ALL') {
    for (const compMap of clubMatchesByComp.values()) {
      let sum = 0;
      for (const count of compMap.values()) sum += count;
      if (sum > maxClubMatchesInScope) maxClubMatchesInScope = sum;
    }
  } else {
    for (const compMap of clubMatchesByComp.values()) {
      const count = compMap.get(scope) ?? 0;
      if (count > maxClubMatchesInScope) maxClubMatchesInScope = count;
    }
  }

  const rows: PlayerScopedStatRow[] = eligiblePlayers.map((player) => {
    const stats = getPlayerStatsForScope(player, scope, byPlayerId);
    const golsPorJogo = stats.jogos > 0 ? stats.gols / stats.jogos : 0;
    const assistenciasPorJogo = stats.jogos > 0 ? stats.assistencias / stats.jogos : 0;
    return {
      player,
      stats,
      golsPorJogo,
      assistenciasPorJogo,
    };
  });

  const scorersLimit = options?.scorersLimit ?? 15;
  const assistersLimit = options?.assistersLimit ?? 10;
  const cardsLimit = options?.cardsLimit ?? 10;

  const topScorers = rows
    .filter((r) => r.stats.gols > 0)
    .sort(
      (a, b) =>
        b.stats.gols - a.stats.gols ||
        b.stats.assistencias - a.stats.assistencias ||
        a.stats.jogos - b.stats.jogos ||
        b.player.overall - a.player.overall
    )
    .slice(0, scorersLimit);

  const topAssisters = rows
    .filter((r) => r.stats.assistencias > 0)
    .sort(
      (a, b) =>
        b.stats.assistencias - a.stats.assistencias ||
        b.stats.gols - a.stats.gols ||
        a.stats.jogos - b.stats.jogos
    )
    .slice(0, assistersLimit);

  const topCards = rows
    .filter((r) => r.stats.cartoesAmarelos > 0 || r.stats.cartoesVermelhos > 0)
    .sort(
      (a, b) =>
        b.stats.cartoesVermelhos * 3 +
        b.stats.cartoesAmarelos -
        (a.stats.cartoesVermelhos * 3 + a.stats.cartoesAmarelos) ||
        a.stats.jogos - b.stats.jogos
    )
    .slice(0, cardsLimit);

  return {
    scope,
    maxClubMatchesInScope,
    topScorers,
    topAssisters,
    topCards,
  };
}
