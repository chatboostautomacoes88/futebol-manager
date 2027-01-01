import type { Club, Competition, Player, PlayerInjurySeverity } from '../types/index.ts';

export interface ActiveSuspensionInfo {
  competitionId: string;
  compNomeCurto: string;
  jogos: number;
}

export interface GeneratedInjuryDetails {
  gravidade: PlayerInjurySeverity;
  descricao: string;
  rodadas: number;
  retornoData: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function addDaysISO(isoDate: string, days: number): string {
  const parts = isoDate.split('T')[0].split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return d.toISOString().slice(0, 10);
}

const INJURY_DESCRIPTIONS: Record<PlayerInjurySeverity, string[]> = {
  LEVE: [
    'Sobrecarga na panturrilha',
    'Desconforto muscular na coxa',
    'Pancada no tornozelo',
    'Contratura lombar leve',
  ],
  MODERADA: [
    'Estiramento muscular na coxa',
    'Entorse no tornozelo',
    'Lesão muscular grau 2',
    'Edema ósseo no joelho',
  ],
  GRAVE: [
    'Lesão ligamentar no joelho',
    'Ruptura muscular posterior',
    'Fratura por estresse no pé',
    'Lesão no menisco',
  ],
};

/**
 * Gera gravidade, diagnóstico, número de jogos fora e data estimada de retorno de uma lesão.
 * Energia baixa e idade avançada elevam a probabilidade de lesões moderadas/graves.
 */
export function generateInjuryDetails(
  rawSeverity: 'LEVE' | 'GRAVE',
  player: Player,
  liveEnergy: number,
  matchDateISO: string
): GeneratedInjuryDetails {
  const fatigued = liveEnergy < 55;
  const veteran = player.idade >= 32;

  let gravidade: PlayerInjurySeverity;
  if (rawSeverity === 'GRAVE') {
    const graveChance = 0.45 + (fatigued ? 0.15 : 0) + (veteran ? 0.15 : 0);
    gravidade = Math.random() < graveChance ? 'GRAVE' : 'MODERADA';
  } else {
    const modChance = 0.2 + (fatigued ? 0.18 : 0) + (veteran ? 0.12 : 0);
    gravidade = Math.random() < modChance ? 'MODERADA' : 'LEVE';
  }

  const rodadas =
    gravidade === 'GRAVE'
      ? 6 + Math.floor(Math.random() * 5) // 6 a 10 jogos (~30-50 dias)
      : gravidade === 'MODERADA'
        ? 3 + Math.floor(Math.random() * 3) // 3 a 5 jogos (~14-24 dias)
        : 1 + Math.floor(Math.random() * 2); // 1 a 2 jogos (~5-10 dias)

  const approxDays = Math.round(rodadas * 4.5);
  const pool = INJURY_DESCRIPTIONS[gravidade];
  const descricao = pool[Math.floor(Math.random() * pool.length)];

  return {
    gravidade,
    descricao,
    rodadas,
    retornoData: addDaysISO(matchDateISO, approxDays),
  };
}

/**
 * Calcula a recuperação diária natural de energia por atleta conforme dias de descanso, idade e físico.
 * Calibrado para exigir rotação em semanas com 2 jogos (intervalo de 3 dias) e permitir recuperação
 * plena em semanas cheias (6-7 dias de descanso).
 */
export function computeRestDayEnergyGain(player: Player, days: number): number {
  if (days <= 0) return 0;
  const ageRate = player.idade >= 34 ? 4.0 : player.idade >= 31 ? 4.6 : 5.2;
  const fitnessBonus = ((clamp(player.atributos.fisico, 45, 95) - 70) / 25) * 0.6;
  const perDay = clamp(ageRate + fitnessBonus, 3.6, 5.9);
  return Math.round(days * perDay);
}

/**
 * Verifica se o jogador está suspenso na competição especificada (ou em qualquer competição se omitida).
 * Retrocompatível com carreiras antigas que possuem apenas `suspensoRodadas`.
 */
export function isPlayerSuspendedForCompetition(
  player: Player,
  competitionId?: string | null
): boolean {
  const map = player.suspensoPorCompeticao;
  if (map && Object.keys(map).length > 0) {
    if (competitionId) {
      return (map[competitionId] ?? 0) > 0;
    }
    return Object.values(map).some((v) => v > 0);
  }
  return player.suspensoRodadas > 0;
}

/**
 * Retorna o número de jogos de gancho restantes para uma competição específica (ou o maior gancho ativo).
 */
export function getSuspensionRoundsForCompetition(
  player: Player,
  competitionId?: string | null
): number {
  const map = player.suspensoPorCompeticao;
  if (map && Object.keys(map).length > 0) {
    if (competitionId) {
      return Math.max(0, map[competitionId] ?? 0);
    }
    return Math.max(0, ...Object.values(map));
  }
  return Math.max(0, player.suspensoRodadas);
}

/**
 * Lista todas as suspensões ativas do jogador com o nome curto da competição correspondente.
 */
export function getActiveSuspensions(
  player: Player,
  competitions?: Competition[]
): ActiveSuspensionInfo[] {
  const map = player.suspensoPorCompeticao;
  if (map && Object.keys(map).length > 0) {
    const compMap = new Map((competitions ?? []).map((c) => [c.id, c]));
    return Object.entries(map)
      .filter(([, jogos]) => jogos > 0)
      .map(([competitionId, jogos]) => ({
        competitionId,
        compNomeCurto: compMap.get(competitionId)?.nomeCurto ?? 'Competição',
        jogos,
      }));
  }
  if (player.suspensoRodadas > 0) {
    return [
      {
        competitionId: 'GLOBAL',
        compNomeCurto: 'Próximo jogo',
        jogos: player.suspensoRodadas,
      },
    ];
  }
  return [];
}

/**
 * Aplica uma nova suspensão (3º amarelo ou expulsão) vinculada à competição da partida.
 */
export function applyCompetitionSuspension(
  player: Player,
  competitionId: string,
  newBanRounds: number
): { suspensoRodadas: number; suspensoPorCompeticao?: Record<string, number> } {
  const currentMap: Record<string, number> = { ...(player.suspensoPorCompeticao ?? {}) };
  if (newBanRounds > 0) {
    currentMap[competitionId] = Math.max(currentMap[competitionId] ?? 0, newBanRounds);
  }

  // Remove chaves zeradas
  for (const key of Object.keys(currentMap)) {
    if ((currentMap[key] ?? 0) <= 0) delete currentMap[key];
  }

  const values = Object.values(currentMap);
  const totalMax = values.length > 0 ? Math.max(...values) : 0;

  return {
    suspensoRodadas: totalMax,
    suspensoPorCompeticao: values.length > 0 ? currentMap : undefined,
  };
}

/**
 * Reduz 1 jogo de gancho do atleta que ficou fora da partida disputada em `competitionId`.
 * Suspensões de outras competições permanecem intactas até o clube jogar nelas.
 */
export function serveCompetitionSuspension(
  player: Player,
  competitionId: string
): { suspensoRodadas: number; suspensoPorCompeticao?: Record<string, number> } {
  const map = player.suspensoPorCompeticao;
  if (map && Object.keys(map).length > 0) {
    const nextMap: Record<string, number> = { ...map };
    if ((nextMap[competitionId] ?? 0) > 0) {
      nextMap[competitionId] -= 1;
      if (nextMap[competitionId] <= 0) delete nextMap[competitionId];
    }
    const values = Object.values(nextMap);
    return {
      suspensoRodadas: values.length > 0 ? Math.max(...values) : 0,
      suspensoPorCompeticao: values.length > 0 ? nextMap : undefined,
    };
  }

  // Fallback para saves antigos que só tinham suspensoRodadas
  return {
    suspensoRodadas: Math.max(0, player.suspensoRodadas - 1),
    suspensoPorCompeticao: undefined,
  };
}

export interface SquadMoraleContext {
  club: Club;
  avgStarterOvr: number;
  avgSquadSalary: number;
  seasonYear: number;
  teamResult: 'WIN' | 'DRAW' | 'LOSS';
}

/**
 * Calcula o ajuste realista de moral de um atleta após uma partida do clube.
 * Considera:
 * 1) Resultado e desempenho individual (para quem jogou)
 * 2) Tempo de jogo e promessas de elenco (reservas importantes/estrelas perdem moral fora do XI)
 * 3) Salário relativo ao elenco e contrato expirando
 * 4) Teto suave acima de 84% (evita moral 97–100% generalizada para todo o elenco)
 */
export function computeRealisticMorale(
  player: Player,
  ctx: SquadMoraleContext,
  playedInfo: {
    played: boolean;
    minutes: number;
    gols: number;
    assistencias: number;
    vermelhos: number;
    rating: number;
    injuredThisMatch: boolean;
  }
): number {
  const current = clamp(player.atributos.moral, 15, 100);
  let delta = 0;

  const isKeyRole =
    player.papelElenco === 'ESTRELA' ||
    player.papelElenco === 'TITULAR' ||
    player.overall >= ctx.avgStarterOvr - 2;
  const isRotationRole = player.papelElenco === 'ROTACAO' || player.papelElenco === 'PROMESSA';

  if (playedInfo.played) {
    // 1) Resultado + atuação
    const expectedToWin = ctx.club.reputacao >= 82;
    if (ctx.teamResult === 'WIN') delta += 2.0;
    else if (ctx.teamResult === 'DRAW') delta += expectedToWin ? -0.8 : 0.3;
    else delta -= 3.2;

    delta += Math.min(3.0, playedInfo.gols * 1.4);
    delta += Math.min(2.0, playedInfo.assistencias * 1.0);

    if (playedInfo.rating >= 7.8) delta += 1.2;
    else if (playedInfo.rating <= 5.8) delta -= 2.0;

    if (playedInfo.vermelhos > 0) delta -= 4.5;
    if (playedInfo.injuredThisMatch) delta -= 3.0;

    // Jovens/rotação ficam mais satisfeitos quando ganham minutos
    if (isRotationRole && playedInfo.minutes >= 25) {
      delta += 1.0;
    }
  } else {
    // 2) Não entrou em campo
    if (player.lesionadoRodadas > 0) {
      // Lesão derruba levemente o ânimo
      delta -= 0.8;
    } else if (isPlayerSuspendedForCompetition(player)) {
      delta -= 0.5;
    } else if (isKeyRole) {
      // Promessa não cumprida / atleta de nível titular esquecido no banco
      delta -= player.papelElenco === 'ESTRELA' ? 3.2 : 2.2;
    } else if (player.overall >= ctx.avgStarterOvr - 5) {
      delta -= 1.0;
    } else {
      // Reserva/base aceita melhor, mas tende suavemente para ~72%
      if (current > 74) delta -= 0.8;
    }

    // Derrota do time também afeta o vestiário
    if (ctx.teamResult === 'LOSS') delta -= 0.8;
    else if (ctx.teamResult === 'WIN' && current < 76) delta += 0.4;
  }

  // 3) Salário relativo ao elenco & contrato expirando
  const expectedSalaryRatio =
    player.overall >= ctx.avgStarterOvr + 1
      ? 1.1
      : player.overall >= ctx.avgStarterOvr - 2
        ? 0.85
        : 0.55;
  if (
    ctx.avgSquadSalary > 0 &&
    player.salarioMensal < ctx.avgSquadSalary * expectedSalaryRatio * 0.72 &&
    isKeyRole
  ) {
    // Jogador importante ganhando bem abaixo da média salarial do elenco
    if (current > 56) delta -= 1.0;
  }

  if (player.contratoAteAno <= ctx.seasonYear && isKeyRole && current > 60) {
    // Contrato no último ano sem renovação gera inquietação
    delta -= 0.8;
  }

  // 4) Teto suave / retorno à média acima de 84% (95-100% só em fase excepcional)
  const hadStandoutGame =
    playedInfo.played &&
    (playedInfo.gols >= 1 || playedInfo.assistencias >= 1 || playedInfo.rating >= 7.7);

  if (current >= 90) {
    if (delta > 0) delta *= hadStandoutGame ? 0.3 : 0.12;
    if (!hadStandoutGame) delta -= 1.6;
  } else if (current >= 84) {
    if (delta > 0) delta *= hadStandoutGame ? 0.55 : 0.35;
    if (!hadStandoutGame && ctx.teamResult !== 'WIN') delta -= 1.0;
  }

  return clamp(Math.round(current + delta), 18, 98);
}
