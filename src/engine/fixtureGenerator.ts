import { Club, Competition, Fixture, SeasonState, StandingRow } from '../types';
import { CONMEBOL_CLUBS, EXTERNAL_STATE_CLUBS } from '../data/externalClubs';
import { buildAllClubsMap } from './clubResolver';
import { addDaysISO, resolveSameDayConflicts } from './tournamentEngine';

function deterministicShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = seed >>> 0;
  const nextRand = () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Gera 38 datas exatas para o Brasileirão (Abril a Dezembro) usando fins de semana
 * e meios de semana livres (nunca chocando com Copa do Brasil, Libertadores ou Sul-Americana).
 */
function buildBrasileiraoDates(seasonYear: number, isSerieB: boolean): string[] {
  // 34 domingos (12 Abr a 06 Dez) + 4 quartas-feiras totalmente livres de copas
  const baseSunday = `${seasonYear}-04-12`;
  const reservedCupMidweeks = new Set([
    `${seasonYear}-04-08`,
    `${seasonYear}-04-22`,
    `${seasonYear}-05-06`,
    `${seasonYear}-05-13`,
    `${seasonYear}-05-20`,
    `${seasonYear}-05-27`,
    `${seasonYear}-06-03`,
    `${seasonYear}-06-17`,
    `${seasonYear}-07-15`,
    `${seasonYear}-07-22`,
    `${seasonYear}-08-12`,
    `${seasonYear}-08-19`,
    `${seasonYear}-08-26`,
    `${seasonYear}-09-02`,
    `${seasonYear}-09-23`,
    `${seasonYear}-10-07`,
    `${seasonYear}-10-14`,
    `${seasonYear}-10-28`,
    `${seasonYear}-11-11`,
    `${seasonYear}-11-18`,
  ]);

  const freeWednesdays = [
    `${seasonYear}-04-29`,
    `${seasonYear}-07-01`,
    `${seasonYear}-08-05`,
    `${seasonYear}-09-16`,
  ].filter((d) => !reservedCupMidweeks.has(d));

  const dates: string[] = [];
  for (let w = 0; w < 34; w++) {
    const sun = addDaysISO(baseSunday, w * 7);
    dates.push(isSerieB ? addDaysISO(sun, -1) : sun);
  }
  for (const wed of freeWednesdays) {
    dates.push(isSerieB ? addDaysISO(wed, -1) : wed);
  }

  return dates.sort((a, b) => a.localeCompare(b)).slice(0, 38);
}

/**
 * Gera tabela completa de pontos corridos usando o algoritmo Round-Robin de Berger
 * (todos contra todos em turno e returno = 38 rodadas para 20 clubes = 380 jogos).
 */
export function generateRoundRobinFixtures(
  clubs: Club[],
  competitionId: string,
  startDateIso: string,
  seasonYear: number,
  customDates?: string[]
): Fixture[] {
  const n = clubs.length;
  if (n < 2 || n % 2 !== 0) {
    throw new Error(`Número inválido de clubes para round-robin: ${n}.`);
  }

  const seed =
    seasonYear * 7919 +
    competitionId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 31, 0);
  const ordered = deterministicShuffle(clubs, seed);

  const half = n / 2;
  const roundsPerTurn = n - 1;
  const clubMap = new Map<string, Club>(clubs.map((c) => [c.id, c]));

  const fixedClubId = ordered[0].id;
  const rotating = ordered.slice(1).map((c) => c.id);

  const firstTurnRounds: Array<Array<{ home: string; away: string }>> = [];

  for (let round = 0; round < roundsPerTurn; round++) {
    const roundList = [fixedClubId, ...rotating];
    const pairings: Array<{ home: string; away: string }> = [];

    for (let i = 0; i < half; i++) {
      const a = roundList[i];
      const b = roundList[n - 1 - i];
      if (i === 0) {
        if (round % 2 === 0) pairings.push({ home: a, away: b });
        else pairings.push({ home: b, away: a });
      } else if ((round + i) % 2 === 0) {
        pairings.push({ home: a, away: b });
      } else {
        pairings.push({ home: b, away: a });
      }
    }

    firstTurnRounds.push(pairings);
    const last = rotating.pop()!;
    rotating.unshift(last);
  }

  const kickoffSlots = [
    '16:00',
    '16:00',
    '18:30',
    '18:30',
    '19:00',
    '19:30',
    '20:00',
    '21:00',
    '21:30',
    '16:00',
  ];

  const fixtures: Fixture[] = [];
  let dayOffset = 0;

  for (let r = 0; r < roundsPerTurn * 2; r++) {
    const isReturno = r >= roundsPerTurn;
    const baseRound = isReturno ? firstTurnRounds[r - roundsPerTurn] : firstTurnRounds[r];
    const roundNumber = r + 1;
    const roundDate = customDates?.[r] ?? addDaysISO(startDateIso, dayOffset);
    dayOffset += r % 3 === 1 ? 3 : r % 3 === 2 ? 4 : 7;

    baseRound.forEach((pair, matchIdx) => {
      const homeClubId = isReturno ? pair.away : pair.home;
      const awayClubId = isReturno ? pair.home : pair.away;
      const homeClub = clubMap.get(homeClubId)!;

      fixtures.push({
        id: `${competitionId}-r${roundNumber}-m${matchIdx + 1}`,
        competitionId,
        rodada: roundNumber,
        fase: isReturno ? '2º Turno' : '1º Turno',
        data: roundDate,
        horario: kickoffSlots[(matchIdx + roundNumber) % kickoffSlots.length],
        estadio: homeClub.estadio,
        homeClubId,
        awayClubId,
        homeGols: null,
        awayGols: null,
        status: 'AGENDADO',
        eventos: [],
      });
    });
  }

  return fixtures;
}

/**
 * Gera turno único (single round-robin) para fase de grupos de Estaduais.
 */
function generateSingleRoundRobinGroup(params: {
  clubs: Club[];
  competitionId: string;
  dates: string[];
  seasonYear: number;
  grupo?: string;
}): Fixture[] {
  const { clubs, competitionId, dates, seasonYear, grupo } = params;
  const n = clubs.length;
  if (n < 2 || n % 2 !== 0) return [];

  const seed =
    seasonYear * 3571 +
    competitionId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 19, 0) +
    (grupo ? grupo.charCodeAt(grupo.length - 1) * 101 : 0);
  const ordered = deterministicShuffle(clubs, seed);
  const clubMap = new Map(clubs.map((c) => [c.id, c]));

  const fixed = ordered[0].id;
  const rot = ordered.slice(1).map((c) => c.id);
  const half = n / 2;
  const rounds = n - 1;
  const fixtures: Fixture[] = [];

  for (let r = 0; r < rounds; r++) {
    const list = [fixed, ...rot];
    const dateIso = dates[r] ?? addDaysISO(dates[0], r * 7);

    for (let i = 0; i < half; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      const homeId = (r + i) % 2 === 0 ? a : b;
      const awayId = homeId === a ? b : a;
      const homeClub = clubMap.get(homeId)!;

      fixtures.push({
        id: `${competitionId}-${grupo ? grupo.replace(/\s+/g, '').toLowerCase() + '-' : ''}r${r + 1}-m${i + 1}`,
        competitionId,
        rodada: r + 1,
        fase: 'Fase de Grupos',
        grupo,
        data: dateIso,
        horario: i % 2 === 0 ? '16:00' : '18:30',
        estadio: homeClub.estadio,
        homeClubId: homeId,
        awayClubId: awayId,
        homeGols: null,
        awayGols: null,
        status: 'AGENDADO',
        eventos: [],
      });
    }

    const last = rot.pop()!;
    rot.unshift(last);
  }

  return fixtures;
}

/**
 * Gera Fase de Grupos (8 grupos de 4, ida e volta = 6 rodadas = 96 jogos) para Libertadores e Sul-Americana.
 */
function buildConmebolGroupStage(params: {
  clubs: Club[];
  competitionId: string;
  dates: string[];
  seasonYear: number;
}): { grupos: Record<string, string[]>; fixtures: Fixture[] } {
  const { clubs, competitionId, dates, seasonYear } = params;
  // Ordena por reputação e distribui em 4 potes de 8 para grupos equilibrados
  const sorted = [...clubs].sort((a, b) => b.reputacao - a.reputacao).slice(0, 32);
  const pot1 = deterministicShuffle(sorted.slice(0, 8), seasonYear * 11 + 1);
  const pot2 = deterministicShuffle(sorted.slice(8, 16), seasonYear * 17 + 2);
  const pot3 = deterministicShuffle(sorted.slice(16, 24), seasonYear * 23 + 3);
  const pot4 = deterministicShuffle(sorted.slice(24, 32), seasonYear * 29 + 4);

  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const grupos: Record<string, string[]> = {};
  const fixtures: Fixture[] = [];

  // Padrão oficial de 6 rodadas em grupo de 4 times (índices 0,1,2,3)
  const schedulePattern: Array<Array<[number, number]>> = [
    [[0, 1], [2, 3]],
    [[3, 0], [1, 2]],
    [[0, 2], [3, 1]],
    [[1, 0], [3, 2]],
    [[0, 3], [2, 1]],
    [[2, 0], [1, 3]],
  ];

  letters.forEach((letter, gIdx) => {
    const groupName = `Grupo ${letter}`;
    const gClubs = [pot1[gIdx], pot2[gIdx], pot3[gIdx], pot4[gIdx]].filter(Boolean);
    grupos[groupName] = gClubs.map((c) => c.id);

    schedulePattern.forEach((pairs, roundIdx) => {
      pairs.forEach(([hIdx, aIdx], pairIdx) => {
        const home = gClubs[hIdx];
        const away = gClubs[aIdx];
        if (!home || !away) return;
        fixtures.push({
          id: `${competitionId}-g${letter.toLowerCase()}-r${roundIdx + 1}-m${pairIdx + 1}`,
          competitionId,
          rodada: roundIdx + 1,
          fase: 'Fase de Grupos',
          grupo: groupName,
          data: dates[roundIdx] ?? addDaysISO(dates[0], roundIdx * 14),
          horario: pairIdx === 0 ? '19:00' : '21:30',
          estadio: home.estadio,
          homeClubId: home.id,
          awayClubId: away.id,
          homeGols: null,
          awayGols: null,
          status: 'AGENDADO',
          eventos: [],
        });
      });
    });
  });

  return { grupos, fixtures };
}

export function createInitialStandings(clubs: Club[]): StandingRow[] {
  return [...clubs]
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    .map((club, index) => ({
      clubId: club.id,
      posicao: index + 1,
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
    }));
}

/**
 * Gera os Campeonatos Estaduais e Regionais (Janeiro a Abril) agrupando os 40 clubes A/B
 * por estado/região e preenchendo vagas faltantes com clubes locais proporcionais.
 */
function buildEstaduais(
  clubs: Club[],
  seasonYear: number
): { competitions: Competition[]; fixtures: Fixture[]; standings: Record<string, StandingRow[]> } {
  const competitions: Competition[] = [];
  const fixtures: Fixture[] = [];
  const standings: Record<string, StandingRow[]> = {};

  const sundayDates7 = [
    `${seasonYear}-01-18`,
    `${seasonYear}-01-25`,
    `${seasonYear}-02-01`,
    `${seasonYear}-02-08`,
    `${seasonYear}-02-15`,
    `${seasonYear}-02-22`,
    `${seasonYear}-03-01`,
  ];

  const sundayDates5 = sundayDates7.slice(0, 5);

  const defs: Array<{
    key: string;
    nome: string;
    nomeCurto: string;
    sigla: string;
    cor: string;
    states: string[];
    targetSize: number;
    twoGroups?: boolean;
  }> = [
    { key: 'paulistao', nome: `Campeonato Paulista ${seasonYear}`, nomeCurto: 'Paulistão', sigla: 'PAU', cor: '#EF4444', states: ['SP'], targetSize: 12, twoGroups: true },
    { key: 'carioca', nome: `Campeonato Carioca ${seasonYear}`, nomeCurto: 'Carioca', sigla: 'CAR', cor: '#38BDF8', states: ['RJ'], targetSize: 8 },
    { key: 'mineiro', nome: `Campeonato Mineiro ${seasonYear}`, nomeCurto: 'Mineiro', sigla: 'MIN', cor: '#F97316', states: ['MG'], targetSize: 8 },
    { key: 'gaucho', nome: `Campeonato Gaúcho ${seasonYear}`, nomeCurto: 'Gauchão', sigla: 'GAU', cor: '#22C55E', states: ['RS'], targetSize: 8 },
    { key: 'paranaense', nome: `Campeonato Paranaense ${seasonYear}`, nomeCurto: 'Paranaense', sigla: 'PAR', cor: '#14B8A6', states: ['PR'], targetSize: 8 },
    { key: 'catarinense', nome: `Campeonato Catarinense ${seasonYear}`, nomeCurto: 'Catarinense', sigla: 'CAT', cor: '#84CC16', states: ['SC'], targetSize: 8 },
    { key: 'goiano', nome: `Campeonato Goiano ${seasonYear}`, nomeCurto: 'Goiano', sigla: 'GOI', cor: '#EAB308', states: ['GO'], targetSize: 8 },
    { key: 'nordeste', nome: `Copa do Nordeste ${seasonYear}`, nomeCurto: 'Copa do Nordeste', sigla: 'CNE', cor: '#F59E0B', states: ['CE', 'BA', 'PE', 'AL'], targetSize: 8 },
    { key: 'verde', nome: `Copa Verde ${seasonYear}`, nomeCurto: 'Copa Verde', sigla: 'CVE', cor: '#10B981', states: ['PA', 'AM', 'MT'], targetSize: 8 },
  ];

  for (const def of defs) {
    const abClubs = clubs.filter((c) => def.states.includes(c.estado));
    const fillers = EXTERNAL_STATE_CLUBS.filter((c) => def.states.includes(c.estado));
    const needed = Math.max(0, def.targetSize - abClubs.length);
    const chosenFillers = fillers.slice(0, needed);
    const participants = [...abClubs, ...chosenFillers].slice(0, def.targetSize);

    // Garante número par
    if (participants.length % 2 !== 0) {
      const extra = EXTERNAL_STATE_CLUBS.find((e) => !participants.some((p) => p.id === e.id));
      if (extra) participants.push(extra);
    }

    const compId = `estadual-${def.key}-${seasonYear}`;
    let grupos: Record<string, string[]> | undefined;

    if (def.twoGroups && participants.length >= 12) {
      // Distribui cabeças de chave igualmente entre Grupo A e Grupo B
      const sorted = [...participants].sort((a, b) => b.reputacao - a.reputacao);
      const groupA: Club[] = [];
      const groupB: Club[] = [];
      sorted.forEach((club, idx) => {
        if (idx % 2 === 0) groupA.push(club);
        else groupB.push(club);
      });
      grupos = {
        'Grupo A': groupA.map((c) => c.id),
        'Grupo B': groupB.map((c) => c.id),
      };
      fixtures.push(
        ...generateSingleRoundRobinGroup({
          clubs: groupA,
          competitionId: compId,
          dates: sundayDates5,
          seasonYear,
          grupo: 'Grupo A',
        }),
        ...generateSingleRoundRobinGroup({
          clubs: groupB,
          competitionId: compId,
          dates: sundayDates5,
          seasonYear,
          grupo: 'Grupo B',
        })
      );
    } else {
      fixtures.push(
        ...generateSingleRoundRobinGroup({
          clubs: participants,
          competitionId: compId,
          dates: sundayDates7,
          seasonYear,
        })
      );
    }

    competitions.push({
      id: compId,
      nome: def.nome,
      nomeCurto: def.nomeCurto,
      sigla: def.sigla,
      corDestaque: def.cor,
      categoria: 'ESTADUAL',
      estado: def.states[0],
      tipo: 'CUP',
      temporada: seasonYear,
      totalRodadas: def.twoGroups ? 8 : 10,
      rodadaAtual: 1,
      faseAtual: 'Fase de Grupos',
      clubIds: participants.map((c) => c.id),
      grupos,
      regulamento: { zonaRebaixamento: 0 },
    });

    standings[compId] = createInitialStandings(participants);
  }

  return { competitions, fixtures, standings };
}

/**
 * Gera a 1ª Fase da Copa do Brasil com 64 clubes (40 A/B + 24 clubes de preenchimento),
 * em formato mata-mata ida e volta (32 confrontos = 64 jogos na 1ª Fase).
 */
function buildCopaDoBrasil64(
  clubs: Club[],
  seasonYear: number
): { competition: Competition; fixtures: Fixture[] } {
  const compId = `copa-brasil-${seasonYear}`;
  const fillers24 = EXTERNAL_STATE_CLUBS.slice(0, 24);
  const all64 = [...clubs, ...fillers24].slice(0, 64);

  // Pote 1 (32 maiores reputações) vs Pote 2 (32 demais), com volta no estádio do melhor ranqueado
  const sorted = [...all64].sort((a, b) => b.reputacao - a.reputacao);
  const potA = deterministicShuffle(sorted.slice(0, 32), seasonYear * 97 + 3);
  const potB = deterministicShuffle(sorted.slice(32, 64), seasonYear * 131 + 7);

  const dateIda = `${seasonYear}-02-18`;
  const dateVolta = `${seasonYear}-03-04`;

  const fixtures: Fixture[] = [];
  for (let i = 0; i < 32; i++) {
    const seedHigh = potA[i];
    const seedLow = potB[i];
    if (!seedHigh || !seedLow) continue;

    const tieId = `${compId}-1fase-t${i + 1}`;
    // Ida na casa do menor ranqueado, Volta na casa do melhor ranqueado
    fixtures.push({
      id: `${tieId}-ida`,
      competitionId: compId,
      rodada: 1,
      fase: '1ª Fase',
      perna: 1,
      tieId,
      isMataMata: true,
      data: dateIda,
      horario: i % 2 === 0 ? '19:30' : '21:30',
      estadio: seedLow.estadio,
      homeClubId: seedLow.id,
      awayClubId: seedHigh.id,
      homeGols: null,
      awayGols: null,
      status: 'AGENDADO',
      eventos: [],
    });

    fixtures.push({
      id: `${tieId}-volta`,
      competitionId: compId,
      rodada: 2,
      fase: '1ª Fase',
      perna: 2,
      tieId,
      isMataMata: true,
      data: dateVolta,
      horario: i % 2 === 0 ? '21:30' : '19:30',
      estadio: seedHigh.estadio,
      homeClubId: seedHigh.id,
      awayClubId: seedLow.id,
      homeGols: null,
      awayGols: null,
      status: 'AGENDADO',
      eventos: [],
    });
  }

  const competition: Competition = {
    id: compId,
    nome: `Copa do Brasil ${seasonYear}`,
    nomeCurto: 'Copa do Brasil',
    sigla: 'CDB',
    corDestaque: '#22C55E',
    categoria: 'COPA_BRASIL',
    tipo: 'CUP',
    temporada: seasonYear,
    totalRodadas: 12,
    rodadaAtual: 1,
    faseAtual: '1ª Fase',
    clubIds: all64.map((c) => c.id),
    regulamento: {
      vagasLibertadores: 1,
      zonaRebaixamento: 0,
    },
  };

  return { competition, fixtures };
}

export interface SeasonQualificationContext {
  previousSerieAOrder?: string[]; // clubIds em ordem 1º..20º da temporada anterior
  previousCopaBrasilWinnerId?: string;
  previousLibertadoresWinnerId?: string;
}

/**
 * Seleciona os clubes brasileiros classificados para Libertadores (6-7) e Sul-Americana (6)
 * com base no desempenho da temporada anterior no Brasileirão e Copa do Brasil (ou reputação no ano 1).
 */
function selectBrazilianContinentalClubs(
  clubs: Club[],
  ctx?: SeasonQualificationContext
): { libertadoresBr: Club[]; sulAmericanaBr: Club[] } {
  const clubMap = new Map(clubs.map((c) => [c.id, c]));
  const serieAClubs = clubs.filter((c) => c.divisao === 'A');

  const orderedA: Club[] = ctx?.previousSerieAOrder
    ? ctx.previousSerieAOrder
        .map((id) => clubMap.get(id))
        .filter((c): c is Club => Boolean(c))
    : [...serieAClubs].sort((a, b) => b.reputacao - a.reputacao);

  // Completa caso algum clube da lista esteja ausente
  for (const c of serieAClubs) {
    if (!orderedA.some((x) => x.id === c.id)) orderedA.push(c);
  }

  const libIds = new Set<string>();

  // Campeão da Copa do Brasil garante vaga direta
  if (ctx?.previousCopaBrasilWinnerId && clubMap.has(ctx.previousCopaBrasilWinnerId)) {
    libIds.add(ctx.previousCopaBrasilWinnerId);
  }
  // Campeão da Libertadores (se brasileiro) garante vaga direta
  if (ctx?.previousLibertadoresWinnerId && clubMap.has(ctx.previousLibertadoresWinnerId)) {
    libIds.add(ctx.previousLibertadoresWinnerId);
  }

  // Top 6 do Brasileirão (ou abre G-7 se campeões de copa já estiverem no G-6)
  for (const c of orderedA) {
    if (libIds.size >= 7) break;
    libIds.add(c.id);
  }

  const libertadoresBr = Array.from(libIds)
    .map((id) => clubMap.get(id)!)
    .filter(Boolean);

  // Próximos 6 da Série A vão à Copa Sul-Americana
  const sulAmericanaBr: Club[] = [];
  for (const c of orderedA) {
    if (sulAmericanaBr.length >= 6) break;
    if (!libIds.has(c.id)) sulAmericanaBr.push(c);
  }

  return { libertadoresBr, sulAmericanaBr };
}

/**
 * Gera todo o SeasonState integrado de Janeiro a Dezembro:
 * - Estaduais / Regionais (Jan-Abr)
 * - Copa do Brasil 64 clubes (Fev-Nov)
 * - Libertadores 32 clubes (Abr-Nov)
 * - Sul-Americana 32 clubes (Abr-Nov)
 * - Brasileirão Séries A e B 38 rodadas (Abr-Dez)
 * - Mundial de Clubes (Dez)
 * Todos validados contra choques de datas no mesmo dia.
 */
export function buildSeasonState(
  clubs: Club[],
  seasonYear: number,
  qualificationContext?: SeasonQualificationContext
): SeasonState {
  const serieAClubs = clubs.filter((c) => c.divisao === 'A');
  const serieBClubs = clubs.filter((c) => c.divisao === 'B');
  const allClubsMap = buildAllClubsMap(clubs);

  // 1. Brasileirão Séries A & B (Abril a Dezembro)
  const compSerieA: Competition = {
    id: `brasileirao-a-${seasonYear}`,
    nome: `Brasileirão Série A ${seasonYear}`,
    nomeCurto: 'Série A',
    sigla: 'BSA',
    corDestaque: '#10B981',
    categoria: 'BRASILEIRAO',
    tipo: 'LEAGUE',
    divisao: 'A',
    temporada: seasonYear,
    totalRodadas: 38,
    rodadaAtual: 1,
    faseAtual: 'Pontos Corridos',
    clubIds: serieAClubs.map((c) => c.id),
    regulamento: {
      vagasLibertadores: 4,
      vagasPreLibertadores: 2,
      vagasSulAmericana: 6,
      zonaRebaixamento: 4,
    },
  };

  const compSerieB: Competition = {
    id: `brasileirao-b-${seasonYear}`,
    nome: `Brasileirão Série B ${seasonYear}`,
    nomeCurto: 'Série B',
    sigla: 'BSB',
    corDestaque: '#38BDF8',
    categoria: 'BRASILEIRAO',
    tipo: 'LEAGUE',
    divisao: 'B',
    temporada: seasonYear,
    totalRodadas: 38,
    rodadaAtual: 1,
    faseAtual: 'Pontos Corridos',
    clubIds: serieBClubs.map((c) => c.id),
    regulamento: {
      vagasAcesso: 4,
      zonaRebaixamento: 4,
    },
  };

  const datesA = buildBrasileiraoDates(seasonYear, false);
  const datesB = buildBrasileiraoDates(seasonYear, true);

  const fixturesA = generateRoundRobinFixtures(
    serieAClubs,
    compSerieA.id,
    datesA[0],
    seasonYear,
    datesA
  );
  const fixturesB = generateRoundRobinFixtures(
    serieBClubs,
    compSerieB.id,
    datesB[0],
    seasonYear,
    datesB
  );

  // 2. Estaduais / Regionais (Janeiro a Março)
  const estaduais = buildEstaduais(clubs, seasonYear);

  // 3. Copa do Brasil 64 clubes (Fevereiro a Novembro)
  const copaBrasil = buildCopaDoBrasil64(clubs, seasonYear);

  // 4. Libertadores & Sul-Americana (Abril a Novembro)
  const { libertadoresBr, sulAmericanaBr } = selectBrazilianContinentalClubs(
    clubs,
    qualificationContext
  );

  const sortedConmebol = [...CONMEBOL_CLUBS].sort((a, b) => b.reputacao - a.reputacao);
  const libForeignNeeded = 32 - libertadoresBr.length;
  const libForeign = sortedConmebol.slice(0, libForeignNeeded);
  const sulForeign = sortedConmebol.slice(libForeignNeeded, libForeignNeeded + (32 - sulAmericanaBr.length));

  const libClubs = [...libertadoresBr, ...libForeign].slice(0, 32);
  const sulClubs = [...sulAmericanaBr, ...sulForeign].slice(0, 32);

  const libDates = [
    `${seasonYear}-04-08`,
    `${seasonYear}-04-22`,
    `${seasonYear}-05-06`,
    `${seasonYear}-05-20`,
    `${seasonYear}-06-03`,
    `${seasonYear}-06-17`,
  ];
  const sulDates = [
    `${seasonYear}-04-09`,
    `${seasonYear}-04-23`,
    `${seasonYear}-05-07`,
    `${seasonYear}-05-21`,
    `${seasonYear}-06-04`,
    `${seasonYear}-06-18`,
  ];

  const compLibId = `libertadores-${seasonYear}`;
  const compSulId = `sulamericana-${seasonYear}`;

  const libStage = buildConmebolGroupStage({
    clubs: libClubs,
    competitionId: compLibId,
    dates: libDates,
    seasonYear,
  });
  const sulStage = buildConmebolGroupStage({
    clubs: sulClubs,
    competitionId: compSulId,
    dates: sulDates,
    seasonYear,
  });

  const compLibertadores: Competition = {
    id: compLibId,
    nome: `Copa Libertadores ${seasonYear}`,
    nomeCurto: 'Libertadores',
    sigla: 'LIB',
    corDestaque: '#F59E0B',
    categoria: 'LIBERTADORES',
    tipo: 'CUP',
    temporada: seasonYear,
    totalRodadas: 13,
    rodadaAtual: 1,
    faseAtual: 'Fase de Grupos',
    clubIds: libClubs.map((c) => c.id),
    grupos: libStage.grupos,
    regulamento: { zonaRebaixamento: 0 },
  };

  const compSulAmericana: Competition = {
    id: compSulId,
    nome: `Copa Sul-Americana ${seasonYear}`,
    nomeCurto: 'Sul-Americana',
    sigla: 'SUL',
    corDestaque: '#6366F1',
    categoria: 'SUL_AMERICANA',
    tipo: 'CUP',
    temporada: seasonYear,
    totalRodadas: 13,
    rodadaAtual: 1,
    faseAtual: 'Fase de Grupos',
    clubIds: sulClubs.map((c) => c.id),
    grupos: sulStage.grupos,
    regulamento: { zonaRebaixamento: 0 },
  };

  // 5. Mundial de Clubes (Dezembro — chave gerada automaticamente após a Final da Libertadores)
  const compMundial: Competition = {
    id: `mundial-${seasonYear}`,
    nome: `Mundial de Clubes ${seasonYear}`,
    nomeCurto: 'Mundial',
    sigla: 'MUN',
    corDestaque: '#EC4899',
    categoria: 'MUNDIAL',
    tipo: 'CUP',
    temporada: seasonYear,
    totalRodadas: 3,
    rodadaAtual: 1,
    faseAtual: 'Aguardando Campeão da Libertadores',
    clubIds: [],
    regulamento: { zonaRebaixamento: 0 },
  };

  // 6. Combina todas as partidas e aplica resolução garantida contra choques no mesmo dia
  const allFixturesRaw: Fixture[] = [
    ...estaduais.fixtures,
    ...copaBrasil.fixtures,
    ...libStage.fixtures,
    ...sulStage.fixtures,
    ...fixturesA,
    ...fixturesB,
  ];

  const conflictFreeFixtures = resolveSameDayConflicts(allFixturesRaw);

  // Classificações iniciais
  const classificacoes: Record<string, StandingRow[]> = {
    [compSerieA.id]: createInitialStandings(serieAClubs),
    [compSerieB.id]: createInitialStandings(serieBClubs),
    ...estaduais.standings,
    [compLibId]: createInitialStandings(
      libClubs.map((c) => allClubsMap.get(c.id) ?? c)
    ),
    [compSulId]: createInitialStandings(
      sulClubs.map((c) => allClubsMap.get(c.id) ?? c)
    ),
  };

  return {
    ano: seasonYear,
    dataAtual: `${seasonYear}-01-12`,
    rodadaAtualSerieA: 1,
    rodadaAtualSerieB: 1,
    janelaTransferenciasAberta: true,
    competicoes: [
      compSerieA,
      compSerieB,
      copaBrasil.competition,
      compLibertadores,
      compSulAmericana,
      compMundial,
      ...estaduais.competitions,
    ],
    partidas: conflictFreeFixtures,
    classificacoes,
  };
}
