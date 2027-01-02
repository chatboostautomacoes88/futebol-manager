import type {
  Club,
  ClubTactics,
  ExternalPlayerInput,
  ExternalSquadImportPayload,
  FormationId,
  Player,
  PlayerAttributes,
  PlayerPosition,
} from '../types/index.ts';
import { FIRST_NAMES, LAST_NAMES } from '../data/brazilianNames.ts';
import { sanitizeImageUrl } from './formatters.ts';
import { isPlayerSuspendedForCompetition } from './playerCondition.ts';
import {
  type BaseSalaryOptions,
  calculateBaseMonthlySalary,
  calculateCoherentMarketValue,
  clampSalaryToPositionCap,
  estimateClubMonthlyRevenue,
} from './salaryEngine.ts';

export const FREE_AGENT_CLUB_ID = 'FREE_AGENT';
export const MAX_BENCH_SIZE = 12;

/**
 * Distribuição obrigatória de 24 jogadores por clube:
 * 3 GOL, 4 ZAG, 4 LAT, 6 MEI, 4 ATA + 3 coringas/base = 24 jogadores.
 */
interface SquadSlotSpec {
  posicao: PlayerPosition;
  tier: 'titular' | 'rodizio' | 'reserva' | 'base';
  ehBaseOuCoringa: boolean;
  posicoesSecundarias?: PlayerPosition[];
}

const SQUAD_BLUEPRINT: SquadSlotSpec[] = [
  // 3 GOL
  { posicao: 'GOL', tier: 'titular', ehBaseOuCoringa: false },
  { posicao: 'GOL', tier: 'rodizio', ehBaseOuCoringa: false },
  { posicao: 'GOL', tier: 'reserva', ehBaseOuCoringa: false },
  // 4 ZAG
  { posicao: 'ZAG', tier: 'titular', ehBaseOuCoringa: false },
  { posicao: 'ZAG', tier: 'titular', ehBaseOuCoringa: false },
  { posicao: 'ZAG', tier: 'rodizio', ehBaseOuCoringa: false },
  { posicao: 'ZAG', tier: 'reserva', ehBaseOuCoringa: false },
  // 4 LAT
  { posicao: 'LAT', tier: 'titular', ehBaseOuCoringa: false },
  { posicao: 'LAT', tier: 'titular', ehBaseOuCoringa: false },
  { posicao: 'LAT', tier: 'rodizio', ehBaseOuCoringa: false },
  { posicao: 'LAT', tier: 'reserva', ehBaseOuCoringa: false },
  // 6 MEI
  { posicao: 'MEI', tier: 'titular', ehBaseOuCoringa: false },
  { posicao: 'MEI', tier: 'titular', ehBaseOuCoringa: false },
  { posicao: 'MEI', tier: 'titular', ehBaseOuCoringa: false },
  { posicao: 'MEI', tier: 'rodizio', ehBaseOuCoringa: false },
  { posicao: 'MEI', tier: 'rodizio', ehBaseOuCoringa: false },
  { posicao: 'MEI', tier: 'reserva', ehBaseOuCoringa: false },
  // 4 ATA
  { posicao: 'ATA', tier: 'titular', ehBaseOuCoringa: false },
  { posicao: 'ATA', tier: 'titular', ehBaseOuCoringa: false },
  { posicao: 'ATA', tier: 'rodizio', ehBaseOuCoringa: false },
  { posicao: 'ATA', tier: 'reserva', ehBaseOuCoringa: false },
  // 3 Coringas / Base (versáteis, jovens promissores)
  { posicao: 'LAT', tier: 'base', ehBaseOuCoringa: true, posicoesSecundarias: ['ZAG', 'MEI'] },
  { posicao: 'MEI', tier: 'base', ehBaseOuCoringa: true, posicoesSecundarias: ['LAT', 'ATA'] },
  { posicao: 'ATA', tier: 'base', ehBaseOuCoringa: true, posicoesSecundarias: ['MEI'] },
];

export const FORMATION_SLOTS: Record<FormationId, { pos: PlayerPosition; x: number; y: number; label: string }[]> = {
  '4-3-3': [
    { pos: 'GOL', x: 50, y: 91, label: 'GOL' },
    { pos: 'LAT', x: 14, y: 71, label: 'LE' },
    { pos: 'ZAG', x: 37, y: 73, label: 'ZAG' },
    { pos: 'ZAG', x: 63, y: 73, label: 'ZAG' },
    { pos: 'LAT', x: 86, y: 71, label: 'LD' },
    { pos: 'MEI', x: 50, y: 55, label: 'VOL' },
    { pos: 'MEI', x: 25, y: 38, label: 'MC' },
    { pos: 'MEI', x: 75, y: 38, label: 'MC' },
    { pos: 'ATA', x: 17, y: 19, label: 'PE' },
    { pos: 'ATA', x: 50, y: 12, label: 'CA' },
    { pos: 'ATA', x: 83, y: 19, label: 'PD' },
  ],
  '4-2-3-1': [
    { pos: 'GOL', x: 50, y: 91, label: 'GOL' },
    { pos: 'LAT', x: 14, y: 73, label: 'LE' },
    { pos: 'ZAG', x: 37, y: 74, label: 'ZAG' },
    { pos: 'ZAG', x: 63, y: 74, label: 'ZAG' },
    { pos: 'LAT', x: 86, y: 73, label: 'LD' },
    { pos: 'MEI', x: 34, y: 54, label: 'VOL' },
    { pos: 'MEI', x: 66, y: 54, label: 'VOL' },
    { pos: 'MEI', x: 16, y: 34, label: 'ME' },
    { pos: 'MEI', x: 50, y: 32, label: 'MEI' },
    { pos: 'ATA', x: 84, y: 34, label: 'MD' },
    { pos: 'ATA', x: 50, y: 11, label: 'CA' },
  ],
  '4-4-2': [
    { pos: 'GOL', x: 50, y: 91, label: 'GOL' },
    { pos: 'LAT', x: 14, y: 72, label: 'LE' },
    { pos: 'ZAG', x: 37, y: 74, label: 'ZAG' },
    { pos: 'ZAG', x: 63, y: 74, label: 'ZAG' },
    { pos: 'LAT', x: 86, y: 72, label: 'LD' },
    { pos: 'MEI', x: 14, y: 44, label: 'ME' },
    { pos: 'MEI', x: 37, y: 48, label: 'MC' },
    { pos: 'MEI', x: 63, y: 48, label: 'MC' },
    { pos: 'MEI', x: 86, y: 44, label: 'MD' },
    { pos: 'ATA', x: 33, y: 16, label: 'ATA' },
    { pos: 'ATA', x: 67, y: 16, label: 'ATA' },
  ],
  '3-5-2': [
    { pos: 'GOL', x: 50, y: 91, label: 'GOL' },
    { pos: 'ZAG', x: 20, y: 72, label: 'ZAG' },
    { pos: 'ZAG', x: 50, y: 72, label: 'ZAG' },
    { pos: 'ZAG', x: 80, y: 72, label: 'ZAG' },
    { pos: 'LAT', x: 13, y: 46, label: 'ALE' },
    { pos: 'MEI', x: 35, y: 53, label: 'VOL' },
    { pos: 'MEI', x: 50, y: 33, label: 'MEI' },
    { pos: 'MEI', x: 65, y: 53, label: 'VOL' },
    { pos: 'LAT', x: 87, y: 46, label: 'ALD' },
    { pos: 'ATA', x: 33, y: 13, label: 'ATA' },
    { pos: 'ATA', x: 67, y: 13, label: 'ATA' },
  ],
  '4-1-4-1': [
    { pos: 'GOL', x: 50, y: 91, label: 'GOL' },
    { pos: 'LAT', x: 14, y: 73, label: 'LE' },
    { pos: 'ZAG', x: 37, y: 74, label: 'ZAG' },
    { pos: 'ZAG', x: 63, y: 74, label: 'ZAG' },
    { pos: 'LAT', x: 86, y: 73, label: 'LD' },
    { pos: 'MEI', x: 50, y: 56, label: 'VOL' },
    { pos: 'MEI', x: 14, y: 34, label: 'ME' },
    { pos: 'MEI', x: 37, y: 37, label: 'MC' },
    { pos: 'MEI', x: 63, y: 37, label: 'MC' },
    { pos: 'ATA', x: 86, y: 34, label: 'MD' },
    { pos: 'ATA', x: 50, y: 12, label: 'CA' },
  ],
  '5-3-2': [
    { pos: 'GOL', x: 50, y: 91, label: 'GOL' },
    { pos: 'LAT', x: 13, y: 53, label: 'ALE' },
    { pos: 'ZAG', x: 21, y: 72, label: 'ZAG' },
    { pos: 'ZAG', x: 50, y: 72, label: 'ZAG' },
    { pos: 'ZAG', x: 79, y: 72, label: 'ZAG' },
    { pos: 'LAT', x: 87, y: 53, label: 'ALD' },
    { pos: 'MEI', x: 27, y: 34, label: 'MC' },
    { pos: 'MEI', x: 50, y: 48, label: 'VOL' },
    { pos: 'MEI', x: 73, y: 34, label: 'MC' },
    { pos: 'ATA', x: 33, y: 13, label: 'ATA' },
    { pos: 'ATA', x: 67, y: 13, label: 'ATA' },
  ],
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/** PRNG determinístico rápido (Mulberry32) para seeds consistentes ou aleatórias */
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Calcula o Overall (1-99) ponderado pela posição do jogador.
 */
export function calculateOverall(posicao: PlayerPosition, attr: PlayerAttributes): number {
  switch (posicao) {
    case 'GOL':
      return clamp(
        attr.goleiro * 0.62 + attr.defesa * 0.14 + attr.fisico * 0.14 + attr.passe * 0.08 + attr.ataque * 0.02,
        40,
        99
      );
    case 'ZAG':
      return clamp(
        attr.defesa * 0.50 + attr.fisico * 0.28 + attr.passe * 0.14 + attr.ataque * 0.08,
        40,
        99
      );
    case 'LAT':
      return clamp(
        attr.defesa * 0.32 + attr.fisico * 0.28 + attr.passe * 0.24 + attr.ataque * 0.16,
        40,
        99
      );
    case 'MEI':
      return clamp(
        attr.passe * 0.40 + attr.fisico * 0.20 + attr.ataque * 0.22 + attr.defesa * 0.18,
        40,
        99
      );
    case 'ATA':
      return clamp(
        attr.ataque * 0.52 + attr.fisico * 0.22 + attr.passe * 0.20 + attr.defesa * 0.06,
        40,
        99
      );
  }
}

/**
 * Calcula valor de mercado realista em R$ coerente com posição, Overall, Idade e Potencial.
 */
export function calculateMarketValue(
  overall: number,
  idade: number,
  potencial: number,
  posicao: PlayerPosition = 'MEI'
): number {
  return calculateCoherentMarketValue(overall, idade, potencial, posicao);
}

/**
 * Calcula salário mensal realista em R$ usando a função única de escala salarial por posição,
 * OVR, idade, potencial e reputação/receita do clube. Nunca ultrapassa o teto da posição.
 */
export function calculateMonthlySalary(
  overall: number,
  idade: number,
  clubReputation: number,
  posicao: PlayerPosition = 'MEI',
  options?: BaseSalaryOptions
): number {
  return calculateBaseMonthlySalary(posicao, overall, idade, clubReputation, options);
}

function generateAttributesForPosition(
  posicao: PlayerPosition,
  targetOverall: number,
  rng: () => number
): PlayerAttributes {
  const jitter = (spread: number) => (rng() * 2 - 1) * spread;
  const base = targetOverall;

  let ataque = 50;
  let defesa = 50;
  let passe = 50;
  let fisico = 50;
  let goleiro = 18;

  switch (posicao) {
    case 'GOL':
      goleiro = clamp(base + 3 + jitter(4), 45, 96);
      defesa = clamp(base - 8 + jitter(6), 35, 88);
      fisico = clamp(base - 4 + jitter(6), 42, 88);
      passe = clamp(base - 12 + jitter(8), 32, 85);
      ataque = clamp(24 + jitter(10), 15, 48);
      break;
    case 'ZAG':
      defesa = clamp(base + 4 + jitter(4), 48, 95);
      fisico = clamp(base + 2 + jitter(5), 48, 94);
      passe = clamp(base - 7 + jitter(6), 38, 86);
      ataque = clamp(base - 18 + jitter(7), 28, 75);
      goleiro = clamp(14 + jitter(6), 8, 28);
      break;
    case 'LAT':
      defesa = clamp(base + jitter(5), 45, 92);
      fisico = clamp(base + 3 + jitter(5), 50, 94);
      passe = clamp(base + jitter(5), 45, 92);
      ataque = clamp(base - 5 + jitter(6), 40, 88);
      goleiro = clamp(14 + jitter(6), 8, 28);
      break;
    case 'MEI':
      passe = clamp(base + 4 + jitter(4), 48, 95);
      fisico = clamp(base - 1 + jitter(6), 45, 92);
      ataque = clamp(base - 2 + jitter(7), 42, 92);
      defesa = clamp(base - 6 + jitter(8), 38, 88);
      goleiro = clamp(14 + jitter(6), 8, 28);
      break;
    case 'ATA':
      ataque = clamp(base + 4 + jitter(4), 48, 96);
      fisico = clamp(base + jitter(6), 46, 93);
      passe = clamp(base - 5 + jitter(6), 40, 90);
      defesa = clamp(base - 22 + jitter(7), 25, 68);
      goleiro = clamp(14 + jitter(6), 8, 28);
      break;
  }

  return {
    ataque,
    defesa,
    passe,
    fisico,
    goleiro,
    moral: clamp(72 + jitter(14), 52, 95),
    energia: clamp(92 + jitter(6), 84, 100),
  };
}

function generateUniqueBrazilianName(usedNames: Set<string>, rng: () => number): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    const first = FIRST_NAMES[Math.floor(rng() * FIRST_NAMES.length)];
    const last = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)];
    const candidate = `${first} ${last}`;
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
  }
  const first = FIRST_NAMES[Math.floor(rng() * FIRST_NAMES.length)];
  const last1 = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)];
  const last2 = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)];
  const fallback = `${first} ${last1} ${last2}`;
  usedNames.add(fallback);
  return fallback;
}

function getTargetOverallForSlot(clubReputation: number, tier: SquadSlotSpec['tier'], rng: () => number): number {
  // Clubes de reputação 92 -> base ~77-83; reputação 70 -> base ~67-72; reputação 60 -> base ~62-67
  const clubBase = 42 + clubReputation * 0.42;
  const noise = (rng() * 2 - 1) * 3.5;

  switch (tier) {
    case 'titular':
      return clamp(clubBase + 2.5 + noise, 58, 88);
    case 'rodizio':
      return clamp(clubBase - 2.0 + noise, 55, 83);
    case 'reserva':
      return clamp(clubBase - 5.5 + noise, 52, 78);
    case 'base':
      return clamp(clubBase - 8.5 + noise, 50, 74);
  }
}

function generateAgeForSlot(posicao: PlayerPosition, tier: SquadSlotSpec['tier'], rng: () => number): number {
  if (tier === 'base') {
    return clamp(17 + Math.floor(rng() * 4), 17, 20);
  }
  if (posicao === 'GOL') {
    return clamp(21 + Math.floor(rng() * 15), 20, 36);
  }
  if (tier === 'titular') {
    return clamp(22 + Math.floor(rng() * 10), 21, 33);
  }
  if (tier === 'rodizio') {
    return clamp(20 + Math.floor(rng() * 12), 20, 33);
  }
  return clamp(19 + Math.floor(rng() * 11), 19, 31);
}

/**
 * Seleciona automaticamente o melhor XI titular de um clube conforme a formação tática,
 * priorizando jogadores disponíveis (não lesionados/suspensos) e com boa energia.
 */
export function selectBestStartingXI(players: Player[], formation: FormationId): string[] {
  const slots = FORMATION_SLOTS[formation] ?? FORMATION_SLOTS['4-3-3'];
  const chosenIds: string[] = [];
  const used = new Set<string>();

  const scoreCandidate = (p: Player) => {
    const unavailablePenalty = p.lesionadoRodadas > 0 || p.suspensoRodadas > 0 ? -120 : 0;
    const fatiguePenalty = p.atributos.energia < 55 ? -10 : p.atributos.energia < 70 ? -4 : 0;
    return p.overall + unavailablePenalty + fatiguePenalty;
  };

  for (const slot of slots) {
    // 1. Melhor jogador da posição natural
    const naturalCandidates = players
      .filter((p) => !used.has(p.id) && p.posicao === slot.pos)
      .sort((a, b) => scoreCandidate(b) - scoreCandidate(a));

    if (naturalCandidates.length > 0) {
      chosenIds.push(naturalCandidates[0].id);
      used.add(naturalCandidates[0].id);
      continue;
    }

    // 2. Melhor jogador com posição secundária compatível
    const secondaryCandidates = players
      .filter((p) => !used.has(p.id) && p.posicoesSecundarias.includes(slot.pos))
      .sort((a, b) => scoreCandidate(b) - scoreCandidate(a));

    if (secondaryCandidates.length > 0) {
      chosenIds.push(secondaryCandidates[0].id);
      used.add(secondaryCandidates[0].id);
      continue;
    }

    // 3. Fallback: maior overall disponível (evitando goleiro na linha se possível)
    const fallback = players
      .filter((p) => !used.has(p.id))
      .sort((a, b) => {
        if (slot.pos !== 'GOL' && a.posicao === 'GOL') return 1;
        if (slot.pos !== 'GOL' && b.posicao === 'GOL') return -1;
        return scoreCandidate(b) - scoreCandidate(a);
      });

    if (fallback.length > 0) {
      chosenIds.push(fallback[0].id);
      used.add(fallback[0].id);
    }
  }

  return chosenIds;
}

export interface AutoReplacementRecord {
  outPlayerId: string;
  outPlayerNome: string;
  inPlayerId: string;
  inPlayerNome: string;
  posicao: PlayerPosition;
  reason: 'SUSPENSO' | 'LESIONADO';
}

/**
 * Substitui automaticamente qualquer titular suspenso ou lesionado pelo melhor jogador
 * disponível da mesma posição (priorizando banco -> elenco completo -> posição secundária).
 */
export function autoReplaceUnavailableStarters(
  club: Club,
  players: Player[],
  competitionId?: string
): { tactics: ClubTactics; replacements: AutoReplacementRecord[] } {
  const byId = new Map(players.map((p) => [p.id, p]));
  const currentStarters = [...club.tatica.titularesIds];
  const currentBenchSet = new Set(club.tatica.reservasIds ?? []);
  const replacements: AutoReplacementRecord[] = [];
  const nextStarters = [...currentStarters];
  const starterSet = new Set(nextStarters);

  const isAvailable = (p: Player) =>
    p.lesionadoRodadas <= 0 && !isPlayerSuspendedForCompetition(p, competitionId);

  for (let i = 0; i < nextStarters.length; i++) {
    const outId = nextStarters[i];
    const outPlayer = byId.get(outId);
    if (!outPlayer || isAvailable(outPlayer)) continue;

    const targetPos = outPlayer.posicao;
    const candidates = players.filter((p) => !starterSet.has(p.id) && isAvailable(p));
    if (candidates.length === 0) continue;

    const scoreCandidate = (p: Player) => {
      const samePos = p.posicao === targetPos ? 200 : p.posicoesSecundarias.includes(targetPos) ? 100 : 0;
      const avoidGkSwap = targetPos !== 'GOL' && p.posicao === 'GOL' ? -500 : targetPos === 'GOL' && p.posicao !== 'GOL' ? -500 : 0;
      const benchBonus = currentBenchSet.has(p.id) ? 6 : 0;
      const energyBonus = p.atributos.energia >= 70 ? 4 : p.atributos.energia < 50 ? -8 : 0;
      return samePos + avoidGkSwap + benchBonus + energyBonus + p.overall;
    };

    const bestIn = candidates.sort((a, b) => scoreCandidate(b) - scoreCandidate(a))[0];
    if (!bestIn) continue;

    starterSet.delete(outId);
    starterSet.add(bestIn.id);
    nextStarters[i] = bestIn.id;
    replacements.push({
      outPlayerId: outPlayer.id,
      outPlayerNome: outPlayer.nome,
      inPlayerId: bestIn.id,
      inPlayerNome: bestIn.nome,
      posicao: targetPos,
      reason: isPlayerSuspendedForCompetition(outPlayer, competitionId) ? 'SUSPENSO' : 'LESIONADO',
    });
  }

  if (replacements.length === 0) {
    return { tactics: club.tatica, replacements: [] };
  }

  const nextBench = selectBestBench(players, nextStarters, MAX_BENCH_SIZE);
  const nextCapitao =
    club.tatica.capitaoId && starterSet.has(club.tatica.capitaoId)
      ? club.tatica.capitaoId
      : nextStarters[0];

  return {
    tactics: {
      ...club.tatica,
      titularesIds: nextStarters,
      reservasIds: nextBench,
      capitaoId: nextCapitao,
    },
    replacements,
  };
}

/**
 * Seleciona automaticamente até 12 melhores reservas para o banco (padrão Brasileirão CBF:
 * 1 GOL + 2 ZAG + 2 LAT + 4 MEI + 3 ATA, completando com os melhores disponíveis).
 */
export function selectBestBench(
  players: Player[],
  titularesIds: string[],
  maxBench = MAX_BENCH_SIZE
): string[] {
  const starterSet = new Set(titularesIds);
  const available = players.filter(
    (p) => !starterSet.has(p.id) && p.lesionadoRodadas === 0 && p.suspensoRodadas === 0
  );
  const fallbackPool = players.filter((p) => !starterSet.has(p.id));
  const pool = available.length >= maxBench ? available : fallbackPool;

  const benchIds: string[] = [];
  const used = new Set<string>();

  const scoreBench = (p: Player) =>
    p.overall + (p.lesionadoRodadas > 0 || p.suspensoRodadas > 0 ? -100 : 0) + (p.atributos.energia >= 75 ? 2 : 0);

  const pickBest = (predicate: (p: Player) => boolean) => {
    if (benchIds.length >= maxBench) return;
    const candidate = pool
      .filter((p) => !used.has(p.id) && predicate(p))
      .sort((a, b) => scoreBench(b) - scoreBench(a))[0];
    if (candidate) {
      benchIds.push(candidate.id);
      used.add(candidate.id);
    }
  };

  // Banco equilibrado para até 12 relacionados: 1 GOL, 2 ZAG, 2 LAT, 4 MEI, 3 ATA
  pickBest((p) => p.posicao === 'GOL');
  pickBest((p) => p.posicao === 'ZAG');
  pickBest((p) => p.posicao === 'LAT');
  pickBest((p) => p.posicao === 'MEI');
  pickBest((p) => p.posicao === 'MEI');
  pickBest((p) => p.posicao === 'ATA');
  pickBest((p) => p.posicao === 'ATA');
  pickBest((p) => p.posicao === 'ZAG');
  pickBest((p) => p.posicao === 'LAT');
  pickBest((p) => p.posicao === 'MEI');
  pickBest((p) => p.posicao === 'MEI');
  pickBest((p) => p.posicao === 'ATA');

  // Completa até maxBench se faltou alguma posição específica
  if (benchIds.length < maxBench) {
    const rest = pool
      .filter((p) => !used.has(p.id))
      .sort((a, b) => scoreBench(b) - scoreBench(a));
    for (const p of rest) {
      if (benchIds.length >= maxBench) break;
      benchIds.push(p.id);
      used.add(p.id);
    }
  }

  return benchIds.slice(0, maxBench);
}

/**
 * Gera 24 jogadores realistas para um único clube.
 */
export function generateSquadForClub(
  club: Club,
  seasonYear = 2026,
  seedOffset = 0
): Player[] {
  const rng = createRng(hashString(`${club.id}-${seasonYear}-${seedOffset}`));
  const usedNames = new Set<string>();
  const shirtPool = [
    1, 12, 23, // GOL
    2, 3, 4, 13, 14, 15, 6, 16, 22, // DEF
    5, 8, 10, 17, 18, 20, 21, 25, // MEI
    7, 9, 11, 19, 27, 29, 30, 31, 33, 35, 37, // ATA / BASE
  ];
  const usedShirts = new Set<number>();

  const pickShirt = (pos: PlayerPosition, idx: number): number => {
    const preferredByPos: Record<PlayerPosition, number[]> = {
      GOL: [1, 12, 23, 24],
      ZAG: [3, 4, 13, 14, 25, 26],
      LAT: [2, 6, 16, 22, 28, 32],
      MEI: [5, 8, 10, 15, 17, 18, 20, 21, 29],
      ATA: [7, 9, 11, 19, 27, 30, 31],
    };
    for (const num of preferredByPos[pos]) {
      if (!usedShirts.has(num)) {
        usedShirts.add(num);
        return num;
      }
    }
    const fallback = shirtPool[idx % shirtPool.length] || idx + 1;
    let candidate = fallback;
    while (usedShirts.has(candidate)) candidate++;
    usedShirts.add(candidate);
    return candidate;
  };

  return SQUAD_BLUEPRINT.map((slot, index) => {
    const idade = generateAgeForSlot(slot.posicao, slot.tier, rng);
    const targetOverall = getTargetOverallForSlot(club.reputacao, slot.tier, rng);
    const atributos = generateAttributesForPosition(slot.posicao, targetOverall, rng);
    const overall = calculateOverall(slot.posicao, atributos);

    const growthRoom =
      idade <= 20
        ? clamp(8 + Math.floor(rng() * 11), 6, 18)
        : idade <= 23
          ? clamp(3 + Math.floor(rng() * 7), 2, 10)
          : idade <= 26
            ? clamp(Math.floor(rng() * 3), 0, 3)
            : 0;
    const potencial = clamp(overall + growthRoom, overall, 95);

    const clubRevenueBRL = estimateClubMonthlyRevenue(club).receitaMensalTotal;
    const valorMercado = calculateMarketValue(overall, idade, potencial, slot.posicao);
    const salarioMensal = calculateBaseMonthlySalary(
      slot.posicao,
      overall,
      idade,
      club.reputacao,
      {
        potencial,
        divisao: club.divisao,
        clubMonthlyRevenueBRL: clubRevenueBRL,
        isYouthContract: slot.ehBaseOuCoringa,
      }
    );
    const peRoll = rng();
    const pePreferido: Player['pePreferido'] =
      peRoll < 0.72 ? 'Direito' : peRoll < 0.94 ? 'Esquerdo' : 'Ambidestro';

    return {
      id: `${club.id}-p-${index + 1}`,
      clubId: club.id,
      nome: generateUniqueBrazilianName(usedNames, rng),
      idade,
      nacionalidade: 'Brasil',
      pePreferido,
      posicao: slot.posicao,
      posicoesSecundarias: slot.posicoesSecundarias ?? [],
      numeroCamisa: pickShirt(slot.posicao, index),
      ehBaseOuCoringa: slot.ehBaseOuCoringa,
      atributos,
      overall,
      potencial,
      valorMercado,
      salarioMensal,
      contratoAteAno: seasonYear + 1 + Math.floor(rng() * 4),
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
  });
}

/**
 * Gera elencos completos para todos os 40 clubes (960 jogadores no total)
 * e define automaticamente o XI titular, 12 reservas e capitão de cada clube.
 */
export function generateAllSquads(
  clubs: Club[],
  seasonYear = 2026,
  seedOffset = Date.now() % 100000
): { clubs: Club[]; players: Player[] } {
  const allPlayers: Player[] = [];
  const updatedClubs: Club[] = [];

  for (const club of clubs) {
    const squad = generateSquadForClub(club, seasonYear, seedOffset);
    const startingIds = selectBestStartingXI(squad, club.tatica.formacao);
    const benchIds = selectBestBench(squad, startingIds, MAX_BENCH_SIZE);
    const captain = squad
      .filter((p) => startingIds.includes(p.id))
      .sort((a, b) => b.idade * 0.4 + b.overall - (a.idade * 0.4 + a.overall))[0];

    allPlayers.push(...squad);
    updatedClubs.push({
      ...club,
      tatica: {
        ...club.tatica,
        titularesIds: startingIds,
        reservasIds: benchIds,
        capitaoId: captain?.id,
      },
    });
  }

  return { clubs: updatedClubs, players: allPlayers };
}

/**
 * Gera um pool realista de jogadores livres (sem clube) para negociação direta de contrato (Fase 2).
 */
export function generateFreeAgents(seasonYear = 2026, count = 26): Player[] {
  const rng = createRng(hashString(`free-agents-${seasonYear}`));
  const usedNames = new Set<string>();
  const positions: PlayerPosition[] = [
    'GOL', 'GOL', 'GOL',
    'ZAG', 'ZAG', 'ZAG', 'ZAG', 'ZAG',
    'LAT', 'LAT', 'LAT', 'LAT',
    'MEI', 'MEI', 'MEI', 'MEI', 'MEI', 'MEI', 'MEI',
    'ATA', 'ATA', 'ATA', 'ATA', 'ATA', 'ATA', 'ATA',
  ];

  const freeAgents: Player[] = [];
  for (let i = 0; i < Math.min(count, positions.length); i++) {
    const pos = positions[i];
    const profileRoll = rng();
    // Mix: veteranos experientes (OVR alto), jogadores de rotação e jovens promessas livres
    let idade: number;
    let targetOvr: number;
    if (profileRoll < 0.32) {
      idade = clamp(31 + Math.floor(rng() * 6), 31, 36);
      targetOvr = clamp(70 + Math.floor(rng() * 9), 70, 79);
    } else if (profileRoll < 0.68) {
      idade = clamp(24 + Math.floor(rng() * 7), 24, 30);
      targetOvr = clamp(65 + Math.floor(rng() * 11), 65, 76);
    } else {
      idade = clamp(18 + Math.floor(rng() * 5), 18, 22);
      targetOvr = clamp(60 + Math.floor(rng() * 9), 60, 69);
    }

    const atributos = generateAttributesForPosition(pos, targetOvr, rng);
    const overall = calculateOverall(pos, atributos);
    const growthRoom =
      idade <= 20
        ? clamp(9 + Math.floor(rng() * 9), 7, 17)
        : idade <= 23
          ? clamp(4 + Math.floor(rng() * 6), 3, 10)
          : 0;
    const potencial = clamp(overall + growthRoom, overall, 91);
    const valorMercado = calculateMarketValue(overall, idade, potencial, pos);
    const salarioMensal = calculateBaseMonthlySalary(pos, overall, idade, 74, {
      potencial,
      divisao: overall >= 72 ? 'A' : 'B',
      isYouthContract: idade <= 19,
    });
    const peRoll = rng();
    const pePreferido: Player['pePreferido'] =
      peRoll < 0.72 ? 'Direito' : peRoll < 0.94 ? 'Esquerdo' : 'Ambidestro';

    freeAgents.push({
      id: `fa-${seasonYear}-${i + 1}`,
      clubId: FREE_AGENT_CLUB_ID,
      nome: generateUniqueBrazilianName(usedNames, rng),
      idade,
      nacionalidade: 'Brasil',
      pePreferido,
      posicao: pos,
      posicaoDetalhada: getDefaultDetailedPosition(pos),
      posicoesSecundarias: [],
      numeroCamisa: clamp(1 + (i % 40), 1, 99),
      ehBaseOuCoringa: idade <= 20,
      atributos: { ...atributos, moral: 76, energia: 95 },
      overall,
      potencial,
      valorMercado,
      salarioMensal,
      contratoAteAno: seasonYear,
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
    });
  }

  return freeAgents;
}

const VALID_POSITIONS: PlayerPosition[] = ['GOL', 'ZAG', 'LAT', 'MEI', 'ATA'];
const EUR_TO_BRL = 6.0;

export interface ParsedExternalClubPatch {
  nomeCompleto?: string;
  estadio?: string;
  capacidade?: number;
  reputacao?: number;
  logoUrl?: string;
}

export interface ParsedExternalSquadResult {
  players: Player[];
  warnings: string[];
  clubPatch?: ParsedExternalClubPatch;
  matchedClubHint?: {
    id?: string;
    shortName?: string;
    name?: string;
  };
}

function getDefaultDetailedPosition(pos: PlayerPosition): string {
  switch (pos) {
    case 'GOL':
      return 'Goleiro';
    case 'ZAG':
      return 'Zagueiro';
    case 'LAT':
      return 'Lateral';
    case 'MEI':
      return 'Meia Central';
    case 'ATA':
      return 'Centroavante';
  }
}

function inferFootFromDetailedPosition(detailed?: string): Player['pePreferido'] {
  const norm = (detailed ?? '').toLowerCase();
  if (norm.includes('esq')) return 'Esquerdo';
  if (norm.includes('dir')) return 'Direito';
  return 'Direito';
}

function inferSecondaryPositions(pos: PlayerPosition, detailed?: string): PlayerPosition[] {
  const norm = (detailed ?? '').toLowerCase();
  if (pos === 'MEI') {
    if (norm.includes('volante')) return ['ZAG'];
    if (norm.includes('ofensivo')) return ['ATA'];
  }
  if (pos === 'ATA') {
    if (norm.includes('ponta') || norm.includes('seg.')) return ['MEI'];
  }
  if (pos === 'LAT') {
    if (norm.includes('ala')) return ['MEI'];
  }
  return [];
}

/**
 * Sintetiza atributos coerentes com o overall e função detalhada (ex: Volante vs Meia Ofensivo)
 * quando o JSON importado traz apenas `overall` + `position`/`detailedPosition`.
 */
function synthesizeAttributesFromOverall(
  pos: PlayerPosition,
  targetOverall: number,
  detailedPosition: string | undefined,
  seedKey: string
): PlayerAttributes {
  const rng = createRng(hashString(seedKey));
  const baseAttr = generateAttributesForPosition(pos, targetOverall, rng);
  const norm = (detailedPosition ?? '').toLowerCase();

  if (pos === 'MEI') {
    if (norm.includes('volante')) {
      baseAttr.defesa = clamp(targetOverall + 2, 45, 96);
      baseAttr.fisico = clamp(targetOverall + 2, 45, 95);
      baseAttr.passe = clamp(targetOverall + 1, 45, 95);
      baseAttr.ataque = clamp(targetOverall - 7, 40, 90);
    } else if (norm.includes('ofensivo')) {
      baseAttr.ataque = clamp(targetOverall + 3, 45, 96);
      baseAttr.passe = clamp(targetOverall + 3, 45, 97);
      baseAttr.defesa = clamp(targetOverall - 14, 30, 82);
    }
  } else if (pos === 'ATA') {
    if (norm.includes('ponta') || norm.includes('seg.')) {
      baseAttr.passe = clamp(targetOverall - 1, 45, 95);
      baseAttr.fisico = clamp(targetOverall + 1, 45, 95);
      baseAttr.ataque = clamp(targetOverall + 2, 45, 96);
    } else if (norm.includes('centroavante')) {
      baseAttr.ataque = clamp(targetOverall + 4, 48, 97);
      baseAttr.fisico = clamp(targetOverall + 2, 48, 96);
      baseAttr.passe = clamp(targetOverall - 6, 40, 90);
    }
  }

  return {
    ...baseAttr,
    moral: 80,
    energia: 96,
  };
}

function normalizeClubMatchKey(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Detecta antecipadamente o clube referenciado no JSON (por `id`, sufixo de slug como `real-madrid` -> `wld-uefa-real-madrid`, `shortName`, `clubId`, `clubSigla` ou `name`).
 */
export function detectClubFromSquadJson(rawJson: string, clubs: Club[]): Club | null {
  try {
    const parsed = JSON.parse(rawJson) as Partial<ExternalSquadImportPayload>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    const idHint = (parsed.id ?? parsed.clubId ?? '').trim().toLowerCase();
    const siglaHint = (parsed.shortName ?? parsed.clubSigla ?? '').trim().toUpperCase();
    const nameHint = (parsed.name ?? '').trim();

    if (idHint) {
      const byId = clubs.find((c) => c.id.toLowerCase() === idHint);
      if (byId) return byId;

      const bySuffix = clubs.filter((c) => c.id.toLowerCase().endsWith(`-${idHint}`));
      if (bySuffix.length === 1) return bySuffix[0];
    }
    if (siglaHint) {
      const bySigla = clubs.find((c) => c.sigla.toUpperCase() === siglaHint);
      if (bySigla) return bySigla;
    }
    if (nameHint) {
      const normHint = normalizeClubMatchKey(nameHint);
      const exactName = clubs.find(
        (c) =>
          normalizeClubMatchKey(c.nome) === normHint ||
          normalizeClubMatchKey(c.nomeCompleto) === normHint
      );
      if (exactName) return exactName;

      const partialMatches = clubs.filter((c) => {
        const nShort = normalizeClubMatchKey(c.nome);
        return (nShort.length >= 4 && normHint.includes(nShort)) || (normHint.length >= 4 && nShort.includes(normHint));
      });
      if (partialMatches.length === 1) return partialMatches[0];
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Converte e valida um JSON externo de elenco para substituir o elenco de um clube.
 * Suporta o formato padrão `{ id, name, shortName, ..., players: [...] }`,
 * o formato legado `{ clubId?, clubSigla?, jogadores: [...] }` e arrays puros.
 */
export function parseExternalSquadJson(
  rawJson: string,
  targetClub: Club,
  seasonYear = 2026
): ParsedExternalSquadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('JSON inválido. Verifique a sintaxe (aspas, vírgulas e chaves).');
  }

  let inputList: ExternalPlayerInput[] = [];
  let clubPatch: ParsedExternalClubPatch | undefined;
  let matchedClubHint: ParsedExternalSquadResult['matchedClubHint'];

  if (Array.isArray(parsed)) {
    inputList = parsed as ExternalPlayerInput[];
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as ExternalSquadImportPayload;
    if (Array.isArray(obj.players)) {
      inputList = obj.players;
    } else if (Array.isArray(obj.jogadores)) {
      inputList = obj.jogadores;
    } else {
      throw new Error(
        'Formato não reconhecido. O objeto precisa conter a chave "players" (ou "jogadores").'
      );
    }

    matchedClubHint = {
      id: obj.id ?? obj.clubId,
      shortName: obj.shortName ?? obj.clubSigla,
      name: obj.name,
    };

    const patch: ParsedExternalClubPatch = {};
    if (typeof obj.name === 'string' && obj.name.trim()) patch.nomeCompleto = obj.name.trim();
    if (typeof obj.stadium === 'string' && obj.stadium.trim()) patch.estadio = obj.stadium.trim();
    if (typeof obj.capacity === 'number' && obj.capacity > 0) patch.capacidade = Math.round(obj.capacity);
    if (typeof obj.reputation === 'number' && obj.reputation >= 1 && obj.reputation <= 100) {
      patch.reputacao = clamp(obj.reputation, 1, 100);
    }
    const cleanLogo = sanitizeImageUrl(obj.logoUrl);
    if (cleanLogo) patch.logoUrl = cleanLogo;
    if (Object.keys(patch).length > 0) clubPatch = patch;
  } else {
    throw new Error(
      'Formato não reconhecido. Cole o objeto do clube com "players" ou um array de jogadores.'
    );
  }

  if (inputList.length < 11) {
    throw new Error(
      `O elenco importado precisa ter pelo menos 11 jogadores (encontrados: ${inputList.length}).`
    );
  }

  const warnings: string[] = [];
  if (inputList.length < 11 + MAX_BENCH_SIZE) {
    warnings.push(
      `Elenco enxuto com ${inputList.length} jogadores (recomendado ter pelo menos ${11 + MAX_BENCH_SIZE} para completar os ${MAX_BENCH_SIZE} reservas).`
    );
  }

  const effectiveReputation = clubPatch?.reputacao ?? targetClub.reputacao;

  const players: Player[] = inputList.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`Jogador na posição #${idx + 1} está malformado.`);
    }

    const nome = String(item.name ?? item.nome ?? '').trim();
    if (!nome) {
      throw new Error(`Jogador #${idx + 1} não possui o campo "name" (ou "nome").`);
    }

    const rawPos = String(item.position ?? item.posicao ?? '').toUpperCase() as PlayerPosition;
    if (!VALID_POSITIONS.includes(rawPos)) {
      throw new Error(
        `Jogador "${nome}" possui posição inválida "${item.position ?? item.posicao}". Use: GOL, ZAG, LAT, MEI ou ATA.`
      );
    }

    const idade = clamp(Number(item.age ?? item.idade ?? 24), 15, 45);
    const detailedPos = item.detailedPosition?.trim() || getDefaultDetailedPosition(rawPos);

    // Nacionalidade: aceita array ["Brasil", "Itália"] ou string "Brasil"
    const rawNat = item.nationality ?? item.nacionalidade;
    const nacionalidade = Array.isArray(rawNat)
      ? rawNat.filter(Boolean).join(' / ') || 'Brasil'
      : typeof rawNat === 'string' && rawNat.trim()
        ? rawNat.trim()
        : 'Brasil';

    // Atributos: se enviados usa direto; caso contrário sintetiza a partir do `overall` + `detailedPosition`
    const hasCustomAttr = Boolean(
      item.atributos &&
        (item.atributos.ataque !== undefined ||
          item.atributos.defesa !== undefined ||
          item.atributos.passe !== undefined)
    );

    const targetOvr = item.overall ? clamp(Number(item.overall), 40, 99) : 72;

    const atributos: PlayerAttributes = hasCustomAttr
      ? {
          ataque: clamp(Number(item.atributos?.ataque ?? 60), 1, 99),
          defesa: clamp(Number(item.atributos?.defesa ?? 60), 1, 99),
          passe: clamp(Number(item.atributos?.passe ?? 60), 1, 99),
          fisico: clamp(Number(item.atributos?.fisico ?? 65), 1, 99),
          goleiro: clamp(Number(item.atributos?.goleiro ?? (rawPos === 'GOL' ? 70 : 15)), 1, 99),
          moral: clamp(Number(item.atributos?.moral ?? 80), 1, 100),
          energia: clamp(Number(item.atributos?.energia ?? 96), 1, 100),
        }
      : synthesizeAttributesFromOverall(rawPos, targetOvr, detailedPos, `${targetClub.id}-${nome}-${idx}`);

    const overall = item.overall ? clamp(Number(item.overall), 40, 99) : calculateOverall(rawPos, atributos);
    const potencial = item.potencial
      ? clamp(Number(item.potencial), overall, 99)
      : clamp(overall + (idade <= 20 ? 9 : idade <= 23 ? 5 : idade <= 26 ? 2 : 0), overall, 95);

    // Valor de mercado: suporta marketValueEUR (convertido p/ R$) ou valorMercado (já em R$)
    let valorMercado: number;
    if (typeof item.marketValueEUR === 'number' && !Number.isNaN(item.marketValueEUR)) {
      valorMercado =
        item.marketValueEUR > 0
          ? Math.round(item.marketValueEUR * EUR_TO_BRL)
          : 150000;
    } else if (typeof item.valorMercado === 'number' && item.valorMercado > 0) {
      valorMercado = Math.round(item.valorMercado);
    } else {
      valorMercado = calculateMarketValue(overall, idade, potencial, rawPos);
    }

    const clubRevenueRef = estimateClubMonthlyRevenue({
      ...targetClub,
      reputacao: effectiveReputation,
    }).receitaMensalTotal;
    const salarioMensal =
      item.salarioMensal && Number(item.salarioMensal) > 0
        ? clampSalaryToPositionCap(Number(item.salarioMensal), rawPos)
        : calculateBaseMonthlySalary(rawPos, overall, idade, effectiveReputation, {
            potencial,
            divisao: targetClub.divisao,
            clubMonthlyRevenueBRL: clubRevenueRef,
            isYouthContract: Boolean(item.ehBaseOuCoringa ?? idade <= 19),
          });

    const secPositions = Array.isArray(item.posicoesSecundarias)
      ? item.posicoesSecundarias.filter((p): p is PlayerPosition => VALID_POSITIONS.includes(p))
      : inferSecondaryPositions(rawPos, detailedPos);

    const shirtNum = clamp(Number(item.shirtNumber ?? item.numeroCamisa ?? idx + 1), 1, 99);
    const contractYear = clamp(
      Number(item.contractUntil ?? item.contratoAteAno ?? seasonYear + 2),
      seasonYear,
      seasonYear + 10
    );

    return {
      id: `${targetClub.id}-custom-${Date.now()}-${idx + 1}`,
      clubId: targetClub.id,
      nome,
      idade,
      nacionalidade,
      pePreferido: item.pePreferido ?? inferFootFromDetailedPosition(detailedPos),
      posicao: rawPos,
      posicaoDetalhada: detailedPos,
      posicoesSecundarias: secPositions,
      numeroCamisa: shirtNum,
      ehBaseOuCoringa: Boolean(item.ehBaseOuCoringa ?? idade <= 20),
      atributos,
      overall,
      potencial,
      valorMercado,
      salarioMensal,
      contratoAteAno: contractYear,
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
  });

  const gkCount = players.filter((p) => p.posicao === 'GOL').length;
  if (gkCount === 0) {
    warnings.push('Nenhum goleiro (GOL) encontrado no elenco importado.');
  }

  return { players, warnings, clubPatch, matchedClubHint };
}

/**
 * Serializa o clube e seu elenco atual exatamente no formato JSON padrão solicitado.
 */
export function exportClubSquadToJson(club: Club, clubPlayers: Player[]): string {
  const playersFormatted = clubPlayers.map((p) => {
    const marketValueEUR = Math.round(p.valorMercado / EUR_TO_BRL / 50000) * 50000;
    const nationalityArr = p.nacionalidade
      .split('/')
      .map((n) => n.trim())
      .filter(Boolean);

    return {
      shirtNumber: p.numeroCamisa,
      name: p.nome,
      position: p.posicao,
      detailedPosition: p.posicaoDetalhada ?? getDefaultDetailedPosition(p.posicao),
      age: p.idade,
      nationality: nationalityArr.length > 0 ? nationalityArr : ['Brasil'],
      contractUntil: p.contratoAteAno,
      marketValueEUR,
      overall: p.overall,
    };
  });

  const squadValueEUR = playersFormatted.reduce((acc, p) => acc + p.marketValueEUR, 0);

  const payload = {
    id: club.id,
    name: club.nomeCompleto,
    shortName: club.sigla,
    state: club.estado,
    division: club.divisao,
    reputation: club.reputacao,
    stadium: club.estadio,
    capacity: club.capacidade,
    squadValueEUR,
    ...(club.logoUrl ? { logoUrl: club.logoUrl } : {}),
    players: playersFormatted,
  };

  return JSON.stringify(payload, null, 2);
}
