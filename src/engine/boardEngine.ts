import type {
  BoardConfidenceLogEntry,
  BoardMeetingRecord,
  BoardObjective,
  BoardObjectiveStatus,
  BoardResponseOptionId,
  BoardSeasonEvaluation,
  BoardSeasonGrade,
  BoardSeasonVerdict,
  BoardState,
  BoardUltimatum,
  CareerSave,
  Club,
  ClubJobOffer,
  Competition,
  Fixture,
  GameDifficulty,
  NewsItem,
  Player,
} from '../types/index.ts';
import { formatCurrencyBRL } from './formatters.ts';
import { upsertNewsItems } from './newsFeed.ts';
import {
  createInitialFinancialState,
  getClubCreditProfile,
  syncCareerFinancialHealth,
  syncClubFinancialHealth,
} from './financeEngine.ts';
import { MAX_BENCH_SIZE, selectBestBench, selectBestStartingXI } from './squadGenerator.ts';
import { generateInitialSponsorOffers } from './sponsorshipEngine.ts';
import { generateAnnualYouthIntake } from './developmentEngine.ts';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export interface BoardDifficultyProfile {
  difficulty: GameDifficulty;
  label: string;
  description: string;
  initialConfidence: number;
  gainMultiplier: number;
  lossMultiplier: number;
  warningThreshold: number;
  ultimatumThreshold: number;
  badLossStreakTrigger: number;
  winlessStreakTrigger: number;
  ultimatumGames: number;
  ultimatumPointsTarget: number;
}

export function getBoardDifficultyProfile(difficulty: GameDifficulty = 'FACIL'): BoardDifficultyProfile {
  if (difficulty === 'DIFICIL') {
    return {
      difficulty: 'DIFICIL',
      label: 'Exigência Máxima',
      description: 'Metas mais duras, menos paciência em sequências ruins e cobrança imediata por resultados e caixa.',
      initialConfidence: 58,
      gainMultiplier: 0.82,
      lossMultiplier: 1.38,
      warningThreshold: 48,
      ultimatumThreshold: 30,
      badLossStreakTrigger: 2,
      winlessStreakTrigger: 4,
      ultimatumGames: 3,
      ultimatumPointsTarget: 6,
    };
  }
  return {
    difficulty: 'FACIL',
    label: 'Paciência Moderada',
    description: 'Metas proporcionais ao elenco, margem de recuperação em oscilações e diretoria mais paciente.',
    initialConfidence: 68,
    gainMultiplier: 1.12,
    lossMultiplier: 0.85,
    warningThreshold: 40,
    ultimatumThreshold: 24,
    badLossStreakTrigger: 3,
    winlessStreakTrigger: 5,
    ultimatumGames: 4,
    ultimatumPointsTarget: 5,
  };
}

export function getInitialManagerReputation(club: Club): number {
  return clamp(Math.round(club.reputacao * 0.72 + 12), 45, 78);
}

const CUP_STAGE_RANK: Record<string, number> = {
  PRELIMINAR: 0,
  GRUPOS: 1,
  FASE_1: 1,
  FASE_2: 1,
  OITAVAS: 2,
  QUARTAS: 3,
  SEMIFINAL: 4,
  FINAL: 5,
  TITULO: 6,
};

const CUP_STAGE_LABEL: Record<string, string> = {
  OITAVAS: 'Oitavas de Final',
  QUARTAS: 'Quartas de Final',
  SEMIFINAL: 'Semifinal',
  FINAL: 'Final',
  TITULO: 'Título',
};

function inferStageRankFromFixtureName(faseNome?: string): number {
  if (!faseNome) return 1;
  const norm = faseNome
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (norm.includes('final') && !norm.includes('semi') && !norm.includes('quarta') && !norm.includes('oitava')) {
    return 5;
  }
  if (norm.includes('semi')) return 4;
  if (norm.includes('quarta')) return 3;
  if (norm.includes('oitava') || norm.includes('3a fase') || norm.includes('3ª fase')) return 2;
  return 1;
}

function getLeagueTargetPosition(club: Club, difficulty: GameDifficulty): {
  maxPos: number;
  title: string;
  description: string;
} {
  const expLower = (club.expectativaDiretoria || '').toLowerCase();
  const isHard = difficulty === 'DIFICIL';

  if (club.divisao === 'A') {
    if (expLower.includes('título') || expLower.includes('titulo') || club.reputacao >= 87) {
      const maxPos = isHard ? 2 : 3;
      return {
        maxPos,
        title: isHard ? 'Lutar pelo título (Top 2 da Série A)' : 'Brigar pelo título (Top 3 da Série A)',
        description: isHard
          ? 'A diretoria exige disputa direta pela taça até a última rodada (mínimo 2º lugar na Série A).'
          : 'Permanecer no pelotão de frente e encerrar entre os 3 primeiros da Série A.',
      };
    }
    if (expLower.includes('g-4') || expLower.includes('direta') || club.reputacao >= 80) {
      const maxPos = isHard ? 4 : 5;
      return {
        maxPos,
        title: isHard ? 'Classificação direta à Libertadores (G-4)' : 'Vaga na Libertadores (Top 5 da Série A)',
        description: `Encerrar o Brasileirão Série A até a ${maxPos}ª colocação.`,
      };
    }
    if (expLower.includes('g-6') || expLower.includes('libertadores') || club.reputacao >= 74) {
      const maxPos = isHard ? 6 : 7;
      return {
        maxPos,
        title: isHard ? 'Garantir vaga na Libertadores (G-6)' : 'Brigar pelo G-6 (Top 7 da Série A)',
        description: `Terminar a Série A no mínimo na ${maxPos}ª posição.`,
      };
    }
    if (expLower.includes('sul-americana') || expLower.includes('metade') || club.reputacao >= 67) {
      const maxPos = isHard ? 10 : 12;
      return {
        maxPos,
        title: isHard ? 'Primeira metade da tabela (Top 10)' : 'Classificar à Sul-Americana (Top 12)',
        description: `Consolidar campanha sólida terminando até o ${maxPos}º lugar na Série A.`,
      };
    }
    const maxPos = isHard ? 14 : 16;
    return {
      maxPos,
      title: isHard ? 'Permanência segura na Série A (Top 14)' : 'Evitar o rebaixamento na Série A (Top 16)',
      description: isHard
        ? 'Fugir da zona de rebaixamento com folga, terminando até a 14ª posição.'
        : 'Manter o clube na elite brasileira (fora do Z-4).',
    };
  }

  // Série B
  if (expLower.includes('título') || expLower.includes('titulo') || club.reputacao >= 70) {
    const maxPos = isHard ? 2 : 4;
    return {
      maxPos,
      title: isHard ? 'Brigar pelo título da Série B (Top 2)' : 'Acesso à Série A (G-4 da Série B)',
      description: `Garantir o acesso encerrando até a ${maxPos}ª colocação da Série B.`,
    };
  }
  if (expLower.includes('acesso') || expLower.includes('g-4') || club.reputacao >= 64) {
    const maxPos = isHard ? 4 : 6;
    return {
      maxPos,
      title: isHard ? 'Conquistar o acesso (G-4 da Série B)' : 'Brigar pelo acesso (Top 6 da Série B)',
      description: `Terminar a Série B no mínimo na ${maxPos}ª colocação.`,
    };
  }
  if (expLower.includes('metade') || expLower.includes('segura') || club.reputacao >= 59) {
    const maxPos = isHard ? 9 : 11;
    return {
      maxPos,
      title: `Primeira metade da Série B (Top ${maxPos})`,
      description: `Fechar o campeonato entre os ${maxPos} melhores da Série B.`,
    };
  }
  const maxPos = isHard ? 14 : 16;
  return {
    maxPos,
    title: isHard ? 'Permanência segura na Série B (Top 14)' : 'Permanência na Série B (Top 16)',
    description: `Evitar a queda mantendo o clube até a ${maxPos}ª colocação.`,
  };
}

function getCupTarget(
  club: Club,
  difficulty: GameDifficulty
): {
  stage: 'OITAVAS' | 'QUARTAS' | 'SEMIFINAL' | 'FINAL' | 'TITULO';
  title: string;
  description: string;
} {
  const isHard = difficulty === 'DIFICIL';
  if (club.reputacao >= 86) {
    const stage = isHard ? 'FINAL' : 'SEMIFINAL';
    return {
      stage,
      title: isHard
        ? 'Chegar a pelo menos uma Final de Copa/Estadual'
        : 'Alcançar a Semifinal em uma Copa ou Estadual',
      description: isHard
        ? 'Decidir título em ao menos uma competição eliminatória (Copa do Brasil, Estadual ou Continental).'
        : 'Mostrar força em mata-mata atingindo pelo menos a semifinal em um torneio de copa.',
    };
  }
  if (club.reputacao >= 76) {
    const stage = isHard ? 'SEMIFINAL' : 'QUARTAS';
    return {
      stage,
      title: isHard
        ? 'Alcançar a Semifinal em Copa/Estadual'
        : 'Chegar às Quartas de Final em Copa/Estadual',
      description: `Avançar até pelo menos ${CUP_STAGE_LABEL[stage]} em Copa do Brasil, Estadual ou Continental.`,
    };
  }
  const stage = isHard ? 'QUARTAS' : 'OITAVAS';
  return {
    stage,
    title: isHard
      ? 'Alcançar as Quartas de Final em Copa/Estadual'
      : 'Avançar até as Oitavas em Copa/Estadual',
    description: `Fazer campanha competitiva chegando às ${CUP_STAGE_LABEL[stage]} em ao menos uma copa.`,
  };
}

export function generateBoardObjectives(
  club: Club,
  seasonYear: number,
  difficulty: GameDifficulty = 'FACIL'
): BoardObjective[] {
  const isHard = difficulty === 'DIFICIL';
  const leagueTarget = getLeagueTargetPosition(club, difficulty);
  const cupTarget = getCupTarget(club, difficulty);

  const minCashBRL = isHard
    ? Math.round(Math.max(2_000_000, Math.min(25_000_000, club.orcamentoInicial * 0.25)) / 500_000) * 500_000
    : 0;

  const basePromotedTarget = isHard ? 2 : 1;
  const baseGamesTarget = isHard ? 6 : 3;

  return [
    {
      id: `obj-liga-${seasonYear}`,
      categoria: 'LIGA',
      titulo: leagueTarget.title,
      descricao: leagueTarget.description,
      importancia: 'PRIORITARIO',
      status: 'NO_CAMINHO',
      progressoTexto: 'Campeonato por iniciar',
      progressoPct: 50,
      metaPosicaoMax: leagueTarget.maxPos,
    },
    {
      id: `obj-copas-${seasonYear}`,
      categoria: 'COPAS',
      titulo: cupTarget.title,
      descricao: cupTarget.description,
      importancia: 'IMPORTANTE',
      status: 'NO_CAMINHO',
      progressoTexto: 'Torneios de copa em andamento',
      progressoPct: 35,
      metaFaseCopa: cupTarget.stage,
    },
    {
      id: `obj-fin-${seasonYear}`,
      categoria: 'FINANCEIRO',
      titulo: isHard
        ? `Manter reserva financeira mínima de ${formatCurrencyBRL(minCashBRL, true)}`
        : 'Encerrar a temporada com caixa positivo',
      descricao: isHard
        ? 'Preservar liquidez acima da reserva mínima exigida pelo conselho e evitar meses no vermelho.'
        : 'Evitar déficit prolongado e fechar a temporada sem saldo negativo.',
      importancia: 'IMPORTANTE',
      status: club.orcamentoAtual >= minCashBRL ? 'NO_CAMINHO' : 'EM_RISCO',
      progressoTexto: `Caixa atual: ${formatCurrencyBRL(club.orcamentoAtual, true)}`,
      progressoPct: club.orcamentoAtual >= minCashBRL ? 80 : 30,
      metaCaixaMinBRL: minCashBRL,
    },
    {
      id: `obj-base-${seasonYear}`,
      categoria: 'BASE',
      titulo: `Integrar a base (${basePromotedTarget} promovido${basePromotedTarget > 1 ? 's' : ''} e ${baseGamesTarget}+ jogos)`,
      descricao: `Promover pelo menos ${basePromotedTarget} jovem(ns) da base nesta temporada e somar ${baseGamesTarget} aparições de atletas sub-21/base no time profissional.`,
      importancia: 'SECUNDARIO',
      status: 'NO_CAMINHO',
      progressoTexto: `0/${basePromotedTarget} promovido(s) · 0/${baseGamesTarget} jogos`,
      progressoPct: 0,
      metaBasePromovidos: basePromotedTarget,
      metaBaseJogos: baseGamesTarget,
    },
  ];
}

export function createInitialBoardState(
  club: Club,
  seasonYear: number,
  currentDate: string,
  difficulty: GameDifficulty = 'FACIL',
  options?: {
    initialConfidenceOverride?: number;
    pastEvaluations?: BoardSeasonEvaluation[];
    welcomeTitle?: string;
    welcomeMessage?: string;
  }
): BoardState {
  const profile = getBoardDifficultyProfile(difficulty);
  const startConfidence = clamp(
    options?.initialConfidenceOverride ?? profile.initialConfidence,
    25,
    92
  );
  const objetivos = generateBoardObjectives(club, seasonYear, difficulty);

  return {
    temporadaAno: seasonYear,
    clubId: club.id,
    confianca: startConfidence,
    derrotasConsecutivas: 0,
    jogosSemVencer: 0,
    vitoriasConsecutivas: 0,
    jovensPromovidosTemporada: 0,
    objetivos,
    reunioes: [
      {
        id: `meet-welcome-${club.id}-${seasonYear}`,
        data: currentDate,
        tipo: 'BOAS_VINDAS',
        titulo: options?.welcomeTitle ?? `Diretoria define metas de ${seasonYear} no ${club.nome}`,
        mensagem:
          options?.welcomeMessage ??
          `O conselho definiu os objetivos oficiais para ${seasonYear} (${profile.label}): ${objetivos[0].titulo.toLowerCase()}, bom desempenho nas copas, responsabilidade financeira e espaço para a base.`,
        respondida: true,
        exigeResposta: false,
      },
    ],
    ultimatoAtivo: null,
    historicoConfianca: [
      {
        data: currentDate,
        evento: `Início da temporada ${seasonYear} no ${club.nome}`,
        delta: 0,
        confiancaResultante: startConfidence,
      },
    ],
    avaliacoesPassadas: options?.pastEvaluations ?? [],
    demitido: false,
  };
}

/**
 * Avalia o progresso real e atualizado de cada um dos 4 objetivos (Liga, Copas, Financeiro, Base)
 * a partir do estado atual da carreira.
 */
export function evaluateBoardObjectives(
  career: CareerSave,
  board: BoardState,
  options?: { isFinal?: boolean }
): BoardObjective[] {
  const isFinal = Boolean(options?.isFinal);
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) return board.objetivos;

  const leagueComp = career.temporada.competicoes.find(
    (c) => c.tipo === 'LEAGUE' && c.divisao === userClub.divisao
  );
  const leagueStandings = leagueComp ? career.temporada.classificacoes[leagueComp.id] ?? [] : [];
  const userStanding = leagueStandings.find((r) => r.clubId === userClub.id);

  // Copas em que o clube participa
  const cupComps = career.temporada.competicoes.filter(
    (c) => c.tipo === 'CUP' && c.clubIds.includes(userClub.id)
  );
  let bestCupRank = 0;
  let bestCupLabel = 'Fase inicial';
  let wonAnyCup = false;
  let hasActiveCup = false;

  for (const comp of cupComps) {
    if (comp.campeaoClubId === userClub.id) {
      wonAnyCup = true;
      bestCupRank = 6;
      bestCupLabel = `Campeão (${comp.nomeCurto})`;
      continue;
    }
    const isDirectFinalSupercup =
      comp.categoria === 'SUPERCOPA_BRASIL' || comp.categoria === 'RECOPA_SULAMERICANA';
    const clubCupFixtures = career.temporada.partidas.filter(
      (f) =>
        f.competitionId === comp.id &&
        (f.homeClubId === userClub.id || f.awayClubId === userClub.id)
    );
    const hasPendingInComp = clubCupFixtures.some((f) => f.status === 'AGENDADO');
    if (hasPendingInComp || (!comp.campeaoClubId && clubCupFixtures.length === 0)) {
      hasActiveCup = true;
    }
    if (isDirectFinalSupercup) continue;
    for (const f of clubCupFixtures) {
      const rank = inferStageRankFromFixtureName(f.fase);
      if (rank > bestCupRank) {
        bestCupRank = rank;
        bestCupLabel = `${f.fase ?? 'Mata-mata'} (${comp.nomeCurto})`;
      }
    }
  }

  // Base: jogos de atletas sub-21 ou marcados como base/coringa no time profissional
  const userPlayers = career.jogadores.filter((p) => p.clubId === userClub.id);
  const youthGames = userPlayers
    .filter((p) => p.ehBaseOuCoringa || p.idade <= 21)
    .reduce((sum, p) => sum + (p.estatisticas.jogos || 0), 0);
  const promotedCount = board.jovensPromovidosTemporada ?? 0;

  const finState = syncCareerFinancialHealth(career, career.temporada.dataAtual);
  const creditProfile = getClubCreditProfile(
    userClub,
    career.patrocinioAtivo ?? null,
    career.emprestimosBancarios ?? [],
    career.obrigacoesTransferencia ?? []
  );

  return board.objetivos.map((obj) => {
    if (obj.categoria === 'LIGA') {
      const maxPos = obj.metaPosicaoMax ?? 12;
      if (!userStanding || userStanding.jogos === 0) {
        return {
          ...obj,
          status: 'NO_CAMINHO' as BoardObjectiveStatus,
          progressoTexto: `Meta: Top ${maxPos} · Aguardando estreia`,
          progressoPct: 50,
        };
      }
      const pos = userStanding.posicao;
      const games = userStanding.jogos;
      const exceeded = pos === 1 || (maxPos >= 4 && pos <= Math.max(1, maxPos - 2));
      const met = pos <= maxPos;

      let status: BoardObjectiveStatus;
      if (isFinal) {
        status = exceeded ? 'SUPERADO' : met ? 'CUMPRIDO' : 'FRACASSADO';
      } else if (games < 5) {
        status = met ? 'NO_CAMINHO' : pos <= maxPos + 4 ? 'NO_CAMINHO' : 'EM_RISCO';
      } else {
        if (exceeded && games >= 18) status = 'SUPERADO';
        else if (met) status = 'NO_CAMINHO';
        else if (pos <= maxPos + 3) status = 'EM_RISCO';
        else status = 'EM_RISCO';
      }

      const pct = met
        ? clamp(Math.round(75 + ((maxPos - pos + 1) / Math.max(1, maxPos)) * 25), 75, 100)
        : clamp(Math.round(70 - (pos - maxPos) * 7), 10, 68);

      return {
        ...obj,
        status,
        progressoTexto: `${pos}º lugar (${userStanding.pontos} pts em ${games}/38 jogos) · Meta: até ${maxPos}º`,
        progressoPct: pct,
      };
    }

    if (obj.categoria === 'COPAS') {
      const targetStage = obj.metaFaseCopa ?? 'QUARTAS';
      const targetRank = CUP_STAGE_RANK[targetStage] ?? 3;
      const exceeded = wonAnyCup || bestCupRank > targetRank;
      const met = bestCupRank >= targetRank;

      let status: BoardObjectiveStatus;
      if (exceeded) {
        status = 'SUPERADO';
      } else if (met) {
        status = 'CUMPRIDO';
      } else if (isFinal || !hasActiveCup) {
        status = 'FRACASSADO';
      } else {
        status = 'NO_CAMINHO';
      }

      const pct = exceeded
        ? 100
        : met
          ? 92
          : clamp(Math.round((bestCupRank / Math.max(1, targetRank)) * 85), 15, 80);

      return {
        ...obj,
        status,
        progressoTexto:
          bestCupRank > 0
            ? `Melhor campanha: ${bestCupLabel} · Alvo: ${CUP_STAGE_LABEL[targetStage]}`
            : `Em disputa (${cupComps.length} copa${cupComps.length === 1 ? '' : 's'}) · Alvo: ${CUP_STAGE_LABEL[targetStage]}`,
        progressoPct: pct,
      };
    }

    if (obj.categoria === 'FINANCEIRO') {
      const minCash = obj.metaCaixaMinBRL ?? 0;
      const cash = userClub.orcamentoAtual;
      const redMonths = finState.mesesCaixaNegativoConsecutivos;
      const banActive = Boolean(finState.transferBan?.ativo);
      const debtRatio = creditProfile.percentualUtilizado;
      const strongBuffer = Math.max(minCash + 8_000_000, Math.round(userClub.orcamentoInicial * 0.65));

      let status: BoardObjectiveStatus;
      if (finState.nivelCrise === 'RISCO_DEMISSAO') {
        status = 'FRACASSADO';
      } else if (banActive) {
        status = isFinal ? 'FRACASSADO' : 'EM_RISCO';
      } else if (cash >= strongBuffer && redMonths === 0 && debtRatio <= 20) {
        status = isFinal ? 'SUPERADO' : 'NO_CAMINHO';
      } else if (cash >= minCash && redMonths <= 1 && debtRatio <= 60) {
        status = isFinal ? 'CUMPRIDO' : 'NO_CAMINHO';
      } else if (cash >= 0 && debtRatio > 60) {
        status = isFinal ? 'EM_RISCO' : 'NO_CAMINHO';
      } else {
        status = isFinal ? 'FRACASSADO' : 'EM_RISCO';
      }

      const pct = banActive
        ? clamp(28 - finState.transferBan!.mesesCaloteConsecutivos * 8, 5, 28)
        : cash >= strongBuffer && debtRatio <= 20
          ? 100
          : cash >= minCash && debtRatio <= 60
            ? 82
            : cash >= 0
              ? clamp(62 - Math.round(debtRatio * 0.25), 35, 62)
              : clamp(32 - redMonths * 8, 8, 32);

      const extras: string[] = [];
      if (banActive) extras.push('Transfer Ban ativo');
      if (creditProfile.dividaPrincipalAtivaBRL > 0) {
        extras.push(`Dívida: ${formatCurrencyBRL(creditProfile.dividaPrincipalAtivaBRL, true)} (${debtRatio}% lim.)`);
      } else if (redMonths > 0) {
        extras.push(`${redMonths} mês(es) no vermelho`);
      }

      return {
        ...obj,
        status,
        progressoTexto: `Caixa: ${formatCurrencyBRL(cash, true)} · Mínimo: ${formatCurrencyBRL(minCash, true)}${
          extras.length > 0 ? ` · ${extras.join(' · ')}` : ''
        }`,
        progressoPct: pct,
      };
    }

    // BASE
    const targetPromoted = obj.metaBasePromovidos ?? 1;
    const targetGames = obj.metaBaseJogos ?? 3;
    const metPromoted = promotedCount >= targetPromoted;
    const metGames = youthGames >= targetGames;
    const exceeded = promotedCount >= targetPromoted + 1 && youthGames >= targetGames + 5;

    let status: BoardObjectiveStatus;
    if (exceeded) status = 'SUPERADO';
    else if (metPromoted && metGames) status = 'CUMPRIDO';
    else if (isFinal) status = 'FRACASSADO';
    else if (promotedCount > 0 || youthGames > 0) status = 'NO_CAMINHO';
    else status = 'NO_CAMINHO';

    const promoRatio = clamp(promotedCount / Math.max(1, targetPromoted), 0, 1);
    const gamesRatio = clamp(youthGames / Math.max(1, targetGames), 0, 1);
    const pct = Math.round((promoRatio * 0.5 + gamesRatio * 0.5) * 100);

    return {
      ...obj,
      status,
      progressoTexto: `${promotedCount}/${targetPromoted} promovido(s) · ${youthGames}/${targetGames} jogos sub-21/base`,
      progressoPct: pct,
    };
  });
}

/**
 * Garante que saves novos ou legados tenham `diretoria` e `reputacaoTecnico` coerentes e sincronizados.
 */
export function ensureCareerBoardState(career: CareerSave): CareerSave {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) return career;

  const difficulty = career.dificuldade ?? 'FACIL';
  const repTecnico =
    typeof career.reputacaoTecnico === 'number'
      ? clamp(career.reputacaoTecnico, 10, 99)
      : getInitialManagerReputation(userClub);

  let board = career.diretoria;
  if (!board || board.clubId !== userClub.id || board.temporadaAno !== career.temporada.ano) {
    board = createInitialBoardState(
      userClub,
      career.temporada.ano,
      career.temporada.dataAtual,
      difficulty,
      {
        pastEvaluations: board?.avaliacoesPassadas ?? [],
      }
    );
  }

  const evaluatedObjectives = evaluateBoardObjectives(career, board);
  const objectivesChanged =
    JSON.stringify(evaluatedObjectives) !== JSON.stringify(board.objetivos);

  if (
    career.diretoria &&
    career.diretoria.clubId === board.clubId &&
    career.diretoria.temporadaAno === board.temporadaAno &&
    typeof career.reputacaoTecnico === 'number' &&
    !objectivesChanged
  ) {
    return career;
  }

  return {
    ...career,
    reputacaoTecnico: repTecnico,
    diretoria: {
      ...board,
      objetivos: evaluatedObjectives,
    },
  };
}

function getStandingPosition(career: CareerSave, club: Club): number {
  const comp = career.temporada.competicoes.find(
    (c) => c.tipo === 'LEAGUE' && c.divisao === club.divisao
  );
  if (!comp) return 10;
  const row = (career.temporada.classificacoes[comp.id] ?? []).find((r) => r.clubId === club.id);
  return row?.posicao ?? 10;
}

/**
 * Gera 3 propostas reais de outros clubes brasileiros compatíveis com a reputação do treinador
 * quando ele é demitido por confiança zerada.
 */
export function generatePostDismissalJobOffers(
  career: CareerSave,
  dismissedClubId: string,
  managerReputation: number
): ClubJobOffer[] {
  const difficulty = career.dificuldade ?? 'FACIL';
  const candidates = career.clubes.filter(
    (c) => !c.ehClubeAuxiliar && c.id !== dismissedClubId && (c.divisao === 'A' || c.divisao === 'B')
  );

  // Score de compatibilidade: clubes abaixo/próximos da reputação do técnico e preferencialmente buscando reação
  const maxReachRep = clamp(managerReputation + (difficulty === 'DIFICIL' ? 4 : 10), 58, 86);
  const scored = candidates
    .map((club) => {
      const pos = getStandingPosition(career, club);
      const repDiff = Math.abs(club.reputacao - (managerReputation - 5));
      const needsCoachBonus = pos >= 11 ? 14 : pos >= 7 ? 6 : 0;
      const unreachablePenalty = club.reputacao > maxReachRep ? 45 : 0;
      const score = 100 - repDiff * 2 + needsCoachBonus - unreachablePenalty;
      return { club, pos, score };
    })
    .sort((a, b) => b.score - a.score);

  const picked: Array<{ club: Club; pos: number }> = [];
  const serieAPick = scored.find((s) => s.club.divisao === 'A' && s.club.reputacao <= maxReachRep);
  if (serieAPick) picked.push({ club: serieAPick.club, pos: serieAPick.pos });

  const serieBPicks = scored
    .filter((s) => s.club.divisao === 'B' && !picked.some((p) => p.club.id === s.club.id))
    .slice(0, 2);
  for (const bp of serieBPicks) {
    picked.push({ club: bp.club, pos: bp.pos });
  }

  // Completa até 3 ofertas se necessário
  for (const item of scored) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.club.id === item.club.id)) {
      picked.push({ club: item.club, pos: item.pos });
    }
  }

  return picked.slice(0, 3).map(({ club, pos }, idx) => ({
    id: `job-offer-${club.id}-${Date.now()}-${idx}`,
    clubId: club.id,
    clubNome: club.nome,
    clubSigla: club.sigla,
    divisao: club.divisao,
    reputacao: club.reputacao,
    posicaoAtual: pos,
    orcamentoAtual: club.orcamentoAtual,
    expectativaDiretoria: club.expectativaDiretoria,
    confiancaInicial: difficulty === 'DIFICIL' ? 56 : 65,
    mensagem:
      pos >= 14
        ? `A diretoria do ${club.nome} busca uma virada imediata na Série ${club.divisao} e oferece o comando técnico até o fim da temporada.`
        : `O ${club.nome} avalia seu currículo (Reputação ${managerReputation}) como ideal para conduzir o projeto na Série ${club.divisao}.`,
  }));
}

function triggerDismissal(
  career: CareerSave,
  board: BoardState,
  dateISO: string,
  reason: string
): { board: BoardState; nextManagerRep: number; news: NewsItem } {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  const currentRep =
    career.reputacaoTecnico ?? (userClub ? getInitialManagerReputation(userClub) : 60);
  const nextManagerRep = clamp(currentRep - (career.dificuldade === 'DIFICIL' ? 10 : 7), 30, 99);
  const offers = generatePostDismissalJobOffers(career, career.clubIdUsuario, nextManagerRep);

  const meeting: BoardMeetingRecord = {
    id: `meet-fired-${dateISO}-${Date.now()}`,
    data: dateISO,
    tipo: 'DEMISSAO',
    titulo: `Demissão confirmada no ${userClub?.nome ?? 'clube'}`,
    mensagem: `${reason} A diretoria decidiu encerrar seu ciclo no comando técnico. Você recebeu ${offers.length} propostas de outros clubes para continuar sua carreira.`,
    deltaConfianca: -board.confianca,
    respondida: false,
    exigeResposta: false,
  };

  const news: NewsItem = {
    id: `news-board-fired-${dateISO}`,
    eventKey: `board-fired:${career.clubIdUsuario}:${career.temporada.ano}`,
    data: dateISO,
    tipo: 'DIRETORIA',
    titulo: `URGENTE: ${userClub?.nome ?? 'Clube'} anuncia demissão de ${career.nomeTecnico}`,
    resumo: `${reason} Confiança da diretoria chegou a 0%.`,
    clubId: career.clubIdUsuario,
  };

  return {
    board: {
      ...board,
      confianca: 0,
      demitido: true,
      demitidoEm: dateISO,
      motivoDemissao: reason,
      ofertasNovoClube: offers,
      ultimatoAtivo: null,
      reunioes: [meeting, ...board.reunioes].slice(0, 25),
      historicoConfianca: [
        ...board.historicoConfianca,
        {
          data: dateISO,
          evento: 'Demissão pela diretoria',
          delta: -board.confianca,
          confiancaResultante: 0,
        },
      ].slice(-40),
    },
    nextManagerRep,
    news,
  };
}

/**
 * Atualiza confiança, sequências, ultimato, reuniões e possível demissão após cada jogo do usuário.
 */
export function processBoardPostMatchTick(
  career: CareerSave,
  userFixture: Fixture
): CareerSave {
  const ensured = ensureCareerBoardState(career);
  const userClub = ensured.clubes.find((c) => c.id === ensured.clubIdUsuario);
  if (!userClub || !ensured.diretoria || ensured.diretoria.demitido) return ensured;

  const isHome = userFixture.homeClubId === userClub.id;
  const isAway = userFixture.awayClubId === userClub.id;
  if (!isHome && !isAway) return ensured;
  if (userFixture.homeGols === null || userFixture.awayGols === null) return ensured;

  const opponentId = isHome ? userFixture.awayClubId : userFixture.homeClubId;
  const opponent = ensured.clubes.find((c) => c.id === opponentId);
  const userGoals = isHome ? userFixture.homeGols : userFixture.awayGols;
  const oppGoals = isHome ? userFixture.awayGols : userFixture.homeGols;
  const goalDiff = userGoals - oppGoals;

  // Considera pênaltis em mata-mata
  let outcome: 'V' | 'E' | 'D' = goalDiff > 0 ? 'V' : goalDiff < 0 ? 'D' : 'E';
  if (
    outcome === 'E' &&
    userFixture.penaltisHome !== null &&
    userFixture.penaltisHome !== undefined &&
    userFixture.penaltisAway !== null &&
    userFixture.penaltisAway !== undefined
  ) {
    const userPen = isHome ? userFixture.penaltisHome : userFixture.penaltisAway;
    const oppPen = isHome ? userFixture.penaltisAway : userFixture.penaltisHome;
    if (userPen > oppPen) outcome = 'V';
    else if (userPen < oppPen) outcome = 'D';
  }

  const difficulty = ensured.dificuldade ?? 'FACIL';
  const profile = getBoardDifficultyProfile(difficulty);
  const board = ensured.diretoria;
  const repGap = (opponent?.reputacao ?? userClub.reputacao) - userClub.reputacao; // positivo = rival mais forte
  const comp = ensured.temporada.competicoes.find((c) => c.id === userFixture.competitionId);
  const isKnockout = Boolean(userFixture.isMataMata || comp?.tipo === 'CUP');

  const nextLossStreak = outcome === 'D' ? board.derrotasConsecutivas + 1 : 0;
  const nextWinlessStreak = outcome === 'V' ? 0 : board.jogosSemVencer + 1;
  const nextWinStreak = outcome === 'V' ? board.vitoriasConsecutivas + 1 : 0;

  let rawDelta = 0;
  if (outcome === 'V') {
    rawDelta = 4;
    if (repGap >= 4) rawDelta += 2;
    if (!isHome) rawDelta += 1;
    if (goalDiff >= 3) rawDelta += 2;
    if (isKnockout) rawDelta += 1;
    if (nextWinStreak >= 3) rawDelta += 2;
  } else if (outcome === 'E') {
    if (repGap >= 6) rawDelta = 1;
    else if (repGap <= -6 && isHome) rawDelta = -3;
    else if (isHome) rawDelta = -1;
    else rawDelta = 0;
  } else {
    // Derrota
    rawDelta = -6;
    if (isHome) rawDelta -= 2;
    if (repGap <= -5) rawDelta -= 2; // perdeu para time bem mais fraco
    if (goalDiff <= -3) rawDelta -= 3; // goleada sofrida
    if (isKnockout) rawDelta -= 2;
    if (nextLossStreak >= 2) rawDelta -= 3;
    if (nextLossStreak >= 3) rawDelta -= 3;
    if (nextLossStreak >= 4) rawDelta -= 3;
  }

  // Pressão pela colocação na liga a partir da 6ª rodada
  const leagueObj = board.objetivos.find((o) => o.categoria === 'LIGA');
  const leagueComp = ensured.temporada.competicoes.find(
    (c) => c.tipo === 'LEAGUE' && c.divisao === userClub.divisao
  );
  const userStanding = leagueComp
    ? (ensured.temporada.classificacoes[leagueComp.id] ?? []).find((r) => r.clubId === userClub.id)
    : undefined;
  if (userStanding && userStanding.jogos >= 6 && leagueObj?.metaPosicaoMax) {
    const posGap = userStanding.posicao - leagueObj.metaPosicaoMax;
    if (posGap >= 5 && outcome !== 'V') {
      rawDelta -= 2;
    } else if (posGap <= -2 && outcome === 'V') {
      rawDelta += 1;
    }
  }

  // Aplica multiplicador de dificuldade
  const scaledDelta =
    rawDelta > 0
      ? Math.max(1, Math.round(rawDelta * profile.gainMultiplier))
      : rawDelta < 0
        ? Math.min(-1, Math.round(rawDelta * profile.lossMultiplier))
        : 0;

  let nextConfidence = clamp(board.confianca + scaledDelta, 0, 100);
  const matchDate = userFixture.data || ensured.temporada.dataAtual;
  const oppLabel = opponent?.sigla ?? 'ADV';
  const scoreLabel = `${userClub.sigla} ${userGoals}x${oppGoals} ${oppLabel}`;

  const logEntries: BoardConfidenceLogEntry[] = [
    ...board.historicoConfianca,
    {
      data: matchDate,
      evento:
        outcome === 'V'
          ? `Vitória: ${scoreLabel}`
          : outcome === 'E'
            ? `Empate: ${scoreLabel}`
            : `Derrota: ${scoreLabel}${nextLossStreak >= 2 ? ` (${nextLossStreak}ª seguida)` : ''}`,
      delta: scaledDelta,
      confiancaResultante: nextConfidence,
    },
  ];

  let nextReunioes = [...board.reunioes];
  let nextUltimatum: BoardUltimatum | null = board.ultimatoAtivo ?? null;
  const newNews: NewsItem[] = [];

  // Processa ultimato ativo (se houver)
  if (nextUltimatum && nextUltimatum.ativo) {
    const ptsEarned = outcome === 'V' ? 3 : outcome === 'E' ? 1 : 0;
    const updatedPoints = nextUltimatum.pontosObtidos + ptsEarned;
    const updatedRemaining = Math.max(0, nextUltimatum.jogosRestantes - 1);

    if (updatedPoints >= nextUltimatum.pontosAlvo) {
      // Ultimato cumprido!
      const relief = difficulty === 'DIFICIL' ? 8 : 11;
      nextConfidence = clamp(nextConfidence + relief, 0, 100);
      nextUltimatum = null;
      nextReunioes = [
        {
          id: `meet-ult-ok-${matchDate}-${Date.now()}`,
          data: matchDate,
          tipo: 'ELOGIO',
          titulo: 'Ultimato cumprido — diretoria renova voto de confiança',
          mensagem: `A equipe respondeu sob pressão e alcançou ${updatedPoints} pontos na sequência decisiva. A diretoria suspendeu o ultimato e devolveu fôlego ao trabalho (+${relief}% de confiança).`,
          deltaConfianca: relief,
          respondida: true,
          exigeResposta: false,
        },
        ...nextReunioes,
      ];
      logEntries.push({
        data: matchDate,
        evento: 'Ultimato cumprido com sucesso',
        delta: relief,
        confiancaResultante: nextConfidence,
      });
      newNews.push({
        id: `news-board-ult-ok-${matchDate}`,
        eventKey: `board-ultimatum:${userClub.id}:${ensured.temporada.ano}`,
        data: matchDate,
        tipo: 'DIRETORIA',
        titulo: `Diretoria do ${userClub.nome} banca ${ensured.nomeTecnico} após reação`,
        resumo: `Meta emergencial atingida (${updatedPoints} pts). Confiança sobe para ${nextConfidence}%.`,
        clubId: userClub.id,
      });
    } else if (updatedRemaining === 0) {
      // Ultimato fracassado!
      const penalty = difficulty === 'DIFICIL' ? -28 : -18;
      nextConfidence = clamp(nextConfidence + penalty, 0, 100);
      nextUltimatum = null;
      logEntries.push({
        data: matchDate,
        evento: `Ultimato não cumprido (${updatedPoints}/${board.ultimatoAtivo?.pontosAlvo ?? 0} pts)`,
        delta: penalty,
        confiancaResultante: nextConfidence,
      });

      if (nextConfidence <= 0 || (difficulty === 'DIFICIL' && nextConfidence <= 12)) {
        nextConfidence = 0;
      } else {
        nextReunioes = [
          {
            id: `meet-ult-fail-${matchDate}-${Date.now()}`,
            data: matchDate,
            tipo: 'CONFIANCA_BAIXA',
            titulo: 'Ultimato não cumprido — cargo por um fio',
            mensagem: `A equipe somou apenas ${updatedPoints} ponto(s) na sequência decisiva. A confiança despencou para ${nextConfidence}% e qualquer novo tropeço pode resultar em demissão imediata.`,
            deltaConfianca: penalty,
            respondida: false,
            exigeResposta: true,
          },
          ...nextReunioes,
        ];
      }
    } else {
      nextUltimatum = {
        ...nextUltimatum,
        pontosObtidos: updatedPoints,
        jogosRestantes: updatedRemaining,
      };
    }
  }

  // Checa título de copa conquistado neste jogo (ex.: Final de Estadual/Copa do Brasil/Supercopa/Libertadores/Recopa)
  if (
    comp &&
    comp.tipo === 'CUP' &&
    comp.campeaoClubId === userClub.id &&
    !nextReunioes.some((m) => m.id === `meet-title-${comp.id}`)
  ) {
    const titleBoost = difficulty === 'DIFICIL' ? 12 : 15;
    nextConfidence = clamp(nextConfidence + titleBoost, 0, 100);
    nextReunioes = [
      {
        id: `meet-title-${comp.id}`,
        data: matchDate,
        tipo: 'ELOGIO',
        titulo: `Diretoria celebra título: ${comp.nomeCurto}`,
        mensagem: `A conquista da ${comp.nomeCurto} reforçou enormemente seu prestígio interno (+${titleBoost}% de confiança).`,
        deltaConfianca: titleBoost,
        respondida: true,
        exigeResposta: false,
      },
      ...nextReunioes,
    ];
    logEntries.push({
      data: matchDate,
      evento: `Título conquistado (${comp.nomeCurto})`,
      delta: titleBoost,
      confiancaResultante: nextConfidence,
    });
  }

  // Verifica demissão se confiança zerou
  if (nextConfidence <= 0) {
    const reason =
      nextLossStreak >= 3
        ? `Após ${nextLossStreak} derrotas consecutivas e confiança zerada, a diretoria perdeu a convicção no trabalho.`
        : `A sequência negativa de resultados levou a confiança da diretoria a 0%.`;
    const fired = triggerDismissal(
      ensured,
      {
        ...board,
        confianca: board.confianca,
        derrotasConsecutivas: nextLossStreak,
        jogosSemVencer: nextWinlessStreak,
        vitoriasConsecutivas: nextWinStreak,
        reunioes: nextReunioes,
        historicoConfianca: logEntries.slice(-40),
      },
      matchDate,
      reason
    );
    return {
      ...ensured,
      reputacaoTecnico: fired.nextManagerRep,
      diretoria: {
        ...fired.board,
        objetivos: evaluateBoardObjectives(ensured, fired.board),
      },
      noticias: upsertNewsItems(ensured.noticias, [...newNews, fired.news], 60),
    };
  }

  // Verifica disparo de avisos e reuniões em sequências ruins / confiança baixa
  const hasRecentSameKind = (kind: BoardMeetingRecord['tipo'], minDays = 10) => {
    const last = nextReunioes.find((m) => m.tipo === kind);
    if (!last) return false;
    const d1 = new Date(`${last.data}T12:00:00Z`).getTime();
    const d2 = new Date(`${matchDate}T12:00:00Z`).getTime();
    return Math.abs(d2 - d1) < minDays * 86_400_000;
  };

  if (nextConfidence <= profile.ultimatumThreshold && !nextUltimatum) {
    const ult: BoardUltimatum = {
      id: `ult-${matchDate}-${Date.now()}`,
      criadoEm: matchDate,
      motivo: `Confiança crítica (${nextConfidence}%) após sequência negativa`,
      jogosRestantes: profile.ultimatumGames,
      jogosTotal: profile.ultimatumGames,
      pontosAlvo: profile.ultimatumPointsTarget,
      pontosObtidos: 0,
      ativo: true,
    };
    nextUltimatum = ult;
    nextReunioes = [
      {
        id: `meet-ult-${matchDate}-${Date.now()}`,
        data: matchDate,
        tipo: 'ULTIMATO',
        titulo: `ULTIMATO DA DIRETORIA: ${ult.pontosAlvo} pontos nos próximos ${ult.jogosTotal} jogos`,
        mensagem: `A confiança caiu para ${nextConfidence}%. O conselho convocou reunião de emergência: você precisa somar pelo menos ${ult.pontosAlvo} pontos nas próximas ${ult.jogosTotal} partidas para manter o cargo.`,
        respondida: false,
        exigeResposta: true,
      },
      ...nextReunioes,
    ];
    newNews.push({
      id: `news-board-ult-${matchDate}`,
      eventKey: `board-ultimatum:${userClub.id}:${ensured.temporada.ano}`,
      data: matchDate,
      tipo: 'DIRETORIA',
      titulo: `Pressão máxima: Diretoria dá ultimato a ${ensured.nomeTecnico} no ${userClub.nome}`,
      resumo: `Com confiança em ${nextConfidence}%, comissão técnica precisa de ${ult.pontosAlvo} pontos em ${ult.jogosTotal} jogos para evitar demissão.`,
      clubId: userClub.id,
    });
  } else if (
    (nextLossStreak >= profile.badLossStreakTrigger || nextWinlessStreak >= profile.winlessStreakTrigger) &&
    !hasRecentSameKind('SEQUENCIA_RUIM', 8)
  ) {
    const streakText =
      nextLossStreak >= profile.badLossStreakTrigger
        ? `${nextLossStreak} derrotas consecutivas`
        : `${nextWinlessStreak} jogos sem vencer`;
    nextReunioes = [
      {
        id: `meet-streak-${matchDate}-${Date.now()}`,
        data: matchDate,
        tipo: 'SEQUENCIA_RUIM',
        titulo: `Reunião de cobrança: ${streakText}`,
        mensagem: `A diretoria está preocupada com a sequência de ${streakText} (confiança atual: ${nextConfidence}%). Compareça na tela da Diretoria para se posicionar e apresentar o plano de reação.`,
        respondida: false,
        exigeResposta: true,
      },
      ...nextReunioes,
    ];
    newNews.push({
      id: `news-board-streak-${matchDate}`,
      eventKey: `board-pressure:${userClub.id}:${matchDate.slice(0, 7)}`,
      data: matchDate,
      tipo: 'DIRETORIA',
      titulo: `Diretoria do ${userClub.nome} cobra reação após ${streakText}`,
      resumo: `Confiança do conselho caiu para ${nextConfidence}%. Reunião aberta na aba Diretoria.`,
      clubId: userClub.id,
    });
  } else if (
    nextConfidence <= profile.warningThreshold &&
    board.confianca > profile.warningThreshold &&
    !hasRecentSameKind('CONFIANCA_BAIXA', 12)
  ) {
    nextReunioes = [
      {
        id: `meet-low-${matchDate}-${Date.now()}`,
        data: matchDate,
        tipo: 'CONFIANCA_BAIXA',
        titulo: `Aviso da diretoria: confiança em zona de alerta (${nextConfidence}%)`,
        mensagem: `Os resultados recentes reduziram o respaldo interno para ${nextConfidence}%. Uma recuperação rápida é necessária para evitar um ultimato oficial.`,
        respondida: false,
        exigeResposta: true,
      },
      ...nextReunioes,
    ];
  } else if (
    nextWinStreak >= 4 &&
    nextConfidence >= 76 &&
    !hasRecentSameKind('ELOGIO', 20)
  ) {
    nextReunioes = [
      {
        id: `meet-praise-${matchDate}-${Date.now()}`,
        data: matchDate,
        tipo: 'ELOGIO',
        titulo: `Diretoria elogia fase excelente (${nextWinStreak} vitórias seguidas)`,
        mensagem: `O conselho destacou a consistência da equipe nas últimas ${nextWinStreak} partidas. A confiança atingiu ${nextConfidence}%.`,
        respondida: true,
        exigeResposta: false,
      },
      ...nextReunioes,
    ];
  }

  const nextBoard: BoardState = {
    ...board,
    confianca: nextConfidence,
    derrotasConsecutivas: nextLossStreak,
    jogosSemVencer: nextWinlessStreak,
    vitoriasConsecutivas: nextWinStreak,
    reunioes: nextReunioes.slice(0, 25),
    ultimatoAtivo: nextUltimatum,
    historicoConfianca: logEntries.slice(-40),
  };

  return {
    ...ensured,
    diretoria: {
      ...nextBoard,
      objetivos: evaluateBoardObjectives(ensured, nextBoard),
    },
    noticias:
      newNews.length > 0 ? upsertNewsItems(ensured.noticias, newNews, 60) : ensured.noticias,
  };
}

/**
 * Integra o fechamento financeiro mensal à confiança da diretoria (modelo mais tolerante):
 * - 1º mês no vermelho ou endividamento alto: desgaste leve, sem risco de demissão
 * - Transfer Ban recuperável: desgaste moderado + piso protetor de 15% na confiança para perdas financeiras
 * - Calote grave (3+ meses) ou insolvência estrutural (5+ meses no vermelho com crédito esgotado):
 *   remove o piso protetor e dispara demissão por insolvência financeira
 */
export function processBoardMonthlyFinanceTick(
  career: CareerSave,
  closedMonthKey: string,
  currentDateISO: string
): CareerSave {
  const ensured = ensureCareerBoardState(career);
  const userClub = ensured.clubes.find((c) => c.id === ensured.clubIdUsuario);
  if (!userClub || !ensured.diretoria || ensured.diretoria.demitido) return ensured;

  const board = ensured.diretoria;
  if (board.ultimoMesFinanceiroAvaliado === closedMonthKey) return ensured;

  const difficulty = ensured.dificuldade ?? 'FACIL';
  const finState = syncCareerFinancialHealth(ensured, currentDateISO);
  const creditProfile = getClubCreditProfile(
    userClub,
    ensured.patrocinioAtivo ?? null,
    ensured.emprestimosBancarios ?? [],
    ensured.obrigacoesTransferencia ?? []
  );
  const finObj = board.objetivos.find((o) => o.categoria === 'FINANCEIRO');
  const minCash = finObj?.metaCaixaMinBRL ?? 0;

  const banActive = Boolean(finState.transferBan?.ativo);
  const isSevereInsolvency = finState.nivelCrise === 'RISCO_DEMISSAO';
  const severeMonths = finState.mesesInsolvenciaGraveConsecutivos ?? 0;
  const hasUnansweredFinanceMeeting = board.reunioes.some(
    (m) => m.tipo === 'CRISE_FINANCEIRA' && m.exigeResposta && !m.respondida
  );

  let delta = 0;
  let eventLabel = '';
  let meeting: BoardMeetingRecord | null = null;
  let applyFinanceProtectionFloor = true;

  if (isSevereInsolvency) {
    applyFinanceProtectionFloor = false;
    delta = difficulty === 'DIFICIL' ? -18 : -12;
    const overdue = creditProfile.dividaTotalAtrasadaBRL;
    eventLabel =
      overdue > 0
        ? `Insolvência grave: calote de ${formatCurrencyBRL(overdue, true)}`
        : `Insolvência estrutural (${finState.mesesCaixaNegativoConsecutivos} meses no vermelho sem crédito)`;
    meeting = {
      id: `meet-fin-severe-${closedMonthKey}`,
      data: currentDateISO,
      tipo: 'CRISE_FINANCEIRA',
      titulo: `Último aviso: insolvência grave no ${userClub.nome}`,
      mensagem: `O clube atingiu estado crítico de calote/insolvência (${formatCurrencyBRL(
        userClub.orcamentoAtual,
        true
      )} em caixa${
        overdue > 0 ? ` e ${formatCurrencyBRL(overdue, true)} em parcelas vencidas` : ''
      }). A diretoria reduziu a confiança em ${Math.abs(
        delta
      )}% e demitirá a comissão técnica se a dívida não for regularizada imediatamente.`,
      deltaConfianca: delta,
      respondida: false,
      exigeResposta: true,
    };
  } else if (banActive) {
    delta = difficulty === 'DIFICIL' ? -6 : -4;
    eventLabel = `Transfer Ban ativo em ${closedMonthKey}`;
    if (!hasUnansweredFinanceMeeting) {
      meeting = {
        id: `meet-fin-ban-${closedMonthKey}`,
        data: currentDateISO,
        tipo: 'CRISE_FINANCEIRA',
        titulo: `Cobrança da diretoria: Transfer Ban ativo`,
        mensagem: `${
          finState.transferBan?.descricao ?? 'O clube está sob restrição de contratações.'
        } A diretoria mantém respaldo temporário para você reestruturar o elenco via vendas, base ou crédito bancário, mas espera regularização rápida.`,
        deltaConfianca: delta,
        respondida: false,
        exigeResposta: true,
      };
    }
  } else if (userClub.orcamentoAtual < 0) {
    delta = difficulty === 'DIFICIL' ? -3 : -2;
    eventLabel = `Alerta financeiro: caixa negativo em ${closedMonthKey}`;
  } else if (creditProfile.percentualUtilizado > 65) {
    delta = difficulty === 'DIFICIL' ? -3 : -1;
    eventLabel = `Endividamento bancário elevado (${creditProfile.percentualUtilizado}% do limite)`;
  } else if (userClub.orcamentoAtual < minCash) {
    delta = difficulty === 'DIFICIL' ? -2 : -1;
    eventLabel = `Caixa abaixo da reserva mínima (${formatCurrencyBRL(minCash, true)})`;
  } else if (
    userClub.orcamentoAtual >= minCash &&
    creditProfile.percentualUtilizado <= 50 &&
    board.confianca < 82
  ) {
    delta = creditProfile.dividaPrincipalAtivaBRL === 0 ? 2 : 1;
    eventLabel = `Saúde financeira em dia no fechamento de ${closedMonthKey}`;
  }

  let nextConfidence = clamp(board.confianca + delta, 0, 100);
  if (applyFinanceProtectionFloor && delta < 0) {
    // Piso protetor de 15%: desgaste financeiro moderado / Transfer Ban recuperável não demite sozinho
    const floor = Math.min(board.confianca, 15);
    nextConfidence = Math.max(floor, nextConfidence);
  }
  const actualDelta = nextConfidence - board.confianca;

  const nextLog =
    actualDelta !== 0
      ? [
          ...board.historicoConfianca,
          {
            data: currentDateISO,
            evento: eventLabel,
            delta: actualDelta,
            confiancaResultante: nextConfidence,
          },
        ].slice(-40)
      : board.historicoConfianca;

  const shouldDismissForInsolvency =
    isSevereInsolvency && (nextConfidence <= 0 || severeMonths >= 2);

  if (shouldDismissForInsolvency) {
    const overdue = creditProfile.dividaTotalAtrasadaBRL;
    const reasonText =
      overdue > 0
        ? `Calote grave persistente (${formatCurrencyBRL(overdue, true)} em parcelas vencidas) levou o conselho a decretar demissão por insolvência financeira.`
        : `Insolvência estrutural (${finState.mesesCaixaNegativoConsecutivos} meses no vermelho com limite bancário esgotado) levou à demissão financeira.`;
    const fired = triggerDismissal(
      ensured,
      {
        ...board,
        confianca: 0,
        ultimoMesFinanceiroAvaliado: closedMonthKey,
        historicoConfianca: nextLog,
      },
      currentDateISO,
      reasonText
    );
    return {
      ...ensured,
      reputacaoTecnico: fired.nextManagerRep,
      diretoria: {
        ...fired.board,
        objetivos: evaluateBoardObjectives(ensured, fired.board),
      },
      noticias: upsertNewsItems(ensured.noticias, [fired.news], 60),
    };
  }

  const nextBoard: BoardState = {
    ...board,
    confianca: nextConfidence,
    ultimoMesFinanceiroAvaliado: closedMonthKey,
    reunioes: meeting ? [meeting, ...board.reunioes].slice(0, 25) : board.reunioes,
    historicoConfianca: nextLog,
  };

  return {
    ...ensured,
    diretoria: {
      ...nextBoard,
      objetivos: evaluateBoardObjectives(ensured, nextBoard),
    },
  };
}

/**
 * Registra promoção de jovem da base para atualizar o objetivo da Base na Diretoria.
 */
export function registerYouthPromotionForBoard(career: CareerSave): CareerSave {
  const ensured = ensureCareerBoardState(career);
  if (!ensured.diretoria) return ensured;
  const nextCount = (ensured.diretoria.jovensPromovidosTemporada ?? 0) + 1;
  const nextBoard: BoardState = {
    ...ensured.diretoria,
    jovensPromovidosTemporada: nextCount,
  };
  return {
    ...ensured,
    diretoria: {
      ...nextBoard,
      objetivos: evaluateBoardObjectives(ensured, nextBoard),
    },
  };
}

/**
 * Permite ao treinador responder a uma reunião / aviso da diretoria com impacto real.
 */
export function respondToBoardMeeting(
  career: CareerSave,
  meetingId: string,
  option: BoardResponseOptionId
): { career: CareerSave; message: string } {
  const ensured = ensureCareerBoardState(career);
  const board = ensured.diretoria;
  if (!board) return { career: ensured, message: 'Estado da diretoria indisponível.' };

  const target = board.reunioes.find((m) => m.id === meetingId);
  if (!target || target.respondida) {
    return { career: ensured, message: 'Esta reunião já foi respondida.' };
  }

  const difficulty = ensured.dificuldade ?? 'FACIL';
  const profile = getBoardDifficultyProfile(difficulty);
  let delta = 0;
  let responseSummary = '';
  let nextUltimatum = board.ultimatoAtivo ?? null;

  if (option === 'PROMETER_RECUPERACAO') {
    delta = difficulty === 'DIFICIL' ? 5 : 7;
    const games = profile.ultimatumGames;
    const pts = profile.ultimatumPointsTarget;
    if (!nextUltimatum || !nextUltimatum.ativo) {
      nextUltimatum = {
        id: `ult-promise-${ensured.temporada.dataAtual}-${Date.now()}`,
        criadoEm: ensured.temporada.dataAtual,
        motivo: 'Compromisso assumido em reunião com a diretoria',
        jogosRestantes: games,
        jogosTotal: games,
        pontosAlvo: pts,
        pontosObtidos: 0,
        ativo: true,
      };
    }
    responseSummary = `Você assumiu o compromisso de somar ${nextUltimatum.pontosAlvo} pontos nos próximos ${nextUltimatum.jogosRestantes} jogos (+${delta}% de confiança imediata).`;
  } else if (option === 'PEDIR_PACIENCIA') {
    if (difficulty === 'DIFICIL' && board.confianca < 32) {
      delta = -3;
      responseSummary = `A diretoria rejeitou o pedido de paciência em momento crítico (${delta}% de confiança) e exige resposta em campo.`;
    } else {
      delta = difficulty === 'DIFICIL' ? 2 : 4;
      responseSummary = `O conselho aceitou conceder um voto de paciência pelo projeto (+${delta}% de confiança).`;
    }
  } else if (option === 'AJUSTAR_TATICA') {
    delta = difficulty === 'DIFICIL' ? 1 : 2;
    responseSummary = `A diretoria valorizou a postura autocrítica e aguarda evolução tática nas próximas rodadas (+${delta}% de confiança).`;
  } else {
    delta = 0;
    responseSummary = 'Comunicado registrado pela comissão técnica.';
  }

  const nextConfidence = clamp(board.confianca + delta, 1, 100);
  const updatedReunioes = board.reunioes.map((m) =>
    m.id === meetingId
      ? {
          ...m,
          respondida: true,
          respostaEscolhida: option,
          respostaTexto: responseSummary,
        }
      : m
  );

  const nextLog =
    delta !== 0
      ? [
          ...board.historicoConfianca,
          {
            data: ensured.temporada.dataAtual,
            evento: 'Reunião com a diretoria',
            delta,
            confiancaResultante: nextConfidence,
          },
        ].slice(-40)
      : board.historicoConfianca;

  const nextBoard: BoardState = {
    ...board,
    confianca: nextConfidence,
    reunioes: updatedReunioes,
    ultimatoAtivo: nextUltimatum,
    historicoConfianca: nextLog,
  };

  return {
    career: {
      ...ensured,
      diretoria: {
        ...nextBoard,
        objetivos: evaluateBoardObjectives(ensured, nextBoard),
      },
    },
    message: responseSummary,
  };
}

/**
 * Permite assumir outro clube ofertante após ser demitido, preservando toda a carreira.
 */
export function acceptJobOfferAfterDismissal(
  career: CareerSave,
  offerId: string
): { career: CareerSave; ok: boolean; message: string } {
  const board = career.diretoria;
  if (!board?.demitido || !board.ofertasNovoClube) {
    return { career, ok: false, message: 'Nenhuma proposta pós-demissão ativa.' };
  }

  const offer = board.ofertasNovoClube.find((o) => o.id === offerId);
  if (!offer) {
    return { career, ok: false, message: 'Proposta de clube não encontrada.' };
  }

  const newClub = career.clubes.find((c) => c.id === offer.clubId);
  if (!newClub) {
    return { career, ok: false, message: 'Clube ofertante não encontrado.' };
  }

  const difficulty = career.dificuldade ?? 'FACIL';
  const currentDate = career.temporada.dataAtual;
  const newClubSquad = career.jogadores.filter((p) => p.clubId === newClub.id);
  const ensuredXI =
    newClub.tatica.titularesIds.length === 11
      ? newClub.tatica.titularesIds
      : selectBestStartingXI(newClubSquad, newClub.tatica.formacao);
  const ensuredBench =
    (newClub.tatica.reservasIds ?? []).length >= 5
      ? newClub.tatica.reservasIds
      : selectBestBench(newClubSquad, ensuredXI, MAX_BENCH_SIZE);

  const updatedClubs = career.clubes.map((c) =>
    c.id === newClub.id
      ? {
          ...c,
          tatica: {
            ...c.tatica,
            titularesIds: ensuredXI,
            reservasIds: ensuredBench,
          },
        }
      : c
  );

  const nextBoard = createInitialBoardState(
    newClub,
    career.temporada.ano,
    currentDate,
    difficulty,
    {
      initialConfidenceOverride: offer.confiancaInicial,
      pastEvaluations: board.avaliacoesPassadas ?? [],
      welcomeTitle: `Apresentação oficial no ${newClub.nome}`,
      welcomeMessage: `Bem-vindo ao ${newClub.nome}! A diretoria confia no seu trabalho para cumprir as metas de ${career.temporada.ano} (${newClub.expectativaDiretoria}).`,
    }
  );

  const freshSponsorOffers = generateInitialSponsorOffers(newClub, difficulty);
  const initialFinState = syncClubFinancialHealth(
    newClub.orcamentoAtual,
    createInitialFinancialState(currentDate),
    currentDate
  );

  const announcement: NewsItem = {
    id: `news-new-club-${newClub.id}-${Date.now()}`,
    eventKey: `manager-hired:${newClub.id}:${career.temporada.ano}`,
    data: currentDate,
    tipo: 'DIRETORIA',
    titulo: `OFICIAL: ${newClub.nome} anuncia ${career.nomeTecnico} como novo treinador`,
    resumo: `Após deixar o comando anterior, ${career.nomeTecnico} assume o ${newClub.nome} na Série ${newClub.divisao} com confiança inicial de ${offer.confiancaInicial}%.`,
    clubId: newClub.id,
  };

  const switched: CareerSave = {
    ...career,
    atualizadoEm: new Date().toISOString(),
    clubIdUsuario: newClub.id,
    clubes: updatedClubs,
    propostasRecebidas: [],
    pedidosTransferencia: [],
    patrocinioAtivo: null,
    ofertasPatrocinio: freshSponsorOffers,
    emprestimosBancarios: [],
    obrigacoesTransferencia: [],
    financasEstado: initialFinState,
    baseJogadores: generateAnnualYouthIntake(newClub, career.temporada.ano),
    diretoria: nextBoard,
    noticias: upsertNewsItems(career.noticias, [announcement], 60),
  };

  return {
    career: {
      ...switched,
      diretoria: {
        ...nextBoard,
        objetivos: evaluateBoardObjectives(switched, nextBoard),
      },
    },
    ok: true,
    message: `Você assumiu o comando do ${newClub.nome}! Nova diretoria e metas carregadas.`,
  };
}

/**
 * Gera a Avaliação Oficial da Diretoria no fim da temporada (nota A+ a F, veredito,
 * bônus orçamentário e variação de reputação do técnico e do clube).
 */
export function evaluateSeasonEndBoard(career: CareerSave): BoardSeasonEvaluation | null {
  const ensured = ensureCareerBoardState(career);
  const userClub = ensured.clubes.find((c) => c.id === ensured.clubIdUsuario);
  const board = ensured.diretoria;
  if (!userClub || !board) return null;

  const finalObjectives = evaluateBoardObjectives(ensured, board, { isFinal: true });
  const scoreMap: Record<BoardObjectiveStatus, number> = {
    SUPERADO: 115,
    CUMPRIDO: 92,
    NO_CAMINHO: 70,
    EM_RISCO: 45,
    FRACASSADO: 15,
  };
  const weights: Record<BoardObjective['categoria'], number> = {
    LIGA: 0.45,
    COPAS: 0.25,
    FINANCEIRO: 0.2,
    BASE: 0.1,
  };

  let weightedScore = 0;
  for (const obj of finalObjectives) {
    weightedScore += (scoreMap[obj.status] ?? 50) * (weights[obj.categoria] ?? 0.25);
  }

  // Bônus por títulos conquistados na temporada
  const leagueComp = ensured.temporada.competicoes.find(
    (c) => c.tipo === 'LEAGUE' && c.divisao === userClub.divisao
  );
  const leagueFirstClubId = leagueComp
    ? ensured.temporada.classificacoes[leagueComp.id]?.[0]?.clubId
    : undefined;
  const wonUserLeague = leagueFirstClubId === userClub.id;
  const titlesWon = ensured.temporada.competicoes.filter(
    (c) => c.campeaoClubId === userClub.id
  );
  const majorTitleWon =
    (wonUserLeague && userClub.divisao === 'A') ||
    titlesWon.some(
      (c) =>
        (c.categoria === 'BRASILEIRAO' && c.divisao === 'A') ||
        c.categoria === 'COPA_BRASIL' ||
        c.categoria === 'LIBERTADORES' ||
        c.categoria === 'MUNDIAL'
    );
  if (majorTitleWon) weightedScore += 18;
  else if (titlesWon.length > 0 || wonUserLeague) weightedScore += 8;

  const leagueObj = finalObjectives.find((o) => o.categoria === 'LIGA');
  const difficulty = ensured.dificuldade ?? 'FACIL';
  const isHard = difficulty === 'DIFICIL';

  // Se fracassou na meta principal da liga, limita teto da nota
  if (leagueObj?.status === 'FRACASSADO' && !majorTitleWon) {
    weightedScore = Math.min(weightedScore, isHard ? 54 : 62);
  }

  let nota: BoardSeasonGrade;
  let veredito: BoardSeasonVerdict;
  let titulo: string;
  let resumo: string;
  let bonusPct = 0;
  let deltaRepTec = 0;
  let deltaRepClube = 0;

  if (weightedScore >= 102) {
    nota = 'A+';
    veredito = 'SUPEROU_META';
    titulo = 'Temporada histórica — metas superadas com excelência';
    resumo = `A diretoria do ${userClub.nome} aplaude o trabalho de ${ensured.nomeTecnico}. O clube superou as expectativas esportivas e consolidou um projeto vencedor${
      titlesWon.length > 0 ? ` coroado com ${titlesWon.map((t) => t.nomeCurto).join(', ')}` : ''
    }.`;
    bonusPct = isHard ? 0.22 : 0.18;
    deltaRepTec = isHard ? 10 : 7;
    deltaRepClube = 2;
  } else if (weightedScore >= 86) {
    nota = 'A';
    veredito = 'SUPEROU_META';
    titulo = 'Avaliação excelente — objetivos cumpridos acima do esperado';
    resumo = `Conselho muito satisfeito com a campanha em ${ensured.temporada.ano}. O desempenho esportivo e a gestão do elenco garantem forte respaldo e premiação extra para ${ensured.temporada.ano + 1}.`;
    bonusPct = isHard ? 0.16 : 0.12;
    deltaRepTec = isHard ? 7 : 5;
    deltaRepClube = 1;
  } else if (weightedScore >= 72) {
    nota = 'B';
    veredito = 'CUMPRIU_META';
    titulo = 'Avaliação positiva — meta principal atingida';
    resumo = `O ${userClub.nome} cumpriu o planejamento traçado pela diretoria. A comissão técnica segue prestigiada e recebe reforço no orçamento para a próxima temporada.`;
    bonusPct = isHard ? 0.09 : 0.07;
    deltaRepTec = isHard ? 4 : 3;
    deltaRepClube = 0;
  } else if (weightedScore >= 56) {
    nota = 'C';
    veredito = 'PARCIAL';
    titulo = 'Temporada irregular — metas parcialmente atingidas';
    resumo = `Houve altos e baixos ao longo do ano. A diretoria mantém a comissão técnica, mas cobrará mais regularidade desde o início de ${ensured.temporada.ano + 1}.`;
    bonusPct = 0;
    deltaRepTec = 0;
    deltaRepClube = 0;
  } else if (weightedScore >= 38) {
    nota = 'D';
    veredito = 'ABAIXO_ESPERADO';
    titulo = 'Abaixo das expectativas — diretoria pressionada';
    resumo = `Os principais objetivos esportivos não foram alcançados. Seu crédito interno está reduzido para a próxima temporada e não haverá bônus orçamentário.`;
    bonusPct = 0;
    deltaRepTec = isHard ? -6 : -4;
    deltaRepClube = -1;
  } else {
    nota = 'F';
    veredito = 'FRACASSO';
    titulo = 'Temporada frustrante — metas não cumpridas';
    resumo = `O conselho avaliou a campanha como muito abaixo do investimento do clube. A pressão será máxima já nas primeiras rodadas de ${ensured.temporada.ano + 1}.`;
    bonusPct = 0;
    deltaRepTec = isHard ? -9 : -6;
    deltaRepClube = -2;
  }

  const baseBudgetRef = Math.max(8_000_000, userClub.orcamentoInicial);
  const bonusOrcamentoBRL =
    bonusPct > 0
      ? Math.round((Math.min(24_000_000, Math.max(1_500_000, baseBudgetRef * bonusPct))) / 250_000) * 250_000
      : 0;

  return {
    ano: ensured.temporada.ano,
    clubId: userClub.id,
    clubNome: userClub.nome,
    nota,
    veredito,
    titulo,
    resumo,
    confiancaFinal: board.confianca,
    bonusOrcamentoBRL,
    deltaReputacaoTecnico: deltaRepTec,
    deltaReputacaoClube: deltaRepClube,
    objetivosResumo: finalObjectives.map((o) => ({
      categoria: o.categoria,
      titulo: o.titulo,
      status: o.status,
      progressoTexto: o.progressoTexto,
    })),
  };
}
