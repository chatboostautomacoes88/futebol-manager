import type {
  CareerSave,
  Club,
  ClubTactics,
  Fixture,
  FormationId,
  GameDifficulty,
  MatchEvent,
  MatchStats,
  Mentality,
  NewsItem,
  PassingStyle,
  Player,
  PlayerPosition,
  PressingStyle,
  StandingRow,
} from '../types/index.ts';
import type { OnlineTeamSnapshot } from '../types/online.ts';
import {
  FORMATION_SLOTS,
  MAX_BENCH_SIZE,
  autoReplaceUnavailableStarters,
  selectBestBench,
  selectBestStartingXI,
} from './squadGenerator.ts';
import { resolveClubWithSquad } from './clubResolver.ts';
import {
  advanceAllTournaments,
  getAggregateBeforeSecondLeg,
  simulatePenaltyShootout,
} from './tournamentEngine.ts';
import { processMarketInterestTick } from './transferWindow.ts';
import {
  calculateMatchdayFinance,
  computeAwayMatchTravelCost,
  inferCompetitionCategoryFromId,
} from './financeEngine.ts';
import {
  applyMatchToPlayerStats,
  buildEffectiveCompetitionStatsIndex,
} from './competitionStats.ts';
import {
  applyCompetitionSuspension,
  computeRealisticMorale,
  computeRestDayEnergyGain,
  generateInjuryDetails,
  isPlayerSuspendedForCompetition,
  serveCompetitionSuspension,
} from './playerCondition.ts';
import { formatDateBR } from './formatters.ts';
import { buildPostMatchVariedNews, upsertNewsItems } from './newsFeed.ts';
import { processBoardMonthlyFinanceTick, processBoardPostMatchTick } from './boardEngine.ts';
import { processWeeklyDevelopmentTick } from './developmentEngine.ts';

export const MAX_SUBSTITUTIONS = 5;
export const MAX_SUB_WINDOWS = 3;

export interface LiveTeamState {
  clubId: string;
  clubNome: string;
  clubSigla: string;
  tatica: {
    formacao: FormationId;
    mentalidade: Mentality;
    estiloPasse: PassingStyle;
    marcacao: PressingStyle;
  };
  onPitchIds: string[]; // jogadores atualmente em campo (diminui se houver expulsão)
  benchIds: string[]; // reservas disponíveis no banco (até 12)
  subbedOutIds: string[]; // já saíram
  sentOffIds: string[]; // expulsos
  directRedSentOffIds?: string[]; // expulsos por vermelho direto (2 jogos de suspensão)
  injuredIds: Record<string, 'LEVE' | 'GRAVE'>; // lesionados durante o jogo
  yellowCards: Record<string, number>;
  substitutionsUsed: number;
  subWindowsUsed: number; // regra oficial: até 3 janelas com bola rolando (intervalo não conta)
  lastSubWindowMinute: number | null; // permite múltiplas trocas na mesma janela/parada
}

export interface SubstitutionAvailability {
  allowed: boolean;
  reason?: string;
  subsRemaining: number;
  windowsUsed: number;
  windowsRemaining: number;
  isHalftimeFree: boolean;
  isSameOpenWindow: boolean;
  usesNewWindow: boolean;
}

export interface LiveMatchState {
  fixtureId: string;
  competitionId: string;
  rodada: number;
  data: string;
  estadio: string;
  minuto: number; // 0 a 90
  finalizado: boolean;
  homeGols: number;
  awayGols: number;
  penaltisHome?: number | null;
  penaltisAway?: number | null;
  isKnockoutDecider?: boolean;
  firstLegHomeAgg?: number;
  firstLegAwayAgg?: number;
  home: LiveTeamState;
  away: LiveTeamState;
  playersById: Record<string, Player>;
  liveEnergy: Record<string, number>; // energia em tempo real durante os 90'
  minutesPlayed: Record<string, number>; // minutos em campo por jogador
  ratings: Record<string, number>; // nota ao vivo (4.0 - 10.0)
  stats: MatchStats;
  possessionPointsHome: number;
  possessionPointsAway: number;
  eventos: MatchEvent[];
  publico: number;
  renda: number;
  requiresUserAttention?: string | null; // ex: jogador do usuário lesionado em campo
  difficulty?: GameDifficulty;
}

export interface TeamPowerProfile {
  attack: number;
  midfield: number;
  defense: number;
  goalkeeper: number;
  overall: number;
  foulFactor: number;
  staminaDrainFactor: number;
  possessionWeight: number;
}

export interface SimulateMinuteOptions {
  /** Gerador pseudoaleatório determinístico opcional (padrão: Math.random) */
  rng?: () => number;
  /** Sobrescreve controle da IA por lado (usado em partidas online ao vivo) */
  aiControlledSides?: { home: boolean; away: boolean };
  /** Marca amistoso online isolado (lesões e cartões não afetam carreira) */
  isOnlineFriendly?: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function pickWeighted<T>(items: T[], weights: number[], rng: () => number = Math.random): T {
  const total = weights.reduce((acc, w) => acc + Math.max(0.01, w), 0);
  let roll = rng() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= Math.max(0.01, weights[i]);
    if (roll <= 0) return items[i];
  }
  return items[items.length - 1];
}

function getSlotFitMultiplier(player: Player, slotPos: PlayerPosition): number {
  if (player.posicao === slotPos) return 1.0;
  if (player.posicoesSecundarias.includes(slotPos)) return 0.93;
  if (slotPos === 'GOL' || player.posicao === 'GOL') return 0.38;
  return 0.78;
}

function getEnergyMultiplier(energia: number): number {
  if (energia >= 80) return 1.0;
  if (energia >= 65) return 0.94 + ((energia - 65) / 15) * 0.06;
  if (energia >= 45) return 0.82 + ((energia - 45) / 20) * 0.12;
  return 0.70 + (Math.max(15, energia) - 15) / 30 * 0.12;
}

function getMoraleMultiplier(moral: number): number {
  return 0.92 + (clamp(moral, 0, 100) / 100) * 0.16; // 0.92 a 1.08
}

/**
 * Calcula a força efetiva ponderada de uma equipe em campo levando em conta:
 * posição correta na formação, atributos, moral, energia, tática e mando de campo.
 */
export function computeTeamMatchPower(
  team: LiveTeamState,
  playersById: Record<string, Player>,
  liveEnergy: Record<string, number>,
  isHome: boolean,
  clubReputation: number
): TeamPowerProfile {
  const slots = FORMATION_SLOTS[team.tatica.formacao] ?? FORMATION_SLOTS['4-3-3'];
  const activePlayers = team.onPitchIds
    .map((id) => playersById[id])
    .filter((p): p is Player => Boolean(p));

  if (activePlayers.length === 0) {
    return {
      attack: 40,
      midfield: 40,
      defense: 40,
      goalkeeper: 40,
      overall: 40,
      foulFactor: 1,
      staminaDrainFactor: 1,
      possessionWeight: 40,
    };
  }

  // Associa cada jogador em campo ao melhor slot disponível da formação
  const usedSlots = new Set<number>();
  let attackSum = 0;
  let attackWeight = 0;
  let midSum = 0;
  let midWeight = 0;
  let defSum = 0;
  let defWeight = 0;
  let gkScore = 50;

  for (const player of activePlayers) {
    let bestSlotIdx = -1;
    let bestFit = -1;

    for (let i = 0; i < slots.length; i++) {
      if (usedSlots.has(i)) continue;
      const fit = getSlotFitMultiplier(player, slots[i].pos);
      if (fit > bestFit) {
        bestFit = fit;
        bestSlotIdx = i;
      }
    }

    const slotPos: PlayerPosition = bestSlotIdx >= 0 ? slots[bestSlotIdx].pos : player.posicao;
    if (bestSlotIdx >= 0) usedSlots.add(bestSlotIdx);

    const fitMult = getSlotFitMultiplier(player, slotPos);
    const energy = liveEnergy[player.id] ?? player.atributos.energia;
    const energyMult = getEnergyMultiplier(energy);
    const moraleMult = getMoraleMultiplier(player.atributos.moral);
    const injuryMult = team.injuredIds[player.id] ? 0.62 : 1.0;

    const eff = fitMult * energyMult * moraleMult * injuryMult;

    if (slotPos === 'GOL') {
      gkScore = player.atributos.goleiro * eff;
      defSum += (player.atributos.goleiro * 0.7 + player.atributos.defesa * 0.3) * eff * 0.5;
      defWeight += 0.5;
    } else if (slotPos === 'ZAG') {
      defSum += (player.atributos.defesa * 0.65 + player.atributos.fisico * 0.35) * eff * 1.4;
      defWeight += 1.4;
      midSum += player.atributos.passe * eff * 0.3;
      midWeight += 0.3;
    } else if (slotPos === 'LAT') {
      defSum += (player.atributos.defesa * 0.6 + player.atributos.fisico * 0.4) * eff * 1.0;
      defWeight += 1.0;
      midSum += (player.atributos.passe * 0.55 + player.atributos.fisico * 0.45) * eff * 0.7;
      midWeight += 0.7;
      attackSum += (player.atributos.ataque * 0.5 + player.atributos.passe * 0.5) * eff * 0.45;
      attackWeight += 0.45;
    } else if (slotPos === 'MEI') {
      midSum += (player.atributos.passe * 0.55 + player.atributos.fisico * 0.25 + player.atributos.ataque * 0.2) * eff * 1.4;
      midWeight += 1.4;
      attackSum += (player.atributos.ataque * 0.55 + player.atributos.passe * 0.45) * eff * 0.85;
      attackWeight += 0.85;
      defSum += (player.atributos.defesa * 0.6 + player.atributos.fisico * 0.4) * eff * 0.75;
      defWeight += 0.75;
    } else {
      // ATA
      attackSum += (player.atributos.ataque * 0.7 + player.atributos.fisico * 0.2 + player.atributos.passe * 0.1) * eff * 1.5;
      attackWeight += 1.5;
      midSum += player.atributos.passe * eff * 0.35;
      midWeight += 0.35;
    }
  }

  let attack = attackWeight > 0 ? attackSum / attackWeight : 55;
  let midfield = midWeight > 0 ? midSum / midWeight : 55;
  let defense = defWeight > 0 ? defSum / defWeight : 55;
  const goalkeeper = clamp(gkScore, 35, 98);

  // Penalidade por jogador a menos (expulsões)
  const missingPlayers = Math.max(0, 11 - activePlayers.length);
  if (missingPlayers > 0) {
    const redCardMult = Math.pow(0.87, missingPlayers);
    attack *= redCardMult;
    midfield *= redCardMult;
    defense *= Math.pow(0.90, missingPlayers);
  }

  // Bônus de mando de campo (torcida + fator casa)
  if (isHome) {
    const homeBonus = 1.055 + (clubReputation / 100) * 0.025; // +5.5% a +8%
    attack *= homeBonus;
    midfield *= 1.04;
    defense *= 1.025;
  }

  // Modificadores estruturais de Formação (efeito real no motor ao alternar esquema em campo)
  let possessionMult = 1.0;
  if (team.tatica.formacao === '5-3-2') {
    defense *= 1.055;
    attack *= 0.96;
    possessionMult *= 0.95;
  } else if (team.tatica.formacao === '4-3-3') {
    attack *= 1.045;
    defense *= 0.975;
    possessionMult *= 1.02;
  } else if (team.tatica.formacao === '3-5-2') {
    midfield *= 1.055;
    defense *= 0.975;
    possessionMult *= 1.05;
  } else if (team.tatica.formacao === '4-2-3-1') {
    midfield *= 1.03;
    attack *= 1.02;
    possessionMult *= 1.03;
  } else if (team.tatica.formacao === '4-4-2') {
    attack *= 1.025;
    defense *= 1.02;
  }

  // Modificadores de Mentalidade
  if (team.tatica.mentalidade === 'Retranca') {
    defense *= 1.13;
    attack *= 0.86;
    midfield *= 0.94;
    possessionMult *= 0.88;
  } else if (team.tatica.mentalidade === 'Ofensivo') {
    attack *= 1.13;
    defense *= 0.89;
    midfield *= 1.04;
    possessionMult *= 1.09;
  }

  // Modificadores de Estilo de Passe
  if (team.tatica.estiloPasse === 'Curto') {
    midfield *= 1.06;
    possessionMult *= 1.10;
  } else if (team.tatica.estiloPasse === 'Longo') {
    attack *= 1.04;
    midfield *= 0.95;
    possessionMult *= 0.90;
  }

  // Modificadores de Marcação
  let foulFactor = 1.0;
  let staminaDrainFactor = 1.0;
  if (team.tatica.marcacao === 'Leve') {
    defense *= 0.95;
    foulFactor = 0.72;
    staminaDrainFactor = 0.82;
  } else if (team.tatica.marcacao === 'Pressão Alta') {
    attack *= 1.05;
    midfield *= 1.05;
    defense *= 1.03;
    foulFactor = 1.25;
    staminaDrainFactor = 1.32;
    possessionMult *= 1.05;
  }
  if (team.tatica.mentalidade === 'Ofensivo') {
    staminaDrainFactor += 0.06;
  } else if (team.tatica.mentalidade === 'Retranca') {
    staminaDrainFactor -= 0.04;
  }

  const overall = attack * 0.34 + midfield * 0.33 + defense * 0.25 + goalkeeper * 0.08;

  return {
    attack,
    midfield,
    defense,
    goalkeeper,
    overall,
    foulFactor,
    staminaDrainFactor,
    possessionWeight: Math.max(15, midfield * possessionMult),
  };
}

/**
 * Garante que a equipe tenha 11 jogadores válidos para iniciar o jogo
 * (se houver lesionado/suspenso escalado, substitui automaticamente no pré-jogo para a IA).
 */
function buildValidatedLineup(
  club: Club,
  clubPlayers: Player[],
  enforceAvailableOnly: boolean,
  competitionId?: string
): { onPitchIds: string[]; benchIds: string[] } {
  const playerMap = new Map(clubPlayers.map((p) => [p.id, p]));
  const isAvailable = (p: Player) =>
    p.lesionadoRodadas === 0 && !isPlayerSuspendedForCompetition(p, competitionId);

  let starters = club.tatica.titularesIds
    .filter((id) => {
      const p = playerMap.get(id);
      return Boolean(p && (!enforceAvailableOnly || isAvailable(p)));
    })
    .slice(0, 11);

  if (starters.length < 11) {
    const autoXI = selectBestStartingXI(clubPlayers, club.tatica.formacao);
    for (const id of autoXI) {
      if (starters.length >= 11) break;
      if (!starters.includes(id)) {
        const p = playerMap.get(id);
        if (p && (!enforceAvailableOnly || isAvailable(p))) {
          starters.push(id);
        }
      }
    }
    // Último recurso se houver crise extrema de lesões
    if (starters.length < 11) {
      for (const p of clubPlayers) {
        if (starters.length >= 11) break;
        if (!starters.includes(p.id)) starters.push(p.id);
      }
    }
  }

  const starterSet = new Set(starters);
  let bench = (club.tatica.reservasIds ?? [])
    .filter((id) => {
      const p = playerMap.get(id);
      return Boolean(p && !starterSet.has(id) && isAvailable(p));
    })
    .slice(0, MAX_BENCH_SIZE);

  if (bench.length < MAX_BENCH_SIZE) {
    const autoBench = selectBestBench(clubPlayers, starters, MAX_BENCH_SIZE);
    for (const id of autoBench) {
      if (bench.length >= MAX_BENCH_SIZE) break;
      if (!starterSet.has(id) && !bench.includes(id)) {
        bench.push(id);
      }
    }
  }

  return { onPitchIds: starters, benchIds: bench };
}

/**
 * Inicializa o estado completo de uma partida pronta para simulação minuto a minuto ou instantânea.
 */
export function createLiveMatchState(
  fixture: Fixture,
  homeClub: Club,
  awayClub: Club,
  homePlayers: Player[],
  awayPlayers: Player[],
  _userClubId?: string,
  allFixtures?: Fixture[],
  difficulty?: GameDifficulty
): LiveMatchState {
  const homeHealed = {
    ...homeClub,
    tatica: autoReplaceUnavailableStarters(homeClub, homePlayers, fixture.competitionId).tactics,
  };
  const awayHealed = {
    ...awayClub,
    tatica: autoReplaceUnavailableStarters(awayClub, awayPlayers, fixture.competitionId).tactics,
  };
  const homeLineup = buildValidatedLineup(homeHealed, homePlayers, true, fixture.competitionId);
  const awayLineup = buildValidatedLineup(awayHealed, awayPlayers, true, fixture.competitionId);

  const isKnockoutDecider = Boolean(fixture.isMataMata && (fixture.perna === 2 || !fixture.perna));
  const agg =
    isKnockoutDecider && fixture.perna === 2 && allFixtures
      ? getAggregateBeforeSecondLeg(fixture, allFixtures)
      : null;

  const allMatchPlayers = [...homePlayers, ...awayPlayers];
  const playersById: Record<string, Player> = {};
  const liveEnergy: Record<string, number> = {};
  const minutesPlayed: Record<string, number> = {};
  const ratings: Record<string, number> = {};

  for (const p of allMatchPlayers) {
    playersById[p.id] = p;
    liveEnergy[p.id] = p.atributos.energia;
    minutesPlayed[p.id] = 0;
    ratings[p.id] = 6.3;
  }

  // Público, ingresso médio e renda líquida (descontado borderô) via fonte única de verdade
  const matchFinance = calculateMatchdayFinance(
    homeClub,
    awayClub,
    { categoria: inferCompetitionCategoryFromId(fixture.competitionId) },
    { isKnockout: Boolean(fixture.isMataMata) }
  );
  const publico = matchFinance.publico;
  const renda = matchFinance.rendaLiquida;

  return {
    fixtureId: fixture.id,
    competitionId: fixture.competitionId,
    rodada: fixture.rodada,
    data: fixture.data,
    estadio: fixture.estadio,
    minuto: 0,
    finalizado: false,
    homeGols: 0,
    awayGols: 0,
    penaltisHome: null,
    penaltisAway: null,
    isKnockoutDecider,
    firstLegHomeAgg: agg?.firstLegHomeGolsForCurrentHome ?? 0,
    firstLegAwayAgg: agg?.firstLegAwayGolsForCurrentAway ?? 0,
    difficulty,
    home: {
      clubId: homeClub.id,
      clubNome: homeClub.nome,
      clubSigla: homeClub.sigla,
      tatica: {
        formacao: homeClub.tatica.formacao,
        mentalidade: homeClub.tatica.mentalidade,
        estiloPasse: homeClub.tatica.estiloPasse ?? 'Misto',
        marcacao: homeClub.tatica.marcacao ?? 'Normal',
      },
      onPitchIds: homeLineup.onPitchIds,
      benchIds: homeLineup.benchIds,
      subbedOutIds: [],
      sentOffIds: [],
      directRedSentOffIds: [],
      injuredIds: {},
      yellowCards: {},
      substitutionsUsed: 0,
      subWindowsUsed: 0,
      lastSubWindowMinute: null,
    },
    away: {
      clubId: awayClub.id,
      clubNome: awayClub.nome,
      clubSigla: awayClub.sigla,
      tatica: {
        formacao: awayClub.tatica.formacao,
        mentalidade: awayClub.tatica.mentalidade,
        estiloPasse: awayClub.tatica.estiloPasse ?? 'Misto',
        marcacao: awayClub.tatica.marcacao ?? 'Normal',
      },
      onPitchIds: awayLineup.onPitchIds,
      benchIds: awayLineup.benchIds,
      subbedOutIds: [],
      sentOffIds: [],
      directRedSentOffIds: [],
      injuredIds: {},
      yellowCards: {},
      substitutionsUsed: 0,
      subWindowsUsed: 0,
      lastSubWindowMinute: null,
    },
    playersById,
    liveEnergy,
    minutesPlayed,
    ratings,
    stats: {
      posseHome: 50,
      posseAway: 50,
      finalizacoesHome: 0,
      finalizacoesAway: 0,
      chutesNoAlvoHome: 0,
      chutesNoAlvoAway: 0,
      xgHome: 0,
      xgAway: 0,
      faltasHome: 0,
      faltasAway: 0,
      escanteiosHome: 0,
      escanteiosAway: 0,
      cartoesAmarelosHome: 0,
      cartoesAmarelosAway: 0,
      cartoesVermelhosHome: 0,
      cartoesVermelhosAway: 0,
    },
    possessionPointsHome: 1,
    possessionPointsAway: 1,
    eventos: [],
    publico,
    renda,
    requiresUserAttention: null,
  };
}

/**
 * Inicializa uma partida de Amistoso Online a partir de duas fotos congeladas (snapshots).
 * Usa prefixos isolados (h__ / a__ e home:: / away::) para suportar até confrontos entre
 * clubes idênticos sem colisão de IDs, preservando as carreiras originais intactas.
 */
export function createOnlineFriendlyLiveMatchState(
  matchId: string,
  hostSnapshot: OnlineTeamSnapshot,
  guestSnapshot: OnlineTeamSnapshot
): LiveMatchState {
  const homeClubInternalId = `home::${hostSnapshot.club.id}`;
  const awayClubInternalId = `away::${guestSnapshot.club.id}`;

  const playersById: Record<string, Player> = {};
  const liveEnergy: Record<string, number> = {};
  const minutesPlayed: Record<string, number> = {};
  const ratings: Record<string, number> = {};

  const mapTeam = (
    snapshot: OnlineTeamSnapshot,
    prefix: 'h__' | 'a__',
    internalClubId: string
  ): LiveTeamState => {
    const idMap = new Map<string, string>();
    for (const p of snapshot.players) {
      const namespacedId = `${prefix}${p.id}`;
      idMap.set(p.id, namespacedId);
      const clonedPlayer: Player = {
        ...p,
        id: namespacedId,
        clubId: internalClubId,
        lesionadoRodadas: 0,
        suspensoRodadas: 0,
        suspensoPorCompeticao: {},
        atributos: {
          ...p.atributos,
          energia: clamp(p.atributos.energia, 15, 100),
          moral: clamp(p.atributos.moral, 0, 100),
        },
        posicoesSecundarias: [...(p.posicoesSecundarias ?? [])],
        estatisticas: {
          jogos: 0,
          gols: 0,
          assistencias: 0,
          cartoesAmarelos: 0,
          cartoesVermelhos: 0,
          notaMedia: 6.3,
        },
      };
      playersById[namespacedId] = clonedPlayer;
      liveEnergy[namespacedId] = clonedPlayer.atributos.energia;
      minutesPlayed[namespacedId] = 0;
      ratings[namespacedId] = 6.3;
    }

    const onPitchIds = snapshot.tatica.titularesIds
      .map((id) => idMap.get(id))
      .filter((id): id is string => Boolean(id))
      .slice(0, 11);

    const starterSet = new Set(onPitchIds);
    const benchIds = (snapshot.tatica.reservasIds ?? [])
      .map((id) => idMap.get(id))
      .filter((id): id is string => Boolean(id && !starterSet.has(id)))
      .slice(0, MAX_BENCH_SIZE);

    return {
      clubId: internalClubId,
      clubNome: snapshot.club.nome,
      clubSigla: snapshot.club.sigla,
      tatica: {
        formacao: snapshot.tatica.formacao,
        mentalidade: snapshot.tatica.mentalidade,
        estiloPasse: snapshot.tatica.estiloPasse ?? 'Misto',
        marcacao: snapshot.tatica.marcacao ?? 'Normal',
      },
      onPitchIds,
      benchIds,
      subbedOutIds: [],
      sentOffIds: [],
      directRedSentOffIds: [],
      injuredIds: {},
      yellowCards: {},
      substitutionsUsed: 0,
      subWindowsUsed: 0,
      lastSubWindowMinute: null,
    };
  };

  const homeTeam = mapTeam(hostSnapshot, 'h__', homeClubInternalId);
  const awayTeam = mapTeam(guestSnapshot, 'a__', awayClubInternalId);

  return {
    fixtureId: matchId,
    competitionId: 'online-friendly',
    rodada: 1,
    data: new Date().toISOString().slice(0, 10),
    estadio: hostSnapshot.club.estadio || 'Estádio Amistoso Online',
    minuto: 0,
    finalizado: false,
    homeGols: 0,
    awayGols: 0,
    penaltisHome: null,
    penaltisAway: null,
    isKnockoutDecider: false,
    firstLegHomeAgg: 0,
    firstLegAwayAgg: 0,
    home: homeTeam,
    away: awayTeam,
    playersById,
    liveEnergy,
    minutesPlayed,
    ratings,
    stats: {
      posseHome: 50,
      posseAway: 50,
      finalizacoesHome: 0,
      finalizacoesAway: 0,
      chutesNoAlvoHome: 0,
      chutesNoAlvoAway: 0,
      xgHome: 0,
      xgAway: 0,
      faltasHome: 0,
      faltasAway: 0,
      escanteiosHome: 0,
      escanteiosAway: 0,
      cartoesAmarelosHome: 0,
      cartoesAmarelosAway: 0,
      cartoesVermelhosHome: 0,
      cartoesVermelhosAway: 0,
    },
    possessionPointsHome: 1,
    possessionPointsAway: 1,
    eventos: [],
    publico: Math.round((hostSnapshot.club.capacidadeEstadio || 32000) * 0.72),
    renda: 0,
    requiresUserAttention: null,
  };
}

/**
 * Avalia se uma equipe pode realizar substituição segundo a regra oficial FIFA/CBF:
 * até 5 trocas distribuídas em no máximo 3 janelas com bola rolando (intervalo aos 45' não gasta janela,
 * e múltiplas substituições na mesma parada/minuto compartilham a mesma janela).
 */
export function canMakeLiveSubstitution(
  state: LiveMatchState,
  side: 'home' | 'away'
): SubstitutionAvailability {
  const team = state[side];
  const subsRemaining = Math.max(0, MAX_SUBSTITUTIONS - team.substitutionsUsed);
  const windowsUsed = team.subWindowsUsed ?? 0;
  const windowsRemaining = Math.max(0, MAX_SUB_WINDOWS - windowsUsed);
  const isPreMatchOrHalftimeFree = state.minuto === 0 || state.minuto === 45;
  const isSameOpenWindow =
    !isPreMatchOrHalftimeFree &&
    team.lastSubWindowMinute !== null &&
    team.lastSubWindowMinute === state.minuto;
  const usesNewWindow = !isPreMatchOrHalftimeFree && !isSameOpenWindow;

  if (state.finalizado) {
    return {
      allowed: false,
      reason: 'Partida encerrada',
      subsRemaining,
      windowsUsed,
      windowsRemaining,
      isHalftimeFree: false,
      isSameOpenWindow: false,
      usesNewWindow: false,
    };
  }
  if (subsRemaining <= 0) {
    return {
      allowed: false,
      reason: 'Limite de 5 substituições atingido',
      subsRemaining,
      windowsUsed,
      windowsRemaining,
      isHalftimeFree: state.minuto === 45,
      isSameOpenWindow,
      usesNewWindow,
    };
  }
  if (team.benchIds.length === 0) {
    return {
      allowed: false,
      reason: 'Sem reservas disponíveis',
      subsRemaining,
      windowsUsed,
      windowsRemaining,
      isHalftimeFree: state.minuto === 45,
      isSameOpenWindow,
      usesNewWindow,
    };
  }
  if (usesNewWindow && windowsRemaining <= 0) {
    return {
      allowed: false,
      reason: 'Todas as 3 janelas de substituição foram utilizadas',
      subsRemaining,
      windowsUsed,
      windowsRemaining,
      isHalftimeFree: false,
      isSameOpenWindow: false,
      usesNewWindow: true,
    };
  }

  return {
    allowed: true,
    subsRemaining,
    windowsUsed,
    windowsRemaining,
    isHalftimeFree: state.minuto === 45,
    isSameOpenWindow,
    usesNewWindow,
  };
}

/**
 * Executa uma substituição durante a partida respeitando 5 trocas e 3 janelas (intervalo livre).
 */
export function makeLiveSubstitution(
  state: LiveMatchState,
  side: 'home' | 'away',
  outPlayerId: string,
  inPlayerId: string
): LiveMatchState {
  const availability = canMakeLiveSubstitution(state, side);
  if (!availability.allowed) return state;

  const team = state[side];
  if (!team.onPitchIds.includes(outPlayerId) || !team.benchIds.includes(inPlayerId)) return state;

  const outPlayer = state.playersById[outPlayerId];
  const inPlayer = state.playersById[inPlayerId];
  if (!outPlayer || !inPlayer) return state;

  const nextWindowsUsed = availability.usesNewWindow
    ? (team.subWindowsUsed ?? 0) + 1
    : team.subWindowsUsed ?? 0;
  const nextLastWindowMin =
    state.minuto > 0 && state.minuto !== 45 ? state.minuto : team.lastSubWindowMinute ?? null;

  const windowTag =
    state.minuto === 45
      ? 'Intervalo — janela livre'
      : state.minuto === 0
        ? 'Pré-jogo'
        : `Janela ${nextWindowsUsed}/${MAX_SUB_WINDOWS}`;

  const newOnPitch = team.onPitchIds.map((id) => (id === outPlayerId ? inPlayerId : id));
  const newBench = team.benchIds.filter((id) => id !== inPlayerId);
  const subEvent: MatchEvent = {
    id: `ev-sub-${state.minuto}-${outPlayerId}-${inPlayerId}-${state.eventos.length}`,
    minuto: Math.max(1, state.minuto),
    tipo: 'SUBSTITUICAO',
    clubId: team.clubId,
    playerId: inPlayer.id,
    playerNome: inPlayer.nome,
    subOutPlayerId: outPlayer.id,
    subOutPlayerNome: outPlayer.nome,
    descricao: `Substituição no ${team.clubNome} (${windowTag}): entra ${inPlayer.nome} (${inPlayer.posicao}) no lugar de ${outPlayer.nome}.`,
  };

  const updatedTeam: LiveTeamState = {
    ...team,
    onPitchIds: newOnPitch,
    benchIds: newBench,
    subbedOutIds: [...team.subbedOutIds, outPlayerId],
    substitutionsUsed: team.substitutionsUsed + 1,
    subWindowsUsed: nextWindowsUsed,
    lastSubWindowMinute: nextLastWindowMin,
  };

  return {
    ...state,
    [side]: updatedTeam,
    eventos: [...state.eventos, subEvent],
    requiresUserAttention: null,
  };
}

/**
 * Atualiza a tática de um time durante a partida ao vivo e registra o ajuste na narração.
 */
export function updateLiveTactics(
  state: LiveMatchState,
  side: 'home' | 'away',
  patch: Partial<LiveTeamState['tatica']>
): LiveMatchState {
  const team = state[side];
  const prevTactics = team.tatica;
  const nextTactics = {
    ...prevTactics,
    ...patch,
  };

  const changes: string[] = [];
  if (nextTactics.formacao !== prevTactics.formacao) {
    changes.push(`formação ${prevTactics.formacao} → ${nextTactics.formacao}`);
  }
  if (nextTactics.mentalidade !== prevTactics.mentalidade) {
    changes.push(`mentalidade ${nextTactics.mentalidade}`);
  }
  if (nextTactics.estiloPasse !== prevTactics.estiloPasse) {
    changes.push(`passe ${nextTactics.estiloPasse}`);
  }
  if (nextTactics.marcacao !== prevTactics.marcacao) {
    changes.push(`marcação ${nextTactics.marcacao}`);
  }
  if (changes.length === 0) return state;

  let nextEventos = state.eventos;
  if (state.minuto > 0 && !state.finalizado) {
    const summaryText = `Ajuste tático no ${team.clubNome}: ${nextTactics.formacao} · ${nextTactics.mentalidade} · Passe ${nextTactics.estiloPasse} · Marcação ${nextTactics.marcacao} (${changes.join(', ')}).`;
    const lastEvent = state.eventos[state.eventos.length - 1];
    // Agrupa edições feitas no mesmo minuto pausado para evitar poluir o feed
    if (
      lastEvent &&
      lastEvent.tipo === 'TATICA' &&
      lastEvent.clubId === team.clubId &&
      lastEvent.minuto === state.minuto
    ) {
      nextEventos = [
        ...state.eventos.slice(0, -1),
        {
          ...lastEvent,
          descricao: `Ajuste tático no ${team.clubNome}: ${nextTactics.formacao} · ${nextTactics.mentalidade} · Passe ${nextTactics.estiloPasse} · Marcação ${nextTactics.marcacao}.`,
        },
      ];
    } else {
      nextEventos = [
        ...state.eventos,
        {
          id: `ev-tac-${state.minuto}-${team.clubId}-${state.eventos.length}`,
          minuto: state.minuto,
          tipo: 'TATICA',
          clubId: team.clubId,
          playerId: team.clubId,
          playerNome: team.clubNome,
          descricao: summaryText,
        },
      ];
    }
  }

  return {
    ...state,
    [side]: {
      ...team,
      tatica: nextTactics,
    },
    eventos: nextEventos,
  };
}

function tryAiAutoSubstitution(
  state: LiveMatchState,
  side: 'home' | 'away',
  forcedPlayerId?: string
): LiveMatchState {
  const availability = canMakeLiveSubstitution(state, side);
  if (!availability.allowed) return state;

  const team = state[side];
  let outId = forcedPlayerId;
  if (!outId) {
    // Escolhe jogador de linha mais cansado ou amarelado
    const candidates = team.onPitchIds
      .map((id) => state.playersById[id])
      .filter((p): p is Player => Boolean(p && p.posicao !== 'GOL'))
      .sort((a, b) => {
        const scoreA = (state.liveEnergy[a.id] ?? 70) - (team.yellowCards[a.id] ? 15 : 0);
        const scoreB = (state.liveEnergy[b.id] ?? 70) - (team.yellowCards[b.id] ? 15 : 0);
        return scoreA - scoreB;
      });
    outId = candidates[0]?.id;
  }
  if (!outId) return state;

  const outPlayer = state.playersById[outId];
  if (!outPlayer) return state;

  const benchPlayers = team.benchIds
    .map((id) => state.playersById[id])
    .filter((p): p is Player => Boolean(p));

  // Prefere mesma posição, senão posição secundária, senão jogador de linha de maior overall
  const samePos = benchPlayers
    .filter((p) => p.posicao === outPlayer.posicao)
    .sort((a, b) => b.overall - a.overall);
  const secondary = benchPlayers
    .filter((p) => p.posicoesSecundarias.includes(outPlayer.posicao))
    .sort((a, b) => b.overall - a.overall);
  const fallback = benchPlayers
    .filter((p) => (outPlayer.posicao === 'GOL' ? true : p.posicao !== 'GOL'))
    .sort((a, b) => b.overall - a.overall);

  const chosenIn = samePos[0] ?? secondary[0] ?? fallback[0] ?? benchPlayers[0];
  if (!chosenIn) return state;

  return makeLiveSubstitution(state, side, outId, chosenIn.id);
}

/**
 * Avança exatamente 1 minuto da partida (1' a 90'), atualizando eventos, placar, estatísticas,
 * energia ao vivo e notas dos atletas.
 */
export function simulateNextMinute(
  prevState: LiveMatchState,
  homeClubReputation: number,
  awayClubReputation: number,
  userClubId?: string,
  options?: SimulateMinuteOptions
): LiveMatchState {
  if (prevState.finalizado || prevState.minuto >= 90) {
    return { ...prevState, finalizado: true };
  }
  const rng = options?.rng ?? Math.random;
  const isSideAiControlled = (side: 'home' | 'away'): boolean => {
    if (options?.aiControlledSides) {
      return Boolean(options.aiControlledSides[side]);
    }
    return prevState[side].clubId !== userClubId;
  };

  const nextMinute = prevState.minuto + 1;
  let state: LiveMatchState = {
    ...prevState,
    minuto: nextMinute,
    liveEnergy: { ...prevState.liveEnergy },
    minutesPlayed: { ...prevState.minutesPlayed },
    ratings: { ...prevState.ratings },
    stats: { ...prevState.stats },
    eventos: [...prevState.eventos],
    home: {
      ...prevState.home,
      onPitchIds: [...prevState.home.onPitchIds],
      benchIds: [...prevState.home.benchIds],
      sentOffIds: [...prevState.home.sentOffIds],
      directRedSentOffIds: [...(prevState.home.directRedSentOffIds ?? [])],
      injuredIds: { ...prevState.home.injuredIds },
      yellowCards: { ...prevState.home.yellowCards },
    },
    away: {
      ...prevState.away,
      onPitchIds: [...prevState.away.onPitchIds],
      benchIds: [...prevState.away.benchIds],
      sentOffIds: [...prevState.away.sentOffIds],
      directRedSentOffIds: [...(prevState.away.directRedSentOffIds ?? [])],
      injuredIds: { ...prevState.away.injuredIds },
      yellowCards: { ...prevState.away.yellowCards },
    },
    requiresUserAttention: null,
  };

  // Marcos de início de 1º e 2º tempo na narração
  if (nextMinute === 1) {
    state.eventos.push({
      id: `ev-marco-start-${state.fixtureId}`,
      minuto: 1,
      tipo: 'MARCO',
      clubId: state.home.clubId,
      playerId: state.home.clubId,
      playerNome: state.home.clubNome,
      descricao: `Apito inicial em ${state.estadio}! Bola rolando para ${state.home.clubNome} x ${state.away.clubNome}.`,
    });
  } else if (nextMinute === 46) {
    state.eventos.push({
      id: `ev-marco-2h-${state.fixtureId}`,
      minuto: 46,
      tipo: 'MARCO',
      clubId: state.home.clubId,
      playerId: state.home.clubId,
      playerNome: state.home.clubNome,
      descricao: `Começa o 2º tempo! Bola rolando para os 45 minutos decisivos (${state.home.clubSigla} ${state.homeGols} x ${state.awayGols} ${state.away.clubSigla}).`,
    });
  }

  let homePower = computeTeamMatchPower(
    state.home,
    state.playersById,
    state.liveEnergy,
    true,
    homeClubReputation
  );
  let awayPower = computeTeamMatchPower(
    state.away,
    state.playersById,
    state.liveEnergy,
    false,
    awayClubReputation
  );

  // Ajuste de dificuldade para o adversário do usuário
  if (userClubId && prevState.difficulty) {
    const oppMult = prevState.difficulty === 'DIFICIL' ? 1.07 : 0.93;
    if (state.home.clubId === userClubId) {
      awayPower = {
        ...awayPower,
        attack: awayPower.attack * oppMult,
        midfield: awayPower.midfield * oppMult,
        defense: awayPower.defense * oppMult,
        overall: awayPower.overall * oppMult,
      };
    } else if (state.away.clubId === userClubId) {
      homePower = {
        ...homePower,
        attack: homePower.attack * oppMult,
        midfield: homePower.midfield * oppMult,
        defense: homePower.defense * oppMult,
        overall: homePower.overall * oppMult,
      };
    }
  }

  // 1. Atualiza minutos jogados e desgaste de energia por minuto (posição, físico, idade e intensidade tática)
  const drainForSide = (team: LiveTeamState, drainFactor: number) => {
    for (const id of team.onPitchIds) {
      state.minutesPlayed[id] = (state.minutesPlayed[id] ?? 0) + 1;
      const p = state.playersById[id];
      if (!p) continue;
      const posFactor =
        p.posicao === 'GOL'
          ? 0.25
          : p.posicao === 'ZAG'
            ? 0.85
            : p.posicao === 'LAT'
              ? 1.06
              : p.posicao === 'MEI'
                ? 1.04
                : 0.96;
      const staminaResist = 1.22 - (p.atributos.fisico / 100) * 0.45; // 0.77 a 1.22
      const ageFactor = p.idade >= 34 ? 1.18 : p.idade >= 31 ? 1.09 : 1.0;
      const drain = 0.33 * posFactor * staminaResist * ageFactor * drainFactor;
      state.liveEnergy[id] = clamp((state.liveEnergy[id] ?? p.atributos.energia) - drain, 15, 100);
    }
  };
  drainForSide(state.home, homePower.staminaDrainFactor);
  drainForSide(state.away, awayPower.staminaDrainFactor);

  // 2. Posse de bola ponderada no minuto
  const noiseH = 0.88 + rng() * 0.24;
  const noiseA = 0.88 + rng() * 0.24;
  state.possessionPointsHome += homePower.possessionWeight * noiseH;
  state.possessionPointsAway += awayPower.possessionWeight * noiseA;
  const totalPoss = state.possessionPointsHome + state.possessionPointsAway;
  state.stats.posseHome = clamp(Math.round((state.possessionPointsHome / totalPoss) * 100), 25, 75);
  state.stats.posseAway = 100 - state.stats.posseHome;

  // 3. Simulação de jogada ofensiva / finalização (~26% de chance por minuto de ocorrer lance de ataque)
  const attackChance = 0.265;
  if (rng() < attackChance) {
    const homeShare = homePower.attack / (homePower.attack + awayPower.attack);
    const attackingSide: 'home' | 'away' = rng() < homeShare ? 'home' : 'away';
    const defendingSide: 'home' | 'away' = attackingSide === 'home' ? 'away' : 'home';

    const atkTeam = state[attackingSide];
    const defTeam = state[defendingSide];
    const atkPower = attackingSide === 'home' ? homePower : awayPower;
    const defPower = defendingSide === 'home' ? homePower : awayPower;

    const attackers = atkTeam.onPitchIds
      .map((id) => state.playersById[id])
      .filter((p): p is Player => Boolean(p));

    if (attackers.length > 0) {
      // Seleciona finalizador (ATA tem maior peso, depois MEI, LAT, ZAG)
      const shooterWeights = attackers.map((p) => {
        const posMult =
          p.posicao === 'ATA'
            ? 5.0
            : p.posicao === 'MEI'
              ? 2.4
              : p.posicao === 'LAT'
                ? 0.9
                : p.posicao === 'ZAG'
                  ? 0.55
                  : 0.02;
        return posMult * (0.4 + p.atributos.ataque / 80);
      });
      const shooter = pickWeighted(attackers, shooterWeights, rng);

      // Incrementa finalização e calcula xG calibrado com a probabilidade real do motor
      if (attackingSide === 'home') state.stats.finalizacoesHome++;
      else state.stats.finalizacoesAway++;

      const qualityDiff = (atkPower.attack - defPower.defense) / 120;
      const onTargetProb = clamp(0.37 + qualityDiff + (shooter.atributos.ataque - 68) / 260, 0.20, 0.62);
      const gkFactor = (defPower.goalkeeper - 70) / 240;
      const goalProb = clamp(0.275 + qualityDiff * 0.7 - gkFactor, 0.12, 0.44);

      const openPlayShotXg = clamp(onTargetProb * goalProb * 1.05, 0.03, 0.52);
      const addXg = (deltaXg: number) => {
        if (attackingSide === 'home') {
          state.stats.xgHome = Math.round(((state.stats.xgHome ?? 0) + deltaXg) * 100) / 100;
        } else {
          state.stats.xgAway = Math.round(((state.stats.xgAway ?? 0) + deltaXg) * 100) / 100;
        }
      };
      addXg(openPlayShotXg);

      const lastEventMinute =
        state.eventos.length > 0 ? state.eventos[state.eventos.length - 1].minuto : -10;
      const canEmitFlavorChance = nextMinute - lastEventMinute >= 4;

      if (rng() < onTargetProb) {
        if (attackingSide === 'home') state.stats.chutesNoAlvoHome++;
        else state.stats.chutesNoAlvoAway++;

        // Goleiro adversário
        const defGk =
          defTeam.onPitchIds
            .map((id) => state.playersById[id])
            .find((p) => p?.posicao === 'GOL') ??
          state.playersById[defTeam.onPitchIds[0]];

        // Chance de gol quando vai no alvo (~27% base -> ~2.4 a 2.7 gols por jogo em média)
        if (rng() < goalProb) {
          // GOL!
          const isPenalty = rng() < 0.09;
          const isOwnGoal = !isPenalty && rng() < 0.03;

          if (isPenalty) {
            // Ajusta xG desse chute para o valor real de cobrança de pênalti (0.76)
            addXg(Math.max(0, 0.76 - openPlayShotXg));
          }

          if (attackingSide === 'home') state.homeGols++;
          else state.awayGols++;

          if (isOwnGoal && defTeam.onPitchIds.length > 1) {
            const defenders = defTeam.onPitchIds
              .map((id) => state.playersById[id])
              .filter((p): p is Player => Boolean(p && p.posicao !== 'GOL'));
            const unlucky = defenders[Math.floor(rng() * defenders.length)] ?? shooter;
            state.ratings[unlucky.id] = clamp((state.ratings[unlucky.id] ?? 6.3) - 1.1, 4.0, 10.0);
            state.eventos.push({
              id: `ev-og-${nextMinute}-${unlucky.id}`,
              minuto: nextMinute,
              tipo: 'GOL_CONTRA',
              clubId: atkTeam.clubId,
              playerId: unlucky.id,
              playerNome: unlucky.nome,
              descricao: `Gol contra! ${unlucky.nome} tenta cortar o cruzamento e manda contra a própria meta. Gol do ${atkTeam.clubNome}!`,
            });
          } else {
            // Assistente (74% dos gols de bola rolando têm assistência)
            let assister: Player | undefined;
            if (!isPenalty && rng() < 0.74) {
              const possibleAssisters = attackers.filter((p) => p.id !== shooter.id && p.posicao !== 'GOL');
              if (possibleAssisters.length > 0) {
                const assistWeights = possibleAssisters.map((p) => {
                  const posMult =
                    p.posicao === 'MEI'
                      ? 3.8
                      : p.posicao === 'LAT'
                        ? 2.4
                        : p.posicao === 'ATA'
                          ? 2.2
                          : 0.5;
                  return posMult * (0.4 + p.atributos.passe / 75);
                });
                assister = pickWeighted(possibleAssisters, assistWeights, rng);
              }
            }

            state.ratings[shooter.id] = clamp((state.ratings[shooter.id] ?? 6.3) + 1.15, 4.0, 10.0);
            if (assister) {
              state.ratings[assister.id] = clamp((state.ratings[assister.id] ?? 6.3) + 0.65, 4.0, 10.0);
            }
            if (defGk) {
              state.ratings[defGk.id] = clamp((state.ratings[defGk.id] ?? 6.3) - 0.35, 4.0, 10.0);
            }

            const descricao = isPenalty
              ? `GOOOL do ${atkTeam.clubNome}! ${shooter.nome} bate o pênalti com categoria e estufa as redes!`
              : assister
                ? `GOOOL do ${atkTeam.clubNome}! ${assister.nome} acha belo passe e ${shooter.nome} finaliza sem chance para o goleiro!`
                : `GOOOL do ${atkTeam.clubNome}! Bela jogada individual de ${shooter.nome}, mandando no fundo do gol!`;

            state.eventos.push({
              id: `ev-gol-${nextMinute}-${shooter.id}-${state.eventos.length}`,
              minuto: nextMinute,
              tipo: isPenalty ? 'GOL_PENALTI' : 'GOL',
              clubId: atkTeam.clubId,
              playerId: shooter.id,
              playerNome: shooter.nome,
              assistPlayerId: assister?.id,
              assistPlayerNome: assister?.nome,
              descricao,
            });
          }
        } else {
          // Chute no alvo defendido! Chance de gerar evento de Defesa Difícil + Escanteio
          if (defGk) {
            state.ratings[defGk.id] = clamp((state.ratings[defGk.id] ?? 6.3) + 0.25, 4.0, 10.0);
          }
          if (rng() < 0.42) {
            if (attackingSide === 'home') state.stats.escanteiosHome++;
            else state.stats.escanteiosAway++;
          }
          if (defGk && (rng() < 0.28 || (canEmitFlavorChance && rng() < 0.45))) {
            state.eventos.push({
              id: `ev-save-${nextMinute}-${defGk.id}-${state.eventos.length}`,
              minuto: nextMinute,
              tipo: 'DEFESA_DIFICIL',
              clubId: defTeam.clubId,
              playerId: defGk.id,
              playerNome: defGk.nome,
              descricao: `Grande defesa de ${defGk.nome}! ${shooter.nome} finalizou com perigo, mas o goleiro do ${defTeam.clubNome} salvou.`,
            });
          }
        }
      } else {
        const wonCorner = rng() < 0.28;
        if (wonCorner) {
          if (attackingSide === 'home') state.stats.escanteiosHome++;
          else state.stats.escanteiosAway++;
        }
        // Comentário de lance de perigo / trave / pressão sem poluir o feed
        if (canEmitFlavorChance && rng() < 0.36) {
          const roll = rng();
          const desc =
            roll < 0.22
              ? `NA TRAVE! ${shooter.nome} (${atkTeam.clubNome}) solta a bomba de fora da área e carimba o poste!`
              : wonCorner
                ? `Pressão do ${atkTeam.clubNome}: chute de ${shooter.nome} desvia na zaga e sai em escanteio.`
                : roll < 0.62
                  ? `Quase! ${shooter.nome} aparece livre na entrada da área e finaliza tirando tinta da trave.`
                  : `Boa chegada do ${atkTeam.clubNome}! ${shooter.nome} arrisca de primeira, mas a bola sobe demais.`;
          state.eventos.push({
            id: `ev-chance-${nextMinute}-${shooter.id}-${state.eventos.length}`,
            minuto: nextMinute,
            tipo: 'LANCE',
            clubId: atkTeam.clubId,
            playerId: shooter.id,
            playerNome: shooter.nome,
            descricao: desc,
          });
        }
      }
    }
  }

  // 4. Faltas e Cartões (Amarelos e Vermelhos — calibrados para média realista do Brasileirão)
  const checkFoulAndCard = (side: 'home' | 'away', foulFactor: number) => {
    const foulProb = 0.135 * foulFactor;
    if (rng() >= foulProb) return;

    if (side === 'home') state.stats.faltasHome++;
    else state.stats.faltasAway++;

    const team = state[side];
    const outfield = team.onPitchIds
      .map((id) => state.playersById[id])
      .filter((p): p is Player => Boolean(p && p.posicao !== 'GOL'));
    if (outfield.length === 0) return;

    const cardRoll = rng();
    if (cardRoll < 0.115) {
      // Cartão Amarelo (ou 2º Amarelo -> Vermelho).
      // Jogadores já amarelados jogam com cautela (peso 0.28x), evitando expulsões irreais.
      const weights = outfield.map((p) => {
        const baseWeight =
          p.posicao === 'ZAG' || p.posicao === 'LAT' ? 1.9 : p.posicao === 'MEI' ? 1.55 : 0.8;
        const alreadyBooked = (team.yellowCards[p.id] ?? 0) >= 1;
        if (alreadyBooked && team.sentOffIds.length >= 2) return 0.01;
        return alreadyBooked ? baseWeight * 0.28 : baseWeight;
      });
      const culprit = pickWeighted(outfield, weights, rng);
      const prevYellows = team.yellowCards[culprit.id] ?? 0;

      if (prevYellows >= 1) {
        // Limite realista de expulsões por time na mesma partida
        if (team.sentOffIds.length >= 2) return;
        // Segundo amarelo -> Vermelho! Mantém 1 amarelo + 1 vermelho (não infla contagem de CA).
        team.onPitchIds = team.onPitchIds.filter((id) => id !== culprit.id);
        team.sentOffIds.push(culprit.id);
        if (side === 'home') state.stats.cartoesVermelhosHome++;
        else state.stats.cartoesVermelhosAway++;
        state.ratings[culprit.id] = clamp((state.ratings[culprit.id] ?? 6.3) - 1.4, 4.0, 10.0);

        state.eventos.push({
          id: `ev-red2-${nextMinute}-${culprit.id}`,
          minuto: nextMinute,
          tipo: 'CARTAO_VERMELHO',
          cartaoTipo: 'SEGUNDO_AMARELO',
          clubId: team.clubId,
          playerId: culprit.id,
          playerNome: culprit.nome,
          descricao: options?.isOnlineFriendly
            ? `Expulso! ${culprit.nome} (${team.clubNome}) recebe o segundo cartão amarelo e deixa o amistoso.`
            : `Expulso! ${culprit.nome} (${team.clubNome}) recebe o segundo cartão amarelo (1 jogo de suspensão).`,
        });
      } else {
        team.yellowCards[culprit.id] = 1;
        if (side === 'home') state.stats.cartoesAmarelosHome++;
        else state.stats.cartoesAmarelosAway++;
        state.ratings[culprit.id] = clamp((state.ratings[culprit.id] ?? 6.3) - 0.25, 4.0, 10.0);

        state.eventos.push({
          id: `ev-yel-${nextMinute}-${culprit.id}`,
          minuto: nextMinute,
          tipo: 'CARTAO_AMARELO',
          cartaoTipo: 'AMARELO',
          clubId: team.clubId,
          playerId: culprit.id,
          playerNome: culprit.nome,
          descricao: `Cartão amarelo para ${culprit.nome} (${team.clubNome}) por falta tática no meio-campo.`,
        });
      }
    } else if (cardRoll < 0.1178 && team.sentOffIds.length < 2) {
      // Vermelho Direto (~0.034 por time/jogo) -> 2 jogos de suspensão
      const culprit = outfield[Math.floor(rng() * outfield.length)];
      team.onPitchIds = team.onPitchIds.filter((id) => id !== culprit.id);
      team.sentOffIds.push(culprit.id);
      team.directRedSentOffIds = [...(team.directRedSentOffIds ?? []), culprit.id];
      if (side === 'home') state.stats.cartoesVermelhosHome++;
      else state.stats.cartoesVermelhosAway++;
      state.ratings[culprit.id] = clamp((state.ratings[culprit.id] ?? 6.3) - 1.8, 4.0, 10.0);

      state.eventos.push({
        id: `ev-red-${nextMinute}-${culprit.id}`,
        minuto: nextMinute,
        tipo: 'CARTAO_VERMELHO',
        cartaoTipo: 'VERMELHO_DIRETO',
        clubId: team.clubId,
        playerId: culprit.id,
        playerNome: culprit.nome,
        descricao: options?.isOnlineFriendly
          ? `Cartão vermelho direto! ${culprit.nome} (${team.clubNome}) é expulso do amistoso!`
          : `Cartão vermelho direto! ${culprit.nome} (${team.clubNome}) é expulso e pegará 2 jogos de suspensão!`,
      });
    }
  };
  checkFoulAndCard('home', homePower.foulFactor);
  checkFoulAndCard('away', awayPower.foulFactor);

  // 5. Lesões (maior risco com energia baixa e idade avançada)
  const checkInjury = (side: 'home' | 'away') => {
    const team = state[side];
    const active = team.onPitchIds
      .map((id) => state.playersById[id])
      .filter((p): p is Player => Boolean(p && !team.injuredIds[p.id]));
    if (active.length === 0) return;

    // Risco cresce fortemente com fadiga do time e presença de atletas acima dos 31 anos
    const avgEnergy =
      active.reduce((acc, p) => acc + (state.liveEnergy[p.id] ?? 80), 0) / active.length;
    const avgAge = active.reduce((acc, p) => acc + p.idade, 0) / active.length;
    const fatigueBoost =
      avgEnergy < 45 ? 3.2 : avgEnergy < 58 ? 2.2 : avgEnergy < 70 ? 1.45 : 1.0;
    const ageBoost = avgAge >= 31 ? 1.25 : avgAge >= 29 ? 1.1 : 1.0;
    if (rng() >= 0.0017 * fatigueBoost * ageBoost) return;

    const weights = active.map((p) => {
      const en = state.liveEnergy[p.id] ?? 80;
      const energyW = en < 45 ? 3.8 : en < 60 ? 2.4 : en < 72 ? 1.5 : 1.0;
      const ageW = p.idade >= 34 ? 2.0 : p.idade >= 31 ? 1.45 : p.idade >= 29 ? 1.15 : 1.0;
      const physW = p.atributos.fisico < 65 ? 1.3 : 1.0;
      return energyW * ageW * physW;
    });
    const injuredPlayer = pickWeighted(active, weights, rng);
    const injuredEnergy = state.liveEnergy[injuredPlayer.id] ?? 75;
    const graveProb =
      0.24 + (injuredEnergy < 50 ? 0.16 : 0) + (injuredPlayer.idade >= 32 ? 0.1 : 0);
    const severity: 'LEVE' | 'GRAVE' = rng() < graveProb ? 'GRAVE' : 'LEVE';
    team.injuredIds[injuredPlayer.id] = severity;

    state.eventos.push({
      id: `ev-inj-${nextMinute}-${injuredPlayer.id}`,
      minuto: nextMinute,
      tipo: 'LESAO',
      clubId: team.clubId,
      playerId: injuredPlayer.id,
      playerNome: injuredPlayer.nome,
      gravidadeLesao: severity,
      descricao:
        severity === 'GRAVE'
          ? `Preocupação no ${team.clubNome}: ${injuredPlayer.nome} sente uma lesão mais séria e pede substituição imediata!`
          : `${injuredPlayer.nome} (${team.clubNome}) sente um desconforto muscular em campo.`,
    });

    if (!isSideAiControlled(side)) {
      state.requiresUserAttention = `${injuredPlayer.nome} sofreu lesão ${
        severity === 'GRAVE' ? 'séria' : 'muscular'
      } aos ${nextMinute}'. Considere substituí-lo.`;
    } else {
      state = tryAiAutoSubstitution(state, side, injuredPlayer.id);
    }
  };
  checkInjury('home');
  checkInjury('away');

  // 6. Substituições automáticas da IA (respeitando até 5 trocas em 3 janelas + intervalo livre)
  const checkAiSub = (side: 'home' | 'away') => {
    const team = state[side];
    if (!isSideAiControlled(side)) return;
    if (team.substitutionsUsed >= MAX_SUBSTITUTIONS) return;
    if (nextMinute === 60 || nextMinute === 72 || nextMinute === 82) {
      if (rng() < 0.85) {
        state = tryAiAutoSubstitution(state, side);
        // Possibilidade de troca dupla na mesma janela (como no futebol real)
        if (nextMinute >= 72 && rng() < 0.45) {
          state = tryAiAutoSubstitution(state, side);
        }
      }
    }
  };
  checkAiSub('home');
  checkAiSub('away');

  // Marco de intervalo ao fim do minuto 45
  if (nextMinute === 45) {
    state.eventos.push({
      id: `ev-marco-ht-${state.fixtureId}`,
      minuto: 45,
      tipo: 'MARCO',
      clubId: state.home.clubId,
      playerId: state.home.clubId,
      playerNome: state.home.clubNome,
      descricao: `Fim do 1º tempo! ${state.home.clubNome} ${state.homeGols} x ${state.awayGols} ${state.away.clubNome}. Intervalo livre para ajustes táticos e substituições sem gastar janela.`,
    });
  }

  // 7. Ajuste fino de notas no apito final (90')
  if (nextMinute >= 90) {
    state.finalizado = true;
    const homeWon = state.homeGols > state.awayGols;
    const awayWon = state.awayGols > state.homeGols;
    const homeCleanSheet = state.awayGols === 0;
    const awayCleanSheet = state.homeGols === 0;

    for (const id of [...state.home.onPitchIds, ...state.home.subbedOutIds]) {
      const p = state.playersById[id];
      let delta = homeWon ? 0.35 : awayWon ? -0.25 : 0.05;
      if (homeCleanSheet && p && (p.posicao === 'GOL' || p.posicao === 'ZAG' || p.posicao === 'LAT')) {
        delta += 0.35;
      }
      state.ratings[id] = Math.round(clamp((state.ratings[id] ?? 6.3) + delta, 4.0, 10.0) * 10) / 10;
    }

    for (const id of [...state.away.onPitchIds, ...state.away.subbedOutIds]) {
      const p = state.playersById[id];
      let delta = awayWon ? 0.35 : homeWon ? -0.25 : 0.05;
      if (awayCleanSheet && p && (p.posicao === 'GOL' || p.posicao === 'ZAG' || p.posicao === 'LAT')) {
        delta += 0.35;
      }
      state.ratings[id] = Math.round(clamp((state.ratings[id] ?? 6.3) + delta, 4.0, 10.0) * 10) / 10;
    }

    state.eventos.push({
      id: `ev-marco-ft-${state.fixtureId}`,
      minuto: 90,
      tipo: 'MARCO',
      clubId: state.home.clubId,
      playerId: state.home.clubId,
      playerNome: state.home.clubNome,
      descricao: `Fim de jogo em ${state.estadio}! Placar final: ${state.home.clubNome} ${state.homeGols} x ${state.awayGols} ${state.away.clubNome}.`,
    });

    // Disputa de pênaltis automática em caso de empate no mata-mata (jogo único ou agregado ida/volta)
    if (state.isKnockoutDecider) {
      const totalHome = state.homeGols + (state.firstLegHomeAgg ?? 0);
      const totalAway = state.awayGols + (state.firstLegAwayAgg ?? 0);
      if (totalHome === totalAway) {
        const shootout = simulatePenaltyShootout(homeClubReputation, awayClubReputation);
        state.penaltisHome = shootout.penaltisHome;
        state.penaltisAway = shootout.penaltisAway;
        const winnerTeam = shootout.winnerSide === 'home' ? state.home : state.away;
        state.eventos.push({
          id: `ev-pen-shootout-${state.fixtureId}`,
          minuto: 90,
          tipo: 'PENALTI_DISPUTA',
          clubId: winnerTeam.clubId,
          playerId: winnerTeam.onPitchIds[0] ?? winnerTeam.clubId,
          playerNome: winnerTeam.clubNome,
          descricao: `DISPUTA DE PÊNALTIS! Empate no agregado (${totalHome} x ${totalAway}). ${winnerTeam.clubNome} vence nas penalidades por ${shootout.penaltisHome} x ${shootout.penaltisAway}!`,
        });
      }
    }
  }

  return state;
}

/**
 * Simula uma partida completa (0' -> 90' + pênaltis se mata-mata) instantaneamente.
 */
export function simulateFullMatch(
  fixture: Fixture,
  homeClub: Club,
  awayClub: Club,
  homePlayers: Player[],
  awayPlayers: Player[],
  allFixtures?: Fixture[],
  userClubId?: string,
  difficulty?: GameDifficulty
): LiveMatchState {
  let state = createLiveMatchState(
    fixture,
    homeClub,
    awayClub,
    homePlayers,
    awayPlayers,
    userClubId,
    allFixtures
  );
  state = { ...state, difficulty };
  while (!state.finalizado && state.minuto < 90) {
    state = simulateNextMinute(state, homeClub.reputacao, awayClub.reputacao, userClubId);
  }
  return state;
}

/**
 * Recalcula a tabela oficial de uma competição de pontos corridos a partir de todas as partidas finalizadas.
 * Critérios Brasileirão: Pontos -> Vitórias -> Saldo de Gols -> Gols Pró -> Ordem Alfabética.
 */
export function recalculateStandings(
  clubs: Club[],
  competitionFixtures: Fixture[]
): StandingRow[] {
  const clubMap = new Map(clubs.map((c) => [c.id, c]));
  const rowsMap = new Map<string, StandingRow>();

  for (const club of clubs) {
    rowsMap.set(club.id, {
      clubId: club.id,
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

  const finished = competitionFixtures
    .filter((f) => f.status === 'FINALIZADO' && f.homeGols !== null && f.awayGols !== null)
    .sort((a, b) => a.rodada - b.rodada || a.data.localeCompare(b.data));

  for (const f of finished) {
    const homeRow = rowsMap.get(f.homeClubId);
    const awayRow = rowsMap.get(f.awayClubId);
    if (!homeRow || !awayRow) continue;

    const hg = f.homeGols!;
    const ag = f.awayGols!;

    homeRow.jogos++;
    awayRow.jogos++;
    homeRow.golsPro += hg;
    homeRow.golsContra += ag;
    awayRow.golsPro += ag;
    awayRow.golsContra += hg;

    if (hg > ag) {
      homeRow.vitorias++;
      homeRow.pontos += 3;
      awayRow.derrotas++;
      homeRow.ultimosJogos.push('V');
      awayRow.ultimosJogos.push('D');
    } else if (ag > hg) {
      awayRow.vitorias++;
      awayRow.pontos += 3;
      homeRow.derrotas++;
      homeRow.ultimosJogos.push('D');
      awayRow.ultimosJogos.push('V');
    } else {
      homeRow.empates++;
      awayRow.empates++;
      homeRow.pontos += 1;
      awayRow.pontos += 1;
      homeRow.ultimosJogos.push('E');
      awayRow.ultimosJogos.push('E');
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
    const nameA = clubMap.get(a.clubId)?.nome ?? a.clubId;
    const nameB = clubMap.get(b.clubId)?.nome ?? b.clubId;
    return nameA.localeCompare(nameB, 'pt-BR');
  });

  return sorted.map((row, idx) => ({ ...row, posicao: idx + 1 }));
}

function addDaysISO(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function diffDaysISO(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return 0;
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.max(0, Math.round((toUtc - fromUtc) / 86400000));
}

/**
 * Aplica recuperação natural de energia conforme dias de descanso entre partidas, idade e físico.
 */
export function recoverPlayersForRestDays(
  players: Player[],
  days: number,
  excludeClubIds?: Set<string>
): Player[] {
  if (days <= 0) return players;
  return players.map((p) => {
    if (excludeClubIds?.has(p.clubId)) return p;
    if (p.atributos.energia >= 100) return p;
    const gain = computeRestDayEnergyGain(p, days);
    if (gain <= 0) return p;
    return {
      ...p,
      atributos: {
        ...p.atributos,
        energia: clamp(p.atributos.energia + gain, 15, 100),
      },
    };
  });
}

/**
 * Aplica o resultado da partida do usuário + simula automaticamente todos os demais jogos
 * pendentes até a data da partida (rodada completa da Série A, Série B e/ou Copa),
 * atualizando energia, moral, artilharia, cartões, lesões, suspensões, finanças e tabelas.
 */
export function commitMatchdayToCareer(
  career: CareerSave,
  userMatchResult: LiveMatchState
): CareerSave {
  // Coleta todos os jogos que devem ser resolvidos nesta rodada/data:
  // 1) A partida do usuário (já jogada)
  // 2) Todos os outros jogos agendados da mesma competição e rodada + jogos de outras competições com data <= data do jogo do usuário
  const resultsByFixtureId = new Map<string, LiveMatchState>();
  resultsByFixtureId.set(userMatchResult.fixtureId, userMatchResult);

  const isUserBrasileirao = userMatchResult.competitionId.startsWith('brasileirao-');

  const fixturesToAutoSim = career.temporada.partidas.filter((f) => {
    if (f.id === userMatchResult.fixtureId) return false;
    if (f.status !== 'AGENDADO') return false;
    const sameRound =
      f.competitionId === userMatchResult.competitionId && f.rodada === userMatchResult.rodada;
    const sameLeagueRoundOtherDiv =
      isUserBrasileirao &&
      userMatchResult.rodada >= 1 &&
      f.rodada === userMatchResult.rodada &&
      f.competitionId.startsWith('brasileirao-');
    const dueByDate = f.data <= userMatchResult.data;
    return sameRound || sameLeagueRoundOtherDiv || dueByDate;
  });

  // Ordena cronologicamente para que jogos de ida sejam simulados antes de qualquer volta
  fixturesToAutoSim.sort((a, b) => a.data.localeCompare(b.data) || (a.perna ?? 1) - (b.perna ?? 1));

  // Mantém cópia atualizada de partidas para cálculo de agregado em jogos de volta
  const workingFixtures: Fixture[] = career.temporada.partidas.map((f) =>
    f.id === userMatchResult.fixtureId
      ? {
          ...f,
          homeGols: userMatchResult.homeGols,
          awayGols: userMatchResult.awayGols,
          penaltisHome: userMatchResult.penaltisHome ?? null,
          penaltisAway: userMatchResult.penaltisAway ?? null,
          status: 'FINALIZADO' as const,
        }
      : f
  );

  for (const f of fixturesToAutoSim) {
    const homeResolved = resolveClubWithSquad(f.homeClubId, career);
    const awayResolved = resolveClubWithSquad(f.awayClubId, career);
    if (!homeResolved || !awayResolved) continue;
    const simResult = simulateFullMatch(
      f,
      homeResolved.club,
      awayResolved.club,
      homeResolved.players,
      awayResolved.players,
      workingFixtures
    );
    resultsByFixtureId.set(f.id, simResult);
    const idx = workingFixtures.findIndex((wf) => wf.id === f.id);
    if (idx >= 0) {
      workingFixtures[idx] = {
        ...workingFixtures[idx],
        homeGols: simResult.homeGols,
        awayGols: simResult.awayGols,
        penaltisHome: simResult.penaltisHome ?? null,
        penaltisAway: simResult.penaltisAway ?? null,
        status: 'FINALIZADO',
      };
    }
  }

  // Atualiza partidas
  const updatedFixtures: Fixture[] = career.temporada.partidas.map((f) => {
    const res = resultsByFixtureId.get(f.id);
    if (!res) return f;
    return {
      ...f,
      homeGols: res.homeGols,
      awayGols: res.awayGols,
      penaltisHome: res.penaltisHome ?? null,
      penaltisAway: res.penaltisAway ?? null,
      status: 'FINALIZADO',
      publico: res.publico,
      renda: res.renda,
      stats: res.stats,
      eventos: res.eventos,
    };
  });

  const compById = new Map(career.temporada.competicoes.map((comp) => [comp.id, comp]));
  const clubById = new Map(career.clubes.map((c) => [c.id, c]));

  // Rastreia clubes que jogaram nesta rodada (competição, data e resultado)
  const clubMatchInfo = new Map<
    string,
    {
      competitionId: string;
      matchDate: string;
      teamResult: 'WIN' | 'DRAW' | 'LOSS';
    }
  >();

  const playerMatchDelta = new Map<
    string,
    {
      competitionId: string;
      matchDate: string;
      played: boolean;
      minutes: number;
      newEnergy: number;
      gols: number;
      assistencias: number;
      amarelos: number;
      vermelhos: number;
      isDirectRed: boolean;
      rating: number;
      rawInjuryType?: 'LEVE' | 'GRAVE';
      suspendedRounds: number;
    }
  >();

  for (const res of resultsByFixtureId.values()) {
    const homeResult: 'WIN' | 'DRAW' | 'LOSS' =
      res.homeGols > res.awayGols ? 'WIN' : res.homeGols < res.awayGols ? 'LOSS' : 'DRAW';
    const awayResult: 'WIN' | 'DRAW' | 'LOSS' =
      res.awayGols > res.homeGols ? 'WIN' : res.awayGols < res.homeGols ? 'LOSS' : 'DRAW';

    clubMatchInfo.set(res.home.clubId, {
      competitionId: res.competitionId,
      matchDate: res.data,
      teamResult: homeResult,
    });
    clubMatchInfo.set(res.away.clubId, {
      competitionId: res.competitionId,
      matchDate: res.data,
      teamResult: awayResult,
    });

    const processSide = (team: LiveTeamState) => {
      const participatedIds = Array.from(
        new Set([...team.onPitchIds, ...team.subbedOutIds, ...team.sentOffIds])
      );

      for (const pid of participatedIds) {
        const mins = res.minutesPlayed[pid] ?? 0;
        if (mins <= 0) continue;

        const goalsScored = res.eventos.filter(
          (e) => (e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI') && e.playerId === pid
        ).length;
        const assistsMade = res.eventos.filter(
          (e) => (e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI') && e.assistPlayerId === pid
        ).length;
        const yellows = team.yellowCards[pid] ?? 0;
        const reds = team.sentOffIds.includes(pid) ? 1 : 0;
        const isDirectRed = (team.directRedSentOffIds ?? []).includes(pid);
        const rawInjuryType = team.injuredIds[pid];

        const rating = res.ratings[pid] ?? 6.3;
        const endingEnergy = clamp(Math.round(res.liveEnergy[pid] ?? 75), 15, 100);
        // Vermelho direto = 2 jogos de suspensão; 2º amarelo = 1 jogo
        const redSuspension = isDirectRed ? 2 : reds > 0 ? 1 : 0;

        playerMatchDelta.set(pid, {
          competitionId: res.competitionId,
          matchDate: res.data,
          played: true,
          minutes: mins,
          newEnergy: endingEnergy,
          gols: goalsScored,
          assistencias: assistsMade,
          amarelos: yellows,
          vermelhos: reds,
          isDirectRed,
          rating,
          rawInjuryType,
          suspendedRounds: redSuspension,
        });
      }
    };

    processSide(res.home);
    processSide(res.away);
  }

  // Métricas médias por clube para cálculo realista de moral (tempo de jogo, papel, salário)
  const clubSquadMetrics = new Map<string, { avgStarterOvr: number; avgSquadSalary: number }>();
  for (const clubId of clubMatchInfo.keys()) {
    const club = clubById.get(clubId);
    const squad = career.jogadores.filter((p) => p.clubId === clubId);
    const starterSet = new Set(club?.tatica.titularesIds ?? []);
    const starters = squad.filter((p) => starterSet.has(p.id));
    const avgStarterOvr =
      starters.length > 0
        ? starters.reduce((s, p) => s + p.overall, 0) / starters.length
        : squad.length > 0
          ? squad.reduce((s, p) => s + p.overall, 0) / squad.length
          : 72;
    const avgSquadSalary =
      squad.length > 0
        ? squad.reduce((s, p) => s + p.salarioMensal, 0) / squad.length
        : 200_000;
    clubSquadMetrics.set(clubId, { avgStarterOvr, avgSquadSalary });
  }

  // Preserva reconstrução retrocompatível de estatísticas por competição em saves antigos
  const needsLegacyBackfill = career.jogadores.some(
    (p) => p.estatisticas.jogos > 0 && !p.estatisticas.porCompeticao
  );
  const legacyCompStatsIndex = needsLegacyBackfill
    ? buildEffectiveCompetitionStatsIndex(career).byPlayerId
    : null;

  // Dias de descanso transcorridos entre dataAtual e a data da partida
  const restDaysBeforeMatch = diffDaysISO(career.temporada.dataAtual, userMatchResult.data);
  const newConditionNews: NewsItem[] = [];

  // Atualiza todos os jogadores
  const updatedPlayers: Player[] = career.jogadores.map((p) => {
    const clubMatch = clubMatchInfo.get(p.clubId);
    if (!clubMatch) {
      if (p.atributos.energia >= 100) return p;
      const idleGain = computeRestDayEnergyGain(p, restDaysBeforeMatch + 1);
      return {
        ...p,
        atributos: {
          ...p.atributos,
          energia: clamp(p.atributos.energia + idleGain, 20, 100),
        },
      };
    }

    const club = clubById.get(p.clubId);
    const metrics = clubSquadMetrics.get(p.clubId) ?? {
      avgStarterOvr: 72,
      avgSquadSalary: 200_000,
    };
    const moraleCtx = club
      ? {
          club,
          avgStarterOvr: metrics.avgStarterOvr,
          avgSquadSalary: metrics.avgSquadSalary,
          seasonYear: career.temporada.ano,
          teamResult: clubMatch.teamResult,
        }
      : null;

    const delta = playerMatchDelta.get(p.id);
    if (!delta) {
      // Jogador não entrou em campo: recupera energia, cumpre 1 rodada de lesão e cumpre suspensão DA competição jogada
      const nextLesao = Math.max(0, p.lesionadoRodadas - 1);
      const servedSusp = serveCompetitionSuspension(p, clubMatch.competitionId);
      const unusedGain = computeRestDayEnergyGain(p, restDaysBeforeMatch + 1) + 4;
      const nextMorale = moraleCtx
        ? computeRealisticMorale(p, moraleCtx, {
            played: false,
            minutes: 0,
            gols: 0,
            assistencias: 0,
            vermelhos: 0,
            rating: 6.5,
            injuredThisMatch: false,
          })
        : p.atributos.moral;

      return {
        ...p,
        lesionadoRodadas: nextLesao,
        lesaoGravidade: nextLesao > 0 ? p.lesaoGravidade : undefined,
        lesaoDescricao: nextLesao > 0 ? p.lesaoDescricao : undefined,
        lesaoRetornoData: nextLesao > 0 ? p.lesaoRetornoData : undefined,
        suspensoRodadas: servedSusp.suspensoRodadas,
        suspensoPorCompeticao: servedSusp.suspensoPorCompeticao,
        atributos: {
          ...p.atributos,
          energia: clamp(p.atributos.energia + unusedGain, 20, 100),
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
        minutes: delta.minutes,
      },
      legacyCompStatsIndex?.get(p.id)
    );

    const newBanRounds = Math.max(delta.suspendedRounds, yellowSuspension);
    const updatedSusp = applyCompetitionSuspension(p, delta.competitionId, newBanRounds);

    // Detalhes clínicos de lesão (gravidade + descrição + previsão de retorno)
    let nextLesao = p.lesionadoRodadas;
    let nextLesaoGravidade = p.lesaoGravidade;
    let nextLesaoDescricao = p.lesaoDescricao;
    let nextLesaoRetornoData = p.lesaoRetornoData;

    if (delta.rawInjuryType) {
      const details = generateInjuryDetails(delta.rawInjuryType, p, delta.newEnergy, delta.matchDate);
      if (details.rodadas >= nextLesao) {
        nextLesao = details.rodadas;
        nextLesaoGravidade = details.gravidade;
        nextLesaoDescricao = details.descricao;
        nextLesaoRetornoData = details.retornoData;
      }

      if (p.clubId === career.clubIdUsuario) {
        const gravLabel =
          details.gravidade === 'GRAVE'
            ? 'Lesão grave'
            : details.gravidade === 'MODERADA'
              ? 'Lesão moderada'
              : 'Lesão leve';
        newConditionNews.push({
          id: `news-inj-${p.id}-${delta.matchDate}-${Date.now()}`,
          eventKey: `injury:${p.id}:${delta.matchDate}`,
          data: delta.matchDate,
          tipo: 'LESAO',
          titulo: `Departamento Médico: ${p.nome} sofre ${details.descricao.toLowerCase()}`,
          resumo: `${gravLabel} diagnosticada após a partida. Desfalque estimado em ${details.rodadas} jogo(s) (retorno previsto para ${formatDateBR(details.retornoData)}).`,
          playerId: p.id,
          clubId: p.clubId,
        });
      }
    }

    if (newBanRounds > 0 && p.clubId === career.clubIdUsuario) {
      const compName = compById.get(delta.competitionId)?.nomeCurto ?? 'competição';
      const reason = delta.isDirectRed
        ? 'expulsão direta'
        : delta.vermelhos > 0
          ? 'expulsão por 2º cartão amarelo'
          : 'acúmulo de 3 cartões amarelos';
      newConditionNews.push({
        id: `news-susp-${p.id}-${delta.matchDate}-${Date.now()}`,
        eventKey: `suspension:${p.id}:${delta.competitionId}:${delta.matchDate}`,
        data: delta.matchDate,
        tipo: 'SUSPENSAO',
        titulo: `Suspensão: ${p.nome} fora na ${compName}`,
        resumo: `Suspenso automaticamente por ${newBanRounds} jogo(s) na ${compName} por ${reason}.`,
        playerId: p.id,
        clubId: p.clubId,
      });
    }

    // Energia pós-jogo via fonte única de verdade (mesmo cálculo exibido no Relatório Pós-Jogo)
    const finalEnergy = computePostMatchPlayerEnergy(p, delta.newEnergy, restDaysBeforeMatch);

    const nextMorale = moraleCtx
      ? computeRealisticMorale(p, moraleCtx, {
          played: true,
          minutes: delta.minutes,
          gols: delta.gols,
          assistencias: delta.assistencias,
          vermelhos: delta.vermelhos,
          rating: delta.rating,
          injuredThisMatch: Boolean(delta.rawInjuryType),
        })
      : p.atributos.moral;

    return {
      ...p,
      lesionadoRodadas: nextLesao,
      lesaoGravidade: nextLesao > 0 ? nextLesaoGravidade : undefined,
      lesaoDescricao: nextLesao > 0 ? nextLesaoDescricao : undefined,
      lesaoRetornoData: nextLesao > 0 ? nextLesaoRetornoData : undefined,
      suspensoRodadas: updatedSusp.suspensoRodadas,
      suspensoPorCompeticao: updatedSusp.suspensoPorCompeticao,
      atributos: {
        ...p.atributos,
        energia: finalEnergy,
        moral: nextMorale,
      },
      estatisticas,
    };
  });

  // Atualiza bilheteria líquida dos mandantes, custos de viagem dos visitantes e extrato do usuário
  const cashDeltaByClub = new Map<string, number>();
  const newTransactions = [...career.financasHistorico];

  for (const res of resultsByFixtureId.values()) {
    // 1. Bilheteria líquida do mandante
    cashDeltaByClub.set(
      res.home.clubId,
      (cashDeltaByClub.get(res.home.clubId) ?? 0) + res.renda
    );
    if (res.home.clubId === career.clubIdUsuario) {
      newTransactions.push({
        id: `tx-gate-${res.fixtureId}-${Date.now()}`,
        data: res.data,
        descricao: `Bilheteria líquida vs ${res.away.clubNome} (${res.publico.toLocaleString('pt-BR')} pagantes)`,
        categoria: 'BILHETERIA',
        valor: res.renda,
      });
    }

    // 2. Custo de viagem e logística do visitante (jogo fora de casa)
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
        if (res.away.clubId === career.clubIdUsuario) {
          const compLabel = comp?.nomeCurto ? ` · ${comp.nomeCurto}` : '';
          newTransactions.push({
            id: `tx-travel-${res.fixtureId}-${Date.now()}`,
            data: res.data,
            descricao: `Viagem e logística — fora vs ${res.home.clubNome}${compLabel}`,
            categoria: 'OPERACIONAL',
            valor: -travelCost,
          });
        }
      }
    }
  }

  // Atualiza clubes (caixa + tática do usuário caso ele tenha alterado na partida)
  const updatedClubs: Club[] = career.clubes.map((c) => {
    const matchCashDelta = cashDeltaByClub.get(c.id) ?? 0;
    let nextTatica = c.tatica;

    if (c.id === career.clubIdUsuario) {
      const userSide =
        userMatchResult.home.clubId === c.id
          ? userMatchResult.home
          : userMatchResult.away.clubId === c.id
            ? userMatchResult.away
            : null;
      if (userSide) {
        nextTatica = {
          ...c.tatica,
          formacao: userSide.tatica.formacao,
          mentalidade: userSide.tatica.mentalidade,
          estiloPasse: userSide.tatica.estiloPasse,
          marcacao: userSide.tatica.marcacao,
        };
      }
    }

    return {
      ...c,
      orcamentoAtual: c.orcamentoAtual + matchCashDelta,
      tatica: nextTatica,
    };
  });

  // Recalcula classificações de todas as ligas e atualiza rodada atual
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

  // Escala automaticamente substitutos apenas para clubes da IA;
  // no clube do usuário, o treinador vê os alertas no Elenco & Tática e decide a rotação.
  const healedClubs: Club[] = updatedClubs.map((c) => {
    if (c.id === career.clubIdUsuario) return c;
    const squad = updatedPlayers.filter((p) => p.clubId === c.id);
    const { tactics } = autoReplaceUnavailableStarters(c, squad);
    return { ...c, tatica: tactics };
  });

  // Avança data atual para 1 dia após o jogo disputado
  const nextDate = addDaysISO(userMatchResult.data, 1);

  // Gera notícias variadas estritamente baseadas nos fatos reais simulados na rodada
  const updatedUserClub = healedClubs.find((c) => c.id === career.clubIdUsuario);
  const updatedUserFixture = updatedFixtures.find((f) => f.id === userMatchResult.fixtureId);
  let postMatchVariedNews: NewsItem[] = [];
  if (updatedUserClub && updatedUserFixture) {
    const prevGoalsMap = new Map<string, number>();
    for (const p of career.jogadores) {
      prevGoalsMap.set(p.id, p.estatisticas.gols);
    }
    const userLeagueComp = career.temporada.competicoes.find(
      (c) => c.tipo === 'LEAGUE' && c.divisao === updatedUserClub.divisao
    );
    const previousLeagueLeaderId = userLeagueComp
      ? career.temporada.classificacoes[userLeagueComp.id]?.[0]?.clubId
      : undefined;

    const roundFixtureIds = new Set(resultsByFixtureId.keys());
    const roundFixtures = updatedFixtures.filter((f) => roundFixtureIds.has(f.id));
    const playerClubById = new Map(updatedPlayers.map((p) => [p.id, p.clubId]));
    const playerMatchStats = new Map<
      string,
      {
        clubId: string;
        competitionId: string;
        gols: number;
        assistencias: number;
        rating: number;
        minutes: number;
      }
    >();
    for (const [pid, d] of playerMatchDelta.entries()) {
      playerMatchStats.set(pid, {
        clubId: playerClubById.get(pid) ?? '',
        competitionId: d.competitionId,
        gols: d.gols,
        assistencias: d.assistencias,
        rating: d.rating,
        minutes: d.minutes,
      });
    }

    postMatchVariedNews = buildPostMatchVariedNews({
      userClub: updatedUserClub,
      userFixture: updatedUserFixture,
      roundFixtures,
      allUpdatedFixtures: updatedFixtures,
      updatedClubs: healedClubs,
      updatedPlayers,
      updatedStandings,
      competitions: updatedCompetitions,
      playerMatchStats,
      previousSeasonGoalsByPlayer: prevGoalsMap,
      previousLeagueLeaderId,
    });
  }

  const allMatchNews = [...newConditionNews, ...postMatchVariedNews];
  const mergedNews =
    allMatchNews.length > 0
      ? upsertNewsItems(career.noticias, allMatchNews, 60)
      : career.noticias;

  const preAdvanceCareer: CareerSave = {
    ...career,
    atualizadoEm: new Date().toISOString(),
    clubes: healedClubs,
    jogadores: updatedPlayers,
    financasHistorico: newTransactions,
    noticias: mergedNews,
    temporada: {
      ...career.temporada,
      dataAtual: nextDate > career.temporada.dataAtual ? nextDate : career.temporada.dataAtual,
      rodadaAtualSerieA: nextRodadaA,
      rodadaAtualSerieB: nextRodadaB,
      competicoes: updatedCompetitions,
      partidas: updatedFixtures,
      classificacoes: updatedStandings,
    },
  };

  // Avança fases de mata-mata, processa janelas de transferências, treino semanal e avaliação da diretoria
  const afterTournaments = advanceAllTournaments(preAdvanceCareer);
  const afterMarket = processMarketInterestTick(
    afterTournaments,
    afterTournaments.temporada.dataAtual
  );
  let afterDev = processWeeklyDevelopmentTick(afterMarket, afterMarket.temporada.dataAtual);
  const closedMonth = afterDev.financasEstado?.ultimoMesFechado;
  if (closedMonth && closedMonth !== afterDev.diretoria?.ultimoMesFinanceiroAvaliado) {
    afterDev = processBoardMonthlyFinanceTick(
      afterDev,
      closedMonth,
      afterDev.temporada.dataAtual
    );
  }
  const latestUserFixture = afterDev.temporada.partidas.find(
    (f) => f.id === userMatchResult.fixtureId
  );
  if (latestUserFixture) {
    afterDev = processBoardPostMatchTick(afterDev, latestUserFixture);
  }
  return afterDev;
}

/**
 * Fonte única de verdade para energia pós-jogo de um atleta que atuou na partida.
 * Utilizada tanto no Relatório Pós-Jogo quanto na gravação definitiva em commitMatchdayToCareer.
 */
export function computePostMatchPlayerEnergy(
  player: Player,
  matchEndingEnergy: number,
  restDaysBeforeMatch: number
): number {
  const drainDuringMatch = Math.max(0, player.atributos.energia - matchEndingEnergy);
  const effectivePreMatchEnergy = clamp(
    player.atributos.energia + computeRestDayEnergyGain(player, restDaysBeforeMatch),
    15,
    100
  );
  const postMatchEnergy = clamp(effectivePreMatchEnergy - drainDuringMatch, 15, 100);
  const overnightGain = Math.min(3, Math.round(computeRestDayEnergyGain(player, 1) * 0.5));
  return clamp(postMatchEnergy + overnightGain, 15, 100);
}

export interface PostMatchPlayerImpact {
  player: Player;
  clubId: string;
  clubNome: string;
  clubSigla: string;
  rating: number;
  minutes: number;
  gols: number;
  assistencias: number;
  amarelos: number;
  vermelhos: number;
  injured?: 'LEVE' | 'GRAVE';
  sentOff: boolean;
  cameOffBench: boolean;
  subbedOut: boolean;
  beforeEnergy: number;
  afterEnergy: number;
  energyDelta: number;
  beforeMorale: number;
  afterMorale: number;
  moraleDelta: number;
  newSuspensionRounds: number;
}

export interface PostMatchReport {
  mvp: {
    player: Player;
    clubId: string;
    clubNome: string;
    clubSigla: string;
    rating: number;
    gols: number;
    assistencias: number;
    minutes: number;
    isUserClub: boolean;
  } | null;
  userResult: 'WIN' | 'DRAW' | 'LOSS';
  userPlayers: PostMatchPlayerImpact[];
  avgEnergyBefore: number;
  avgEnergyAfter: number;
  avgEnergyDelta: number;
  avgMoraleBefore: number;
  avgMoraleAfter: number;
  avgMoraleDelta: number;
  substitutionsUsed: number;
  maxSubstitutions: number;
  subWindowsUsed: number;
  maxSubWindows: number;
  substitutionsList: Array<{ minute: number; inName: string; outName: string }>;
  tacticalChangesList: Array<{ minute: number; description: string }>;
  newInjuries: Array<{ playerName: string; severity: 'LEVE' | 'GRAVE' }>;
  newSuspensions: Array<{ playerName: string; rounds: number; reason: string }>;
}

/**
 * Monta o Relatório Pós-Jogo completo com fonte única de verdade para notas, MVP,
 * decisões do treinador e impacto real em energia e moral (idêntico ao aplicado ao avançar a rodada).
 */
export function buildPostMatchReport(
  liveMatch: LiveMatchState,
  career: CareerSave,
  userClubId: string
): PostMatchReport {
  const userSide: 'home' | 'away' = liveMatch.home.clubId === userClubId ? 'home' : 'away';
  const userTeam = liveMatch[userSide];
  const userGoals = userSide === 'home' ? liveMatch.homeGols : liveMatch.awayGols;
  const oppGoals = userSide === 'home' ? liveMatch.awayGols : liveMatch.homeGols;
  const userResult: 'WIN' | 'DRAW' | 'LOSS' =
    userGoals > oppGoals ? 'WIN' : userGoals < oppGoals ? 'LOSS' : 'DRAW';

  // 1. Melhor em Campo (MVP) entre os dois times
  const allCandidates: Array<{
    player: Player;
    clubId: string;
    clubNome: string;
    clubSigla: string;
    rating: number;
    gols: number;
    assistencias: number;
    minutes: number;
    isUserClub: boolean;
  }> = [];

  for (const team of [liveMatch.home, liveMatch.away]) {
    const ids = Array.from(new Set([...team.onPitchIds, ...team.subbedOutIds, ...team.sentOffIds]));
    for (const id of ids) {
      const p = liveMatch.playersById[id];
      const mins = liveMatch.minutesPlayed[id] ?? 0;
      if (!p || mins <= 0) continue;
      const gols = liveMatch.eventos.filter(
        (e) => (e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI') && e.playerId === id
      ).length;
      const assistencias = liveMatch.eventos.filter(
        (e) => (e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI') && e.assistPlayerId === id
      ).length;
      allCandidates.push({
        player: p,
        clubId: team.clubId,
        clubNome: team.clubNome,
        clubSigla: team.clubSigla,
        rating: liveMatch.ratings[id] ?? 6.3,
        gols,
        assistencias,
        minutes: mins,
        isUserClub: team.clubId === userClubId,
      });
    }
  }

  allCandidates.sort((a, b) => {
    if (b.rating !== a.rating) return b.rating - a.rating;
    if (b.gols !== a.gols) return b.gols - a.gols;
    if (b.assistencias !== a.assistencias) return b.assistencias - a.assistencias;
    return b.minutes - a.minutes;
  });
  const mvp = allCandidates[0] ?? null;

  // 2. Contexto de moral/energia idêntico ao commitMatchdayToCareer
  const userClub = career.clubes.find((c) => c.id === userClubId);
  const careerSquad = career.jogadores.filter((p) => p.clubId === userClubId);
  const careerPlayerById = new Map(careerSquad.map((p) => [p.id, p]));
  const starterSet = new Set(userClub?.tatica.titularesIds ?? []);
  const starters = careerSquad.filter((p) => starterSet.has(p.id));
  const avgStarterOvr =
    starters.length > 0
      ? starters.reduce((s, p) => s + p.overall, 0) / starters.length
      : careerSquad.length > 0
        ? careerSquad.reduce((s, p) => s + p.overall, 0) / careerSquad.length
        : 72;
  const avgSquadSalary =
    careerSquad.length > 0
      ? careerSquad.reduce((s, p) => s + p.salarioMensal, 0) / careerSquad.length
      : 200_000;

  const restDaysBeforeMatch = diffDaysISO(career.temporada.dataAtual, liveMatch.data);
  const moraleCtx = userClub
    ? {
        club: userClub,
        avgStarterOvr,
        avgSquadSalary,
        seasonYear: career.temporada.ano,
        teamResult: userResult,
      }
    : null;

  const subbedInIds = new Set(
    liveMatch.eventos
      .filter((e) => e.tipo === 'SUBSTITUICAO' && e.clubId === userClubId)
      .map((e) => e.playerId)
  );

  const needsLegacyBackfill = careerSquad.some(
    (p) => p.estatisticas.jogos > 0 && !p.estatisticas.porCompeticao
  );
  const legacyCompStatsIndex = needsLegacyBackfill
    ? buildEffectiveCompetitionStatsIndex(career).byPlayerId
    : null;

  const userParticipantIds = Array.from(
    new Set([...userTeam.onPitchIds, ...userTeam.subbedOutIds, ...userTeam.sentOffIds])
  );

  const newInjuries: Array<{ playerName: string; severity: 'LEVE' | 'GRAVE' }> = [];
  const newSuspensions: Array<{ playerName: string; rounds: number; reason: string }> = [];

  const userPlayers: PostMatchPlayerImpact[] = userParticipantIds
    .map((id): PostMatchPlayerImpact | null => {
      const basePlayer = careerPlayerById.get(id) ?? liveMatch.playersById[id];
      if (!basePlayer) return null;
      const minutes = liveMatch.minutesPlayed[id] ?? 0;
      const rating = liveMatch.ratings[id] ?? 6.3;
      const gols = liveMatch.eventos.filter(
        (e) => (e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI') && e.playerId === id
      ).length;
      const assistencias = liveMatch.eventos.filter(
        (e) => (e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI') && e.assistPlayerId === id
      ).length;
      const amarelos = userTeam.yellowCards[id] ?? 0;
      const vermelhos = userTeam.sentOffIds.includes(id) ? 1 : 0;
      const isDirectRed = (userTeam.directRedSentOffIds ?? []).includes(id);
      const injured = userTeam.injuredIds[id];
      const matchEndingEnergy = clamp(Math.round(liveMatch.liveEnergy[id] ?? 75), 15, 100);

      const beforeEnergy = basePlayer.atributos.energia;
      const afterEnergy =
        minutes > 0
          ? computePostMatchPlayerEnergy(basePlayer, matchEndingEnergy, restDaysBeforeMatch)
          : beforeEnergy;

      const beforeMorale = basePlayer.atributos.moral;
      const afterMorale = moraleCtx
        ? computeRealisticMorale(basePlayer, moraleCtx, {
            played: minutes > 0,
            minutes,
            gols,
            assistencias,
            vermelhos,
            rating,
            injuredThisMatch: Boolean(injured),
          })
        : beforeMorale;

      const { yellowSuspension } = applyMatchToPlayerStats(
        basePlayer.estatisticas,
        liveMatch.competitionId,
        { gols, assistencias, amarelos, vermelhos, rating },
        legacyCompStatsIndex?.get(id)
      );
      const redSuspension = isDirectRed ? 2 : vermelhos > 0 ? 1 : 0;
      const newSuspensionRounds = Math.max(redSuspension, yellowSuspension);

      if (injured) {
        newInjuries.push({ playerName: basePlayer.nome, severity: injured });
      }
      if (newSuspensionRounds > 0) {
        newSuspensions.push({
          playerName: basePlayer.nome,
          rounds: newSuspensionRounds,
          reason: isDirectRed
            ? 'vermelho direto'
            : vermelhos > 0
              ? '2º cartão amarelo'
              : '3º amarelo acumulado',
        });
      }

      return {
        player: basePlayer,
        clubId: userTeam.clubId,
        clubNome: userTeam.clubNome,
        clubSigla: userTeam.clubSigla,
        rating,
        minutes,
        gols,
        assistencias,
        amarelos,
        vermelhos,
        injured,
        sentOff: vermelhos > 0,
        cameOffBench: subbedInIds.has(id),
        subbedOut: userTeam.subbedOutIds.includes(id),
        beforeEnergy,
        afterEnergy,
        energyDelta: afterEnergy - beforeEnergy,
        beforeMorale,
        afterMorale,
        moraleDelta: afterMorale - beforeMorale,
        newSuspensionRounds,
      };
    })
    .filter((item): item is PostMatchPlayerImpact => Boolean(item))
    .sort((a, b) => b.rating - a.rating || b.minutes - a.minutes);

  const count = Math.max(1, userPlayers.length);
  const avgEnergyBefore = Math.round(
    userPlayers.reduce((sum, p) => sum + p.beforeEnergy, 0) / count
  );
  const avgEnergyAfter = Math.round(
    userPlayers.reduce((sum, p) => sum + p.afterEnergy, 0) / count
  );
  const avgMoraleBefore = Math.round(
    userPlayers.reduce((sum, p) => sum + p.beforeMorale, 0) / count
  );
  const avgMoraleAfter = Math.round(
    userPlayers.reduce((sum, p) => sum + p.afterMorale, 0) / count
  );

  const substitutionsList = liveMatch.eventos
    .filter((e) => e.tipo === 'SUBSTITUICAO' && e.clubId === userClubId)
    .map((e) => ({
      minute: e.minuto,
      inName: e.playerNome,
      outName: e.subOutPlayerNome ?? 'Titular',
    }));

  const tacticalChangesList = liveMatch.eventos
    .filter((e) => e.tipo === 'TATICA' && e.clubId === userClubId)
    .map((e) => ({
      minute: e.minuto,
      description: e.descricao,
    }));

  return {
    mvp,
    userResult,
    userPlayers,
    avgEnergyBefore,
    avgEnergyAfter,
    avgEnergyDelta: avgEnergyAfter - avgEnergyBefore,
    avgMoraleBefore,
    avgMoraleAfter,
    avgMoraleDelta: avgMoraleAfter - avgMoraleBefore,
    substitutionsUsed: userTeam.substitutionsUsed,
    maxSubstitutions: MAX_SUBSTITUTIONS,
    subWindowsUsed: userTeam.subWindowsUsed ?? 0,
    maxSubWindows: MAX_SUB_WINDOWS,
    substitutionsList,
    tacticalChangesList,
    newInjuries,
    newSuspensions,
  };
}
