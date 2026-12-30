import { CareerSave, Club, Competition, Fixture, SeasonState, StandingRow } from '../types';
import { CONMEBOL_CLUBS, EXTERNAL_STATE_CLUBS } from '../data/externalClubs';
import { buildAllClubsMap } from './clubResolver';
import { addDaysISO, findConflictFreeDate, resolveSameDayConflicts } from './tournamentEngine';

/**
 * Retorna a data ISO (YYYY-MM-DD) do último domingo de Janeiro de um ano específico.
 * Ex.: 2026 -> 2026-01-25; 2027 -> 2027-01-31.
 */
export function getLastSundayOfJanuaryISO(year: number): string {
  const jan31 = new Date(Date.UTC(year, 0, 31));
  const dayOfWeek = jan31.getUTCDay(); // 0 = domingo .. 6 = sábado
  const lastSundayDay = 31 - dayOfWeek;
  return `${year}-01-${String(lastSundayDay).padStart(2, '0')}`;
}

/**
 * Retorna a data ISO (YYYY-MM-DD) da N-ésima ocorrência de um dia da semana (0=Dom..6=Sáb)
 * em um mês (monthIndex0: 0=Jan, 1=Fev, ...).
 */
export function getNthWeekdayOfMonthISO(
  year: number,
  monthIndex0: number,
  targetDow: number,
  occurrence: number
): string {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex0, 1));
  const firstDow = firstOfMonth.getUTCDay();
  const offset = (targetDow - firstDow + 7) % 7;
  const day = 1 + offset + (occurrence - 1) * 7;
  const month = String(monthIndex0 + 1).padStart(2, '0');
  return `${year}-${month}-${String(day).padStart(2, '0')}`;
}

function createSeededRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function deterministicShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  const nextRand = createSeededRng(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface SlotPairing {
  home: number;
  away: number;
}

/**
 * Gera os confrontos canônicos do método do círculo / tabelas de Berger para N par (N >= 2).
 * Propriedade matemática garantida:
 * - Para N >= 6, deslocando ciclicamente as (N - 1) rodadas por um deslocamento ímpar `shift`
 *   com 3 <= shift <= N - 3:
 *   1) ZERO clubes quebram alternância entre a 1ª e a 2ª rodada do turno;
 *   2) ZERO clubes quebram alternância entre a penúltima e a última rodada do turno;
 *   3) Cada clube tem no máximo 1 quebra interna no turno (nunca adjacentes);
 *   4) Ao espelhar o returno (mando invertido na mesma ordem de rodadas do turno),
 *      NENHUM clube jamais tem 3+ jogos seguidos em casa ou fora em TODA a temporada
 *      (incluindo a virada da última rodada do turno para as primeiras do returno).
 *   5) Todos os clubes terminam com exatamente (N - 1) jogos em casa e (N - 1) fora.
 */
function buildCanonicalBergerTemplate(
  n: number,
  seed: number,
  doubleRoundRobin: boolean
): SlotPairing[][] {
  if (n === 2) {
    const first: SlotPairing[][] = [[{ home: 0, away: 1 }]];
    return doubleRoundRobin ? [...first, [{ home: 1, away: 0 }]] : first;
  }

  // Para grupos de 4 clubes (ex.: Libertadores / Sul-Americana):
  // Turno (R1, R2, R3) + returno espelhado palindrômico (inv R3, inv R2, inv R1)
  // — mesmo padrão oficial da CONMEBOL/UEFA, garantindo máx. 2 seguidos e 3C/3F para todos.
  if (n === 4) {
    const firstHalf: SlotPairing[][] = [
      [
        { home: 0, away: 1 },
        { home: 2, away: 3 },
      ],
      [
        { home: 3, away: 0 },
        { home: 1, away: 2 },
      ],
      [
        { home: 0, away: 2 },
        { home: 3, away: 1 },
      ],
    ];
    if (!doubleRoundRobin) return firstHalf;
    const secondHalf: SlotPairing[][] = [...firstHalf]
      .reverse()
      .map((round) => round.map((m) => ({ home: m.away, away: m.home })));
    return [...firstHalf, ...secondHalf];
  }

  const roundsPerTurn = n - 1;
  const half = n / 2;
  const pivot = n - 1;

  // 1) Gera as (N - 1) rodadas canônicas de Berger
  const canonical: SlotPairing[][] = [];
  for (let r = 0; r < roundsPerTurn; r++) {
    const roundPairs: SlotPairing[] = [];
    // Jogo do pivô: alterna rigorosamente C/F a cada rodada
    if (r % 2 === 0) {
      roundPairs.push({ home: pivot, away: r });
    } else {
      roundPairs.push({ home: r, away: pivot });
    }

    // Cordas do círculo: orientação determinada APENAS pela paridade da distância k
    for (let k = 1; k < half; k++) {
      const u = (r + k) % roundsPerTurn;
      const v = (r - k + roundsPerTurn) % roundsPerTurn;
      if (k % 2 === 1) {
        roundPairs.push({ home: u, away: v });
      } else {
        roundPairs.push({ home: v, away: u });
      }
    }
    canonical.push(roundPairs);
  }

  // 2) Escolhe deterministicamente um deslocamento cíclico ímpar válido em [3, n - 3]
  const validOddShifts: number[] = [];
  for (let s = 3; s <= n - 3; s += 2) {
    validOddShifts.push(s);
  }
  const rng = createSeededRng(seed ^ 0x9e3779b9);
  const shift =
    validOddShifts.length > 0
      ? validOddShifts[Math.floor(rng() * validOddShifts.length)]
      : 1;

  const firstHalf: SlotPairing[][] = [];
  for (let idx = 0; idx < roundsPerTurn; idx++) {
    firstHalf.push(canonical[(idx + shift) % roundsPerTurn]);
  }

  if (!doubleRoundRobin) {
    return firstHalf;
  }

  // 3) Returno espelhado exatamente na mesma ordem do turno, com mando invertido
  const secondHalf: SlotPairing[][] = firstHalf.map((round) =>
    round.map((m) => ({ home: m.away, away: m.home }))
  );

  return [...firstHalf, ...secondHalf];
}

/**
 * Avalia o agrupamento de clássicos e confrontos do mesmo estado/cidade em uma tabela
 * já estruturada por Berger. Menor pontuação = clássicos mais bem espalhados.
 */
function evaluateDerbyClusteringPenalty(
  slotClubs: Array<Club | null>,
  rounds: SlotPairing[][]
): number {
  let penalty = 0;
  const prevDerbyLevelBySlot = new Int8Array(slotClubs.length); // 0 = nenhum, 1 = mesmo estado, 2 = mesma cidade
  const prevPrevDerbyBySlot = new Int8Array(slotClubs.length);

  for (let r = 0; r < rounds.length; r++) {
    const round = rounds[r];
    let sameCityInRound = 0;
    let sameStateInRound = 0;
    const stateCounts = new Map<string, number>();
    const currDerbyLevelBySlot = new Int8Array(slotClubs.length);

    for (const m of round) {
      const homeClub = slotClubs[m.home];
      const awayClub = slotClubs[m.away];
      if (!homeClub || !awayClub) continue;

      if (homeClub.estado && homeClub.estado === awayClub.estado) {
        const sameCity =
          Boolean(homeClub.cidade) &&
          Boolean(awayClub.cidade) &&
          homeClub.cidade.toLowerCase() === awayClub.cidade.toLowerCase();
        const level = sameCity ? 2 : 1;

        sameStateInRound++;
        if (sameCity) sameCityInRound++;
        stateCounts.set(homeClub.estado, (stateCounts.get(homeClub.estado) ?? 0) + 1);

        currDerbyLevelBySlot[m.home] = level;
        currDerbyLevelBySlot[m.away] = level;
      }
    }

    // Penaliza acúmulo de clássicos na mesma rodada
    if (sameCityInRound > 1) {
      penalty += (sameCityInRound - 1) * (sameCityInRound - 1) * 16;
    }
    if (sameStateInRound > 2) {
      penalty += (sameStateInRound - 2) * (sameStateInRound - 2) * 8;
    }
    for (const cnt of stateCounts.values()) {
      if (cnt > 1) {
        penalty += (cnt - 1) * (cnt - 1) * 14;
      }
    }

    // Penaliza clássicos/confrontos estaduais em rodadas consecutivas para o mesmo clube
    if (r > 0) {
      for (let s = 0; s < slotClubs.length; s++) {
        const curr = currDerbyLevelBySlot[s];
        const prev = prevDerbyLevelBySlot[s];
        if (curr > 0 && prev > 0) {
          if (curr === 2 && prev === 2) penalty += 32;
          else if (curr === 2 || prev === 2) penalty += 15;
          else penalty += 8;

          if (prevPrevDerbyBySlot[s] > 0) {
            penalty += 24;
          }
        }
      }
    }

    prevPrevDerbyBySlot.set(prevDerbyLevelBySlot);
    prevDerbyLevelBySlot.set(currDerbyLevelBySlot);
  }

  return penalty;
}

/**
 * Otimiza deterministicamente a atribuição dos clubes nos slots [0..N-1] da tabela de Berger
 * para espalhar clássicos/confrontos estaduais sem NUNCA alterar a alternância de mando (regras 2 e 3).
 */
function optimizeDerbySlotAssignment(
  clubs: Array<Club | null>,
  rounds: SlotPairing[][],
  seed: number
): Array<Club | null> {
  const n = clubs.length;
  const hasBye = clubs.some((c) => c === null);
  const realClubs = clubs.filter((c): c is Club => c !== null);

  // Para ligas ímpares, o slot virtual de folga (null) fica SEMPRE fixo no pivô (n - 1),
  // garantindo que nenhuma folga una sequências C/F em 3+ jogos seguidos.
  const buildCandidate = (permSeed: number): Array<Club | null> => {
    const shuffled = deterministicShuffle(realClubs, permSeed);
    return hasBye ? [...shuffled, null] : shuffled;
  };

  const mutableCount = hasBye ? n - 1 : n;
  if (mutableCount < 6) {
    return buildCandidate(seed);
  }

  const rng = createSeededRng(seed ^ 0x85ebca6b);
  let best = buildCandidate(seed);
  let bestPenalty = evaluateDerbyClusteringPenalty(best, rounds);

  // 1) Testa múltiplas permutações determinísticas iniciais para boa diversidade
  const initialTrials = n >= 16 ? 36 : 16;
  for (let t = 1; t <= initialTrials; t++) {
    const candidate = buildCandidate(seed + t * 2654435761);
    const pen = evaluateDerbyClusteringPenalty(candidate, rounds);
    if (pen < bestPenalty) {
      best = candidate;
      bestPenalty = pen;
      if (bestPenalty === 0) return best;
    }
  }

  // 2) Refinamento determinístico por trocas de pares (hill-climbing)
  const swapSteps = n >= 16 ? 260 : 80;
  const working = [...best];
  for (let step = 0; step < swapSteps && bestPenalty > 0; step++) {
    const i = Math.floor(rng() * mutableCount);
    let j = Math.floor(rng() * (mutableCount - 1));
    if (j >= i) j++;
    [working[i], working[j]] = [working[j], working[i]];
    const pen = evaluateDerbyClusteringPenalty(working, rounds);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      best = [...working];
    } else {
      [working[i], working[j]] = [working[j], working[i]];
    }
  }

  return best;
}

export interface ClubHomeAwayAudit {
  clubId: string;
  homeCount: number;
  awayCount: number;
  maxHomeStreak: number;
  maxAwayStreak: number;
  maxStreak: number;
  sequence: ('C' | 'F')[];
}

/**
 * Audita o equilíbrio de mando de campo (C/F) de qualquer competição de pontos corridos ou grupo.
 */
export function analyzeRoundRobinHomeAwayBalance(
  clubIds: string[],
  fixtures: Fixture[]
): {
  valid: boolean;
  maxStreakOverall: number;
  maxHomeAwayDiff: number;
  perClub: ClubHomeAwayAudit[];
} {
  const ordered = [...fixtures].sort(
    (a, b) => a.rodada - b.rodada || a.data.localeCompare(b.data) || a.id.localeCompare(b.id)
  );
  const seqByClub = new Map<string, ('C' | 'F')[]>();
  for (const id of clubIds) seqByClub.set(id, []);

  for (const f of ordered) {
    const hArr = seqByClub.get(f.homeClubId);
    if (hArr) hArr.push('C');
    const aArr = seqByClub.get(f.awayClubId);
    if (aArr) aArr.push('F');
  }

  let maxStreakOverall = 0;
  let maxHomeAwayDiff = 0;
  const perClub: ClubHomeAwayAudit[] = [];

  for (const clubId of clubIds) {
    const sequence = seqByClub.get(clubId) ?? [];
    let homeCount = 0;
    let awayCount = 0;
    let curC = 0;
    let curF = 0;
    let maxHomeStreak = 0;
    let maxAwayStreak = 0;

    for (const side of sequence) {
      if (side === 'C') {
        homeCount++;
        curC++;
        curF = 0;
        if (curC > maxHomeStreak) maxHomeStreak = curC;
      } else {
        awayCount++;
        curF++;
        curC = 0;
        if (curF > maxAwayStreak) maxAwayStreak = curF;
      }
    }

    const maxStreak = Math.max(maxHomeStreak, maxAwayStreak);
    const diff = Math.abs(homeCount - awayCount);
    if (maxStreak > maxStreakOverall) maxStreakOverall = maxStreak;
    if (diff > maxHomeAwayDiff) maxHomeAwayDiff = diff;

    perClub.push({
      clubId,
      homeCount,
      awayCount,
      maxHomeStreak,
      maxAwayStreak,
      maxStreak,
      sequence,
    });
  }

  return {
    valid: maxStreakOverall <= 2 && maxHomeAwayDiff <= 1,
    maxStreakOverall,
    maxHomeAwayDiff,
    perClub,
  };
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
 * Gera tabela completa de pontos corridos usando o algoritmo canônico de Berger
 * com returno espelhado (mando invertido):
 * - Todos contra todos em turno e returno (38 rodadas / 380 jogos para 20 clubes).
 * - Máximo estrito de 2 jogos seguidos em casa ou fora (inclusive na virada R19 -> R20).
 * - Equilíbrio exato de mando (19C / 19F para 20 clubes; diferença máx. de 1 para outros tamanhos).
 * - Distribuição determinística de clássicos e confrontos do mesmo estado/cidade.
 */
export function generateRoundRobinFixtures(
  clubs: Club[],
  competitionId: string,
  startDateIso: string,
  seasonYear: number,
  customDates?: string[]
): Fixture[] {
  if (clubs.length < 2) {
    throw new Error(`Número inválido de clubes para round-robin: ${clubs.length}.`);
  }

  // Suporta também ligas de tamanho ímpar via slot virtual (folga), mantendo regra de alternância
  const paddedClubs: Array<Club | null> =
    clubs.length % 2 === 0 ? [...clubs] : [...clubs, null];
  const n = paddedClubs.length;
  const roundsPerTurn = n - 1;

  const seed =
    (seasonYear * 7919 +
      competitionId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 31, 0)) >>>
    0;

  const templateRounds = buildCanonicalBergerTemplate(n, seed, true);
  const slotClubs = optimizeDerbySlotAssignment(paddedClubs, templateRounds, seed);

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

  for (let r = 0; r < templateRounds.length; r++) {
    const isReturno = r >= roundsPerTurn;
    const roundNumber = r + 1;
    const roundDate = customDates?.[r] ?? addDaysISO(startDateIso, dayOffset);
    dayOffset += r % 3 === 1 ? 3 : r % 3 === 2 ? 4 : 7;

    let matchIdx = 0;
    for (const pair of templateRounds[r]) {
      const homeClub = slotClubs[pair.home];
      const awayClub = slotClubs[pair.away];
      if (!homeClub || !awayClub) continue;
      matchIdx++;

      fixtures.push({
        id: `${competitionId}-r${roundNumber}-m${matchIdx}`,
        competitionId,
        rodada: roundNumber,
        fase: isReturno ? '2º Turno' : '1º Turno',
        data: roundDate,
        horario: kickoffSlots[(matchIdx - 1 + roundNumber) % kickoffSlots.length],
        estadio: homeClub.estadio,
        homeClubId: homeClub.id,
        awayClubId: awayClub.id,
        homeGols: null,
        awayGols: null,
        status: 'AGENDADO',
        eventos: [],
      });
    }
  }

  return fixtures;
}

/**
 * Gera turno único (single round-robin) equilibrado via Berger para fase de grupos de Estaduais.
 * Garante alternância (máx. 2 seguidos do mesmo mando) e diferença máxima de 1 entre casa e fora.
 */
function generateSingleRoundRobinGroup(params: {
  clubs: Club[];
  competitionId: string;
  dates: string[];
  seasonYear: number;
  grupo?: string;
}): Fixture[] {
  const { clubs, competitionId, dates, seasonYear, grupo } = params;
  if (clubs.length < 2) return [];

  const paddedClubs: Array<Club | null> =
    clubs.length % 2 === 0 ? [...clubs] : [...clubs, null];
  const n = paddedClubs.length;

  const seed =
    (seasonYear * 3571 +
      competitionId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 19, 0) +
      (grupo ? grupo.charCodeAt(grupo.length - 1) * 101 : 0)) >>>
    0;

  const templateRounds = buildCanonicalBergerTemplate(n, seed, false);
  const slotClubs = optimizeDerbySlotAssignment(paddedClubs, templateRounds, seed);
  const fixtures: Fixture[] = [];

  for (let r = 0; r < templateRounds.length; r++) {
    const dateIso = dates[r] ?? addDaysISO(dates[0], r * 7);
    let matchIdx = 0;

    for (const pair of templateRounds[r]) {
      const homeClub = slotClubs[pair.home];
      const awayClub = slotClubs[pair.away];
      if (!homeClub || !awayClub) continue;
      matchIdx++;

      fixtures.push({
        id: `${competitionId}-${grupo ? grupo.replace(/\s+/g, '').toLowerCase() + '-' : ''}r${r + 1}-m${matchIdx}`,
        competitionId,
        rodada: r + 1,
        fase: 'Fase de Grupos',
        grupo,
        data: dateIso,
        horario: (matchIdx - 1) % 2 === 0 ? '16:00' : '18:30',
        estadio: homeClub.estadio,
        homeClubId: homeClub.id,
        awayClubId: awayClub.id,
        homeGols: null,
        awayGols: null,
        status: 'AGENDADO',
        eventos: [],
      });
    }
  }

  return fixtures;
}

/**
 * Gera Fase de Grupos (8 grupos de 4, ida e volta = 6 rodadas = 96 jogos) para Libertadores e Sul-Americana,
 * usando o gerador canônico equilibrado (máx. 2 seguidos do mesmo mando e exatos 3C / 3F para cada clube).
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

  // Padrão oficial equilibrado de 6 rodadas para 4 times (returno espelhado palindrômico: R4=inv R3, R5=inv R2, R6=inv R1)
  const schedulePattern = buildCanonicalBergerTemplate(4, seasonYear, true);

  letters.forEach((letter, gIdx) => {
    const groupName = `Grupo ${letter}`;
    const gClubs = [pot1[gIdx], pot2[gIdx], pot3[gIdx], pot4[gIdx]].filter(Boolean);
    grupos[groupName] = gClubs.map((c) => c.id);

    schedulePattern.forEach((pairs, roundIdx) => {
      pairs.forEach((pair, pairIdx) => {
        const home = gClubs[pair.home];
        const away = gClubs[pair.away];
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
  seasonYear: number,
  allClubsMap?: Map<string, Club>,
  competitionOverrides?: SeasonPackBuildOptions['competitionOverrides']
): { competitions: Competition[]; fixtures: Fixture[]; standings: Record<string, StandingRow[]> } {
  const competitions: Competition[] = [];
  const fixtures: Fixture[] = [];
  const standings: Record<string, StandingRow[]> = {};
  const lookupMap = allClubsMap ?? buildAllClubsMap(clubs);

  const supercopaSunday = getLastSundayOfJanuaryISO(seasonYear);
  // Reserva o último domingo de Janeiro exclusivamente para a Supercopa do Brasil
  const sundayDates7 = [
    addDaysISO(supercopaSunday, -7), // Domingo anterior à Supercopa
    addDaysISO(supercopaSunday, -4), // Quarta-feira anterior à Supercopa
    addDaysISO(supercopaSunday, 7),  // 1º domingo de Fevereiro
    addDaysISO(supercopaSunday, 14), // 2º domingo de Fevereiro
    addDaysISO(supercopaSunday, 21), // 3º domingo de Fevereiro
    addDaysISO(supercopaSunday, 28), // 4º domingo de Fevereiro
    addDaysISO(supercopaSunday, 35), // 1º domingo de Março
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
    const templateKey = `estadual-${def.key}`;
    const override = competitionOverrides?.[templateKey];
    let participants: Club[];

    if (override?.clubIds && override.clubIds.length >= 4) {
      const seen = new Set<string>();
      participants = [];
      for (const id of override.clubIds) {
        if (seen.has(id)) continue;
        const resolved = lookupMap.get(id);
        if (resolved) {
          seen.add(id);
          participants.push(resolved);
        }
      }
    } else {
      const abClubs = clubs.filter((c) => def.states.includes(c.estado));
      const fillers = EXTERNAL_STATE_CLUBS.filter((c) => def.states.includes(c.estado)).map(
        (c) => lookupMap.get(c.id) ?? c
      );
      const needed = Math.max(0, def.targetSize - abClubs.length);
      const chosenFillers = fillers.slice(0, needed);
      participants = [...abClubs, ...chosenFillers].slice(0, def.targetSize);
    }

    // Garante número par
    if (participants.length % 2 !== 0) {
      const extra = EXTERNAL_STATE_CLUBS.map((e) => lookupMap.get(e.id) ?? e).find(
        (e) => !participants.some((p) => p.id === e.id)
      );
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
      nome: override?.nome ? `${override.nome} ${seasonYear}` : def.nome,
      nomeCurto: override?.nomeCurto ?? def.nomeCurto,
      sigla: def.sigla,
      corDestaque: def.cor,
      categoria: 'ESTADUAL',
      estado: def.states[0],
      tipo: 'CUP',
      formato: override?.formato ?? (def.twoGroups ? 'Dois grupos + Mata-mata' : 'Turno único + Mata-mata'),
      logoUrl: override?.logoUrl,
      trofeuUrl: override?.trofeuUrl,
      trophyUrl: override?.trofeuUrl,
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
  seasonYear: number,
  allClubsMap?: Map<string, Club>,
  overrideClubIds?: string[]
): { competition: Competition; fixtures: Fixture[] } {
  const compId = `copa-brasil-${seasonYear}`;
  const lookupMap = allClubsMap ?? buildAllClubsMap(clubs);
  const fillers24 = EXTERNAL_STATE_CLUBS.slice(0, 24).map((c) => lookupMap.get(c.id) ?? c);
  let all64: Club[];
  if (overrideClubIds && overrideClubIds.length >= 16) {
    const resolved = Array.from(new Set(overrideClubIds))
      .map((id) => lookupMap.get(id))
      .filter((c): c is Club => Boolean(c));
    all64 = resolved.slice(0, 64);
    for (const fallback of [...clubs, ...fillers24]) {
      if (all64.length >= 64) break;
      if (!all64.some((c) => c.id === fallback.id)) all64.push(fallback);
    }
  } else {
    all64 = [...clubs, ...fillers24].slice(0, 64);
  }

  // Pote 1 (32 maiores reputações) vs Pote 2 (32 demais), com volta no estádio do melhor ranqueado
  const sorted = [...all64].sort((a, b) => b.reputacao - a.reputacao);
  const potA = deterministicShuffle(sorted.slice(0, 32), seasonYear * 97 + 3);
  const potB = deterministicShuffle(sorted.slice(32, 64), seasonYear * 131 + 7);

  // 4ª quarta-feira de Fevereiro (após Recopa) e 1ª quarta-feira de Março
  const dateIda = getNthWeekdayOfMonthISO(seasonYear, 1, 3, 4);
  const dateVolta = addDaysISO(dateIda, 7);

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
  previousCopaBrasilRunnerUpId?: string;
  previousLibertadoresWinnerId?: string;
  previousSulAmericanaWinnerId?: string;
}

/**
 * Supercopa do Brasil — Jogo único (último domingo de Janeiro).
 * Campeão do Brasileirão Série A vs Campeão da Copa do Brasil.
 * Regra oficial CBF: se o mesmo clube vencer ambos, enfrenta o vice-campeão do Brasileirão.
 */
function buildSupercopaDoBrasil(
  clubs: Club[],
  seasonYear: number,
  ctx?: SeasonQualificationContext
): { competition: Competition; fixtures: Fixture[] } {
  const clubMap = new Map(clubs.map((c) => [c.id, c]));
  const serieASorted = [...clubs.filter((c) => c.divisao === 'A')].sort(
    (a, b) => b.reputacao - a.reputacao
  );

  // 1) Campeão do Brasileirão Série A (ou campeão vigente na temporada inaugural)
  const brasileiraoChampion =
    (ctx?.previousSerieAOrder?.[0] ? clubMap.get(ctx.previousSerieAOrder[0]) : undefined) ??
    clubMap.get('flamengo') ??
    serieASorted[0] ??
    clubs[0];

  // 2) Campeão da Copa do Brasil (ou vice-campeão do Brasileirão caso tenha havido dobradinha)
  let copaBrasilOpponent =
    (ctx?.previousCopaBrasilWinnerId ? clubMap.get(ctx.previousCopaBrasilWinnerId) : undefined) ??
    (!ctx ? clubMap.get('corinthians') : undefined);

  if (!copaBrasilOpponent || copaBrasilOpponent.id === brasileiraoChampion.id) {
    const serieARunnerUp = ctx?.previousSerieAOrder?.[1]
      ? clubMap.get(ctx.previousSerieAOrder[1])
      : undefined;
    const copaRunnerUp = ctx?.previousCopaBrasilRunnerUpId
      ? clubMap.get(ctx.previousCopaBrasilRunnerUpId)
      : undefined;

    copaBrasilOpponent =
      (serieARunnerUp && serieARunnerUp.id !== brasileiraoChampion.id ? serieARunnerUp : undefined) ??
      (copaRunnerUp && copaRunnerUp.id !== brasileiraoChampion.id ? copaRunnerUp : undefined) ??
      serieASorted.find((c) => c.id !== brasileiraoChampion.id) ??
      clubs.find((c) => c.id !== brasileiraoChampion.id) ??
      brasileiraoChampion;
  }

  const compId = `supercopa-brasil-${seasonYear}`;
  const tieId = `${compId}-final`;
  const supercopaDate = getLastSundayOfJanuaryISO(seasonYear);

  const fixture: Fixture = {
    id: `${tieId}-unico`,
    competitionId: compId,
    rodada: 1,
    fase: 'Final',
    tieId,
    isMataMata: true,
    data: supercopaDate,
    horario: '16:00',
    estadio: 'Estádio Mané Garrincha (Brasília)',
    homeClubId: brasileiraoChampion.id,
    awayClubId: copaBrasilOpponent.id,
    homeGols: null,
    awayGols: null,
    status: 'AGENDADO',
    eventos: [],
  };

  const competition: Competition = {
    id: compId,
    nome: `Supercopa do Brasil ${seasonYear}`,
    nomeCurto: 'Supercopa do Brasil',
    sigla: 'SCB',
    corDestaque: '#FACC15',
    categoria: 'SUPERCOPA_BRASIL',
    tipo: 'CUP',
    temporada: seasonYear,
    totalRodadas: 1,
    rodadaAtual: 1,
    faseAtual: 'Final',
    clubIds: [brasileiraoChampion.id, copaBrasilOpponent.id],
    regulamento: { zonaRebaixamento: 0 },
  };

  return { competition, fixtures: [fixture] };
}

/**
 * Recopa Sul-Americana — Decisão em Ida e Volta (Fevereiro).
 * Campeão da Copa Libertadores vs Campeão da Copa Sul-Americana.
 * Regra CONMEBOL: campeão da Sul-Americana manda a ida; campeão da Libertadores decide a volta em casa.
 */
function buildRecopaSulAmericana(
  clubs: Club[],
  allClubsMap: Map<string, Club>,
  seasonYear: number,
  ctx?: SeasonQualificationContext
): { competition: Competition; fixtures: Fixture[] } {
  const serieASorted = [...clubs.filter((c) => c.divisao === 'A')].sort(
    (a, b) => b.reputacao - a.reputacao
  );
  const conmebolSorted = [...CONMEBOL_CLUBS].sort((a, b) => b.reputacao - a.reputacao);

  const libChampion =
    (ctx?.previousLibertadoresWinnerId
      ? allClubsMap.get(ctx.previousLibertadoresWinnerId)
      : undefined) ??
    allClubsMap.get('flamengo') ??
    serieASorted[0] ??
    clubs[0];

  let sulChampion =
    (ctx?.previousSulAmericanaWinnerId
      ? allClubsMap.get(ctx.previousSulAmericanaWinnerId)
      : undefined) ??
    (!ctx ? allClubsMap.get('con-arg-lanus') ?? allClubsMap.get('con-arg-racing') : undefined);

  if (!sulChampion || sulChampion.id === libChampion.id) {
    sulChampion =
      conmebolSorted.find((c) => c.id !== libChampion.id) ??
      serieASorted.find((c) => c.id !== libChampion.id) ??
      clubs.find((c) => c.id !== libChampion.id) ??
      libChampion;
  }

  const compId = `recopa-sulamericana-${seasonYear}`;
  const tieId = `${compId}-final`;
  // 2ª e 3ª quintas-feiras de Fevereiro (livres de Estaduais e da Copa do Brasil)
  const recopaIdaDate = getNthWeekdayOfMonthISO(seasonYear, 1, 4, 2);
  const recopaVoltaDate = getNthWeekdayOfMonthISO(seasonYear, 1, 4, 3);

  const leg1: Fixture = {
    id: `${tieId}-ida`,
    competitionId: compId,
    rodada: 1,
    fase: 'Final',
    perna: 1,
    tieId,
    isMataMata: true,
    data: recopaIdaDate,
    horario: '21:30',
    estadio: sulChampion.estadio || 'Estádio do Mandante',
    homeClubId: sulChampion.id,
    awayClubId: libChampion.id,
    homeGols: null,
    awayGols: null,
    status: 'AGENDADO',
    eventos: [],
  };

  const leg2: Fixture = {
    id: `${tieId}-volta`,
    competitionId: compId,
    rodada: 2,
    fase: 'Final',
    perna: 2,
    tieId,
    isMataMata: true,
    data: recopaVoltaDate,
    horario: '21:30',
    estadio: libChampion.estadio || 'Estádio do Mandante',
    homeClubId: libChampion.id,
    awayClubId: sulChampion.id,
    homeGols: null,
    awayGols: null,
    status: 'AGENDADO',
    eventos: [],
  };

  const competition: Competition = {
    id: compId,
    nome: `Recopa Sul-Americana ${seasonYear}`,
    nomeCurto: 'Recopa Sul-Americana',
    sigla: 'REC',
    corDestaque: '#2DD4BF',
    categoria: 'RECOPA_SULAMERICANA',
    tipo: 'CUP',
    temporada: seasonYear,
    totalRodadas: 2,
    rodadaAtual: 1,
    faseAtual: 'Final',
    clubIds: [libChampion.id, sulChampion.id],
    regulamento: { zonaRebaixamento: 0 },
  };

  return { competition, fixtures: [leg1, leg2] };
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

export interface SeasonPackCompetitionOverride {
  nome?: string;
  nomeCurto?: string;
  formato?: string;
  logoUrl?: string;
  trofeuUrl?: string;
  clubIds?: string[];
}

export interface SeasonPackBuildOptions {
  extraClubs?: Club[];
  competitionOverrides?: Record<string, SeasonPackCompetitionOverride>;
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
  qualificationContext?: SeasonQualificationContext,
  packOptions?: SeasonPackBuildOptions
): SeasonState {
  const serieAClubs = clubs.filter((c) => c.divisao === 'A');
  const serieBClubs = clubs.filter((c) => c.divisao === 'B');
  const allClubsMap = buildAllClubsMap(clubs, packOptions?.extraClubs);
  const compOverrides = packOptions?.competitionOverrides;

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
  const estaduais = buildEstaduais(clubs, seasonYear, allClubsMap, compOverrides);

  // 2b. Supercopa do Brasil (último domingo de Janeiro — jogo único) & Recopa Sul-Americana (Fevereiro — ida e volta)
  const supercopaOverrideIds = compOverrides?.['supercopa-brasil']?.clubIds;
  const recopaOverrideIds = compOverrides?.['recopa-sulamericana']?.clubIds;
  const effectiveQualificationContext: SeasonQualificationContext | undefined =
    supercopaOverrideIds?.length === 2 || recopaOverrideIds?.length === 2
      ? {
          ...qualificationContext,
          ...(supercopaOverrideIds?.length === 2
            ? {
                previousSerieAChampionId: supercopaOverrideIds[0],
                previousCopaBrasilWinnerId: supercopaOverrideIds[1],
              }
            : {}),
          ...(recopaOverrideIds?.length === 2
            ? {
                previousLibertadoresWinnerId: recopaOverrideIds[0],
                previousSulAmericanaWinnerId: recopaOverrideIds[1],
              }
            : {}),
        }
      : qualificationContext;

  const supercopaBrasil = buildSupercopaDoBrasil(clubs, seasonYear, effectiveQualificationContext);
  const recopaSulAmericana = buildRecopaSulAmericana(
    clubs,
    allClubsMap,
    seasonYear,
    effectiveQualificationContext
  );

  // 3. Copa do Brasil 64 clubes (Fevereiro a Novembro)
  const copaBrasil = buildCopaDoBrasil64(
    clubs,
    seasonYear,
    allClubsMap,
    compOverrides?.['copa-brasil']?.clubIds
  );

  // 4. Libertadores & Sul-Americana (Abril a Novembro)
  const { libertadoresBr, sulAmericanaBr } = selectBrazilianContinentalClubs(
    clubs,
    effectiveQualificationContext
  );

  const sortedConmebol = [...CONMEBOL_CLUBS]
    .map((c) => allClubsMap.get(c.id) ?? c)
    .sort((a, b) => b.reputacao - a.reputacao);

  let libClubs: Club[];
  const libOverrideIds = compOverrides?.libertadores?.clubIds;
  if (libOverrideIds && libOverrideIds.length >= 16) {
    const resolved = Array.from(new Set(libOverrideIds))
      .map((id) => allClubsMap.get(id))
      .filter((c): c is Club => Boolean(c));
    libClubs = resolved.slice(0, 32);
    for (const fallback of [...libertadoresBr, ...sortedConmebol]) {
      if (libClubs.length >= 32) break;
      if (!libClubs.some((c) => c.id === fallback.id)) libClubs.push(fallback);
    }
  } else {
    const libForeignNeeded = 32 - libertadoresBr.length;
    const libForeign = sortedConmebol.slice(0, libForeignNeeded);
    libClubs = [...libertadoresBr, ...libForeign].slice(0, 32);
  }

  let sulClubs: Club[];
  const sulOverrideIds = compOverrides?.sulamericana?.clubIds;
  if (sulOverrideIds && sulOverrideIds.length >= 16) {
    const resolved = Array.from(new Set(sulOverrideIds))
      .map((id) => allClubsMap.get(id))
      .filter((c): c is Club => Boolean(c));
    sulClubs = resolved.slice(0, 32);
    const libSet = new Set(libClubs.map((c) => c.id));
    for (const fallback of [...sulAmericanaBr, ...sortedConmebol]) {
      if (sulClubs.length >= 32) break;
      if (!sulClubs.some((c) => c.id === fallback.id) && !libSet.has(fallback.id)) {
        sulClubs.push(fallback);
      }
    }
  } else {
    const libForeignNeeded = 32 - libertadoresBr.length;
    const sulForeign = sortedConmebol.slice(
      libForeignNeeded,
      libForeignNeeded + (32 - sulAmericanaBr.length)
    );
    sulClubs = [...sulAmericanaBr, ...sulForeign].slice(0, 32);
  }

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
    ...supercopaBrasil.fixtures,
    ...recopaSulAmericana.fixtures,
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

  const rawCompetitions: Competition[] = [
    compSerieA,
    compSerieB,
    copaBrasil.competition,
    supercopaBrasil.competition,
    compLibertadores,
    compSulAmericana,
    recopaSulAmericana.competition,
    compMundial,
    ...estaduais.competitions,
  ];

  // Aplica metadados visuais (nome, formato, logoUrl, trofeuUrl) definidos no Pacote de Temporada
  const finalCompetitions = rawCompetitions.map((comp) => {
    const baseKey = comp.id.replace(/-\d{4}$/, '').toLowerCase();
    const ov = compOverrides?.[baseKey];
    if (!ov) return comp;
    return {
      ...comp,
      ...(ov.nome?.trim() ? { nome: ov.nome.trim() } : {}),
      ...(ov.nomeCurto?.trim() ? { nomeCurto: ov.nomeCurto.trim() } : {}),
      ...(ov.formato?.trim() ? { formato: ov.formato.trim() } : {}),
      ...(ov.logoUrl ? { logoUrl: ov.logoUrl } : {}),
      ...(ov.trofeuUrl ? { trofeuUrl: ov.trofeuUrl, trophyUrl: ov.trofeuUrl } : {}),
    };
  });

  return {
    ano: seasonYear,
    dataAtual: `${seasonYear}-01-12`,
    rodadaAtualSerieA: 1,
    rodadaAtualSerieB: 1,
    janelaTransferenciasAberta: true,
    competicoes: finalCompetitions,
    partidas: conflictFreeFixtures,
    classificacoes,
  };
}

/**
 * Migração transparente para carreiras já existentes:
 * - Injeta Supercopa do Brasil (último domingo de Janeiro) e Recopa Sul-Americana (Fevereiro)
 *   caso ainda não constem na temporada salva.
 * - Ajusta a data da Supercopa agendada para o último domingo de Janeiro quando o save ainda está antes dessa data.
 */
export function ensureCareerSupercups(career: CareerSave): CareerSave {
  const seasonYear = career.temporada.ano;
  const currentDate = career.temporada.dataAtual;
  const hasSupercopa = career.temporada.competicoes.some(
    (c) => c.categoria === 'SUPERCOPA_BRASIL' || c.id.startsWith('supercopa-brasil-')
  );
  const hasRecopa = career.temporada.competicoes.some(
    (c) => c.categoria === 'RECOPA_SULAMERICANA' || c.id.startsWith('recopa-sulamericana-')
  );

  const officialSupercopaDate = getLastSundayOfJanuaryISO(seasonYear);
  const existingSupercopaFixture = career.temporada.partidas.find(
    (f) => f.competitionId.startsWith('supercopa-brasil-') && f.status === 'AGENDADO'
  );
  const needsSupercopaReschedule = Boolean(
    existingSupercopaFixture &&
      existingSupercopaFixture.data !== officialSupercopaDate &&
      currentDate <= officialSupercopaDate
  );

  if (hasSupercopa && hasRecopa && !needsSupercopaReschedule) {
    return career;
  }

  let nextCompetitions = [...career.temporada.competicoes];
  let nextFixtures = [...career.temporada.partidas];
  const allClubsMap = buildAllClubsMap(career.clubes);

  // Inferência de classificação a partir da última temporada encerrada (se houver)
  const lastHistory = career.historicoTemporadas?.[career.historicoTemporadas.length - 1];
  const inferredCtx: SeasonQualificationContext | undefined = lastHistory
    ? {
        previousSerieAOrder: lastHistory.campeaoSerieAId ? [lastHistory.campeaoSerieAId] : undefined,
        previousCopaBrasilWinnerId: lastHistory.campeaoCopaBrasilId,
        previousLibertadoresWinnerId: lastHistory.campeaoLibertadoresId,
        previousSulAmericanaWinnerId: lastHistory.campeaoSulAmericanaId,
      }
    : undefined;

  if (!hasSupercopa) {
    const built = buildSupercopaDoBrasil(career.clubes, seasonYear, inferredCtx);
    const copaIdx = nextCompetitions.findIndex(
      (c) => c.categoria === 'COPA_BRASIL' || c.id.startsWith('copa-brasil-')
    );
    if (copaIdx >= 0) {
      nextCompetitions.splice(copaIdx + 1, 0, built.competition);
    } else {
      nextCompetitions.push(built.competition);
    }

    for (const f of built.fixtures) {
      const targetDate =
        currentDate <= f.data
          ? f.data
          : findConflictFreeDate(
              addDaysISO(currentDate, 3),
              f.homeClubId,
              f.awayClubId,
              nextFixtures
            );
      nextFixtures.push({ ...f, data: targetDate });
    }
  } else if (needsSupercopaReschedule && existingSupercopaFixture) {
    nextFixtures = nextFixtures.map((f) =>
      f.id === existingSupercopaFixture.id ? { ...f, data: officialSupercopaDate } : f
    );
  }

  if (!hasRecopa) {
    const built = buildRecopaSulAmericana(career.clubes, allClubsMap, seasonYear, inferredCtx);
    const sulIdx = nextCompetitions.findIndex(
      (c) => c.categoria === 'SUL_AMERICANA' || c.id.startsWith('sulamericana-')
    );
    if (sulIdx >= 0) {
      nextCompetitions.splice(sulIdx + 1, 0, built.competition);
    } else {
      nextCompetitions.push(built.competition);
    }

    const [leg1, leg2] = built.fixtures;
    if (leg1 && leg2) {
      if (currentDate <= leg1.data) {
        nextFixtures.push(leg1, leg2);
      } else {
        const safeLeg1Date = findConflictFreeDate(
          addDaysISO(currentDate, 4),
          leg1.homeClubId,
          leg1.awayClubId,
          nextFixtures
        );
        const placedLeg1 = { ...leg1, data: safeLeg1Date };
        const safeLeg2Date = findConflictFreeDate(
          addDaysISO(safeLeg1Date, 7),
          leg2.homeClubId,
          leg2.awayClubId,
          [...nextFixtures, placedLeg1]
        );
        nextFixtures.push(placedLeg1, { ...leg2, data: safeLeg2Date });
      }
    }
  }

  // Se o save antigo tinha rodada de Estadual no último domingo de Janeiro, desloca para a quarta anterior
  const wedBeforeSupercopa = addDaysISO(officialSupercopaDate, -4);
  if (currentDate <= wedBeforeSupercopa) {
    nextFixtures = nextFixtures.map((f) =>
      f.status === 'AGENDADO' &&
      f.competitionId.startsWith('estadual-') &&
      f.data === officialSupercopaDate
        ? { ...f, data: wedBeforeSupercopa }
        : f
    );
  }

  nextFixtures = resolveSameDayConflicts(nextFixtures);

  return {
    ...career,
    temporada: {
      ...career.temporada,
      competicoes: nextCompetitions,
      partidas: nextFixtures,
    },
  };
}

/**
 * Migração segura de carreiras salvas (Regra 6):
 * - Temporadas / ligas JÁ EM ANDAMENTO (pelo menos 1 partida iniciada ou finalizada) são mantidas intactas.
 * - Ligas e fases de grupos AINDA NÃO INICIADAS (0 jogos disputados) que possuam tabela antiga
 *   desequilibrada (3+ jogos seguidos do mesmo mando ou diferença C/F > 1) são regeneradas
 *   automaticamente com o gerador canônico de Berger, registrando aviso para o changelog de Competições.
 */
export function migrateUnstartedLeagueSchedules(career: CareerSave): CareerSave {
  const seasonYear = career.temporada.ano;
  const allClubsMap = buildAllClubsMap(career.clubes);
  let nextFixtures = [...career.temporada.partidas];
  const regeneratedNames: string[] = [];

  for (const comp of career.temporada.competicoes) {
    // 1) Ligas de pontos corridos (Brasileirão Séries A e B)
    if (comp.tipo === 'LEAGUE') {
      const compFixtures = nextFixtures.filter((f) => f.competitionId === comp.id);
      if (compFixtures.length === 0) continue;

      // Mantém intacta qualquer liga que já tenha pelo menos 1 partida disputada/em andamento
      const hasStarted = compFixtures.some((f) => f.status !== 'AGENDADO');
      if (hasStarted) continue;

      const audit = analyzeRoundRobinHomeAwayBalance(comp.clubIds, compFixtures);
      if (audit.valid) continue;

      const leagueClubs = comp.clubIds
        .map((id) => allClubsMap.get(id))
        .filter((c): c is Club => Boolean(c));
      if (leagueClubs.length < 2) continue;

      // Preserva exatamente as datas originais de cada rodada (1..N)
      const roundDateMap = new Map<number, string>();
      for (const f of compFixtures) {
        if (!roundDateMap.has(f.rodada) || f.data < roundDateMap.get(f.rodada)!) {
          roundDateMap.set(f.rodada, f.data);
        }
      }
      const existingDates = Array.from(roundDateMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, dateIso]) => dateIso);
      const dates =
        existingDates.length >= comp.totalRodadas
          ? existingDates
          : buildBrasileiraoDates(seasonYear, comp.divisao === 'B');

      const regenerated = generateRoundRobinFixtures(
        leagueClubs,
        comp.id,
        dates[0] ?? `${seasonYear}-04-12`,
        seasonYear,
        dates
      );

      nextFixtures = [
        ...nextFixtures.filter((f) => f.competitionId !== comp.id),
        ...regenerated,
      ];
      regeneratedNames.push(comp.nomeCurto);
      continue;
    }

    // 2) Fases de grupos CONMEBOL (Libertadores / Sul-Americana) ainda não iniciadas
    if (
      (comp.categoria === 'LIBERTADORES' || comp.categoria === 'SUL_AMERICANA') &&
      comp.grupos &&
      Object.keys(comp.grupos).length > 0
    ) {
      const groupFixtures = nextFixtures.filter(
        (f) => f.competitionId === comp.id && f.fase === 'Fase de Grupos'
      );
      if (groupFixtures.length === 0) continue;
      if (groupFixtures.some((f) => f.status !== 'AGENDADO')) continue;

      let needsFix = false;
      for (const [groupName, ids] of Object.entries(comp.grupos)) {
        const gf = groupFixtures.filter((f) => f.grupo === groupName);
        if (!analyzeRoundRobinHomeAwayBalance(ids, gf).valid) {
          needsFix = true;
          break;
        }
      }
      if (!needsFix) continue;

      const roundDateMap = new Map<number, string>();
      for (const f of groupFixtures) {
        if (!roundDateMap.has(f.rodada)) roundDateMap.set(f.rodada, f.data);
      }
      const dates = Array.from(roundDateMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, d]) => d);

      const schedulePattern = buildCanonicalBergerTemplate(4, seasonYear, true);
      const regeneratedGroupFixtures: Fixture[] = [];

      for (const [groupName, ids] of Object.entries(comp.grupos)) {
        const gClubs = ids
          .map((id) => allClubsMap.get(id))
          .filter((c): c is Club => Boolean(c));
        if (gClubs.length !== 4) continue;
        const letter = groupName.replace(/^Grupo\s+/i, '').toLowerCase() || 'g';

        schedulePattern.forEach((pairs, roundIdx) => {
          pairs.forEach((pair, pairIdx) => {
            const home = gClubs[pair.home];
            const away = gClubs[pair.away];
            if (!home || !away) return;
            regeneratedGroupFixtures.push({
              id: `${comp.id}-g${letter}-r${roundIdx + 1}-m${pairIdx + 1}`,
              competitionId: comp.id,
              rodada: roundIdx + 1,
              fase: 'Fase de Grupos',
              grupo: groupName,
              data: dates[roundIdx] ?? addDaysISO(dates[0] ?? `${seasonYear}-04-08`, roundIdx * 14),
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
      }

      if (regeneratedGroupFixtures.length > 0) {
        nextFixtures = [
          ...nextFixtures.filter(
            (f) => !(f.competitionId === comp.id && f.fase === 'Fase de Grupos')
          ),
          ...regeneratedGroupFixtures,
        ];
        regeneratedNames.push(comp.nomeCurto);
      }
    }
  }

  if (regeneratedNames.length === 0) {
    return career;
  }

  nextFixtures = resolveSameDayConflicts(nextFixtures);

  return {
    ...career,
    temporada: {
      ...career.temporada,
      partidas: nextFixtures,
      tabelaEquilibradaRegenerada: {
        ano: seasonYear,
        competicoes: regeneratedNames,
      },
    },
  };
}
