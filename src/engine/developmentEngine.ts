import type {
  CareerSave,
  Club,
  FinancialTransaction,
  MarketTransferRecord,
  NewsItem,
  Player,
  PlayerAttributeProgress,
  PlayerAttributes,
  PlayerPosition,
  TrainingFocus,
  WeeklyTrainingEvolutionEntry,
  WeeklyTrainingReport,
  YouthProspect,
} from '../types/index.ts';
import { FIRST_NAMES, LAST_NAMES } from '../data/brazilianNames.ts';
import {
  MAX_BENCH_SIZE,
  calculateMarketValue,
  calculateMonthlySalary,
  calculateOverall,
  selectBestBench,
  selectBestStartingXI,
} from './squadGenerator.ts';
import { upsertNewsItems } from './newsFeed.ts';
import { formatCurrencyBRL } from './formatters.ts';
import { getTransferWindowStatus, MIN_USER_SQUAD_SIZE } from './transferWindow.ts';

export interface TrainingFocusProfile {
  id: TrainingFocus;
  label: string;
  curto: string;
  resumo: string;
  energiaSemanalDelta: number;
  moralSemanalDelta: number;
  evolucaoMultiplicador: number;
  atributosAlvo: Array<keyof PlayerAttributeProgress>;
  atributosLabel: string;
}

export const TRAINING_FOCUS_PROFILES: Record<TrainingFocus, TrainingFocusProfile> = {
  FISICO: {
    id: 'FISICO',
    label: 'Treino Físico',
    curto: 'Físico',
    resumo: 'Acelera evolução física e reduz declínio de veteranos, com maior desgaste semanal.',
    energiaSemanalDelta: -5,
    moralSemanalDelta: -1,
    evolucaoMultiplicador: 1.15,
    atributosAlvo: ['fisico'],
    atributosLabel: 'Físico (força e resistência)',
  },
  TECNICO: {
    id: 'TECNICO',
    label: 'Treino Técnico',
    curto: 'Técnico',
    resumo: 'Trabalha finalização, passe e fundamentos de goleiro com carga equilibrada.',
    energiaSemanalDelta: -2,
    moralSemanalDelta: 1,
    evolucaoMultiplicador: 1.2,
    atributosAlvo: ['ataque', 'passe', 'goleiro'],
    atributosLabel: 'Ataque, Passe e Goleiro',
  },
  TATICO: {
    id: 'TATICO',
    label: 'Treino Tático',
    curto: 'Tático',
    resumo: 'Aperfeiçoa marcação, posicionamento defensivo e leitura de passe do elenco.',
    energiaSemanalDelta: -2,
    moralSemanalDelta: 1,
    evolucaoMultiplicador: 1.15,
    atributosAlvo: ['defesa', 'passe', 'goleiro'],
    atributosLabel: 'Defesa, Passe e Goleiro',
  },
  DESCANSO: {
    id: 'DESCANSO',
    label: 'Recuperação & Descanso',
    curto: 'Descanso',
    resumo: 'Regenera energia e eleva a moral do elenco; evolução técnica fica reduzida na semana.',
    energiaSemanalDelta: 10,
    moralSemanalDelta: 4,
    evolucaoMultiplicador: 0.45,
    atributosAlvo: [],
    atributosLabel: 'Recuperação física e moral',
  },
};

export const TRAINING_FOCUS_ORDER: TrainingFocus[] = ['FISICO', 'TECNICO', 'TATICO', 'DESCANSO'];

const ATTR_SHORT_LABEL: Record<keyof PlayerAttributeProgress, string> = {
  ataque: 'ATA',
  defesa: 'DEF',
  passe: 'PAS',
  fisico: 'FIS',
  goleiro: 'GOL',
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function addDaysISO(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  if (!y || !m || !d) return baseIso;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function diffDaysSimple(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return 0;
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  return Math.max(0, Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000));
}

function emptyProgress(): PlayerAttributeProgress {
  return { ataque: 0, defesa: 0, passe: 0, fisico: 0, goleiro: 0 };
}

/**
 * Fonte única de verdade para o potencial oculto real de qualquer atleta
 * (retrocompatível com carreiras antigas que ainda não gravaram `potencialOculto`).
 */
export function getEffectiveHiddenPotential(player: Player): number {
  if (typeof player.potencialOculto === 'number' && Number.isFinite(player.potencialOculto)) {
    return clampInt(Math.max(player.overall, player.potencialOculto), 45, 96);
  }
  const h = hashString(player.id);
  const offset = (h % 7) - 2; // -2 a +4 em torno do potencial aparente
  const basePot = Math.max(player.overall, player.potencial || player.overall);
  return clampInt(Math.max(player.overall, basePot + offset), 45, 96);
}

/**
 * Retorna a projeção observada (faixa aproximada) sem expor o valor oculto exato.
 */
export function getScoutedPotentialRange(player: Player): { min: number; max: number; tierLabel: string } {
  const hidden = getEffectiveHiddenPotential(player);
  const h = hashString(`${player.id}-scout`);
  const spread = player.idade <= 20 ? 4 : player.idade <= 24 ? 3 : 1;
  const bias = (h % 3) - 1; // -1, 0, +1
  const min = clampInt(Math.max(player.overall, hidden - spread + bias), player.overall, 96);
  const max = clampInt(Math.max(min, hidden + spread + bias), min, 96);

  let tierLabel = 'Auge atingido';
  if (player.idade >= 31) {
    tierLabel = 'Fase veterana';
  } else if (max - player.overall >= 10) {
    tierLabel = 'Alto potencial';
  } else if (max - player.overall >= 5) {
    tierLabel = 'Em evolução';
  } else if (max - player.overall >= 2) {
    tierLabel = 'Margem moderada';
  }
  return { min, max, tierLabel };
}

export function getPlayerMinutesPlayed(player: Player): number {
  if (typeof player.estatisticas.minutos === 'number') {
    return Math.max(0, Math.round(player.estatisticas.minutos));
  }
  return Math.max(0, (player.estatisticas.jogos ?? 0) * 72);
}

export type PlayerDevelopmentTrend = 'SUBINDO' | 'ESTAVEL' | 'DECLINIO';

export function getPlayerDevelopmentTrend(player: Player): PlayerDevelopmentTrend {
  const hidden = getEffectiveHiddenPotential(player);
  if (player.idade >= 31 || (player.evolucaoTemporada ?? 0) < 0) return 'DECLINIO';
  if (player.idade <= 25 && hidden > player.overall) return 'SUBINDO';
  if ((player.evolucaoTemporada ?? 0) > 0) return 'SUBINDO';
  return 'ESTAVEL';
}

function getPositionPrimaryAttrs(posicao: PlayerPosition): {
  primary: Array<keyof PlayerAttributeProgress>;
  secondary: Array<keyof PlayerAttributeProgress>;
} {
  switch (posicao) {
    case 'GOL':
      return { primary: ['goleiro'], secondary: ['defesa', 'fisico', 'passe'] };
    case 'ZAG':
      return { primary: ['defesa', 'fisico'], secondary: ['passe'] };
    case 'LAT':
      return { primary: ['defesa', 'fisico', 'passe'], secondary: ['ataque'] };
    case 'MEI':
      return { primary: ['passe', 'ataque'], secondary: ['fisico', 'defesa'] };
    case 'ATA':
      return { primary: ['ataque', 'fisico'], secondary: ['passe'] };
  }
}

function buildYouthHighlight(posicao: PlayerPosition, hiddenPotential: number, attr: PlayerAttributes): string {
  if (hiddenPotential >= 87) return 'Joia rara da base';
  if (hiddenPotential >= 82) return 'Grande promessa do CT';
  if (posicao === 'GOL') return 'Goleiro de reflexo rápido';
  if (posicao === 'ATA') return attr.ataque >= attr.fisico ? 'Finalizador nato' : 'Atacante de velocidade';
  if (posicao === 'MEI') return attr.passe >= 65 ? 'Armador de boa visão' : 'Meio-campista dinâmico';
  if (posicao === 'LAT') return 'Lateral de apoio ofensivo';
  return 'Zagueiro seguro na bola aérea';
}

/**
 * Gera a fornada anual das categorias de base (6 a 7 jovens de 16 a 18 anos)
 * proporcional à reputação do clube, mantendo potencial oculto e faixa estimada.
 */
export function generateAnnualYouthIntake(
  club: Club,
  seasonYear: number,
  existingProspects: YouthProspect[] = []
): YouthProspect[] {
  const existingNames = new Set(existingProspects.map((p) => p.nome));
  const positionsBlueprint: PlayerPosition[] = ['GOL', 'ZAG', 'LAT', 'MEI', 'MEI', 'ATA', 'ATA'];
  const count = 6 + (hashString(`${club.id}-${seasonYear}-cnt`) % 2); // 6 ou 7 jovens
  const results: YouthProspect[] = [];

  for (let i = 0; i < count; i++) {
    const pos = positionsBlueprint[i % positionsBlueprint.length];
    let nome = '';
    for (let attempt = 0; attempt < 10; attempt++) {
      const first = FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)];
      const last = LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)];
      const candidate = `${first} ${last}`;
      if (!existingNames.has(candidate)) {
        nome = candidate;
        existingNames.add(candidate);
        break;
      }
    }
    if (!nome) {
      nome = `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_NAMES[(i * 7) % LAST_NAMES.length]}`;
    }

    const idade = 16 + Math.floor(Math.random() * 3); // 16, 17 ou 18 anos
    // Garante pelo menos 1 joia de destaque por fornada
    const isStarTalent = i === 3 || Math.random() < 0.18;
    const baseTarget = clampInt(
      34 + club.reputacao * 0.34 + (isStarTalent ? 5 : 0) + (Math.random() * 6 - 3),
      53,
      70
    );

    const attr: PlayerAttributes = {
      ataque: clampInt(
        pos === 'ATA' ? baseTarget + 4 : pos === 'MEI' ? baseTarget : pos === 'GOL' ? 22 : baseTarget - 10,
        18,
        82
      ),
      defesa: clampInt(
        pos === 'ZAG' ? baseTarget + 4 : pos === 'LAT' ? baseTarget + 1 : pos === 'ATA' ? baseTarget - 18 : baseTarget - 5,
        20,
        82
      ),
      passe: clampInt(
        pos === 'MEI' ? baseTarget + 4 : pos === 'LAT' ? baseTarget + 1 : pos === 'GOL' ? baseTarget - 14 : baseTarget - 5,
        28,
        82
      ),
      fisico: clampInt(baseTarget + 1 + (Math.random() * 4 - 2), 45, 84),
      goleiro: clampInt(pos === 'GOL' ? baseTarget + 5 : 14, 10, 82),
      moral: clampInt(72 + Math.floor(Math.random() * 12), 68, 86),
      energia: 96,
    };

    const overall = calculateOverall(pos, attr);
    const repBonus = Math.round((club.reputacao - 70) * 0.18);
    const hiddenPotential = clampInt(
      overall + (isStarTalent ? 16 : 9) + Math.floor(Math.random() * 8) + repBonus,
      overall + 7,
      93
    );

    const minEst = clampInt(hiddenPotential - (3 + Math.floor(Math.random() * 3)), overall + 4, hiddenPotential);
    const maxEst = clampInt(hiddenPotential + (2 + Math.floor(Math.random() * 4)), hiddenPotential, 95);

    const secOptions: Record<PlayerPosition, PlayerPosition[]> = {
      GOL: [],
      ZAG: Math.random() < 0.35 ? ['LAT'] : [],
      LAT: Math.random() < 0.45 ? ['MEI'] : [],
      MEI: Math.random() < 0.4 ? ['ATA'] : Math.random() < 0.3 ? ['LAT'] : [],
      ATA: Math.random() < 0.4 ? ['MEI'] : [],
    };

    results.push({
      id: `youth-${club.id}-${seasonYear}-${Date.now()}-${i}-${Math.floor(Math.random() * 999)}`,
      clubId: club.id,
      nome,
      idade,
      nacionalidade: 'Brasil',
      pePreferido: Math.random() < 0.72 ? 'Direito' : Math.random() < 0.85 ? 'Esquerdo' : 'Ambidestro',
      posicao: pos,
      posicoesSecundarias: secOptions[pos],
      atributos: attr,
      overall,
      potencialEstimadoMin: minEst,
      potencialEstimadoMax: maxEst,
      potencialOculto: hiddenPotential,
      anoFornada: seasonYear,
      destaque: buildYouthHighlight(pos, hiddenPotential, attr),
      progressoBase: 0,
    });
  }

  return results.sort((a, b) => b.potencialEstimadoMax - a.potencialEstimadoMax || b.overall - a.overall);
}

/**
 * Garante que qualquer carreira (nova ou carregada de save antigo) possua
 * estado de treino semanal e fornada da base inicializados sem quebrar dados existentes.
 */
export function ensureCareerDevelopmentState(career: CareerSave): CareerSave {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario) ?? career.clubes[0];
  if (!userClub) return career;

  const hasTreino = Boolean(career.treino?.focoSemanal);
  const hasBase = Array.isArray(career.baseJogadores) && career.baseJogadores.length > 0;
  const hasCurrentYearIntake = career.ultimoAnoFornadaBase === career.temporada.ano;

  if (hasTreino && hasBase && hasCurrentYearIntake) {
    return career;
  }

  const nextTreino = career.treino?.focoSemanal
    ? {
        ...career.treino,
        ultimaSemanaProcessada: career.treino.ultimaSemanaProcessada ?? career.temporada.dataAtual,
        historicoRecente: career.treino.historicoRecente ?? [],
      }
    : {
        focoSemanal: 'TECNICO' as TrainingFocus,
        ultimaSemanaProcessada: career.temporada.dataAtual,
        historicoRecente: [],
      };

  const existingBase = Array.isArray(career.baseJogadores) ? career.baseJogadores : [];
  const nextBase =
    !hasCurrentYearIntake || existingBase.length === 0
      ? [
          ...existingBase.filter((y) => y.idade <= 19).slice(0, 8),
          ...generateAnnualYouthIntake(userClub, career.temporada.ano, existingBase),
        ].slice(0, 14)
      : existingBase;

  return {
    ...career,
    treino: nextTreino,
    baseJogadores: nextBase,
    ultimoAnoFornadaBase: career.temporada.ano,
  };
}

/**
 * Processa 1 semana de evolução/declínio para um único atleta levando em conta:
 * idade, minutos jogados, nota média, potencial oculto e foco de treino.
 */
function evolvePlayerForOneWeek(
  player: Player,
  focus: TrainingFocus,
  clubReputation: number,
  isUserClub: boolean
): {
  player: Player;
  ovrDelta: number;
  changedAttrs: string[];
  energyDelta: number;
  moraleDelta: number;
} {
  const profile = TRAINING_FOCUS_PROFILES[focus];
  const hiddenPot = getEffectiveHiddenPotential(player);
  const prevProgress: PlayerAttributeProgress = {
    ...emptyProgress(),
    ...(player.progressoAtributos ?? {}),
  };
  const nextAttr: PlayerAttributes = { ...player.atributos };
  const prevOverall = player.overall;

  // 1. Efeito imediato do treino semanal em energia e moral (aplicado ao clube do usuário)
  let energyDelta = 0;
  let moraleDelta = 0;
  if (isUserClub) {
    if (player.lesionadoRodadas > 0) {
      // Jogador no DM faz fisioterapia leve em vez de carga pesada
      energyDelta = 4;
      moraleDelta = focus === 'DESCANSO' ? 1 : 0;
    } else {
      energyDelta = profile.energiaSemanalDelta;
      moraleDelta = profile.moralSemanalDelta;
    }
    nextAttr.energia = clampInt(nextAttr.energia + energyDelta, 20, 100);
    nextAttr.moral = clampInt(nextAttr.moral + moraleDelta, 20, 98);
  }

  // 2. Evolução de atributos por idade, minutos jogados, nota média, potencial oculto e foco
  const minutes = getPlayerMinutesPlayed(player);
  const games = player.estatisticas.jogos ?? 0;
  const avgRating = player.estatisticas.notaMedia ?? 0;
  const { primary, secondary } = getPositionPrimaryAttrs(player.posicao);
  const targetSet = new Set(profile.atributosAlvo);

  // Multiplicador de minutos jogados (jogar com frequência acelera muito a evolução de jovens!)
  const minutesMult =
    minutes >= 1200
      ? 1.55
      : minutes >= 600
        ? 1.35
        : minutes >= 220
          ? 1.15
          : minutes >= 45
            ? 0.95
            : 0.62;

  // Multiplicador de desempenho (nota média real na temporada)
  const performanceMult =
    games === 0
      ? 0.95
      : avgRating >= 7.2
        ? 1.35
        : avgRating >= 6.8
          ? 1.18
          : avgRating >= 6.3
            ? 1.0
            : 0.78;

  // Jogador lesionado perde ritmo na semana
  const injuryMult = player.lesionadoRodadas > 0 ? 0.25 : 1.0;

  const currentSeasonDelta = player.evolucaoTemporada ?? 0;
  const maxSeasonGrowth =
    player.idade <= 19 ? 5 : player.idade <= 21 ? 4 : player.idade <= 23 ? 3 : 2;

  if (player.idade <= 27 && hiddenPot > player.overall && currentSeasonDelta < maxSeasonGrowth) {
    const headroom = hiddenPot - player.overall;
    const ageRate =
      player.idade <= 19
        ? 4.6
        : player.idade <= 21
          ? 3.8
          : player.idade <= 23
            ? 2.9
            : player.idade <= 25
              ? 1.8
              : 1.0;
    const headroomMult = headroom >= 12 ? 1.2 : headroom >= 6 ? 1.0 : 0.72;
    const baseWeeklyPoints =
      ageRate * headroomMult * minutesMult * performanceMult * profile.evolucaoMultiplicador * injuryMult;

    const allKeys: Array<keyof PlayerAttributeProgress> =
      player.posicao === 'GOL'
        ? ['goleiro', 'defesa', 'fisico', 'passe']
        : ['ataque', 'defesa', 'passe', 'fisico'];

    for (const key of allKeys) {
      const roleWeight = primary.includes(key) ? 1.15 : secondary.includes(key) ? 0.65 : 0.25;
      const focusBoost = targetSet.has(key) ? 1.38 : focus === 'DESCANSO' ? 0.5 : 0.85;
      prevProgress[key] = clamp(prevProgress[key] + baseWeeklyPoints * roleWeight * focusBoost, -180, 180);
    }
  } else if (player.idade >= 31 && currentSeasonDelta > -4) {
    // Declínio natural de veteranos (físico cai primeiro; goleiros envelhecem mais devagar)
    const isGk = player.posicao === 'GOL';
    const ageDecay =
      player.idade >= 36
        ? 14.5
        : player.idade >= 34
          ? 10.8
          : player.idade >= 32
            ? 7.2
            : 4.2;
    const gkMitigation = isGk ? 0.55 : 1.0;
    const perfMitigation = games >= 8 && avgRating >= 6.9 ? 0.82 : 1.0;
    const focusMitigation = focus === 'FISICO' || focus === 'DESCANSO' ? 0.84 : 1.0;
    const physPenalty = ageDecay * gkMitigation * perfMitigation * focusMitigation;

    prevProgress.fisico = clamp(prevProgress.fisico - physPenalty * 1.4, -180, 180);
    if (isGk) {
      if (player.idade >= 33) {
        prevProgress.goleiro = clamp(prevProgress.goleiro - physPenalty * 0.9, -180, 180);
      }
    } else {
      const techDecay = player.idade >= 33 ? physPenalty * 0.88 : physPenalty * 0.58;
      prevProgress.ataque = clamp(prevProgress.ataque - techDecay, -180, 180);
      prevProgress.defesa = clamp(prevProgress.defesa - techDecay, -180, 180);
      if (player.idade >= 33) {
        prevProgress.passe = clamp(prevProgress.passe - techDecay * 0.65, -180, 180);
      }
    }
  }

  // Converte progresso acumulado (>= 100 ou <= -100) em alteração real de atributo
  const changedAttrs: string[] = [];
  const attrKeys: Array<keyof PlayerAttributeProgress> = ['ataque', 'defesa', 'passe', 'fisico', 'goleiro'];
  for (const key of attrKeys) {
    const minVal = key === 'goleiro' ? 10 : 20;
    const maxVal = Math.min(97, Math.max(nextAttr[key], hiddenPot + 2));

    if (prevProgress[key] >= 100) {
      const steps = Math.floor(prevProgress[key] / 100);
      const nextVal = clampInt(nextAttr[key] + steps, minVal, maxVal);
      if (nextVal > nextAttr[key]) {
        changedAttrs.push(`${ATTR_SHORT_LABEL[key]} +${nextVal - nextAttr[key]}`);
        nextAttr[key] = nextVal;
      }
      prevProgress[key] = prevProgress[key] % 100;
    } else if (prevProgress[key] <= -100) {
      const steps = Math.floor(Math.abs(prevProgress[key]) / 100);
      const nextVal = clampInt(nextAttr[key] - steps, minVal, 97);
      if (nextVal < nextAttr[key]) {
        changedAttrs.push(`${ATTR_SHORT_LABEL[key]} -${nextAttr[key] - nextVal}`);
        nextAttr[key] = nextVal;
      }
      prevProgress[key] = -(Math.abs(prevProgress[key]) % 100);
    }
  }

  let nextOverall = calculateOverall(player.posicao, nextAttr);
  if (player.idade <= 27 && nextOverall > hiddenPot) {
    nextOverall = hiddenPot;
  }
  const ovrDelta = nextOverall - prevOverall;
  const nextSeasonDelta = (player.evolucaoTemporada ?? 0) + ovrDelta;
  const nextVisiblePot = Math.max(nextOverall, player.potencial);

  const updatedPlayer: Player = {
    ...player,
    atributos: nextAttr,
    overall: nextOverall,
    potencial: nextVisiblePot,
    potencialOculto: hiddenPot,
    progressoAtributos: prevProgress,
    evolucaoTemporada: nextSeasonDelta,
    valorMercado:
      ovrDelta !== 0
        ? calculateMarketValue(nextOverall, player.idade, nextVisiblePot, player.posicao)
        : player.valorMercado,
    salarioMensal: player.salarioMensal,
  };

  return {
    player: updatedPlayer,
    ovrDelta,
    changedAttrs,
    energyDelta,
    moraleDelta,
  };
}

/**
 * Avança semanas completas (de 7 em 7 dias) de treino e desenvolvimento de atributos
 * sempre que a data da carreira anda (após jogos ou ao avançar calendário).
 */
export function processWeeklyDevelopmentTick(
  rawCareer: CareerSave,
  targetDateISO: string
): CareerSave {
  const career = ensureCareerDevelopmentState(rawCareer);
  const treino = career.treino!;
  const lastProcessed = treino.ultimaSemanaProcessada ?? career.temporada.dataAtual;
  const elapsedDays = diffDaysSimple(lastProcessed, targetDateISO);
  const fullWeeks = Math.min(8, Math.floor(elapsedDays / 7));

  if (fullWeeks <= 0) {
    return career;
  }

  const clubRepById = new Map(career.clubes.map((c) => [c.id, c.reputacao]));
  let workingPlayers = career.jogadores;
  let workingBase = career.baseJogadores ?? [];
  let recentReports = [...(treino.historicoRecente ?? [])];
  const newNews: NewsItem[] = [];
  let cursorDate = lastProcessed;

  for (let w = 0; w < fullWeeks; w++) {
    cursorDate = addDaysISO(cursorDate, 7);
    const userFocus = treino.focoSemanal;
    const weeklyEvolutions: WeeklyTrainingEvolutionEntry[] = [];
    let userEnergySum = 0;
    let userMoraleSum = 0;
    let userCount = 0;

    workingPlayers = workingPlayers.map((p) => {
      const isUserSquad = p.clubId === career.clubIdUsuario;
      const isUserLoanee = p.emprestimo?.clubeOrigemId === career.clubIdUsuario;
      const focusForPlayer: TrainingFocus = isUserSquad
        ? userFocus
        : p.idade <= 22
          ? 'TECNICO'
          : 'TATICO';
      const clubRep = clubRepById.get(p.clubId) ?? 70;
      const res = evolvePlayerForOneWeek(p, focusForPlayer, clubRep, isUserSquad);

      if (isUserSquad) {
        userEnergySum += res.energyDelta;
        userMoraleSum += res.moraleDelta;
        userCount++;
      }

      if ((isUserSquad || isUserLoanee) && (res.ovrDelta !== 0 || res.changedAttrs.length > 0)) {
        const direction: 'SUBIU' | 'CAIU' =
          res.ovrDelta > 0 || (res.ovrDelta === 0 && res.changedAttrs.some((a) => a.includes('+')))
            ? 'SUBIU'
            : 'CAIU';
        if (res.ovrDelta !== 0 || weeklyEvolutions.length < 6) {
          weeklyEvolutions.push({
            playerId: res.player.id,
            playerNome: isUserLoanee ? `${res.player.nome} (Emprestado)` : res.player.nome,
            posicao: res.player.posicao,
            idade: res.player.idade,
            deltaOvr: res.ovrDelta,
            newOverall: res.player.overall,
            atributosAlterados: res.changedAttrs,
            direcao: direction,
          });
        }

        // Gera notícia deduplicada para evolução relevante de jovem da base/elenco ou declínio de veterano
        if (res.ovrDelta > 0 && res.player.idade <= 23) {
          newNews.push({
            id: `news-dev-up-${res.player.id}-${cursorDate}`,
            eventKey: `dev-progress:${res.player.id}:${career.temporada.ano}`,
            data: cursorDate,
            tipo: res.player.ehBaseOuCoringa ? 'BASE' : 'DESTAQUE',
            titulo: `${res.player.nome} evolui no treino e chega a Overall ${res.player.overall}`,
            resumo: isUserLoanee
              ? `Emprestado para ganhar minutos, o jovem de ${res.player.idade} anos segue em ascensão (+${res.player.evolucaoTemporada ?? res.ovrDelta} na temporada).`
              : `Com foco em ${TRAINING_FOCUS_PROFILES[userFocus].label} e sequência na temporada, o atleta subiu para Overall ${res.player.overall} (${res.changedAttrs.join(', ')}).`,
            playerId: res.player.id,
            clubId: career.clubIdUsuario,
          });
        } else if (res.ovrDelta < 0 && res.player.idade >= 31 && isUserSquad) {
          newNews.push({
            id: `news-dev-down-${res.player.id}-${cursorDate}`,
            eventKey: `dev-decline:${res.player.id}:${career.temporada.ano}`,
            data: cursorDate,
            tipo: 'CLUBE',
            titulo: `Desgaste da idade: ${res.player.nome} cai para Overall ${res.player.overall}`,
            resumo: `Aos ${res.player.idade} anos, o veterano apresentou queda física/técnica nesta semana (${res.changedAttrs.join(', ')}).`,
            playerId: res.player.id,
            clubId: career.clubIdUsuario,
          });
        }
      }

      return res.player;
    });

    // Evolução suave dos garotos na Base (Sub-20) a cada semana
    workingBase = workingBase.map((prospect) => {
      if (prospect.overall >= prospect.potencialOculto - 2) return prospect;
      const nextProg = (prospect.progressoBase ?? 0) + 14;
      if (nextProg < 100) {
        return { ...prospect, progressoBase: nextProg };
      }
      const { primary } = getPositionPrimaryAttrs(prospect.posicao);
      const targetAttr = primary[0] ?? 'fisico';
      const nextAttr = {
        ...prospect.atributos,
        [targetAttr]: clampInt(prospect.atributos[targetAttr] + 1, 20, Math.min(86, prospect.potencialOculto)),
      };
      const nextOvr = calculateOverall(prospect.posicao, nextAttr);
      return {
        ...prospect,
        atributos: nextAttr,
        overall: Math.min(nextOvr, prospect.potencialOculto),
        progressoBase: nextProg - 100,
      };
    });

    weeklyEvolutions.sort((a, b) => Math.abs(b.deltaOvr) - Math.abs(a.deltaOvr));
    const report: WeeklyTrainingReport = {
      semanaData: cursorDate,
      foco: userFocus,
      energiaMediaDelta: userCount > 0 ? Math.round(userEnergySum / userCount) : 0,
      moralMediaDelta: userCount > 0 ? Math.round(userMoraleSum / userCount) : 0,
      evolucoes: weeklyEvolutions.slice(0, 8),
    };
    recentReports = [report, ...recentReports].slice(0, 8);
  }

  return {
    ...career,
    jogadores: workingPlayers,
    baseJogadores: workingBase,
    treino: {
      ...treino,
      ultimaSemanaProcessada: cursorDate,
      historicoRecente: recentReports,
    },
    noticias: newNews.length > 0 ? upsertNewsItems(career.noticias, newNews, 60) : career.noticias,
  };
}

/**
 * Aplica a consolidação anual de atributos na virada de temporada (fonte única de verdade),
 * combinando idade, minutos jogados na temporada encerrada, nota média e potencial oculto.
 */
export function applySeasonEndPlayerDevelopment(
  player: Player,
  newAge: number
): {
  nextAttr: PlayerAttributes;
  nextOverall: number;
  nextHiddenPotential: number;
  evolved: boolean;
  declined: boolean;
} {
  const hiddenPot = getEffectiveHiddenPotential(player);
  const minutes = getPlayerMinutesPlayed(player);
  const rating = player.estatisticas.notaMedia ?? 0;
  const seasonDeltaSoFar = player.evolucaoTemporada ?? 0;

  const nextAttr: PlayerAttributes = {
    ...player.atributos,
    energia: clampInt(96 + Math.floor(Math.random() * 5), 95, 100),
    moral: clampInt(Math.round(player.atributos.moral * 0.5 + 76 * 0.5), 60, 90),
  };

  let evolved = seasonDeltaSoFar > 0;
  let declined = seasonDeltaSoFar < 0;

  if (newAge <= 25 && hiddenPot > player.overall) {
    // Consolidação anual ponderada por minutos jogados e nota (evita explosão exagerada se já evoluiu muito no ano)
    const room = hiddenPot - player.overall;
    const playedWell = minutes >= 900 && rating >= 6.7;
    const playedRegularly = minutes >= 450;
    const capBoost = seasonDeltaSoFar >= 3 ? 1 : room >= 8 && playedWell ? 2 : playedRegularly || room >= 5 ? 1 : 0;

    if (capBoost > 0) {
      const { primary, secondary } = getPositionPrimaryAttrs(player.posicao);
      for (const k of primary) {
        nextAttr[k] = clampInt(nextAttr[k] + capBoost, 25, Math.min(97, hiddenPot + 2));
      }
      if (secondary[0]) {
        nextAttr[secondary[0]] = clampInt(nextAttr[secondary[0]] + 1, 25, Math.min(95, hiddenPot + 1));
      }
      evolved = true;
    }
  } else if (newAge >= 32) {
    // Consolidação anual de declínio de veteranos
    const physDrop = newAge >= 35 ? 2 : 1;
    const skillDrop = newAge >= 35 ? 2 : 1;
    nextAttr.fisico = clampInt(nextAttr.fisico - physDrop, 30, 95);
    if (player.posicao === 'GOL') {
      nextAttr.goleiro = clampInt(nextAttr.goleiro - (newAge >= 35 ? 2 : 1), 38, 96);
    } else {
      nextAttr.ataque = clampInt(nextAttr.ataque - skillDrop, 20, 95);
      nextAttr.defesa = clampInt(nextAttr.defesa - skillDrop, 20, 95);
      if (newAge >= 35) {
        nextAttr.passe = clampInt(nextAttr.passe - 1, 25, 95);
      }
    }
    declined = true;
  }

  let nextOverall = calculateOverall(player.posicao, nextAttr);
  if (newAge <= 25 && nextOverall > hiddenPot) {
    nextOverall = hiddenPot;
  }
  if (nextOverall > player.overall) evolved = true;
  if (nextOverall < player.overall) declined = true;

  return {
    nextAttr,
    nextOverall,
    nextHiddenPotential: Math.max(nextOverall, hiddenPot),
    evolved,
    declined,
  };
}

/**
 * Promove um jovem das Categorias de Base para o elenco profissional do usuário.
 */
export function promoteYouthProspect(
  rawCareer: CareerSave,
  prospectId: string
): { career: CareerSave; promotedPlayer: Player | null } {
  const career = ensureCareerDevelopmentState(rawCareer);
  const prospect = (career.baseJogadores ?? []).find((y) => y.id === prospectId);
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!prospect || !userClub) return { career, promotedPlayer: null };

  const userSquad = career.jogadores.filter((p) => p.clubId === userClub.id);
  const usedShirts = new Set(userSquad.map((p) => p.numeroCamisa));
  let shirt = 30;
  while (usedShirts.has(shirt)) shirt++;

  const visiblePot = clampInt(
    Math.round((prospect.potencialEstimadoMin + prospect.potencialEstimadoMax) / 2),
    prospect.overall,
    95
  );

  const promoted: Player = {
    id: `pro-${prospect.id}`,
    clubId: userClub.id,
    nome: prospect.nome,
    idade: prospect.idade,
    nacionalidade: prospect.nacionalidade,
    pePreferido: prospect.pePreferido,
    posicao: prospect.posicao,
    posicoesSecundarias: prospect.posicoesSecundarias,
    numeroCamisa: shirt,
    ehBaseOuCoringa: true,
    atributos: {
      ...prospect.atributos,
      energia: 96,
      moral: clampInt(Math.max(prospect.atributos.moral, 80), 75, 92),
    },
    overall: prospect.overall,
    potencial: visiblePot,
    potencialOculto: prospect.potencialOculto,
    progressoAtributos: emptyProgress(),
    evolucaoTemporada: 0,
    emprestimo: null,
    valorMercado: calculateMarketValue(prospect.overall, prospect.idade, visiblePot, prospect.posicao),
    salarioMensal: calculateMonthlySalary(
      prospect.overall,
      prospect.idade,
      userClub.reputacao,
      prospect.posicao,
      {
        potencial: visiblePot,
        divisao: userClub.divisao,
        isYouthContract: true,
      }
    ),
    contratoAteAno: career.temporada.ano + 4,
    listadoTransferencia: false,
    lesionadoRodadas: 0,
    suspensoRodadas: 0,
    papelElenco: 'PROMESSA',
    estatisticas: {
      jogos: 0,
      minutos: 0,
      gols: 0,
      assistencias: 0,
      cartoesAmarelos: 0,
      cartoesVermelhos: 0,
      notaMedia: 0,
      amarelosAcumulados: 0,
      porCompeticao: {},
    },
  };

  // Coloca automaticamente no banco se houver vaga disponível (ou mantém pronto no elenco)
  const updatedClubs = career.clubes.map((c) => {
    if (c.id !== userClub.id) return c;
    const currentBench = c.tatica.reservasIds ?? [];
    if (currentBench.length < MAX_BENCH_SIZE) {
      return {
        ...c,
        tatica: {
          ...c.tatica,
          reservasIds: [...currentBench, promoted.id],
        },
      };
    }
    return c;
  });

  const news: NewsItem = {
    id: `news-promote-${promoted.id}`,
    eventKey: `youth-promote:${promoted.id}`,
    data: career.temporada.dataAtual,
    tipo: 'BASE',
    titulo: `Base em alta: ${promoted.nome} é promovido ao elenco profissional do ${userClub.nome}`,
    resumo: `${promoted.posicao} de ${promoted.idade} anos (Overall ${promoted.overall}, potencial ${prospect.potencialEstimadoMin}–${prospect.potencialEstimadoMax}) assina contrato profissional até ${promoted.contratoAteAno}.`,
    playerId: promoted.id,
    clubId: userClub.id,
  };

  return {
    promotedPlayer: promoted,
    career: {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: [...career.jogadores, promoted],
      baseJogadores: (career.baseJogadores ?? []).filter((y) => y.id !== prospectId),
      noticias: upsertNewsItems(career.noticias, news, 60),
    },
  };
}

/**
 * Dispensa um jovem das categorias de base.
 */
export function releaseYouthProspect(career: CareerSave, prospectId: string): CareerSave {
  return {
    ...career,
    atualizadoEm: new Date().toISOString(),
    baseJogadores: (career.baseJogadores ?? []).filter((y) => y.id !== prospectId),
  };
}

export interface LoanDestinationOption {
  club: Club;
  wageCoveragePct: number;
  expectedRoleLabel: 'Titular provável' | 'Rodízio frequente';
}

/**
 * Sugere clubes brasileiros interessados em receber um jovem (<= 23 anos) por empréstimo
 * onde ele tenha condição real de somar minutos em campo.
 */
export function getLoanDestinationsForPlayer(
  career: CareerSave,
  player: Player
): LoanDestinationOption[] {
  const candidates = career.clubes
    .filter((c) => c.id !== career.clubIdUsuario && !c.ehClubeAuxiliar)
    .map((club) => {
      const squad = career.jogadores.filter((p) => p.clubId === club.id);
      const samePos = squad
        .filter((p) => p.posicao === player.posicao)
        .sort((a, b) => b.overall - a.overall);
      const topPosOvr = samePos[0]?.overall ?? 68;
      const diff = player.overall - topPosOvr;
      // Clubes onde o jovem disputa titularidade ou rodízio (preferindo Série B para garotos de 58-68)
      const fitScore =
        (club.divisao === 'B' && player.overall <= 71 ? 25 : 0) +
        (diff >= -1 ? 30 : diff >= -5 ? 18 : 5) -
        Math.abs(diff) * 2;
      const wageCoveragePct = club.divisao === 'A' ? 80 : 60;
      const expectedRoleLabel: 'Titular provável' | 'Rodízio frequente' =
        diff >= -1 ? 'Titular provável' : 'Rodízio frequente';
      return { club, fitScore, wageCoveragePct, expectedRoleLabel };
    })
    .sort((a, b) => b.fitScore - a.fitScore)
    .slice(0, 5);

  return candidates.map(({ club, wageCoveragePct, expectedRoleLabel }) => ({
    club,
    wageCoveragePct,
    expectedRoleLabel,
  }));
}

/**
 * Calcula a taxa de quebra contratual para chamar de volta antecipadamente
 * um jogador emprestado durante a janela de transferências.
 */
export function getLoanRecallBreakFeeBRL(player: Player): number {
  const loan = player.emprestimo;
  if (!loan) return 0;
  const loanFeeRefund = Math.round((loan.taxaEmprestimoBRL ?? 0) * 0.5);
  const destWageMonthly = Math.round(
    ((player.salarioMensal || 0) * clampInt(loan.salarioPercentualClubeDestino, 0, 100)) / 100
  );
  const raw = loanFeeRefund + destWageMonthly;
  const floor = Math.max(25_000, Math.round(((player.salarioMensal || 0) * 0.5) / 10_000) * 10_000);
  return Math.max(floor, Math.round(raw / 10_000) * 10_000);
}

/**
 * Empresta um atleta do elenco do usuário (de qualquer idade) até o fim da temporada atual
 * para outro clube brasileiro, com taxa de empréstimo, divisão salarial e opção de compra opcional.
 */
export function loanOutPlayer(
  career: CareerSave,
  playerId: string,
  destinationClubId: string,
  wageCoveragePct: number,
  opcaoCompraBRL: number | null = null,
  taxaEmprestimoBRL = 0,
  options?: { enforceYouthAgeLimit?: boolean }
): { career: CareerSave; ok: boolean; message: string } {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  const destClub = career.clubes.find((c) => c.id === destinationClubId);
  const player = career.jogadores.find(
    (p) => p.id === playerId && p.clubId === career.clubIdUsuario && !p.emprestimo
  );

  if (!userClub || !destClub || !player) {
    return { career, ok: false, message: 'Não foi possível concluir o empréstimo.' };
  }
  if (destClub.id === userClub.id || destClub.ehClubeAuxiliar) {
    return { career, ok: false, message: 'Clube destino inválido para empréstimo.' };
  }

  const windowStatus = getTransferWindowStatus(career.temporada.dataAtual);
  if (!windowStatus.isMarketOpen) {
    return {
      career,
      ok: false,
      message: `Janela de transferências fechada (${windowStatus.nextWindowLabel}). Empréstimos entre clubes exigem janela aberta.`,
    };
  }

  if (options?.enforceYouthAgeLimit && player.idade > 23) {
    return {
      career,
      ok: false,
      message: 'Empréstimos de desenvolvimento na Base são destinados a atletas de até 23 anos.',
    };
  }

  const userSquad = career.jogadores.filter((p) => p.clubId === userClub.id);
  if (userSquad.length <= MIN_USER_SQUAD_SIZE) {
    return {
      career,
      ok: false,
      message: `Seu elenco precisa manter pelo menos ${MIN_USER_SQUAD_SIZE} jogadores.`,
    };
  }
  if (player.posicao === 'GOL') {
    const gkCount = userSquad.filter((p) => p.posicao === 'GOL').length;
    if (gkCount <= 1) {
      return {
        career,
        ok: false,
        message: 'Você não pode emprestar seu único goleiro disponível no elenco.',
      };
    }
  }

  const cleanFee = Math.max(0, Math.round(taxaEmprestimoBRL));
  if (cleanFee > 0 && destClub.orcamentoAtual < cleanFee) {
    return {
      career,
      ok: false,
      message: `O ${destClub.nome} não possui caixa suficiente (${formatCurrencyBRL(destClub.orcamentoAtual, true)}) para a taxa de ${formatCurrencyBRL(cleanFee, true)}.`,
    };
  }

  const cleanOption = opcaoCompraBRL && opcaoCompraBRL > 0 ? Math.round(opcaoCompraBRL) : null;
  const normalizedPct = clampInt(wageCoveragePct, 40, 100);

  const destUsedShirts = new Set(
    career.jogadores.filter((p) => p.clubId === destClub.id).map((p) => p.numeroCamisa)
  );
  let assignedShirt = player.numeroCamisa;
  if (!assignedShirt || assignedShirt <= 0 || destUsedShirts.has(assignedShirt)) {
    assignedShirt = 1;
    while (destUsedShirts.has(assignedShirt) && assignedShirt < 99) assignedShirt++;
  }

  const updatedPlayers = career.jogadores.map((p) =>
    p.id === player.id
      ? {
          ...p,
          clubId: destClub.id,
          numeroCamisa: assignedShirt,
          listadoTransferencia: false,
          listadoEmprestimo: false,
          emprestimo: {
            clubeOrigemId: userClub.id,
            clubeDestinoId: destClub.id,
            ateTemporada: career.temporada.ano,
            salarioPercentualClubeDestino: normalizedPct,
            iniciadoEm: career.temporada.dataAtual,
            taxaEmprestimoBRL: cleanFee,
            opcaoCompraBRL: cleanOption,
          },
        }
      : p
  );

  const remainingUserSquad = updatedPlayers.filter((p) => p.clubId === userClub.id);
  const destSquad = updatedPlayers.filter((p) => p.clubId === destClub.id);

  const updatedClubs = career.clubes.map((c) => {
    if (c.id === userClub.id) {
      const keptXI = c.tatica.titularesIds.filter((id) => id !== player.id);
      const nextXI =
        keptXI.length === 11 ? keptXI : selectBestStartingXI(remainingUserSquad, c.tatica.formacao);
      const keptBench = (c.tatica.reservasIds ?? []).filter(
        (id) => id !== player.id && !nextXI.includes(id)
      );
      const nextBench =
        keptBench.length >= MAX_BENCH_SIZE
          ? keptBench.slice(0, MAX_BENCH_SIZE)
          : [
              ...keptBench,
              ...selectBestBench(
                remainingUserSquad,
                [...nextXI, ...keptBench],
                MAX_BENCH_SIZE - keptBench.length
              ),
            ];
      return {
        ...c,
        orcamentoAtual: c.orcamentoAtual + cleanFee,
        tatica: {
          ...c.tatica,
          titularesIds: nextXI,
          reservasIds: nextBench,
          capitaoId: c.tatica.capitaoId === player.id ? nextXI[0] : c.tatica.capitaoId,
        },
      };
    }
    if (c.id === destClub.id) {
      const nextXI = selectBestStartingXI(destSquad, c.tatica.formacao);
      const rawBench = selectBestBench(destSquad, nextXI, MAX_BENCH_SIZE);
      const nextBench =
        !nextXI.includes(player.id) && !rawBench.includes(player.id)
          ? [player.id, ...rawBench.slice(0, Math.max(0, MAX_BENCH_SIZE - 1))]
          : rawBench;
      return {
        ...c,
        orcamentoAtual: Math.max(0, c.orcamentoAtual - cleanFee),
        tatica: {
          ...c.tatica,
          titularesIds: nextXI,
          reservasIds: nextBench,
        },
      };
    }
    return c;
  });

  const newTransactions: FinancialTransaction[] = [];
  if (cleanFee > 0) {
    newTransactions.push({
      id: `tx-loan-out-${Date.now()}-${player.id.slice(-4)}`,
      data: career.temporada.dataAtual,
      descricao: `Taxa de empréstimo de ${player.nome} ao ${destClub.sigla} (${normalizedPct}% salário)`,
      categoria: 'TRANSFERENCIA',
      valor: cleanFee,
    });
  }

  const feeSummary = cleanFee > 0 ? `Taxa de ${formatCurrencyBRL(cleanFee, true)} · ` : '';
  const optionSummary = cleanOption ? ` · Opção de compra ${formatCurrencyBRL(cleanOption, true)}` : '';

  const news: NewsItem = {
    id: `news-loan-out-${player.id}-${Date.now()}`,
    eventKey: `loan:${player.id}:${career.temporada.ano}`,
    data: career.temporada.dataAtual,
    tipo: player.idade <= 23 ? 'BASE' : 'VENDA',
    titulo: `${userClub.nome} empresta ${player.nome} ao ${destClub.nome}`,
    resumo: `${player.posicao} de ${player.idade} anos (OVR ${player.overall}) ficará cedido até o fim de ${career.temporada.ano}. ${feeSummary}${normalizedPct}% do salário pago pelo destino${optionSummary}.`,
    playerId: player.id,
    clubId: destClub.id,
    fromClubId: userClub.id,
    valor: cleanFee,
  };

  const transferRecord: MarketTransferRecord = {
    id: `mkt-loan-out-${Date.now()}-${player.id.slice(-5)}`,
    data: career.temporada.dataAtual,
    tipo: 'EMPRESTIMO',
    playerId: player.id,
    playerNome: player.nome,
    posicao: player.posicao,
    overall: player.overall,
    idade: player.idade,
    fromClubId: userClub.id,
    fromClubNome: userClub.nome,
    toClubId: destClub.id,
    toClubNome: destClub.nome,
    valorBRL: cleanFee,
    detalhe: `${normalizedPct}% salário${cleanOption ? ` · Opção ${formatCurrencyBRL(cleanOption, true)}` : ''}`,
    envolveUsuario: true,
  };

  const remainingOffers = (career.propostasRecebidas ?? []).map((o) =>
    o.playerId === player.id && o.status === 'PENDENTE'
      ? { ...o, status: 'RECUSADA' as const }
      : o
  );

  return {
    ok: true,
    message: `${player.nome} emprestado ao ${destClub.nome} até o fim de ${career.temporada.ano}${
      cleanFee > 0 ? ` (+${formatCurrencyBRL(cleanFee, true)})` : ''
    }!`,
    career: {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      propostasRecebidas: remainingOffers,
      financasHistorico:
        newTransactions.length > 0
          ? [...career.financasHistorico, ...newTransactions]
          : career.financasHistorico,
      movimentacoesMercado: [transferRecord, ...(career.movimentacoesMercado ?? [])].slice(0, 120),
      noticias: upsertNewsItems(career.noticias, news, 60),
    },
  };
}

/**
 * Solicita o retorno antecipado de um atleta emprestado durante a janela de transferências,
 * mediante pagamento da taxa de quebra contratual ao clube destino.
 */
export function recallLoanedPlayer(
  career: CareerSave,
  playerId: string
): { career: CareerSave; ok: boolean; message: string; breakFeeBRL?: number } {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  const player = career.jogadores.find(
    (p) => p.id === playerId && p.emprestimo?.clubeOrigemId === career.clubIdUsuario
  );
  if (!userClub || !player || !player.emprestimo) {
    return { career, ok: false, message: 'Atleta emprestado não encontrado.' };
  }

  const windowStatus = getTransferWindowStatus(career.temporada.dataAtual);
  if (!windowStatus.isMarketOpen) {
    return {
      career,
      ok: false,
      message: `Retorno antecipado só é permitido com a janela de transferências aberta (${windowStatus.nextWindowLabel}).`,
    };
  }

  const breakFeeBRL = getLoanRecallBreakFeeBRL(player);
  if (userClub.orcamentoAtual < breakFeeBRL) {
    return {
      career,
      ok: false,
      breakFeeBRL,
      message: `Caixa insuficiente para a taxa de quebra de empréstimo (${formatCurrencyBRL(breakFeeBRL, true)}).`,
    };
  }

  const destClubId = player.emprestimo.clubeDestinoId;
  const destClub = career.clubes.find((c) => c.id === destClubId);

  const userUsedShirts = new Set(
    career.jogadores.filter((p) => p.clubId === userClub.id).map((p) => p.numeroCamisa)
  );
  let restoredShirt = player.numeroCamisa;
  if (!restoredShirt || restoredShirt <= 0 || userUsedShirts.has(restoredShirt)) {
    restoredShirt = 1;
    while (userUsedShirts.has(restoredShirt) && restoredShirt < 99) restoredShirt++;
  }

  const updatedPlayers = career.jogadores.map((p) =>
    p.id === player.id
      ? {
          ...p,
          clubId: userClub.id,
          numeroCamisa: restoredShirt,
          emprestimo: null,
          listadoEmprestimo: false,
        }
      : p
  );

  const updatedClubs = career.clubes.map((c) => {
    if (c.id === userClub.id) {
      return {
        ...c,
        orcamentoAtual: Math.max(0, c.orcamentoAtual - breakFeeBRL),
      };
    }
    if (c.id === destClubId) {
      const destSquad = updatedPlayers.filter((p) => p.clubId === destClubId);
      const nextXI = selectBestStartingXI(destSquad, c.tatica.formacao);
      const nextBench = selectBestBench(destSquad, nextXI, MAX_BENCH_SIZE);
      return {
        ...c,
        orcamentoAtual: c.orcamentoAtual + breakFeeBRL,
        tatica: {
          ...c.tatica,
          titularesIds: nextXI,
          reservasIds: nextBench,
        },
      };
    }
    return c;
  });

  const breakTx: FinancialTransaction | null =
    breakFeeBRL > 0
      ? {
          id: `tx-loan-recall-${Date.now()}-${player.id.slice(-4)}`,
          data: career.temporada.dataAtual,
          descricao: `Taxa de quebra de empréstimo — retorno de ${player.nome} (${destClub?.sigla ?? 'Clube'})`,
          categoria: 'TRANSFERENCIA',
          valor: -breakFeeBRL,
        }
      : null;

  const news: NewsItem = {
    id: `news-loan-recall-${player.id}-${Date.now()}`,
    eventKey: `loan:${player.id}:${career.temporada.ano}`,
    data: career.temporada.dataAtual,
    tipo: 'CLUBE',
    titulo: `${player.nome} retorna antecipadamente ao ${userClub.nome}`,
    resumo: `Clube acionou cláusula de retorno na janela pagando ${formatCurrencyBRL(breakFeeBRL, true)} ao ${destClub?.nome ?? 'clube parceiro'}. O atleta (${player.estatisticas.jogos} jogos, OVR ${player.overall}) está reintegrado ao elenco.`,
    playerId: player.id,
    clubId: userClub.id,
    valor: breakFeeBRL,
  };

  return {
    ok: true,
    breakFeeBRL,
    message: `${player.nome} retornou ao ${userClub.nome} (taxa de quebra: ${formatCurrencyBRL(breakFeeBRL, true)}).`,
    career: {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      financasHistorico: breakTx ? [...career.financasHistorico, breakTx] : career.financasHistorico,
      noticias: upsertNewsItems(career.noticias, news, 60),
    },
  };
}

/**
 * Na virada de temporada:
 * 1) Encerra empréstimos expirados devolvendo os atletas ao clube de origem.
 * 2) Envelhece os garotos restantes da base (dispensando quem passa de 19 anos sem ser promovido)
 *    e gera a nova fornada anual da base para o clube do usuário.
 */
export function processSeasonEndLoansAndYouthIntake(params: {
  players: Player[];
  baseJogadores: YouthProspect[];
  userClub: Club;
  previousYear: number;
  nextYear: number;
  nextSeasonStartDate: string;
}): {
  players: Player[];
  baseJogadores: YouthProspect[];
  returnedLoanNames: string[];
  newIntakeCount: number;
  news: NewsItem[];
} {
  const { players, baseJogadores, userClub, previousYear, nextYear, nextSeasonStartDate } = params;
  const returnedLoanNames: string[] = [];
  const news: NewsItem[] = [];

  const updatedPlayers = players.map((p) => {
    if (p.emprestimo && p.emprestimo.ateTemporada <= previousYear) {
      if (p.emprestimo.clubeOrigemId === userClub.id) {
        returnedLoanNames.push(`${p.nome} (OVR ${p.overall})`);
      }
      return {
        ...p,
        clubId: p.emprestimo.clubeOrigemId,
        emprestimo: null,
      };
    }
    return p;
  });

  if (returnedLoanNames.length > 0) {
    news.push({
      id: `news-loans-return-${nextYear}`,
      eventKey: `loans-return:${nextYear}`,
      data: nextSeasonStartDate,
      tipo: 'BASE',
      titulo: `Retorno de empréstimos: ${returnedLoanNames.length} jovem(ns) reapresentado(s)`,
      resumo: `Estão de volta ao ${userClub.nome} para a temporada ${nextYear}: ${returnedLoanNames.join(', ')}.`,
      clubId: userClub.id,
    });
  }

  // Envelhece base atual (+1 ano, mantendo até 19 anos) e adiciona a nova fornada anual
  const agedBase: YouthProspect[] = baseJogadores
    .map((y) => ({ ...y, idade: y.idade + 1 }))
    .filter((y) => y.idade <= 19)
    .slice(0, 7);

  const newIntake = generateAnnualYouthIntake(userClub, nextYear, agedBase);
  const combinedBase = [...newIntake, ...agedBase].slice(0, 14);
  const topGem = newIntake[0];

  news.push({
    id: `news-youth-intake-${nextYear}`,
    eventKey: `youth-intake:${userClub.id}:${nextYear}`,
    data: nextSeasonStartDate,
    tipo: 'BASE',
    titulo: `Nova fornada da Base ${nextYear} chegou ao ${userClub.nome}!`,
    resumo: topGem
      ? `${newIntake.length} novos talentos integrados ao Sub-20. Destaque para ${topGem.nome} (${topGem.posicao}, ${topGem.idade} anos, potencial ${topGem.potencialEstimadoMin}–${topGem.potencialEstimadoMax}).`
      : `${newIntake.length} novos talentos integrados às categorias de base do clube.`,
    clubId: userClub.id,
  });

  return {
    players: updatedPlayers,
    baseJogadores: combinedBase,
    returnedLoanNames,
    newIntakeCount: newIntake.length,
    news,
  };
}
