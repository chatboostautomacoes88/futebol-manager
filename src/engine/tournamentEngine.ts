import type {
  CareerSave,
  Club,
  Competition,
  FinancialTransaction,
  Fixture,
  NewsItem,
  StandingRow,
} from '../types/index.ts';
import { WORLD_CLUBS } from '../data/externalClubs.ts';
import { buildAllClubsMap } from './clubResolver.ts';
import { TOURNAMENT_PRIZES_BRL } from './financeEngine.ts';
import { upsertNewsItems } from './newsFeed.ts';

export function addDaysISO(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Simula uma disputa de pênaltis realista (5 cobranças + alternadas em caso de empate).
 */
export function simulatePenaltyShootout(
  homeRep: number,
  awayRep: number
): { penaltisHome: number; penaltisAway: number; winnerSide: 'home' | 'away' } {
  const homeProb = Math.max(0.68, Math.min(0.84, 0.75 + (homeRep - 70) * 0.002));
  const awayProb = Math.max(0.68, Math.min(0.84, 0.75 + (awayRep - 70) * 0.002));

  let h = 0;
  let a = 0;

  // 5 cobranças iniciais com encerramento matemático antecipado
  for (let i = 0; i < 5; i++) {
    if (Math.random() < homeProb) h++;
    const remHomeAfterH = 4 - i;
    const remAwayBeforeA = 5 - i;
    if (h > a + remAwayBeforeA || a > h + remHomeAfterH) break;

    if (Math.random() < awayProb) a++;
    const remBoth = 4 - i;
    if (h > a + remBoth || a > h + remBoth) break;
  }

  // Cobranças alternadas (morte súbita)
  let guard = 0;
  while (h === a && guard < 15) {
    guard++;
    const hGoal = Math.random() < homeProb;
    const aGoal = Math.random() < awayProb;
    if (hGoal) h++;
    if (aGoal) a++;
  }

  if (h === a) {
    if (Math.random() < 0.5) h++;
    else a++;
  }

  return {
    penaltisHome: h,
    penaltisAway: a,
    winnerSide: h > a ? 'home' : 'away',
  };
}

/**
 * Resolve conflitos de calendário garantindo que nenhum clube jogue duas partidas no mesmo dia.
 */
export function resolveSameDayConflicts(fixtures: Fixture[]): Fixture[] {
  const clubDates = new Map<string, Set<string>>();

  // Prioridade: ligas e finais mantêm a data original; jogos secundários deslocam para o dia livre mais próximo
  const priorityScore = (f: Fixture): number => {
    if (f.competitionId.startsWith('brasileirao-')) return 1;
    if (
      f.competitionId.startsWith('mundial-') ||
      f.competitionId.startsWith('supercopa-brasil-') ||
      f.competitionId.startsWith('recopa-sulamericana-')
    ) {
      return 2;
    }
    if (f.fase === 'Final') return 3;
    if (f.competitionId.startsWith('libertadores-') || f.competitionId.startsWith('sulamericana-')) return 4;
    if (f.competitionId.startsWith('copa-brasil-')) return 5;
    return 6;
  };

  const indexed = fixtures.map((f, idx) => ({ f: { ...f }, idx }));
  indexed.sort(
    (a, b) =>
      priorityScore(a.f) - priorityScore(b.f) ||
      a.f.data.localeCompare(b.f.data) ||
      a.idx - b.idx
  );

  const offsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, 7];

  for (const item of indexed) {
    const f = item.f;
    const homeSet = clubDates.get(f.homeClubId) ?? new Set<string>();
    const awaySet = clubDates.get(f.awayClubId) ?? new Set<string>();

    let chosenDate = f.data;
    if (f.status === 'AGENDADO') {
      for (const delta of offsets) {
        const candidate = delta === 0 ? f.data : addDaysISO(f.data, delta);
        if (!homeSet.has(candidate) && !awaySet.has(candidate)) {
          chosenDate = candidate;
          break;
        }
      }
      f.data = chosenDate;
    }

    homeSet.add(f.data);
    awaySet.add(f.data);
    clubDates.set(f.homeClubId, homeSet);
    clubDates.set(f.awayClubId, awaySet);
  }

  return indexed
    .sort((a, b) => a.idx - b.idx)
    .map((item) => item.f);
}

/**
 * Encontra a data livre mais próxima (a partir de baseDate) para dois clubes em novos mata-matas.
 */
export function findConflictFreeDate(
  baseDate: string,
  homeClubId: string,
  awayClubId: string,
  existingFixtures: Fixture[]
): string {
  const busy = new Set<string>();
  for (const f of existingFixtures) {
    if (
      f.homeClubId === homeClubId ||
      f.awayClubId === homeClubId ||
      f.homeClubId === awayClubId ||
      f.awayClubId === awayClubId
    ) {
      busy.add(f.data);
    }
  }
  const offsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, 6, 7];
  for (const delta of offsets) {
    const candidate = delta === 0 ? baseDate : addDaysISO(baseDate, delta);
    if (!busy.has(candidate)) return candidate;
  }
  return baseDate;
}

/**
 * Calcula classificação de um subconjunto de clubes (ex: Grupo A da Libertadores ou Paulistão).
 */
export function computeSubStandings(
  clubIds: string[],
  fixtures: Fixture[],
  allClubsMap: Map<string, Club>
): StandingRow[] {
  const rowsMap = new Map<string, StandingRow>();
  for (const id of clubIds) {
    rowsMap.set(id, {
      clubId: id,
      posicao: 0,
      pontos: 0,
      jogos: 0,
      vitorias: 0,
      empates: 0,
      derrotas: 0,
      golsPro: 0,
      golsContra: 0,
      saldoGols: 0,
      aproveitamento: 0,
      ultimosJogos: [],
    });
  }

  const finished = fixtures
    .filter((f) => f.status === 'FINALIZADO' && f.homeGols !== null && f.awayGols !== null)
    .sort((a, b) => a.rodada - b.rodada || a.data.localeCompare(b.data));

  for (const f of finished) {
    const h = rowsMap.get(f.homeClubId);
    const a = rowsMap.get(f.awayClubId);
    if (!h || !a) continue;

    const hg = f.homeGols!;
    const ag = f.awayGols!;
    h.jogos++;
    a.jogos++;
    h.golsPro += hg;
    h.golsContra += ag;
    a.golsPro += ag;
    a.golsContra += hg;

    if (hg > ag) {
      h.vitorias++;
      h.pontos += 3;
      a.derrotas++;
      h.ultimosJogos.push('V');
      a.ultimosJogos.push('D');
    } else if (ag > hg) {
      a.vitorias++;
      a.pontos += 3;
      h.derrotas++;
      h.ultimosJogos.push('D');
      a.ultimosJogos.push('V');
    } else {
      h.empates++;
      a.empates++;
      h.pontos += 1;
      a.pontos += 1;
      h.ultimosJogos.push('E');
      a.ultimosJogos.push('E');
    }
  }

  const sorted = Array.from(rowsMap.values()).map((r) => ({
    ...r,
    saldoGols: r.golsPro - r.golsContra,
    aproveitamento: r.jogos > 0 ? Math.round((r.pontos / (r.jogos * 3)) * 100) : 0,
    ultimosJogos: r.ultimosJogos.slice(-5),
  }));

  sorted.sort((a, b) => {
    if (b.pontos !== a.pontos) return b.pontos - a.pontos;
    if (b.vitorias !== a.vitorias) return b.vitorias - a.vitorias;
    if (b.saldoGols !== a.saldoGols) return b.saldoGols - a.saldoGols;
    if (b.golsPro !== a.golsPro) return b.golsPro - a.golsPro;
    const nameA = allClubsMap.get(a.clubId)?.nome ?? a.clubId;
    const nameB = allClubsMap.get(b.clubId)?.nome ?? b.clubId;
    return nameA.localeCompare(nameB, 'pt-BR');
  });

  return sorted.map((row, idx) => ({ ...row, posicao: idx + 1 }));
}

/**
 * Calcula tabelas de todos os grupos de uma competição com `grupos`.
 */
export function computeCompetitionGroupStandings(
  comp: Competition,
  allFixtures: Fixture[],
  allClubsMap: Map<string, Club>
): Record<string, StandingRow[]> {
  if (!comp.grupos) return {};
  const result: Record<string, StandingRow[]> = {};
  const compGroupFixtures = allFixtures.filter(
    (f) => f.competitionId === comp.id && f.fase === 'Fase de Grupos'
  );
  for (const [groupName, ids] of Object.entries(comp.grupos)) {
    const gFixtures = compGroupFixtures.filter((f) => f.grupo === groupName);
    result[groupName] = computeSubStandings(ids, gFixtures, allClubsMap);
  }
  return result;
}

/**
 * Verifica se um confronto (ida/volta ou jogo único) precisa de pênaltis e resolve o vencedor.
 */
export function getAggregateBeforeSecondLeg(
  fixture: Fixture,
  allFixtures: Fixture[]
): { firstLegHomeGolsForCurrentHome: number; firstLegAwayGolsForCurrentAway: number } | null {
  if (!fixture.tieId || fixture.perna !== 2) return null;
  const firstLeg = allFixtures.find(
    (f) =>
      f.tieId === fixture.tieId &&
      f.perna === 1 &&
      f.status === 'FINALIZADO' &&
      f.homeGols !== null &&
      f.awayGols !== null
  );
  if (!firstLeg) return null;
  // Na ida, o mandante era o visitante atual (e vice-versa)
  return {
    firstLegHomeGolsForCurrentHome: firstLeg.awayGols ?? 0,
    firstLegAwayGolsForCurrentAway: firstLeg.homeGols ?? 0,
  };
}

/**
 * Determina o vencedor de um confronto eliminatório (1 ou 2 jogos).
 */
export function resolveKnockoutTieWinner(
  tieFixtures: Fixture[],
  allClubsMap: Map<string, Club>
): { winnerId: string; loserId: string; aggHome: number; aggAway: number } | null {
  if (tieFixtures.length === 0) return null;
  if (tieFixtures.some((f) => f.status !== 'FINALIZADO' || f.homeGols === null || f.awayGols === null)) {
    return null;
  }

  const ordered = [...tieFixtures].sort((a, b) => (a.perna ?? 1) - (b.perna ?? 1));
  const decider = ordered[ordered.length - 1];
  const teamA = decider.homeClubId; // mandante do jogo decisivo (volta ou jogo único)
  const teamB = decider.awayClubId;

  let goalsA = 0;
  let goalsB = 0;
  for (const leg of ordered) {
    if (leg.homeClubId === teamA) {
      goalsA += leg.homeGols!;
      goalsB += leg.awayGols!;
    } else {
      goalsA += leg.awayGols!;
      goalsB += leg.homeGols!;
    }
  }

  if (goalsA > goalsB) {
    return { winnerId: teamA, loserId: teamB, aggHome: goalsA, aggAway: goalsB };
  }
  if (goalsB > goalsA) {
    return { winnerId: teamB, loserId: teamA, aggHome: goalsA, aggAway: goalsB };
  }

  // Empate no agregado -> decisão nos pênaltis do jogo decisivo
  if (
    decider.penaltisHome !== undefined &&
    decider.penaltisHome !== null &&
    decider.penaltisAway !== undefined &&
    decider.penaltisAway !== null &&
    decider.penaltisHome !== decider.penaltisAway
  ) {
    const winnerId = decider.penaltisHome > decider.penaltisAway ? teamA : teamB;
    const loserId = winnerId === teamA ? teamB : teamA;
    return { winnerId, loserId, aggHome: goalsA, aggAway: goalsB };
  }

  // Fallback seguro (se pênaltis não gravados em save legado)
  const repA = allClubsMap.get(teamA)?.reputacao ?? 70;
  const repB = allClubsMap.get(teamB)?.reputacao ?? 70;
  const winnerId = repA >= repB ? teamA : teamB;
  const loserId = winnerId === teamA ? teamB : teamA;
  return { winnerId, loserId, aggHome: goalsA, aggAway: goalsB };
}

function createTwoLegTieFixtures(params: {
  compId: string;
  fase: string;
  rodadaIda: number;
  rodadaVolta: number;
  dateIda: string;
  dateVolta: string;
  tieIndex: number;
  firstLegHomeId: string;
  secondLegHomeId: string;
  allClubsMap: Map<string, Club>;
  existingFixtures: Fixture[];
}): Fixture[] {
  const {
    compId,
    fase,
    rodadaIda,
    rodadaVolta,
    dateIda,
    dateVolta,
    tieIndex,
    firstLegHomeId,
    secondLegHomeId,
    allClubsMap,
    existingFixtures,
  } = params;

  const tieId = `${compId}-${fase.toLowerCase().replace(/[^a-z0-9]/g, '')}-t${tieIndex + 1}`;
  const club1 = allClubsMap.get(firstLegHomeId);
  const club2 = allClubsMap.get(secondLegHomeId);

  const safeDateIda = findConflictFreeDate(dateIda, firstLegHomeId, secondLegHomeId, existingFixtures);
  const leg1: Fixture = {
    id: `${tieId}-ida`,
    competitionId: compId,
    rodada: rodadaIda,
    fase,
    perna: 1,
    tieId,
    isMataMata: true,
    data: safeDateIda,
    horario: tieIndex % 2 === 0 ? '19:30' : '21:30',
    estadio: club1?.estadio ?? 'Estádio Municipal',
    homeClubId: firstLegHomeId,
    awayClubId: secondLegHomeId,
    homeGols: null,
    awayGols: null,
    status: 'AGENDADO',
    eventos: [],
  };

  const safeDateVolta = findConflictFreeDate(
    dateVolta,
    secondLegHomeId,
    firstLegHomeId,
    [...existingFixtures, leg1]
  );
  const leg2: Fixture = {
    id: `${tieId}-volta`,
    competitionId: compId,
    rodada: rodadaVolta,
    fase,
    perna: 2,
    tieId,
    isMataMata: true,
    data: safeDateVolta,
    horario: tieIndex % 2 === 0 ? '21:30' : '19:30',
    estadio: club2?.estadio ?? 'Estádio Municipal',
    homeClubId: secondLegHomeId,
    awayClubId: firstLegHomeId,
    homeGols: null,
    awayGols: null,
    status: 'AGENDADO',
    eventos: [],
  };

  return [leg1, leg2];
}

function createSingleLegFixture(params: {
  compId: string;
  fase: string;
  rodada: number;
  dateIso: string;
  matchIndex: number;
  homeClubId: string;
  awayClubId: string;
  neutralStadium?: string;
  allClubsMap: Map<string, Club>;
  existingFixtures: Fixture[];
}): Fixture {
  const {
    compId,
    fase,
    rodada,
    dateIso,
    matchIndex,
    homeClubId,
    awayClubId,
    neutralStadium,
    allClubsMap,
    existingFixtures,
  } = params;

  const tieId = `${compId}-${fase.toLowerCase().replace(/[^a-z0-9]/g, '')}-m${matchIndex + 1}`;
  const homeClub = allClubsMap.get(homeClubId);
  const safeDate = findConflictFreeDate(dateIso, homeClubId, awayClubId, existingFixtures);

  return {
    id: `${tieId}-unico`,
    competitionId: compId,
    rodada,
    fase,
    tieId,
    isMataMata: true,
    data: safeDate,
    horario: fase === 'Final' ? '17:00' : matchIndex % 2 === 0 ? '16:00' : '19:30',
    estadio: neutralStadium ?? homeClub?.estadio ?? 'Estádio Neutro',
    homeClubId,
    awayClubId,
    homeGols: null,
    awayGols: null,
    status: 'AGENDADO',
    eventos: [],
  };
}

const COPA_BRASIL_PHASES = [
  { fase: '1ª Fase', rIda: 1, rVolta: 2, nextFase: '2ª Fase', nextIda: '-03-18', nextVolta: '-04-01', prize: TOURNAMENT_PRIZES_BRL.COPA_BRASIL['1ª Fase'] },
  { fase: '2ª Fase', rIda: 3, rVolta: 4, nextFase: 'Oitavas', nextIda: '-05-13', nextVolta: '-05-27', prize: TOURNAMENT_PRIZES_BRL.COPA_BRASIL['2ª Fase'] },
  { fase: 'Oitavas', rIda: 5, rVolta: 6, nextFase: 'Quartas', nextIda: '-08-12', nextVolta: '-08-26', prize: TOURNAMENT_PRIZES_BRL.COPA_BRASIL.Oitavas },
  { fase: 'Quartas', rIda: 7, rVolta: 8, nextFase: 'Semifinal', nextIda: '-10-14', nextVolta: '-10-28', prize: TOURNAMENT_PRIZES_BRL.COPA_BRASIL.Quartas },
  { fase: 'Semifinal', rIda: 9, rVolta: 10, nextFase: 'Final', nextIda: '-11-11', nextVolta: '-11-18', prize: TOURNAMENT_PRIZES_BRL.COPA_BRASIL.Semifinal },
  { fase: 'Final', rIda: 11, rVolta: 12, nextFase: null, nextIda: '', nextVolta: '', prize: TOURNAMENT_PRIZES_BRL.COPA_BRASIL.FinalCampeao },
] as const;

const CONMEBOL_KO_PHASES = [
  { fase: 'Oitavas', rIda: 7, rVolta: 8, nextFase: 'Quartas', nextIdaLib: '-08-19', nextVoltaLib: '-09-02', nextIdaSul: '-08-20', nextVoltaSul: '-09-03', prizeLib: TOURNAMENT_PRIZES_BRL.LIBERTADORES.Oitavas, prizeSul: TOURNAMENT_PRIZES_BRL.SUL_AMERICANA.Oitavas },
  { fase: 'Quartas', rIda: 9, rVolta: 10, nextFase: 'Semifinal', nextIdaLib: '-09-23', nextVoltaLib: '-10-07', nextIdaSul: '-09-24', nextVoltaSul: '-10-08', prizeLib: TOURNAMENT_PRIZES_BRL.LIBERTADORES.Quartas, prizeSul: TOURNAMENT_PRIZES_BRL.SUL_AMERICANA.Quartas },
  { fase: 'Semifinal', rIda: 11, rVolta: 12, nextFase: 'Final', nextIdaLib: '-11-28', nextVoltaLib: '', nextIdaSul: '-11-21', nextVoltaSul: '', prizeLib: TOURNAMENT_PRIZES_BRL.LIBERTADORES.Semifinal, prizeSul: TOURNAMENT_PRIZES_BRL.SUL_AMERICANA.Semifinal },
  { fase: 'Final', rIda: 13, rVolta: 13, nextFase: null, nextIdaLib: '', nextVoltaLib: '', nextIdaSul: '', nextVoltaSul: '', prizeLib: TOURNAMENT_PRIZES_BRL.LIBERTADORES.FinalCampeao, prizeSul: TOURNAMENT_PRIZES_BRL.SUL_AMERICANA.FinalCampeao },
] as const;

/**
 * Avança automaticamente todas as fases de mata-mata (Estaduais, Copa do Brasil,
 * Libertadores, Sul-Americana e Mundial de Clubes), credita premiações em dinheiro
 * e gera os próximos confrontos livres de conflitos de data.
 */
export function advanceAllTournaments(career: CareerSave): CareerSave {
  const seasonYear = career.temporada.ano;
  const allClubsMap = buildAllClubsMap(career.clubes, career.clubesAuxiliares);
  const newFixtures: Fixture[] = [...career.temporada.partidas];
  const updatedStandings: Record<string, StandingRow[]> = {
    ...career.temporada.classificacoes,
  };
  const prizeCreditsByClub = new Map<string, number>();
  const newTransactions: FinancialTransaction[] = [...career.financasHistorico];
  const titleNews: NewsItem[] = [];

  const creditPrize = (clubId: string, amount: number, label: string, dateIso: string) => {
    if (amount <= 0) return;
    prizeCreditsByClub.set(clubId, (prizeCreditsByClub.get(clubId) ?? 0) + amount);
    if (clubId === career.clubIdUsuario) {
      newTransactions.push({
        id: `tx-comp-prize-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        data: dateIso,
        descricao: label,
        categoria: 'PREMIACAO',
        valor: amount,
      });
    }
  };

  let libertadoresChampionId: string | undefined;

  const updatedCompetitions: Competition[] = career.temporada.competicoes.map((comp) => {
    const c = { ...comp };
    const compFixtures = () => newFixtures.filter((f) => f.competitionId === c.id);

    // 1) BRASILEIRÃO SÉRIES A / B: atualiza apenas faseAtual/campeaoClubId se concluído
    if (c.categoria === 'BRASILEIRAO' || c.tipo === 'LEAGUE') {
      const cf = compFixtures();
      const allDone = cf.length > 0 && cf.every((f) => f.status === 'FINALIZADO');
      if (allDone && !c.campeaoClubId) {
        const table = updatedStandings[c.id] ?? [];
        if (table[0]) c.campeaoClubId = table[0].clubId;
        c.faseAtual = 'Encerrado';
      }
      return c;
    }

    // 2) ESTADUAIS / REGIONAIS (Janeiro a Abril)
    if (c.categoria === 'ESTADUAL') {
      const cf = compFixtures();
      const groupGames = cf.filter((f) => f.fase === 'Fase de Grupos');

      // Recalcula classificação da fase de grupos / turno único
      if (c.grupos && Object.keys(c.grupos).length > 1) {
        // Múltiplos grupos (Paulistão: 2 grupos de 6 -> tabela geral + por grupo)
        const groupTables = computeCompetitionGroupStandings(c, newFixtures, allClubsMap);
        const merged = Object.values(groupTables).flat();
        updatedStandings[c.id] = merged;
      } else {
        updatedStandings[c.id] = computeSubStandings(c.clubIds, groupGames, allClubsMap);
      }

      const semis = cf.filter((f) => f.fase === 'Semifinal');
      const finals = cf.filter((f) => f.fase === 'Final');

      // Gera Semifinal assim que a fase de grupos terminar
      if (
        groupGames.length > 0 &&
        groupGames.every((f) => f.status === 'FINALIZADO') &&
        semis.length === 0
      ) {
        let pairs: Array<[string, string]> = [];
        if (c.grupos && Object.keys(c.grupos).length === 2) {
          const gTables = computeCompetitionGroupStandings(c, newFixtures, allClubsMap);
          const keys = Object.keys(gTables);
          const gA = gTables[keys[0]] ?? [];
          const gB = gTables[keys[1]] ?? [];
          if (gA.length >= 2 && gB.length >= 2) {
            pairs = [
              [gA[0].clubId, gB[1].clubId],
              [gB[0].clubId, gA[1].clubId],
            ];
          }
        } else {
          const table = updatedStandings[c.id] ?? [];
          if (table.length >= 4) {
            pairs = [
              [table[0].clubId, table[3].clubId],
              [table[1].clubId, table[2].clubId],
            ];
          }
        }

        const semiRound = (groupGames[groupGames.length - 1]?.rodada ?? 7) + 1;
        pairs.forEach(([homeId, awayId], idx) => {
          const f = createSingleLegFixture({
            compId: c.id,
            fase: 'Semifinal',
            rodada: semiRound,
            dateIso: `${seasonYear}-03-15`,
            matchIndex: idx,
            homeClubId: homeId,
            awayClubId: awayId,
            allClubsMap,
            existingFixtures: newFixtures,
          });
          newFixtures.push(f);
        });
        c.faseAtual = 'Semifinal';
      }

      // Gera Final (Ida e Volta) quando Semifinais terminarem
      const currentSemis = newFixtures.filter(
        (f) => f.competitionId === c.id && f.fase === 'Semifinal'
      );
      if (
        currentSemis.length === 2 &&
        currentSemis.every((f) => f.status === 'FINALIZADO') &&
        finals.length === 0
      ) {
        const w1 = resolveKnockoutTieWinner([currentSemis[0]], allClubsMap);
        const w2 = resolveKnockoutTieWinner([currentSemis[1]], allClubsMap);
        if (w1 && w2) {
          const semiRound = currentSemis[0].rodada;
          const finalLegs = createTwoLegTieFixtures({
            compId: c.id,
            fase: 'Final',
            rodadaIda: semiRound + 1,
            rodadaVolta: semiRound + 2,
            dateIda: `${seasonYear}-03-22`,
            dateVolta: `${seasonYear}-03-29`,
            tieIndex: 0,
            firstLegHomeId: w2.winnerId,
            secondLegHomeId: w1.winnerId,
            allClubsMap,
            existingFixtures: newFixtures,
          });
          newFixtures.push(...finalLegs);
          c.faseAtual = 'Final';
        }
      }

      // Coroa campeão Estadual
      const currentFinals = newFixtures.filter(
        (f) => f.competitionId === c.id && f.fase === 'Final'
      );
      if (
        currentFinals.length === 2 &&
        currentFinals.every((f) => f.status === 'FINALIZADO') &&
        !c.campeaoClubId
      ) {
        const finalRes = resolveKnockoutTieWinner(currentFinals, allClubsMap);
        if (finalRes) {
          c.campeaoClubId = finalRes.winnerId;
          c.faseAtual = 'Encerrado';
          const prize =
            c.estado === 'SP'
              ? TOURNAMENT_PRIZES_BRL.ESTADUAL_SP_CAMPEAO
              : TOURNAMENT_PRIZES_BRL.ESTADUAL_OUTRO_CAMPEAO;
          const runnerUpPrize =
            c.estado === 'SP'
              ? TOURNAMENT_PRIZES_BRL.ESTADUAL_SP_VICE
              : TOURNAMENT_PRIZES_BRL.ESTADUAL_OUTRO_VICE;
          creditPrize(
            finalRes.winnerId,
            prize,
            `Premiação de Campeão — ${c.nome}`,
            currentFinals[1].data
          );
          creditPrize(
            finalRes.loserId,
            runnerUpPrize,
            `Premiação de Vice-Campeão — ${c.nome}`,
            currentFinals[1].data
          );
        }
      }

      return c;
    }

    // 3) COPA DO BRASIL (64 clubes, 6 fases ida e volta + premiação progressiva)
    if (c.categoria === 'COPA_BRASIL') {
      for (const phase of COPA_BRASIL_PHASES) {
        const phaseFixtures = newFixtures.filter(
          (f) => f.competitionId === c.id && f.fase === phase.fase
        );
        if (phaseFixtures.length === 0) break;
        if (!phaseFixtures.every((f) => f.status === 'FINALIZADO')) {
          c.faseAtual = phase.fase;
          break;
        }

        // Agrupa por tieId mantendo ordem determinística da chave
        const tieIds = Array.from(new Set(phaseFixtures.map((f) => f.tieId ?? f.id)));

        if (phase.nextFase) {
          const nextExists = newFixtures.some(
            (f) => f.competitionId === c.id && f.fase === phase.nextFase
          );
          if (nextExists) continue;

          const winners: string[] = [];
          const lastDate = phaseFixtures[phaseFixtures.length - 1]?.data ?? career.temporada.dataAtual;
          for (const tId of tieIds) {
            const tGames = phaseFixtures.filter((f) => (f.tieId ?? f.id) === tId);
            const res = resolveKnockoutTieWinner(tGames, allClubsMap);
            if (res) {
              winners.push(res.winnerId);
              creditPrize(
                res.winnerId,
                phase.prize,
                `Copa do Brasil — Classificação para ${phase.nextFase}`,
                lastDate
              );
            }
          }

          // Gera confrontos ida e volta da próxima fase
          for (let i = 0; i + 1 < winners.length; i += 2) {
            const legs = createTwoLegTieFixtures({
              compId: c.id,
              fase: phase.nextFase,
              rodadaIda: phase.rVolta + 1,
              rodadaVolta: phase.rVolta + 2,
              dateIda: `${seasonYear}${phase.nextIda}`,
              dateVolta: `${seasonYear}${phase.nextVolta}`,
              tieIndex: i / 2,
              firstLegHomeId: winners[i],
              secondLegHomeId: winners[i + 1],
              allClubsMap,
              existingFixtures: newFixtures,
            });
            newFixtures.push(...legs);
          }
          c.faseAtual = phase.nextFase;
          c.rodadaAtual = phase.rVolta + 1;
          break;
        } else {
          // Final concluída -> coroa Campeão da Copa do Brasil
          if (!c.campeaoClubId) {
            const finalRes = resolveKnockoutTieWinner(phaseFixtures, allClubsMap);
            if (finalRes) {
              c.campeaoClubId = finalRes.winnerId;
              c.faseAtual = 'Encerrado';
              creditPrize(
                finalRes.winnerId,
                phase.prize,
                `Premiação de Campeão — ${c.nome}`,
                phaseFixtures[phaseFixtures.length - 1].data
              );
              creditPrize(
                finalRes.loserId,
                TOURNAMENT_PRIZES_BRL.COPA_BRASIL.FinalVice,
                `Premiação de Vice-Campeão — ${c.nome}`,
                phaseFixtures[phaseFixtures.length - 1].data
              );
            }
          }
        }
      }
      return c;
    }

    // 4) LIBERTADORES & SUL-AMERICANA (8 grupos de 4 -> Oitavas -> Quartas -> Semis -> Final Única)
    if (c.categoria === 'LIBERTADORES' || c.categoria === 'SUL_AMERICANA') {
      const isLib = c.categoria === 'LIBERTADORES';
      const cf = compFixtures();
      const groupGames = cf.filter((f) => f.fase === 'Fase de Grupos');

      // Atualiza tabela geral de grupos para referência rápida
      const gTables = computeCompetitionGroupStandings(c, newFixtures, allClubsMap);
      updatedStandings[c.id] = Object.values(gTables).flat();

      const oitavasExist = cf.some((f) => f.fase === 'Oitavas');

      // Se a fase de grupos (6 rodadas, 96 jogos) terminou, gera Oitavas (ida e volta)
      if (
        groupGames.length > 0 &&
        groupGames.every((f) => f.status === 'FINALIZADO') &&
        !oitavasExist
      ) {
        const groupKeys = Object.keys(gTables).sort(); // Grupo A .. Grupo H
        const firsts = groupKeys.map((k) => gTables[k]?.[0]?.clubId).filter(Boolean) as string[];
        const seconds = groupKeys.map((k) => gTables[k]?.[1]?.clubId).filter(Boolean) as string[];

        // Cruzamento clássico: 1ºA vs 2ºB, 1ºB vs 2ºA, 1ºC vs 2ºD, 1ºD vs 2ºC...
        const dateIda = isLib ? `${seasonYear}-07-15` : `${seasonYear}-07-16`;
        const dateVolta = isLib ? `${seasonYear}-07-22` : `${seasonYear}-07-23`;
        const lastGroupDate = groupGames[groupGames.length - 1]?.data ?? career.temporada.dataAtual;

        for (let i = 0; i < Math.min(firsts.length, seconds.length); i++) {
          const secondIdx = i % 2 === 0 ? i + 1 : i - 1;
          const awaySeedId = seconds[secondIdx] ?? seconds[i];
          const homeSeedId = firsts[i]; // 1º colocado decide a volta em casa

          creditPrize(
            homeSeedId,
            isLib
              ? TOURNAMENT_PRIZES_BRL.LIBERTADORES.OitavasClassificacao
              : TOURNAMENT_PRIZES_BRL.SUL_AMERICANA.OitavasClassificacao,
            `${c.nomeCurto} — Classificação às Oitavas`,
            lastGroupDate
          );
          creditPrize(
            awaySeedId,
            isLib
              ? TOURNAMENT_PRIZES_BRL.LIBERTADORES.OitavasClassificacao
              : TOURNAMENT_PRIZES_BRL.SUL_AMERICANA.OitavasClassificacao,
            `${c.nomeCurto} — Classificação às Oitavas`,
            lastGroupDate
          );

          const legs = createTwoLegTieFixtures({
            compId: c.id,
            fase: 'Oitavas',
            rodadaIda: 7,
            rodadaVolta: 8,
            dateIda,
            dateVolta,
            tieIndex: i,
            firstLegHomeId: awaySeedId,
            secondLegHomeId: homeSeedId,
            allClubsMap,
            existingFixtures: newFixtures,
          });
          newFixtures.push(...legs);
        }
        c.faseAtual = 'Oitavas';
        c.rodadaAtual = 7;
        return c;
      }

      // Avança Oitavas -> Quartas -> Semifinal -> Final Única
      for (const phase of CONMEBOL_KO_PHASES) {
        const phaseFixtures = newFixtures.filter(
          (f) => f.competitionId === c.id && f.fase === phase.fase
        );
        if (phaseFixtures.length === 0) break;
        if (!phaseFixtures.every((f) => f.status === 'FINALIZADO')) {
          c.faseAtual = phase.fase;
          break;
        }

        const tieIds = Array.from(new Set(phaseFixtures.map((f) => f.tieId ?? f.id)));
        const lastDate = phaseFixtures[phaseFixtures.length - 1]?.data ?? career.temporada.dataAtual;

        if (phase.nextFase) {
          const nextExists = newFixtures.some(
            (f) => f.competitionId === c.id && f.fase === phase.nextFase
          );
          if (nextExists) continue;

          const winners: string[] = [];
          for (const tId of tieIds) {
            const tGames = phaseFixtures.filter((f) => (f.tieId ?? f.id) === tId);
            const res = resolveKnockoutTieWinner(tGames, allClubsMap);
            if (res) {
              winners.push(res.winnerId);
              creditPrize(
                res.winnerId,
                isLib ? phase.prizeLib : phase.prizeSul,
                `${c.nomeCurto} — Avanço para ${phase.nextFase}`,
                lastDate
              );
            }
          }

          if (phase.nextFase === 'Final' && winners.length >= 2) {
            // Final Única em estádio neutro
            const finalFixture = createSingleLegFixture({
              compId: c.id,
              fase: 'Final',
              rodada: 13,
              dateIso: `${seasonYear}${isLib ? phase.nextIdaLib : phase.nextIdaSul}`,
              matchIndex: 0,
              homeClubId: winners[0],
              awayClubId: winners[1],
              neutralStadium: isLib
                ? 'Estádio Monumental (Final Única)'
                : 'Estádio Centenário (Final Única)',
              allClubsMap,
              existingFixtures: newFixtures,
            });
            newFixtures.push(finalFixture);
          } else {
            for (let i = 0; i + 1 < winners.length; i += 2) {
              const legs = createTwoLegTieFixtures({
                compId: c.id,
                fase: phase.nextFase,
                rodadaIda: phase.rVolta + 1,
                rodadaVolta: phase.rVolta + 2,
                dateIda: `${seasonYear}${isLib ? phase.nextIdaLib : phase.nextIdaSul}`,
                dateVolta: `${seasonYear}${isLib ? phase.nextVoltaLib : phase.nextVoltaSul}`,
                tieIndex: i / 2,
                firstLegHomeId: winners[i],
                secondLegHomeId: winners[i + 1],
                allClubsMap,
                existingFixtures: newFixtures,
              });
              newFixtures.push(...legs);
            }
          }

          c.faseAtual = phase.nextFase;
          c.rodadaAtual = phase.rVolta + 1;
          break;
        } else {
          // Final Única concluída!
          if (!c.campeaoClubId) {
            const finalRes = resolveKnockoutTieWinner(phaseFixtures, allClubsMap);
            if (finalRes) {
              c.campeaoClubId = finalRes.winnerId;
              c.faseAtual = 'Encerrado';
              creditPrize(
                finalRes.winnerId,
                isLib ? phase.prizeLib : phase.prizeSul,
                `Premiação de Campeão — ${c.nome}`,
                lastDate
              );
              creditPrize(
                finalRes.loserId,
                isLib
                  ? TOURNAMENT_PRIZES_BRL.LIBERTADORES.FinalVice
                  : TOURNAMENT_PRIZES_BRL.SUL_AMERICANA.FinalVice,
                `Premiação de Vice-Campeão — ${c.nome}`,
                lastDate
              );
            }
          }
        }
      }

      if (isLib && c.campeaoClubId) {
        libertadoresChampionId = c.campeaoClubId;
      }

      return c;
    }

    // 4b) SUPERCOPA DO BRASIL (Jogo Único — Campeão Brasileirão x Campeão Copa do Brasil)
    if (c.categoria === 'SUPERCOPA_BRASIL') {
      const cf = compFixtures();
      if (cf.length > 0 && cf.every((f) => f.status === 'FINALIZADO') && !c.campeaoClubId) {
        const res = resolveKnockoutTieWinner(cf, allClubsMap);
        if (res) {
          const finalFixture = cf[cf.length - 1];
          c.campeaoClubId = res.winnerId;
          c.faseAtual = 'Encerrado';
          c.rodadaAtual = 1;
          creditPrize(
            res.winnerId,
            TOURNAMENT_PRIZES_BRL.SUPERCOPA_BRASIL_CAMPEAO,
            `Premiação de Campeão — ${c.nome}`,
            finalFixture.data
          );
          creditPrize(
            res.loserId,
            TOURNAMENT_PRIZES_BRL.SUPERCOPA_BRASIL_VICE,
            `Premiação de Vice-Campeão — ${c.nome}`,
            finalFixture.data
          );
          const winnerClub = allClubsMap.get(res.winnerId);
          const loserClub = allClubsMap.get(res.loserId);
          const penText =
            finalFixture.penaltisHome !== null &&
            finalFixture.penaltisHome !== undefined &&
            finalFixture.penaltisAway !== null &&
            finalFixture.penaltisAway !== undefined
              ? ` (${finalFixture.penaltisHome}x${finalFixture.penaltisAway} nos pênaltis)`
              : '';
          titleNews.push({
            id: `news-supercopa-${seasonYear}`,
            eventKey: `title:supercopa-brasil:${seasonYear}`,
            data: finalFixture.data,
            tipo: 'RESULTADO',
            titulo: `${winnerClub?.nome ?? 'Campeão'} conquista a Supercopa do Brasil ${seasonYear}!`,
            resumo: `Em jogo único no ${finalFixture.estadio}, venceu o ${loserClub?.nome ?? 'adversário'} (${finalFixture.homeGols}x${finalFixture.awayGols}${penText}) e levantou a taça nacional.`,
            clubId: res.winnerId,
          });
        }
      }
      return c;
    }

    // 4c) RECOPA SUL-AMERICANA (Ida e Volta — Campeão Libertadores x Campeão Sul-Americana)
    if (c.categoria === 'RECOPA_SULAMERICANA') {
      const cf = compFixtures().sort((a, b) => (a.perna ?? 1) - (b.perna ?? 1));
      const leg1 = cf.find((f) => f.perna === 1);
      const leg2 = cf.find((f) => f.perna === 2);
      if (leg1?.status === 'FINALIZADO' && leg2?.status !== 'FINALIZADO') {
        c.rodadaAtual = 2;
      }
      if (cf.length >= 2 && cf.every((f) => f.status === 'FINALIZADO') && !c.campeaoClubId) {
        const res = resolveKnockoutTieWinner(cf, allClubsMap);
        if (res) {
          const decider = cf[cf.length - 1];
          c.campeaoClubId = res.winnerId;
          c.faseAtual = 'Encerrado';
          c.rodadaAtual = 2;
          creditPrize(
            res.winnerId,
            TOURNAMENT_PRIZES_BRL.RECOPA_SULAMERICANA_CAMPEAO,
            `Premiação de Campeão — ${c.nome}`,
            decider.data
          );
          creditPrize(
            res.loserId,
            TOURNAMENT_PRIZES_BRL.RECOPA_SULAMERICANA_VICE,
            `Premiação de Vice-Campeão — ${c.nome}`,
            decider.data
          );
          const winnerClub = allClubsMap.get(res.winnerId);
          const loserClub = allClubsMap.get(res.loserId);
          const penText =
            decider.penaltisHome !== null &&
            decider.penaltisHome !== undefined &&
            decider.penaltisAway !== null &&
            decider.penaltisAway !== undefined
              ? ` (${decider.penaltisHome}x${decider.penaltisAway} nos pênaltis)`
              : '';
          const winnerAgg = res.winnerId === decider.homeClubId ? res.aggHome : res.aggAway;
          const loserAgg = res.winnerId === decider.homeClubId ? res.aggAway : res.aggHome;
          titleNews.push({
            id: `news-recopa-${seasonYear}`,
            eventKey: `title:recopa-sulamericana:${seasonYear}`,
            data: decider.data,
            tipo: 'RESULTADO',
            titulo: `${winnerClub?.nome ?? 'Campeão'} conquista a Recopa Sul-Americana ${seasonYear}!`,
            resumo: `No placar agregado de ${winnerAgg}x${loserAgg}${penText} contra o ${loserClub?.nome ?? 'adversário'}, confirmou o título continental de ida e volta.`,
            clubId: res.winnerId,
          });
        }
      }
      return c;
    }

    return c;
  });

  // 5) MUNDIAL DE CLUBES (Dezembro) — processado após Libertadores para receber o campeão da América
  const finalCompetitions = updatedCompetitions.map((comp) => {
    if (comp.categoria !== 'MUNDIAL') return comp;
    const c = { ...comp };

    const quartas = newFixtures.filter((f) => f.competitionId === c.id && f.fase === 'Quartas');
    const semis = newFixtures.filter((f) => f.competitionId === c.id && f.fase === 'Semifinal');
    const finalMatch = newFixtures.filter((f) => f.competitionId === c.id && f.fase === 'Final');

    // Inicia Mundial assim que o Campeão da Libertadores estiver definido
    if (quartas.length === 0 && libertadoresChampionId) {
      // Seleciona representantes das demais confederações variando por temporada
      const uefaPool = WORLD_CLUBS.filter((w) => w.confederacao === 'UEFA');
      const concacafPool = WORLD_CLUBS.filter((w) => w.confederacao === 'CONCACAF');
      const afcPool = WORLD_CLUBS.filter((w) => w.confederacao === 'AFC');
      const cafPool = WORLD_CLUBS.filter((w) => w.confederacao === 'CAF');
      const ofcPool = WORLD_CLUBS.filter((w) => w.confederacao === 'OFC');

      const uefa1 = uefaPool[seasonYear % uefaPool.length];
      const uefa2 = uefaPool[(seasonYear + 1) % uefaPool.length];
      const concacaf1 = concacafPool[seasonYear % concacafPool.length];
      const concacaf2 = concacafPool[(seasonYear + 1) % concacafPool.length];
      const afc1 = afcPool[seasonYear % afcPool.length];
      const caf1 = cafPool[seasonYear % cafPool.length];
      const ofc1 = ofcPool[0];

      const participants = [
        libertadoresChampionId,
        uefa1.id,
        uefa2.id,
        concacaf1.id,
        concacaf2.id,
        afc1.id,
        caf1.id,
        ofc1.id,
      ];
      c.clubIds = participants;

      // Lado A: Campeão Libertadores vs CAF, UEFA 2 vs CONCACAF 2
      // Lado B: UEFA 1 vs OFC, AFC vs CONCACAF 1
      const qPairs: Array<[string, string]> = [
        [libertadoresChampionId, caf1.id],
        [uefa2.id, concacaf2.id],
        [uefa1.id, ofc1.id],
        [afc1.id, concacaf1.id],
      ];

      qPairs.forEach(([hId, aId], idx) => {
        newFixtures.push(
          createSingleLegFixture({
            compId: c.id,
            fase: 'Quartas',
            rodada: 1,
            dateIso: `${seasonYear}-12-10`,
            matchIndex: idx,
            homeClubId: hId,
            awayClubId: aId,
            neutralStadium: 'Estádio Lusail (Mundial)',
            allClubsMap,
            existingFixtures: newFixtures,
          })
        );
      });
      c.faseAtual = 'Quartas';
      c.rodadaAtual = 1;
      return c;
    }

    // Quartas -> Semifinais (13 Dez)
    if (
      quartas.length === 4 &&
      quartas.every((f) => f.status === 'FINALIZADO') &&
      semis.length === 0
    ) {
      const winners = quartas
        .map((q) => resolveKnockoutTieWinner([q], allClubsMap)?.winnerId)
        .filter(Boolean) as string[];
      if (winners.length === 4) {
        const pairs: Array<[string, string]> = [
          [winners[0], winners[1]],
          [winners[2], winners[3]],
        ];
        pairs.forEach(([hId, aId], idx) => {
          newFixtures.push(
            createSingleLegFixture({
              compId: c.id,
              fase: 'Semifinal',
              rodada: 2,
              dateIso: `${seasonYear}-12-13`,
              matchIndex: idx,
              homeClubId: hId,
              awayClubId: aId,
              neutralStadium: 'Estádio Lusail (Mundial)',
              allClubsMap,
              existingFixtures: newFixtures,
            })
          );
        });
        c.faseAtual = 'Semifinal';
        c.rodadaAtual = 2;
      }
      return c;
    }

    // Semifinais -> Final (17 Dez)
    if (
      semis.length === 2 &&
      semis.every((f) => f.status === 'FINALIZADO') &&
      finalMatch.length === 0
    ) {
      const winners = semis
        .map((s) => resolveKnockoutTieWinner([s], allClubsMap)?.winnerId)
        .filter(Boolean) as string[];
      if (winners.length === 2) {
        newFixtures.push(
          createSingleLegFixture({
            compId: c.id,
            fase: 'Final',
            rodada: 3,
            dateIso: `${seasonYear}-12-17`,
            matchIndex: 0,
            homeClubId: winners[0],
            awayClubId: winners[1],
            neutralStadium: 'Estádio Lusail (Final do Mundial)',
            allClubsMap,
            existingFixtures: newFixtures,
          })
        );
        c.faseAtual = 'Final';
        c.rodadaAtual = 3;
      }
      return c;
    }

    // Final -> Campeão Mundial!
    if (
      finalMatch.length === 1 &&
      finalMatch[0].status === 'FINALIZADO' &&
      !c.campeaoClubId
    ) {
      const res = resolveKnockoutTieWinner(finalMatch, allClubsMap);
      if (res) {
        c.campeaoClubId = res.winnerId;
        c.faseAtual = 'Encerrado';
        creditPrize(
          res.winnerId,
          TOURNAMENT_PRIZES_BRL.MUNDIAL_CAMPEAO,
          `Premiação de Campeão — ${c.nome}`,
          finalMatch[0].data
        );
        creditPrize(
          res.loserId,
          TOURNAMENT_PRIZES_BRL.MUNDIAL_VICE,
          `Premiação de Vice-Campeão — ${c.nome}`,
          finalMatch[0].data
        );
      }
    }

    return c;
  });

  // Aplica premiações aos clubes jogáveis
  const updatedClubs = career.clubes.map((club) => {
    const bonus = prizeCreditsByClub.get(club.id) ?? 0;
    return bonus > 0 ? { ...club, orcamentoAtual: club.orcamentoAtual + bonus } : club;
  });

  return {
    ...career,
    clubes: updatedClubs,
    financasHistorico: newTransactions,
    noticias:
      titleNews.length > 0 ? upsertNewsItems(career.noticias, titleNews, 60) : career.noticias,
    temporada: {
      ...career.temporada,
      competicoes: finalCompetitions,
      partidas: newFixtures,
      classificacoes: updatedStandings,
    },
  };
}
