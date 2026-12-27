import {
  CareerSave,
  Club,
  ClubTactics,
  Fixture,
  FormationId,
  GameDifficulty,
  MatchEvent,
  MatchStats,
  Mentality,
  PassingStyle,
  Player,
  PlayerPosition,
  PressingStyle,
  StandingRow,
} from '../types';
import {
  FORMATION_SLOTS,
  MAX_BENCH_SIZE,
  autoReplaceUnavailableStarters,
  selectBestBench,
  selectBestStartingXI,
} from './squadGenerator';
import { resolveClubWithSquad } from './clubResolver';
import {
  advanceAllTournaments,
  getAggregateBeforeSecondLeg,
  simulatePenaltyShootout,
} from './tournamentEngine';
import { processMarketInterestTick } from './transferWindow';

export const MAX_SUBSTITUTIONS = 5;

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

interface TeamPowerProfile {
  attack: number;
  midfield: number;
  defense: number;
  goalkeeper: number;
  overall: number;
  foulFactor: number;
  staminaDrainFactor: number;
  possessionWeight: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function pickWeighted<T>(items: T[], weights: number[]): T {
  const total = weights.reduce((acc, w) => acc + Math.max(0.01, w), 0);
  let roll = Math.random() * total;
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
  if (energia >= 70) return 1.0;
  if (energia >= 50) return 0.94 + ((energia - 50) / 20) * 0.06;
  if (energia >= 30) return 0.84 + ((energia - 30) / 20) * 0.10;
  return 0.74;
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

  // Modificadores de Mentalidade
  let possessionMult = 1.0;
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
    staminaDrainFactor = 0.78;
  } else if (team.tatica.marcacao === 'Pressão Alta') {
    attack *= 1.05;
    midfield *= 1.05;
    defense *= 1.03;
    foulFactor = 1.38;
    staminaDrainFactor = 1.18;
    possessionMult *= 1.05;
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
  enforceAvailableOnly: boolean
): { onPitchIds: string[]; benchIds: string[] } {
  const playerMap = new Map(clubPlayers.map((p) => [p.id, p]));
  const isAvailable = (p: Player) => p.lesionadoRodadas === 0 && p.suspensoRodadas === 0;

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
    tatica: autoReplaceUnavailableStarters(homeClub, homePlayers).tactics,
  };
  const awayHealed = {
    ...awayClub,
    tatica: autoReplaceUnavailableStarters(awayClub, awayPlayers).tactics,
  };
  const homeLineup = buildValidatedLineup(homeHealed, homePlayers, true);
  const awayLineup = buildValidatedLineup(awayHealed, awayPlayers, true);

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

  // Público e bilheteria estimados conforme reputação e clássico/equilíbrio
  const prestigeFactor = (homeClub.reputacao * 0.65 + awayClub.reputacao * 0.35) / 100;
  const occupancy = clamp(0.32 + prestigeFactor * 0.56 + (Math.random() * 0.14 - 0.05), 0.25, 0.98);
  const publico = Math.round(homeClub.capacidade * occupancy);
  const ticketAvg = homeClub.divisao === 'A' ? 68 : 42;
  const renda = publico * ticketAvg;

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
 * Executa uma substituição durante a partida (até 5 substituições por equipe).
 */
export function makeLiveSubstitution(
  state: LiveMatchState,
  side: 'home' | 'away',
  outPlayerId: string,
  inPlayerId: string
): LiveMatchState {
  const team = state[side];
  if (team.substitutionsUsed >= MAX_SUBSTITUTIONS) return state;
  if (!team.onPitchIds.includes(outPlayerId) || !team.benchIds.includes(inPlayerId)) return state;

  const outPlayer = state.playersById[outPlayerId];
  const inPlayer = state.playersById[inPlayerId];
  if (!outPlayer || !inPlayer) return state;

  const newOnPitch = team.onPitchIds.map((id) => (id === outPlayerId ? inPlayerId : id));
  const newBench = team.benchIds.filter((id) => id !== inPlayerId);
  const subEvent: MatchEvent = {
    id: `ev-sub-${state.minuto}-${outPlayerId}-${inPlayerId}`,
    minuto: Math.max(1, state.minuto),
    tipo: 'SUBSTITUICAO',
    clubId: team.clubId,
    playerId: inPlayer.id,
    playerNome: inPlayer.nome,
    subOutPlayerId: outPlayer.id,
    subOutPlayerNome: outPlayer.nome,
    descricao: `Substituição no ${team.clubNome}: entra ${inPlayer.nome} (${inPlayer.posicao}) no lugar de ${outPlayer.nome}.`,
  };

  const updatedTeam: LiveTeamState = {
    ...team,
    onPitchIds: newOnPitch,
    benchIds: newBench,
    subbedOutIds: [...team.subbedOutIds, outPlayerId],
    substitutionsUsed: team.substitutionsUsed + 1,
  };

  return {
    ...state,
    [side]: updatedTeam,
    eventos: [...state.eventos, subEvent],
    requiresUserAttention: null,
  };
}

/**
 * Atualiza a tática de um time durante a partida ao vivo.
 */
export function updateLiveTactics(
  state: LiveMatchState,
  side: 'home' | 'away',
  patch: Partial<LiveTeamState['tatica']>
): LiveMatchState {
  return {
    ...state,
    [side]: {
      ...state[side],
      tatica: {
        ...state[side].tatica,
        ...patch,
      },
    },
  };
}

function tryAiAutoSubstitution(
  state: LiveMatchState,
  side: 'home' | 'away',
  forcedPlayerId?: string
): LiveMatchState {
  const team = state[side];
  if (team.substitutionsUsed >= MAX_SUBSTITUTIONS || team.benchIds.length === 0) return state;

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
  userClubId?: string
): LiveMatchState {
  if (prevState.finalizado || prevState.minuto >= 90) {
    return { ...prevState, finalizado: true };
  }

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

  // 1. Atualiza minutos jogados e desgaste de energia por minuto
  const drainForSide = (team: LiveTeamState, drainFactor: number) => {
    for (const id of team.onPitchIds) {
      state.minutesPlayed[id] = (state.minutesPlayed[id] ?? 0) + 1;
      const p = state.playersById[id];
      if (!p) continue;
      // Goleiro gasta bem menos energia; físico alto reduz desgaste (rebalanceado para calendário brasileiro)
      const posFactor = p.posicao === 'GOL' ? 0.24 : p.posicao === 'ZAG' ? 0.84 : 1.0;
      const staminaResist = 1.20 - (p.atributos.fisico / 100) * 0.52; // 0.68 a 1.20
      const drain = 0.145 * posFactor * staminaResist * drainFactor;
      state.liveEnergy[id] = clamp((state.liveEnergy[id] ?? p.atributos.energia) - drain, 18, 100);
    }
  };
  drainForSide(state.home, homePower.staminaDrainFactor);
  drainForSide(state.away, awayPower.staminaDrainFactor);

  // 2. Posse de bola ponderada no minuto
  const noiseH = 0.88 + Math.random() * 0.24;
  const noiseA = 0.88 + Math.random() * 0.24;
  state.possessionPointsHome += homePower.possessionWeight * noiseH;
  state.possessionPointsAway += awayPower.possessionWeight * noiseA;
  const totalPoss = state.possessionPointsHome + state.possessionPointsAway;
  state.stats.posseHome = clamp(Math.round((state.possessionPointsHome / totalPoss) * 100), 25, 75);
  state.stats.posseAway = 100 - state.stats.posseHome;

  // 3. Simulação de jogada ofensiva / finalização (~26% de chance por minuto de ocorrer lance de ataque)
  const attackChance = 0.265;
  if (Math.random() < attackChance) {
    const homeShare = homePower.attack / (homePower.attack + awayPower.attack);
    const attackingSide: 'home' | 'away' = Math.random() < homeShare ? 'home' : 'away';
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
      const shooter = pickWeighted(attackers, shooterWeights);

      // Incrementa finalização
      if (attackingSide === 'home') state.stats.finalizacoesHome++;
      else state.stats.finalizacoesAway++;

      // Chance de ir no alvo (base ~38%, ajustado por ataque vs defesa)
      const qualityDiff = (atkPower.attack - defPower.defense) / 120;
      const onTargetProb = clamp(0.37 + qualityDiff + (shooter.atributos.ataque - 68) / 260, 0.20, 0.62);

      if (Math.random() < onTargetProb) {
        if (attackingSide === 'home') state.stats.chutesNoAlvoHome++;
        else state.stats.chutesNoAlvoAway++;

        // Goleiro adversário
        const defGk =
          defTeam.onPitchIds
            .map((id) => state.playersById[id])
            .find((p) => p?.posicao === 'GOL') ??
          state.playersById[defTeam.onPitchIds[0]];

        // Chance de gol quando vai no alvo (~27% base -> ~2.4 a 2.7 gols por jogo em média)
        const gkFactor = (defPower.goalkeeper - 70) / 240;
        const goalProb = clamp(0.275 + qualityDiff * 0.7 - gkFactor, 0.12, 0.44);

        if (Math.random() < goalProb) {
          // GOL!
          const isPenalty = Math.random() < 0.09;
          const isOwnGoal = !isPenalty && Math.random() < 0.03;

          if (attackingSide === 'home') state.homeGols++;
          else state.awayGols++;

          if (isOwnGoal && defTeam.onPitchIds.length > 1) {
            const defenders = defTeam.onPitchIds
              .map((id) => state.playersById[id])
              .filter((p): p is Player => Boolean(p && p.posicao !== 'GOL'));
            const unlucky = defenders[Math.floor(Math.random() * defenders.length)] ?? shooter;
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
            // Assistente (72% dos gols de bola rolando têm assistência)
            let assister: Player | undefined;
            if (!isPenalty && Math.random() < 0.74) {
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
                assister = pickWeighted(possibleAssisters, assistWeights);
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
          if (Math.random() < 0.42) {
            if (attackingSide === 'home') state.stats.escanteiosHome++;
            else state.stats.escanteiosAway++;
          }
          if (defGk && Math.random() < 0.26) {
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
      } else if (Math.random() < 0.28) {
        // Desvio para escanteio
        if (attackingSide === 'home') state.stats.escanteiosHome++;
        else state.stats.escanteiosAway++;
      }
    }
  }

  // 4. Faltas e Cartões (Amarelos e Vermelhos)
  const checkFoulAndCard = (side: 'home' | 'away', foulFactor: number) => {
    const foulProb = 0.14 * foulFactor;
    if (Math.random() >= foulProb) return;

    if (side === 'home') state.stats.faltasHome++;
    else state.stats.faltasAway++;

    const team = state[side];
    const outfield = team.onPitchIds
      .map((id) => state.playersById[id])
      .filter((p): p is Player => Boolean(p && p.posicao !== 'GOL'));
    if (outfield.length === 0) return;

    const cardRoll = Math.random();
    if (cardRoll < 0.155) {
      // Cartão Amarelo (ou 2º Amarelo -> Vermelho)
      const weights = outfield.map((p) => (p.posicao === 'ZAG' || p.posicao === 'LAT' ? 2.1 : p.posicao === 'MEI' ? 1.7 : 0.8));
      const culprit = pickWeighted(outfield, weights);
      const prevYellows = team.yellowCards[culprit.id] ?? 0;

      if (prevYellows >= 1) {
        // Segundo amarelo -> Vermelho!
        team.yellowCards[culprit.id] = 2;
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
          descricao: `Expulso! ${culprit.nome} (${team.clubNome}) recebe o segundo cartão amarelo (1 jogo de suspensão).`,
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
    } else if (cardRoll < 0.161) {
      // Vermelho Direto -> 2 jogos de suspensão!
      const culprit = outfield[Math.floor(Math.random() * outfield.length)];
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
        descricao: `Cartão vermelho direto! ${culprit.nome} (${team.clubNome}) é expulso e pegará 2 jogos de suspensão!`,
      });
    }
  };
  checkFoulAndCard('home', homePower.foulFactor);
  checkFoulAndCard('away', awayPower.foulFactor);

  // 5. Lesões leves ou graves (maior risco para atletas com energia baixa)
  const checkInjury = (side: 'home' | 'away') => {
    const team = state[side];
    const active = team.onPitchIds
      .map((id) => state.playersById[id])
      .filter((p): p is Player => Boolean(p && !team.injuredIds[p.id]));
    if (active.length === 0) return;

    // ~14% de chance ao longo de 90 minutos por time (aumenta com cansaço)
    const avgEnergy =
      active.reduce((acc, p) => acc + (state.liveEnergy[p.id] ?? 80), 0) / active.length;
    const fatigueBoost = avgEnergy < 50 ? 1.7 : avgEnergy < 65 ? 1.2 : 1.0;
    if (Math.random() >= 0.0013 * fatigueBoost) return;

    const weights = active.map((p) => {
      const en = state.liveEnergy[p.id] ?? 80;
      return en < 48 ? 2.6 : en < 62 ? 1.6 : 1.0;
    });
    const injuredPlayer = pickWeighted(active, weights);
    const severity: 'LEVE' | 'GRAVE' = Math.random() < 0.72 ? 'LEVE' : 'GRAVE';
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
          ? `Preocupação no ${team.clubNome}: ${injuredPlayer.nome} sente uma lesão grave e pede substituição imediata!`
          : `${injuredPlayer.nome} (${team.clubNome}) sente um desconforto muscular (lesão leve) em campo.`,
    });

    if (team.clubId === userClubId) {
      state.requiresUserAttention = `${injuredPlayer.nome} sofreu lesão ${
        severity === 'GRAVE' ? 'grave' : 'leve'
      } aos ${nextMinute}'. Considere substituí-lo.`;
    } else {
      state = tryAiAutoSubstitution(state, side, injuredPlayer.id);
    }
  };
  checkInjury('home');
  checkInjury('away');

  // 6. Substituições automáticas da IA (entre 58' e 84')
  const checkAiSub = (side: 'home' | 'away') => {
    const team = state[side];
    if (team.clubId === userClubId) return;
    if (team.substitutionsUsed >= MAX_SUBSTITUTIONS) return;
    if (nextMinute === 60 || nextMinute === 68 || nextMinute === 75 || nextMinute === 82) {
      if (Math.random() < 0.8) {
        state = tryAiAutoSubstitution(state, side);
      }
    }
  };
  checkAiSub('home');
  checkAiSub('away');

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
 * Aplica recuperação natural de energia conforme dias de descanso entre partidas (+4.5 energia/dia).
 */
export function recoverPlayersForRestDays(
  players: Player[],
  days: number,
  excludeClubIds?: Set<string>
): Player[] {
  if (days <= 0) return players;
  const gain = Math.round(days * 4.5);
  if (gain <= 0) return players;
  return players.map((p) => {
    if (excludeClubIds?.has(p.clubId)) return p;
    if (p.atributos.energia >= 100) return p;
    return {
      ...p,
      atributos: {
        ...p.atributos,
        energia: clamp(p.atributos.energia + gain, 20, 100),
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

  // Rastreia clubes que jogaram nesta rodada para atualizar recuperação/lesões/suspensões
  const clubsThatPlayed = new Set<string>();
  const playerMatchDelta = new Map<
    string,
    {
      played: boolean;
      newEnergy: number;
      moraleDelta: number;
      gols: number;
      assistencias: number;
      amarelos: number;
      vermelhos: number;
      rating: number;
      injuryRounds: number;
      suspendedRounds: number;
    }
  >();

  for (const res of resultsByFixtureId.values()) {
    clubsThatPlayed.add(res.home.clubId);
    clubsThatPlayed.add(res.away.clubId);

    const processSide = (team: LiveTeamState, teamGols: number, oppGols: number) => {
      const won = teamGols > oppGols;
      const lost = teamGols < oppGols;
      const baseMorale = won ? 4 : lost ? -4 : 1;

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
        const injuryType = team.injuredIds[pid];
        const injuryRounds =
          injuryType === 'GRAVE'
            ? 4 + Math.floor(Math.random() * 5) // 4 a 8 rodadas
            : injuryType === 'LEVE'
              ? 1 + Math.floor(Math.random() * 2) // 1 a 2 rodadas
              : 0;

        const rating = res.ratings[pid] ?? 6.3;
        const moraleDelta =
          baseMorale +
          goalsScored * 3 +
          assistsMade * 2 +
          (rating >= 7.5 ? 2 : rating <= 5.5 ? -2 : 0) -
          reds * 5;

        const endingEnergy = clamp(Math.round(res.liveEnergy[pid] ?? 75), 15, 100);
        // Vermelho direto = 2 jogos de suspensão; 2º amarelo = 1 jogo
        const redSuspension = isDirectRed ? 2 : reds > 0 ? 1 : 0;

        playerMatchDelta.set(pid, {
          played: true,
          newEnergy: endingEnergy,
          moraleDelta,
          gols: goalsScored,
          assistencias: assistsMade,
          amarelos: yellows,
          vermelhos: reds,
          rating,
          injuryRounds,
          suspendedRounds: redSuspension,
        });
      }
    };

    processSide(res.home, res.homeGols, res.awayGols);
    processSide(res.away, res.awayGols, res.homeGols);
  }

  // Calcula dias decorridos desde a última data para recuperação de descanso entre rodadas
  const restDaysBeforeMatch = diffDaysISO(career.temporada.dataAtual, userMatchResult.data);
  const idleClubRecovery = Math.max(5, Math.round((restDaysBeforeMatch + 1) * 4.5));
  const unusedPlayerRecovery = Math.max(28, Math.round((restDaysBeforeMatch + 1) * 6));
  const playedPostMatchRecovery = 4 + Math.min(12, Math.round(restDaysBeforeMatch * 3));

  // Atualiza todos os jogadores
  const updatedPlayers: Player[] = career.jogadores.map((p) => {
    if (!clubsThatPlayed.has(p.clubId)) {
      if (p.atributos.energia >= 100) return p;
      return {
        ...p,
        atributos: {
          ...p.atributos,
          energia: clamp(p.atributos.energia + idleClubRecovery, 20, 100),
        },
      };
    }

    const delta = playerMatchDelta.get(p.id);
    if (!delta) {
      // Jogador não entrou em campo: recupera energia e reduz contadores de lesão/suspensão
      return {
        ...p,
        lesionadoRodadas: Math.max(0, p.lesionadoRodadas - 1),
        suspensoRodadas: Math.max(0, p.suspensoRodadas - 1),
        atributos: {
          ...p.atributos,
          energia: clamp(p.atributos.energia + unusedPlayerRecovery, 20, 100),
        },
      };
    }

    const prevJogos = p.estatisticas.jogos;
    const nextJogos = prevJogos + 1;
    const nextNotaMedia =
      Math.round(
        ((p.estatisticas.notaMedia * prevJogos + delta.rating) / nextJogos) * 100
      ) / 100;

    const prevYellows = p.estatisticas.cartoesAmarelos;
    const prevAccum = p.estatisticas.amarelosAcumulados ?? (prevYellows % 3);
    const nextYellows = prevYellows + delta.amarelos;
    let nextAccum = prevAccum;
    let yellowSuspension = 0;

    // 2º amarelo no mesmo jogo já gera 1 jogo de suspensão (vermelho indireto)
    // Vermelho direto gera 2 jogos de suspensão
    // Cartão amarelo simples acumula; ao chegar no 3º -> 1 jogo de suspensão e zera o contador
    if (delta.amarelos === 1 && delta.vermelhos === 0) {
      const candidateAccum = prevAccum + 1;
      if (candidateAccum >= 3) {
        yellowSuspension = 1;
        nextAccum = 0;
      } else {
        nextAccum = candidateAccum;
      }
    }

    return {
      ...p,
      lesionadoRodadas: Math.max(p.lesionadoRodadas, delta.injuryRounds),
      suspensoRodadas: Math.max(delta.suspendedRounds, yellowSuspension),
      atributos: {
        ...p.atributos,
        energia: clamp(delta.newEnergy + playedPostMatchRecovery, 20, 100),
        moral: clamp(p.atributos.moral + delta.moraleDelta, 15, 100),
      },
      estatisticas: {
        jogos: nextJogos,
        gols: p.estatisticas.gols + delta.gols,
        assistencias: p.estatisticas.assistencias + delta.assistencias,
        cartoesAmarelos: nextYellows,
        cartoesVermelhos: p.estatisticas.cartoesVermelhos + delta.vermelhos,
        notaMedia: nextNotaMedia,
        amarelosAcumulados: nextAccum,
      },
    };
  });

  // Atualiza bilheteria dos clubes mandantes e extrato financeiro do usuário
  const revenueByClub = new Map<string, number>();
  const newTransactions = [...career.financasHistorico];

  for (const res of resultsByFixtureId.values()) {
    revenueByClub.set(res.home.clubId, (revenueByClub.get(res.home.clubId) ?? 0) + res.renda);
    if (res.home.clubId === career.clubIdUsuario) {
      newTransactions.push({
        id: `tx-gate-${res.fixtureId}-${Date.now()}`,
        data: res.data,
        descricao: `Bilheteria vs ${res.away.clubNome} (${res.publico.toLocaleString('pt-BR')} pagantes)`,
        categoria: 'BILHETERIA',
        valor: res.renda,
      });
    }
  }

  // Atualiza clubes (caixa + tática do usuário caso ele tenha alterado na partida)
  const updatedClubs: Club[] = career.clubes.map((c) => {
    const gateIncome = revenueByClub.get(c.id) ?? 0;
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
      orcamentoAtual: c.orcamentoAtual + gateIncome,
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

  // Escala automaticamente substitutos da mesma posição para qualquer titular suspenso/lesionado
  const healedClubs: Club[] = updatedClubs.map((c) => {
    const squad = updatedPlayers.filter((p) => p.clubId === c.id);
    const { tactics } = autoReplaceUnavailableStarters(c, squad);
    return { ...c, tatica: tactics };
  });

  // Avança data atual para 1 dia após o jogo disputado
  const nextDate = addDaysISO(userMatchResult.data, 1);

  const preAdvanceCareer: CareerSave = {
    ...career,
    atualizadoEm: new Date().toISOString(),
    clubes: healedClubs,
    jogadores: updatedPlayers,
    financasHistorico: newTransactions,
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

  // Avança fases de mata-mata e processa janelas de transferências + propostas por jogadores listados
  const afterTournaments = advanceAllTournaments(preAdvanceCareer);
  return processMarketInterestTick(afterTournaments, afterTournaments.temporada.dataAtual);
}
