import type { Club, Player } from '../types/index.ts';

export interface ClubStrengthSummary {
  /** Média aritmética do overall dos titulares escalados (arredondada para 1 casa) */
  forcaTitular: number;
  /** Média aritmética do overall de todo o elenco do clube (arredondada para 1 casa) */
  forcaElenco: number;
  /** Quantidade de titulares encontrados no elenco */
  titularesCount: number;
  /** Quantidade total de jogadores no elenco */
  totalJogadores: number;
  /** Quantidade de titulares nominais atualmente lesionados ou suspensos */
  desfalquesTitulares: number;
}

export interface MatchStrengthFactor {
  label: string;
  delta: number;
}

export interface MatchAdjustedStrength {
  /** Mesma força base do XI Titular exibida na Visão Geral e Elenco & Tática */
  forcaBaseXI: number;
  /** Mesma força base do elenco completo */
  forcaElenco: number;
  /** Força ajustada para a partida (base + mando + moral/energia + desfalques) */
  forcaAjustada: number;
  /** Diferença total aplicada sobre a base (forcaAjustada - forcaBaseXI) */
  deltaTotal: number;
  /** Impacto do mando de campo (0 quando visitante) */
  deltaMando: number;
  /** Impacto de moral e energia do XI que entra em campo */
  deltaCondicao: number;
  /** Impacto de desfalques (titulares nominais lesionados/suspensos) */
  deltaDesfalques: number;
  /** Número de titulares nominais indisponíveis */
  desfalquesCount: number;
  /** Lista dos fatores ativos explicando a diferença entre a base e a força ajustada */
  fatores: MatchStrengthFactor[];
}

export interface PreMatchProbabilities {
  homeWinPct: number;
  drawPct: number;
  awayWinPct: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * FONTE ÚNICA DE VERDADE para a força base (XI Titular e Elenco) de qualquer clube.
 * Utilizada por Visão Geral, Dia de Jogo, Elenco & Tática, Competições e comparações.
 */
export function computeClubStrength(club: Club, clubPlayers: Player[]): ClubStrengthSummary {
  const totalJogadores = clubPlayers.length;
  if (totalJogadores === 0) {
    return {
      forcaTitular: 0,
      forcaElenco: 0,
      titularesCount: 0,
      totalJogadores: 0,
      desfalquesTitulares: 0,
    };
  }

  let sumAll = 0;
  const byId = new Map<string, Player>();
  for (const p of clubPlayers) {
    sumAll += p.overall;
    byId.set(p.id, p);
  }
  const forcaElenco = round1(sumAll / totalJogadores);

  const seen = new Set<string>();
  const starters: Player[] = [];
  for (const id of club.tatica.titularesIds) {
    if (seen.has(id)) continue;
    const p = byId.get(id);
    if (p) {
      seen.add(id);
      starters.push(p);
    }
  }

  const forcaTitular =
    starters.length > 0
      ? round1(starters.reduce((acc, p) => acc + p.overall, 0) / starters.length)
      : forcaElenco;

  const desfalquesTitulares = starters.filter(
    (p) => p.lesionadoRodadas > 0 || p.suspensoRodadas > 0
  ).length;

  return {
    forcaTitular,
    forcaElenco,
    titularesCount: starters.length,
    totalJogadores,
    desfalquesTitulares,
  };
}

/**
 * Calcula a "Força ajustada para a partida" partindo SEMPRE da base única `forcaTitular`
 * de `computeClubStrength`, aplicando ajustes transparentes e limitados para:
 * - Mando de campo (apenas mandante)
 * - Desfalques (diferença real do XI em campo quando titulares estão fora + impacto de entrosamento)
 * - Moral e energia média do XI escalado para a partida
 */
export function computeMatchAdjustedStrength(
  club: Club,
  clubPlayers: Player[],
  options: {
    isHome: boolean;
    activeLineupIds?: string[];
  }
): MatchAdjustedStrength {
  const base = computeClubStrength(club, clubPlayers);
  const byId = new Map(clubPlayers.map((p) => [p.id, p]));

  const activeIds =
    options.activeLineupIds && options.activeLineupIds.length > 0
      ? options.activeLineupIds
      : club.tatica.titularesIds;

  const activeXI = activeIds
    .map((id) => byId.get(id))
    .filter((p): p is Player => Boolean(p));

  const effectiveXI = activeXI.length > 0 ? activeXI : clubPlayers.slice(0, 11);

  if (effectiveXI.length === 0 || base.forcaTitular <= 0) {
    return {
      forcaBaseXI: base.forcaTitular,
      forcaElenco: base.forcaElenco,
      forcaAjustada: base.forcaTitular,
      deltaTotal: 0,
      deltaMando: 0,
      deltaCondicao: 0,
      deltaDesfalques: 0,
      desfalquesCount: base.desfalquesTitulares,
      fatores: [],
    };
  }

  // 1) Mando de campo: +1.8 a +3.0 conforme reputação/pressão da torcida
  const deltaMando = options.isHome
    ? round1(1.8 + ((clamp(club.reputacao, 40, 100) - 40) / 60) * 1.2)
    : 0;

  // 2) Desfalques: perda de nível técnico ao repor titulares indisponíveis + quebra de entrosamento
  const desfalquesCount = base.desfalquesTitulares;
  let deltaDesfalques = 0;
  if (desfalquesCount > 0) {
    const activeAvgOvr =
      effectiveXI.reduce((acc, p) => acc + p.overall, 0) / effectiveXI.length;
    const rawDiff = activeAvgOvr - base.forcaTitular;
    const cohesionPenalty = -Math.min(2.0, desfalquesCount * 0.35);
    // Garante que desfalques não gerem bônus artificial mesmo se o banco tiver OVR parecido
    deltaDesfalques = round1(
      clamp(Math.min(rawDiff, 0) + cohesionPenalty, -6.0, -0.3)
    );
  }

  // 3) Moral e energia média do XI que vai a campo (referência neutra: moral 75, energia 85)
  const avgMorale =
    effectiveXI.reduce((acc, p) => acc + p.atributos.moral, 0) / effectiveXI.length;
  const avgEnergy =
    effectiveXI.reduce((acc, p) => acc + p.atributos.energia, 0) / effectiveXI.length;

  const moraleDelta = clamp(((avgMorale - 75) / 25) * 1.2, -2.0, 1.2);
  const energyDelta =
    avgEnergy >= 85
      ? clamp(((avgEnergy - 85) / 15) * 0.5, 0, 0.5)
      : clamp(-((85 - avgEnergy) / 40) * 3.5, -3.5, 0);

  const deltaCondicao = round1(clamp(moraleDelta + energyDelta, -4.5, 1.5));

  // Total consolidado em escala realista sobre a base do XI Titular
  const rawTotal = clamp(deltaMando + deltaDesfalques + deltaCondicao, -8.0, 5.0);
  const forcaAjustada = round1(clamp(base.forcaTitular + rawTotal, 1, 99));
  const deltaTotal = round1(forcaAjustada - base.forcaTitular);

  const fatores: MatchStrengthFactor[] = [];
  if (deltaMando !== 0) {
    fatores.push({ label: 'Mando', delta: deltaMando });
  }
  if (desfalquesCount > 0 && deltaDesfalques !== 0) {
    fatores.push({
      label: desfalquesCount === 1 ? '1 desfalque' : `${desfalquesCount} desfalques`,
      delta: deltaDesfalques,
    });
  }
  if (Math.abs(deltaCondicao) >= 0.1) {
    fatores.push({ label: 'Moral/Energia', delta: deltaCondicao });
  }

  return {
    forcaBaseXI: base.forcaTitular,
    forcaElenco: base.forcaElenco,
    forcaAjustada,
    deltaTotal,
    deltaMando,
    deltaCondicao,
    deltaDesfalques,
    desfalquesCount,
    fatores,
  };
}

/**
 * Calcula probabilidades pré-jogo (Vitória Mandante / Empate / Vitória Visitante)
 * somando exatamente 100%, a partir da força ajustada de cada equipe.
 */
export function computePreMatchProbabilities(
  homeAdjusted: number,
  awayAdjusted: number
): PreMatchProbabilities {
  const diff = homeAdjusted - awayAdjusted;
  const drawRaw = Math.max(0.12, 0.28 * Math.exp(-(diff * diff) / 140));
  const homeShare = 1 / (1 + Math.exp(-diff / 4.2));
  const nonDraw = 1 - drawRaw;

  const drawPct = Math.round(drawRaw * 100);
  const homeWinPct = Math.max(3, Math.min(94 - drawPct, Math.round(nonDraw * homeShare * 100)));
  const awayWinPct = Math.max(1, 100 - drawPct - homeWinPct);

  return {
    homeWinPct,
    drawPct,
    awayWinPct,
  };
}
