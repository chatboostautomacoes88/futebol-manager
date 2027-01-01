import type {
  CareerSave,
  Club,
  GameDifficulty,
  IncomingTransferOffer,
  Player,
  SquadRolePromise,
  TransferPaymentMode,
} from '../types/index.ts';
import { EUR_TO_BRL_RATE, formatCurrencyBRL, formatCurrencyEUR } from './formatters.ts';
import { FREE_AGENT_CLUB_ID } from './squadGenerator.ts';
import {
  calculateBaseMonthlySalary,
  clampSalaryToPositionCap,
  estimateClubMonthlyRevenue,
  getPositionSalaryCapBRL,
} from './salaryEngine.ts';

import { computeClubMonthlyPayroll } from './financeEngine.ts';

export const MAX_SWAP_PLAYERS = 2;

export interface SwapPlayerValuation {
  playerId: string;
  playerName: string;
  posicao: Player['posicao'];
  overall: number;
  idade: number;
  marketValueBRL: number;
  accepted: boolean;
  creditBRL: number;
  fitLevel: 'ALTO' | 'MEDIO' | 'BAIXO' | 'RECUSADO';
  projectedSellerSalaryBRL: number;
  reason: string;
}

export interface SwapPackageEvaluation {
  items: SwapPlayerValuation[];
  totalCreditBRL: number;
  acceptedIds: string[];
  rejectedItems: SwapPlayerValuation[];
}

export interface ClubOfferInput {
  valorBaseBRL: number;
  formaPagamento: TransferPaymentMode;
  bonusMetasBRL: number;
  metaDescricao: string;
  percentualVendaFutura: number; // 0 - 25
  prazoRespostaDias: 2 | 5 | 7;
  rodada: number; // 1, 2, 3
  jogadoresTrocaIds?: string[]; // até 2 atletas do elenco do usuário
}

export interface ClubValuationBreakdown {
  importancia: 'INEGOCIAVEL' | 'ESTRELA' | 'TITULAR' | 'ROTACAO' | 'RESERVA';
  importanciaLabel: string;
  valorMercadoEUR: number;
  valorPedidoBRL: number;
  valorMinimoAceitavelBRL: number;
  anosContratoRestantes: number;
  fatores: string[];
}

export interface ClubAgreementTerms {
  valorBaseBRL: number;
  valorEntradaBRL: number;
  valorParceladoBRL: number;
  formaPagamento: TransferPaymentMode;
  bonusMetasBRL: number;
  percentualVendaFutura: number;
  metaDescricao: string;
  jogadoresTrocaIds?: string[];
  creditoTrocaBRL?: number;
}

export interface ClubNegotiationResponse {
  status: 'ACEITA' | 'CONTRAPROPOSTA' | 'RECUSADA_DEFINITIVA';
  mensagem: string;
  valuation: ClubValuationBreakdown;
  swapEvaluations?: SwapPlayerValuation[];
  contraproposta?: {
    valorBaseBRL: number;
    formaPagamento: TransferPaymentMode;
    bonusMetasBRL: number;
    percentualVendaFutura: number;
    metaDescricao: string;
    jogadoresTrocaIds?: string[];
  };
  acordoFinal?: ClubAgreementTerms;
}

export interface PlayerOfferInput {
  salarioMensal: number;
  anosContrato: number; // 1 - 5
  luvasBRL: number;
  papelElenco: SquadRolePromise;
  clausulaRescisaoBRL?: number;
  rodada: number; // 1, 2, 3
}

export interface PlayerExpectationBreakdown {
  salarioEsperado: number;
  luvasEsperadas: number;
  anosIdeais: number;
  papelEsperado: SquadRolePromise;
  clausulaSugeridaBRL: number;
  interesseClube: 'MUITO_ALTO' | 'ALTO' | 'MODERADO' | 'BAIXO';
  fatores: string[];
}

export interface PlayerContractTerms {
  salarioMensal: number;
  anosContrato: number;
  luvasBRL: number;
  papelElenco: SquadRolePromise;
  clausulaRescisaoBRL?: number;
}

export interface PlayerNegotiationResponse {
  status: 'ACEITA' | 'CONTRAPROPOSTA' | 'RECUSADA_DEFINITIVA';
  mensagem: string;
  expectativa: PlayerExpectationBreakdown;
  contraproposta?: PlayerContractTerms;
  contratoFinal?: PlayerContractTerms;
}

export interface CompletedTransferPayload {
  playerId: string;
  isFreeAgent: boolean;
  sellerClubId?: string;
  clubAgreement?: ClubAgreementTerms;
  playerContract: PlayerContractTerms;
  swapPlayerIds?: string[];
}

export const SQUAD_ROLE_LABELS: Record<SquadRolePromise, string> = {
  ESTRELA: 'Estrela do Elenco',
  TITULAR: 'Titular Importante',
  ROTACAO: 'Rotação / Elenco',
  PROMESSA: 'Promessa / Base',
};

const ROLE_RANK: Record<SquadRolePromise, number> = {
  PROMESSA: 1,
  ROTACAO: 2,
  TITULAR: 3,
  ESTRELA: 4,
};

function roundToStep(value: number, step: number): number {
  return Math.max(step, Math.round(value / step) * step);
}

function roundTransferValue(value: number): number {
  if (value >= 10_000_000) return roundToStep(value, 250_000);
  if (value >= 2_000_000) return roundToStep(value, 100_000);
  if (value >= 500_000) return roundToStep(value, 50_000);
  return roundToStep(value, 25_000);
}

function roundSalary(value: number): number {
  if (value >= 300_000) return roundToStep(value, 10_000);
  if (value >= 60_000) return roundToStep(value, 5_000);
  return roundToStep(value, 1_000);
}

export function isFreeAgentPlayer(player: Player): boolean {
  return player.clubId === FREE_AGENT_CLUB_ID || !player.clubId;
}

export function getPlayerMarketValueEUR(player: Player): number {
  return Math.max(25_000, Math.round(player.valorMercado / EUR_TO_BRL_RATE / 25_000) * 25_000);
}

/**
 * Fonte única de verdade para a cláusula de rescisão (multa rescisória) de um atleta.
 * Usa o valor salvo em contrato quando presente; caso contrário calcula de forma determinística.
 */
export function getPlayerReleaseClauseBRL(player: Player, clubReputation = 75): number {
  if (isFreeAgentPlayer(player)) return 0;
  if (typeof player.clausulaRescisaoBRL === 'number' && player.clausulaRescisaoBRL > 0) {
    return player.clausulaRescisaoBRL;
  }
  let mult = 1.78;
  if (player.idade <= 22 && player.potencial - player.overall >= 5) {
    mult += 0.38;
  } else if (player.idade <= 25) {
    mult += 0.16;
  } else if (player.idade >= 33) {
    mult -= 0.28;
  } else if (player.idade >= 30) {
    mult -= 0.12;
  }
  if (clubReputation >= 85) mult += 0.14;
  else if (clubReputation <= 66) mult -= 0.08;
  const clampedMult = Math.max(1.4, Math.min(2.45, mult));
  const salaryFloor = Math.max(300_000, player.salarioMensal * 18);
  return roundTransferValue(Math.max(450_000, salaryFloor, player.valorMercado * clampedMult));
}

/**
 * Identifica clubes da IA com caixa e necessidade posicional que disputam o mesmo alvo.
 */
export function getCompetingClubsForTarget(
  career: CareerSave,
  player: Player,
  buyerClub: Club
): Club[] {
  if (player.overall < 68) return [];
  const isFree = isFreeAgentPlayer(player);
  const minBudgetNeeded = isFree ? Math.max(300_000, player.salarioMensal * 6) : player.valorMercado * 0.78;

  const candidates: Array<{ club: Club; score: number }> = [];
  for (const club of career.clubes) {
    if (club.ehClubeAuxiliar || club.id === buyerClub.id || club.id === player.clubId) continue;
    if (club.orcamentoAtual < minBudgetNeeded) continue;
    // Compatibilidade de nível esportivo
    const repGap = club.reputacao - (player.overall + 2);
    if (repGap < -14 || repGap > 18) continue;

    const squad = career.jogadores.filter((p) => p.clubId === club.id);
    const samePos = squad.filter((p) => p.posicao === player.posicao);
    const bestAtPos = samePos.reduce((mx, p) => Math.max(mx, p.overall), 0);
    const posNeed = player.overall - bestAtPos;
    if (posNeed < -2 && samePos.length >= (player.posicao === 'GOL' ? 3 : 4)) continue;

    // Hash determinístico por jogador + clube + mês para manter estabilidade na janela
    const seedStr = `${player.id}-${club.id}-${career.temporada.dataAtual.slice(0, 7)}`;
    let hash = 0;
    for (let i = 0; i < seedStr.length; i++) {
      hash = (hash * 31 + seedStr.charCodeAt(i)) % 1000;
    }
    if (hash > 420 && posNeed < 2) continue;

    const score =
      posNeed * 5 +
      (club.orcamentoAtual >= player.valorMercado * 1.25 ? 8 : 2) +
      (hash % 10);
    candidates.push({ club, score });
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((c) => c.club);
}

export function getUpfrontTransferCost(
  clubAgreement: ClubAgreementTerms | undefined,
  playerContract: PlayerContractTerms
): number {
  const clubUpfront = clubAgreement ? clubAgreement.valorEntradaBRL : 0;
  return clubUpfront + Math.max(0, playerContract.luvasBRL);
}

/**
 * Avalia quanto o clube vendedor pede pelo atleta com base em:
 * importância no elenco (titular vs reserva), idade, tempo de contrato e rivalidade/divisão.
 */
export function getClubValuation(
  player: Player,
  sellerClub: Club,
  sellerSquad: Player[],
  buyerClub: Club,
  currentYear: number,
  difficulty: GameDifficulty = 'FACIL'
): ClubValuationBreakdown {
  const sortedByOvr = [...sellerSquad].sort((a, b) => b.overall - a.overall);
  const rankInSquad = sortedByOvr.findIndex((p) => p.id === player.id);
  const isStarter = sellerClub.tatica.titularesIds.includes(player.id);
  const isBench = (sellerClub.tatica.reservasIds ?? []).includes(player.id);
  const samePosCount = sellerSquad.filter((p) => p.posicao === player.posicao).length;
  const anosRestantes = Math.max(0, player.contratoAteAno - currentYear);

  let importance: ClubValuationBreakdown['importancia'] = 'RESERVA';
  let importanceLabel = 'Reserva / Excedente';
  let multiplier = 1.0;
  const fatores: string[] = [];

  if (player.listadoTransferencia) {
    importance = isStarter ? 'TITULAR' : 'RESERVA';
    importanceLabel = 'Listado para Transferência';
    multiplier *= 0.84;
    fatores.push('Atleta listado para transferência (-16%)');
  } else if (
    rankInSquad >= 0 &&
    rankInSquad <= 1 &&
    isStarter &&
    anosRestantes >= 2 &&
    sellerClub.reputacao >= 82 &&
    sellerClub.orcamentoAtual >= 20_000_000 &&
    player.idade <= 31
  ) {
    importance = 'INEGOCIAVEL';
    importanceLabel = 'Peça-chave (Inegociável)';
    multiplier *= 1.48;
    fatores.push('Referência técnica inegociável do clube (+48%)');
  } else if (rankInSquad >= 0 && rankInSquad <= 2 && isStarter) {
    importance = 'ESTRELA';
    importanceLabel = 'Estrela Titular';
    multiplier *= 1.3;
    fatores.push('Um dos 3 melhores jogadores do elenco (+30%)');
  } else if (isStarter) {
    importance = 'TITULAR';
    importanceLabel = 'Titular Regular';
    multiplier *= 1.16;
    fatores.push('Titular da equipe (+16%)');
  } else if (isBench) {
    importance = 'ROTACAO';
    importanceLabel = 'Reserva Utilizado';
    multiplier *= 0.98;
    fatores.push('Opção de rotação nos reservas (-2%)');
  } else {
    importance = 'RESERVA';
    importanceLabel = 'Fora dos Planos';
    multiplier *= 0.86;
    fatores.push('Pouco aproveitado na temporada (-14%)');
  }

  // Escassez na posição do clube vendedor
  if ((player.posicao === 'GOL' && samePosCount <= 2) || (player.posicao !== 'GOL' && samePosCount <= 3)) {
    multiplier *= 1.12;
    fatores.push(`Elenco curto na posição ${player.posicao} (+12%)`);
  }

  // Fator etário e potencial
  if (player.idade <= 21 && player.potencial - player.overall >= 6) {
    multiplier *= 1.24;
    fatores.push('Joia sub-21 com alto potencial de revenda (+24%)');
  } else if (player.idade <= 24) {
    multiplier *= 1.1;
    fatores.push('Idade de valorização no mercado (+10%)');
  } else if (player.idade >= 33) {
    multiplier *= 0.78;
    fatores.push('Veterano com valor de revenda reduzido (-22%)');
  } else if (player.idade >= 30) {
    multiplier *= 0.9;
    fatores.push('Atleta experiente acima dos 30 anos (-10%)');
  }

  // Tempo de contrato restante
  if (anosRestantes <= 1) {
    multiplier *= 0.78;
    fatores.push(`Último ano de contrato (${player.contratoAteAno}) (-22%)`);
  } else if (anosRestantes === 2) {
    multiplier *= 0.96;
    fatores.push(`Contrato até ${player.contratoAteAno} (-4%)`);
  } else if (anosRestantes >= 4) {
    multiplier *= 1.14;
    fatores.push(`Vínculo longo até ${player.contratoAteAno} (+14%)`);
  }

  // Rival direto da mesma divisão e nível
  if (
    sellerClub.divisao === buyerClub.divisao &&
    Math.abs(sellerClub.reputacao - buyerClub.reputacao) <= 8
  ) {
    multiplier *= 1.08;
    fatores.push('Concorrente direto na mesma divisão (+8%)');
  }

  if (difficulty === 'DIFICIL') {
    multiplier *= 1.12;
    fatores.push('Mercado exigente no nível Difícil (+12%)');
  } else {
    multiplier *= 0.9;
  }

  const baseMarket = Math.max(250_000, player.valorMercado);
  const valorPedidoBRL = roundTransferValue(baseMarket * multiplier);
  const minRatio =
    importance === 'INEGOCIAVEL'
      ? difficulty === 'DIFICIL'
        ? 0.98
        : 0.95
      : importance === 'ESTRELA'
        ? difficulty === 'DIFICIL'
          ? 0.94
          : 0.89
        : difficulty === 'DIFICIL'
          ? 0.9
          : 0.83;
  const valorMinimoAceitavelBRL = roundTransferValue(valorPedidoBRL * minRatio);

  return {
    importancia: importance,
    importanciaLabel: importanceLabel,
    valorMercadoEUR: getPlayerMarketValueEUR(player),
    valorPedidoBRL,
    valorMinimoAceitavelBRL,
    anosContratoRestantes: anosRestantes,
    fatores,
  };
}

/**
 * Avalia quanto o clube vendedor reconhece como crédito de negociação por um atleta
 * do elenco do usuário oferecido como parte do pagamento em uma compra/troca.
 */
export function evaluateSwapPlayerForSeller(
  swapPlayer: Player,
  sellerClub: Club,
  sellerSquad: Player[],
  currentYear: number,
  difficulty: GameDifficulty = 'FACIL',
  targetPlayerBeingSold?: Player | null
): SwapPlayerValuation {
  const baseMarket = Math.max(150_000, swapPlayer.valorMercado);
  const sellerRevenue = estimateClubMonthlyRevenue(sellerClub);
  const projectedSellerSalaryBRL = clampSalaryToPositionCap(
    calculateBaseMonthlySalary(
      swapPlayer.posicao,
      swapPlayer.overall,
      swapPlayer.idade,
      sellerClub.reputacao,
      {
        potencial: swapPlayer.potencial,
        divisao: sellerClub.divisao,
        clubMonthlyRevenueBRL: sellerRevenue.receitaMensalTotal,
        isYouthContract: swapPlayer.ehBaseOuCoringa && swapPlayer.idade <= 19,
      }
    ),
    swapPlayer.posicao
  );

  // Não pode envolver jogador emprestado
  if (swapPlayer.emprestimo) {
    return {
      playerId: swapPlayer.id,
      playerName: swapPlayer.nome,
      posicao: swapPlayer.posicao,
      overall: swapPlayer.overall,
      idade: swapPlayer.idade,
      marketValueBRL: baseMarket,
      accepted: false,
      creditBRL: 0,
      fitLevel: 'RECUSADO',
      projectedSellerSalaryBRL,
      reason: 'Atleta cedido por empréstimo não pode entrar em troca',
    };
  }

  // Simula o elenco do vendedor já sem o atleta que ele está vendendo
  const remainingSellerSquad = targetPlayerBeingSold
    ? sellerSquad.filter((p) => p.id !== targetPlayerBeingSold.id)
    : sellerSquad;

  // 1) Checagem de compatibilidade esportiva e de divisão/reputação
  const samePos = remainingSellerSquad
    .filter((p) => p.posicao === swapPlayer.posicao)
    .sort((a, b) => b.overall - a.overall);
  const bestAtPos = samePos[0]?.overall ?? 64;
  const secondAtPos = samePos[1]?.overall ?? bestAtPos - 3;
  const minPosDepth = swapPlayer.posicao === 'GOL' ? 2 : 4;
  const maxPosDepth = swapPlayer.posicao === 'GOL' ? 4 : swapPlayer.posicao === 'MEI' ? 9 : 7;
  const lacksDepth = samePos.length < minPosDepth;

  const isPromisingYouth = swapPlayer.idade <= 22 && swapPlayer.potencial >= Math.max(sellerClub.reputacao - 4, bestAtPos - 1);

  if (!isPromisingYouth && !lacksDepth && swapPlayer.overall < Math.max(58, secondAtPos - 6)) {
    return {
      playerId: swapPlayer.id,
      playerName: swapPlayer.nome,
      posicao: swapPlayer.posicao,
      overall: swapPlayer.overall,
      idade: swapPlayer.idade,
      marketValueBRL: baseMarket,
      accepted: false,
      creditBRL: 0,
      fitLevel: 'RECUSADO',
      projectedSellerSalaryBRL,
      reason: `Nível técnico (OVR ${swapPlayer.overall}) abaixo do padrão buscado pelo ${sellerClub.nome}`,
    };
  }

  if (samePos.length >= maxPosDepth && swapPlayer.overall <= bestAtPos) {
    return {
      playerId: swapPlayer.id,
      playerName: swapPlayer.nome,
      posicao: swapPlayer.posicao,
      overall: swapPlayer.overall,
      idade: swapPlayer.idade,
      marketValueBRL: baseMarket,
      accepted: false,
      creditBRL: 0,
      fitLevel: 'RECUSADO',
      projectedSellerSalaryBRL,
      reason: `Posição ${swapPlayer.posicao} já superlotada no elenco do ${sellerClub.nome}`,
    };
  }

  // 2) Sustentabilidade da folha salarial do clube vendedor após a troca
  const currentPayroll = computeClubMonthlyPayroll(sellerClub, remainingSellerSquad);
  const projectedTotalPayroll = currentPayroll.folhaTotalMensal + projectedSellerSalaryBRL;
  const maxSustainablePayroll = Math.max(
    sellerRevenue.receitaMensalTotal * 0.78,
    currentPayroll.folhaTotalMensal + 180_000
  );
  // Se o clube for Série B ou pequeno e o jogador for uma estrela muito cara fora da realidade
  if (
    (sellerClub.divisao === 'B' && swapPlayer.overall >= 81) ||
    (projectedTotalPayroll > maxSustainablePayroll && projectedSellerSalaryBRL > sellerRevenue.receitaMensalTotal * 0.16)
  ) {
    return {
      playerId: swapPlayer.id,
      playerName: swapPlayer.nome,
      posicao: swapPlayer.posicao,
      overall: swapPlayer.overall,
      idade: swapPlayer.idade,
      marketValueBRL: baseMarket,
      accepted: false,
      creditBRL: 0,
      fitLevel: 'RECUSADO',
      projectedSellerSalaryBRL,
      reason: `Salário projetado (${formatCurrencyBRL(projectedSellerSalaryBRL, true)}/mês) fora da folha do ${sellerClub.nome}`,
    };
  }

  // 3) Multiplicador realista de crédito de troca (55% a 105% do valor de mercado)
  let creditMult = 0.78;
  const reasons: string[] = [];

  const directReplacement = Boolean(targetPlayerBeingSold && targetPlayerBeingSold.posicao === swapPlayer.posicao);
  if (swapPlayer.overall >= bestAtPos + 2) {
    creditMult += 0.16;
    reasons.push('chega como titular imediato');
  } else if (directReplacement || lacksDepth) {
    creditMult += 0.11;
    reasons.push(directReplacement ? `repõe a saída na posição ${swapPlayer.posicao}` : `carência na posição ${swapPlayer.posicao}`);
  } else if (swapPlayer.overall >= secondAtPos) {
    creditMult += 0.04;
    reasons.push('bom encaixe de rotação');
  } else {
    creditMult -= 0.12;
    reasons.push('posição com opções semelhantes');
  }

  if (swapPlayer.idade <= 22 && swapPlayer.potencial - swapPlayer.overall >= 5) {
    creditMult += 0.08;
    reasons.push('jovem com potencial de revenda');
  } else if (swapPlayer.idade >= 33) {
    creditMult -= 0.16;
    reasons.push('veterano com deságio de revenda');
  } else if (swapPlayer.idade >= 30) {
    creditMult -= 0.07;
  }

  const anosRestantes = Math.max(0, swapPlayer.contratoAteAno - currentYear);
  if (anosRestantes <= 1) {
    creditMult -= 0.1;
    reasons.push('último ano de contrato');
  }

  if (difficulty === 'DIFICIL') {
    creditMult -= 0.06;
  }

  const clampedMult = Math.max(0.52, Math.min(1.04, creditMult));
  const creditBRL = roundTransferValue(Math.max(100_000, baseMarket * clampedMult));

  const fitLevel: SwapPlayerValuation['fitLevel'] =
    clampedMult >= 0.88 ? 'ALTO' : clampedMult >= 0.72 ? 'MEDIO' : 'BAIXO';

  return {
    playerId: swapPlayer.id,
    playerName: swapPlayer.nome,
    posicao: swapPlayer.posicao,
    overall: swapPlayer.overall,
    idade: swapPlayer.idade,
    marketValueBRL: baseMarket,
    accepted: true,
    creditBRL,
    fitLevel,
    projectedSellerSalaryBRL,
    reason: reasons.length > 0 ? reasons.slice(0, 2).join(' · ') : 'Encaixe compatível com o elenco',
  };
}

/**
 * Avalia um pacote de até 2 atletas envolvidos na negociação de compra/troca.
 */
export function evaluateSwapPackageForSeller(
  swapPlayers: Player[],
  sellerClub: Club,
  sellerSquad: Player[],
  currentYear: number,
  difficulty: GameDifficulty = 'FACIL',
  targetPlayerBeingSold?: Player | null
): SwapPackageEvaluation {
  const uniquePlayers = swapPlayers.slice(0, MAX_SWAP_PLAYERS);
  const items: SwapPlayerValuation[] = [];
  const simulatedSquad = targetPlayerBeingSold
    ? sellerSquad.filter((p) => p.id !== targetPlayerBeingSold.id)
    : [...sellerSquad];

  for (const sp of uniquePlayers) {
    const val = evaluateSwapPlayerForSeller(
      sp,
      sellerClub,
      simulatedSquad,
      currentYear,
      difficulty,
      null
    );
    items.push(val);
    if (val.accepted) {
      simulatedSquad.push({ ...sp, salarioMensal: val.projectedSellerSalaryBRL });
    }
  }

  const acceptedItems = items.filter((i) => i.accepted);
  const rejectedItems = items.filter((i) => !i.accepted);
  const totalCreditBRL = acceptedItems.reduce((sum, i) => sum + i.creditBRL, 0);

  return {
    items,
    totalCreditBRL,
    acceptedIds: acceptedItems.map((i) => i.playerId),
    rejectedItems,
  };
}

/**
 * FASE 1 — IA do Clube Vendedor avalia a oferta recebida (dinheiro + até 2 jogadores ou troca pura).
 */
export function evaluateClubOffer(
  player: Player,
  sellerClub: Club,
  sellerSquad: Player[],
  buyerClub: Club,
  currentYear: number,
  offer: ClubOfferInput,
  difficulty: GameDifficulty = 'FACIL',
  competingClubsCount = 0,
  buyerSquad: Player[] = []
): ClubNegotiationResponse {
  const valuation = getClubValuation(player, sellerClub, sellerSquad, buyerClub, currentYear, difficulty);

  const swapIds = Array.from(new Set(offer.jogadoresTrocaIds ?? [])).slice(0, MAX_SWAP_PLAYERS);
  const swapPlayers = swapIds
    .map((id) => buyerSquad.find((p) => p.id === id))
    .filter((p): p is Player => Boolean(p));

  const swapEval = evaluateSwapPackageForSeller(
    swapPlayers,
    sellerClub,
    sellerSquad,
    currentYear,
    difficulty,
    player
  );

  // Peso real da proposta na ótica financeira da diretoria vendedora
  const cashOfferBRL = Math.max(0, offer.valorBaseBRL);
  const paymentFactor = offer.formaPagamento === 'A_VISTA' ? 1.03 : 0.95;
  const bonusWeight = offer.bonusMetasBRL * 0.58;
  const sellOnBonusFactor =
    (Math.min(25, Math.max(0, offer.percentualVendaFutura)) / 100) *
    (player.idade <= 23 ? 0.72 : player.idade <= 27 ? 0.45 : 0.2) *
    valuation.valorPedidoBRL;
  const deadlinePenalty = offer.prazoRespostaDias === 2 ? 0.98 : 1.0;

  // Em troca pura ou player-plus-cash, o crédito dos jogadores aceitos soma diretamente ao valor da oferta
  const effectiveOfferValue =
    (cashOfferBRL * paymentFactor + swapEval.totalCreditBRL + bonusWeight + sellOnBonusFactor) *
    deadlinePenalty;
  const totalBasePlusSwap = cashOfferBRL + swapEval.totalCreditBRL;
  const ratio = effectiveOfferValue / Math.max(1, valuation.valorPedidoBRL);

  const buildAgreement = (): ClubAgreementTerms => {
    const valorEntradaBRL =
      cashOfferBRL <= 0
        ? 0
        : offer.formaPagamento === 'A_VISTA'
          ? cashOfferBRL
          : roundTransferValue(cashOfferBRL * 0.5);
    const valorParceladoBRL = Math.max(0, cashOfferBRL - valorEntradaBRL);
    return {
      valorBaseBRL: cashOfferBRL,
      valorEntradaBRL,
      valorParceladoBRL,
      formaPagamento: cashOfferBRL <= 0 ? 'A_VISTA' : offer.formaPagamento,
      bonusMetasBRL: offer.bonusMetasBRL,
      percentualVendaFutura: offer.percentualVendaFutura,
      metaDescricao: offer.metaDescricao,
      jogadoresTrocaIds: swapEval.acceptedIds,
      creditoTrocaBRL: swapEval.totalCreditBRL,
    };
  };

  const acceptedSwapNames = swapEval.items
    .filter((i) => i.accepted)
    .map((i) => i.playerName);
  const rejectedSwapNote =
    swapEval.rejectedItems.length > 0
      ? ` O clube recusou incluir ${swapEval.rejectedItems
          .map((r) => `${r.playerName} (${r.reason.toLowerCase()})`)
          .join(' e ')}.`
      : '';

  // Caso 1: Jogador inegociável + proposta abaixo de 82% da pedida alta
  if (valuation.importancia === 'INEGOCIAVEL' && ratio < 0.82) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `A diretoria do ${sellerClub.nome} encerrou as conversas imediatamente: ${player.nome} é considerado peça-chave inegociável e a proposta ficou muito abaixo do valor de multa.${rejectedSwapNote}`,
      valuation,
      swapEvaluations: swapEval.items,
    };
  }

  // Caso 2: Proposta ofensivamente baixa (< 58% do pedido)
  if (ratio < 0.58) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `O ${sellerClub.nome} recusou definitivamente a proposta por considerá-la incompatível com o valor de mercado de ${player.nome} (${formatCurrencyEUR(valuation.valorMercadoEUR, true)}).${rejectedSwapNote}`,
      valuation,
      swapEvaluations: swapEval.items,
    };
  }

  // Caso 3: Proposta aceita! (inclusive troca pura com cashOfferBRL === 0)
  const competitionBoost = Math.min(2, Math.max(0, competingClubsCount)) * 0.025;
  const acceptanceThreshold =
    (valuation.importancia === 'INEGOCIAVEL'
      ? 0.98
      : valuation.importancia === 'ESTRELA'
        ? 0.93
        : offer.rodada >= 2
          ? 0.89
          : 0.91) + competitionBoost;

  if (ratio >= acceptanceThreshold && totalBasePlusSwap >= valuation.valorMinimoAceitavelBRL * 0.78) {
    const dealSummaryText =
      cashOfferBRL <= 0 && acceptedSwapNames.length > 0
        ? `troca direta envolvendo ${acceptedSwapNames.join(' e ')}`
        : acceptedSwapNames.length > 0
          ? `${formatCurrencyBRL(cashOfferBRL, true)}${
              offer.formaPagamento === 'PARCELADO' ? ' (parcelado)' : ' (à vista)'
            } + ${acceptedSwapNames.join(' e ')}`
          : `${formatCurrencyBRL(cashOfferBRL, true)}${
              offer.formaPagamento === 'PARCELADO' ? ' (parcelado)' : ' (à vista)'
            }`;

    return {
      status: 'ACEITA',
      mensagem: `Acordo fechado com o ${sellerClub.nome}! A diretoria aceitou a proposta de ${dealSummaryText} e liberou ${player.nome} para negociar bases salariais com você.${rejectedSwapNote}`,
      valuation,
      swapEvaluations: swapEval.items,
      acordoFinal: buildAgreement(),
    };
  }

  // Caso 4: Sem paciência após 3 rodadas sem atingir o mínimo
  if (offer.rodada >= 3) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `Após ${offer.rodada} rodadas sem evolução suficiente, o ${sellerClub.nome} deu a negociação por encerrada. Tente novamente mais tarde com um pacote próximo de ${formatCurrencyBRL(
        valuation.valorPedidoBRL,
        true
      )}.${rejectedSwapNote}`,
      valuation,
      swapEvaluations: swapEval.items,
    };
  }

  // Caso 5: Contraproposta inteligente preservando atletas aceitos na troca
  const concession = offer.rodada === 1 ? 1.03 : 0.96;
  const rawCounterCash =
    valuation.valorPedidoBRL * concession - swapEval.totalCreditBRL - offer.bonusMetasBRL * 0.45;
  const targetCounterBase =
    rawCounterCash <= 50_000
      ? 0
      : roundTransferValue(Math.max(cashOfferBRL > 0 ? cashOfferBRL * 1.1 : 100_000, rawCounterCash));

  const wantsSellOn =
    player.idade <= 25 || valuation.importancia === 'ESTRELA' || valuation.importancia === 'INEGOCIAVEL';
  const counterSellOn = wantsSellOn
    ? Math.min(20, Math.max(offer.percentualVendaFutura, player.idade <= 22 ? 15 : 10))
    : offer.percentualVendaFutura;
  const counterBonus =
    offer.bonusMetasBRL > 0
      ? offer.bonusMetasBRL
      : targetCounterBase > 0
        ? roundTransferValue(Math.min(valuation.valorPedidoBRL * 0.12, 2_500_000))
        : 0;
  const counterPayment: TransferPaymentMode =
    targetCounterBase <= 0 ||
    valuation.importancia === 'INEGOCIAVEL' ||
    valuation.importancia === 'ESTRELA'
      ? 'A_VISTA'
      : offer.formaPagamento;

  const reasonParts: string[] = [];
  if (valuation.importancia === 'ESTRELA' || valuation.importancia === 'TITULAR') {
    reasonParts.push(`${player.nome} é importante no time titular`);
  }
  if (player.idade <= 23) {
    reasonParts.push(`queremos manter ${counterSellOn}% de mais-valia futura`);
  }
  if (offer.formaPagamento === 'PARCELADO' && counterPayment === 'A_VISTA' && targetCounterBase > 0) {
    reasonParts.push('exigimos pagamento à vista');
  }
  if (acceptedSwapNames.length > 0) {
    reasonParts.push(
      `aprovamos ${acceptedSwapNames.join(' e ')} no negócio (crédito de ${formatCurrencyBRL(
        swapEval.totalCreditBRL,
        true
      )})`
    );
  }

  const extraReason = reasonParts.length > 0 ? ` (${reasonParts.join('; ')}).` : '.';
  const counterCashLabel =
    targetCounterBase > 0
      ? `${formatCurrencyBRL(targetCounterBase, true)} ${
          counterPayment === 'A_VISTA' ? 'à vista' : 'parcelado'
        }`
      : 'sem compensação em dinheiro';

  return {
    status: 'CONTRAPROPOSTA',
    mensagem: `O ${sellerClub.nome} recusou os termos atuais, mas enviou uma contraproposta: ${counterCashLabel}${
      acceptedSwapNames.length > 0 ? ` + ${acceptedSwapNames.join(' e ')}` : ''
    }${counterBonus > 0 ? ` + ${formatCurrencyBRL(counterBonus, true)} em metas` : ''}${
      counterSellOn > 0 ? ` + ${counterSellOn}% em venda futura` : ''
    }${extraReason}${rejectedSwapNote}`,
    valuation,
    swapEvaluations: swapEval.items,
    contraproposta: {
      valorBaseBRL: targetCounterBase,
      formaPagamento: counterPayment,
      bonusMetasBRL: counterBonus,
      percentualVendaFutura: counterSellOn,
      metaDescricao: offer.metaDescricao || '25 jogos ou 10 participações em gol',
      jogadoresTrocaIds: swapEval.acceptedIds,
    },
  };
}

/**
 * Calcula a expectativa contratual do jogador na Fase 2 (Salário, Luvas, Duração e Papel).
 */
export function getPlayerExpectation(
  player: Player,
  sellerClub: Club | null,
  buyerClub: Club,
  buyerSquad: Player[],
  currentYear: number,
  difficulty: GameDifficulty = 'FACIL'
): PlayerExpectationBreakdown {
  const isFree = isFreeAgentPlayer(player) || !sellerClub;
  const sellerRep = sellerClub ? sellerClub.reputacao : Math.max(58, player.overall - 4);
  const repDiff = buyerClub.reputacao - sellerRep; // positivo = clube comprador maior

  // Avalia onde o jogador se encaixaria no elenco comprador
  const buyerSorted = [...buyerSquad].sort((a, b) => b.overall - a.overall);
  const top3Cutoff = buyerSorted[2]?.overall ?? 76;
  const starterCutoff = buyerSorted[10]?.overall ?? 70;

  let papelEsperado: SquadRolePromise = 'ROTACAO';
  if (player.overall >= top3Cutoff) papelEsperado = 'ESTRELA';
  else if (player.overall >= starterCutoff) papelEsperado = 'TITULAR';
  else if (player.idade <= 21) papelEsperado = 'PROMESSA';
  else papelEsperado = 'ROTACAO';

  let interesseClube: PlayerExpectationBreakdown['interesseClube'] = 'ALTO';
  let salaryMultiplier = 1.12;
  const fatores: string[] = [];

  if (isFree) {
    interesseClube = repDiff >= -6 ? 'MUITO_ALTO' : 'ALTO';
    salaryMultiplier = 0.96;
    fatores.push('Livre no mercado: busca retomar sequência e exige luvas de assinatura');
  } else if (repDiff >= 8) {
    interesseClube = 'MUITO_ALTO';
    salaryMultiplier = 1.05;
    fatores.push(`Salto esportivo para o ${buyerClub.nome} (Reputação ${buyerClub.reputacao}) facilita acerto`);
  } else if (repDiff >= -4) {
    interesseClube = 'ALTO';
    salaryMultiplier = 1.15;
    fatores.push('Clubes de porte semelhante: espera valorização salarial para mudar');
  } else if (repDiff >= -12) {
    interesseClube = 'MODERADO';
    salaryMultiplier = 1.32;
    fatores.push('Reputação inferior ao clube atual: pede salário mais alto para aceitar');
  } else {
    interesseClube = 'BAIXO';
    salaryMultiplier = 1.55;
    fatores.push(
      `Diferença grande de reputação (${sellerClub.reputacao} vs ${buyerClub.reputacao}): resistente a sair`
    );
  }

  if (buyerClub.divisao === 'B' && sellerClub?.divisao === 'A' && player.overall >= 74) {
    salaryMultiplier *= 1.18;
    if (interesseClube !== 'BAIXO') interesseClube = 'MODERADO';
    fatores.push('Hesitante em deixar a Série A para atuar na Série B');
  }

  const anosRestantes = Math.max(0, player.contratoAteAno - currentYear);
  if (!isFree && anosRestantes <= 1) {
    salaryMultiplier *= 0.95;
    fatores.push('Contrato perto do fim aumenta abertura para novo projeto');
  }

  if (difficulty === 'DIFICIL') {
    salaryMultiplier *= 1.1;
  } else {
    salaryMultiplier *= 0.92;
  }

  const buyerRevenue = estimateClubMonthlyRevenue(buyerClub);
  const scaleReferenceSalary = calculateBaseMonthlySalary(
    player.posicao,
    player.overall,
    player.idade,
    buyerClub.reputacao,
    {
      potencial: player.potencial,
      divisao: buyerClub.divisao,
      clubMonthlyRevenueBRL: buyerRevenue.receitaMensalTotal,
      isYouthContract: player.ehBaseOuCoringa && player.idade <= 19,
    }
  );
  const posCap = getPositionSalaryCapBRL(player.posicao);
  const currentCapped = Math.min(posCap, player.salarioMensal);
  // Ancora a expectativa na nova escala salarial (e no contrato atual quando vindo de outro clube)
  const anchorSalary = isFree
    ? scaleReferenceSalary
    : Math.max(scaleReferenceSalary * 0.92, currentCapped * 0.65 + scaleReferenceSalary * 0.35);

  const salarioEsperado = clampSalaryToPositionCap(
    roundSalary(Math.max(12_000, anchorSalary * salaryMultiplier)),
    player.posicao
  );

  // Luvas: jogadores livres ou estrelas pedem luvas proporcionais ao novo salário
  const luvasBase = isFree
    ? Math.max(100_000, salarioEsperado * 4.5)
    : papelEsperado === 'ESTRELA'
      ? salarioEsperado * 3.0
      : salarioEsperado * 1.8;
  const luvasEsperadas = roundToStep(luvasBase, 50_000);

  const anosIdeais = player.idade >= 34 ? 1 : player.idade >= 31 ? 2 : player.idade <= 23 ? 4 : 3;
  const clausulaSugeridaBRL = roundTransferValue(
    Math.max(450_000, salarioEsperado * 18, player.valorMercado * (player.idade <= 23 ? 2.0 : 1.75))
  );

  return {
    salarioEsperado,
    luvasEsperadas,
    anosIdeais,
    papelEsperado,
    clausulaSugeridaBRL,
    interesseClube,
    fatores,
  };
}

/**
 * FASE 2 — IA do Jogador/Empresário avalia salário, tempo de contrato, luvas e papel no elenco.
 */
export function evaluatePlayerOffer(
  player: Player,
  sellerClub: Club | null,
  buyerClub: Club,
  buyerSquad: Player[],
  currentYear: number,
  offer: PlayerOfferInput,
  difficulty: GameDifficulty = 'FACIL',
  competingClubsCount = 0
): PlayerNegotiationResponse {
  const expectativa = getPlayerExpectation(player, sellerClub, buyerClub, buyerSquad, currentYear, difficulty);

  // Salário efetivo mensal considerando diluição das luvas ao longo do contrato
  const amortizedLuvasMonthly = offer.luvasBRL / Math.max(12, offer.anosContrato * 12);
  const expectedAmortizedMonthly =
    expectativa.salarioEsperado + expectativa.luvasEsperadas / Math.max(12, expectativa.anosIdeais * 12);
  const offeredAmortizedMonthly = offer.salarioMensal + amortizedLuvasMonthly;

  const packageRatio = offeredAmortizedMonthly / Math.max(1, expectedAmortizedMonthly);
  const salaryOnlyRatio = offer.salarioMensal / Math.max(1, expectativa.salarioEsperado);

  // Avaliação do papel prometido no elenco
  const roleDiff = ROLE_RANK[offer.papelElenco] - ROLE_RANK[expectativa.papelEsperado];
  const roleModifier =
    roleDiff >= 1 ? 0.06 : roleDiff === 0 ? 0 : roleDiff === -1 ? -0.09 : -0.22;

  // Avaliação do tempo de contrato
  const yearGap = Math.abs(offer.anosContrato - expectativa.anosIdeais);
  const lengthModifier = yearGap === 0 ? 0.03 : yearGap === 1 ? 0 : -0.05;

  // Avaliação da multa rescisória: multa abusiva sem compensação salarial gera leve resistência
  const offeredClause = offer.clausulaRescisaoBRL ?? expectativa.clausulaSugeridaBRL;
  const clauseModifier =
    offeredClause > expectativa.clausulaSugeridaBRL * 1.45 && salaryOnlyRatio < 1.12 ? -0.04 : 0;

  // Penalidade se interesse no clube for muito baixo
  const repPenalty = expectativa.interesseClube === 'BAIXO' ? -0.14 : 0;

  const totalScore = packageRatio + roleModifier + lengthModifier + clauseModifier + repPenalty;

  // Recusa definitiva se jogador tem baixo interesse e oferta é fraca
  if (expectativa.interesseClube === 'BAIXO' && totalScore < 0.85) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `${player.nome} agradeceu o interesse, mas prefere permanecer no ${
        sellerClub?.nome ?? 'seu clube atual'
      }. A proposta não compensou a diferença de projeto esportivo.`,
      expectativa,
    };
  }

  // Recusa definitiva se salário for muito abaixo da realidade
  if (salaryOnlyRatio < 0.62 || totalScore < 0.68) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `O empresário de ${player.nome} encerrou as negociações por considerar a oferta salarial (${formatCurrencyBRL(
        offer.salarioMensal,
        true
      )}/mês) muito distante do patamar do atleta.`,
      expectativa,
    };
  }

  // Aceitação!
  const competitionBoost = Math.min(2, Math.max(0, competingClubsCount)) * 0.02;
  const acceptThreshold = (offer.rodada >= 2 ? 0.96 : 0.98) + competitionBoost;
  const cappedOfferedSalary = clampSalaryToPositionCap(offer.salarioMensal, player.posicao);
  if (totalScore >= acceptThreshold && salaryOnlyRatio >= 0.86 && roleDiff >= -1) {
    return {
      status: 'ACEITA',
      mensagem: `${player.nome} aceitou a proposta de ${formatCurrencyBRL(
        cappedOfferedSalary,
        true
      )}/mês por ${offer.anosContrato} ano(s) (${SQUAD_ROLE_LABELS[offer.papelElenco]}) e está pronto para assinar com o ${
        buyerClub.nome
      }!`,
      expectativa,
      contratoFinal: {
        salarioMensal: cappedOfferedSalary,
        anosContrato: offer.anosContrato,
        luvasBRL: offer.luvasBRL,
        papelElenco: offer.papelElenco,
        clausulaRescisaoBRL: offeredClause,
      },
    };
  }

  // Sem paciência após 3 rodadas
  if (offer.rodada >= 3) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `As conversas com o estafe de ${player.nome} esfriaram após ${offer.rodada} rodadas sem acordo salarial. Você poderá tentar uma nova investida futuramente.`,
      expectativa,
    };
  }

  // Contraproposta salarial do empresário (sempre respeitando o teto da posição)
  const concession = offer.rodada === 1 ? 1.02 : 0.96;
  const counterSalary = clampSalaryToPositionCap(
    roundSalary(Math.max(cappedOfferedSalary * 1.08, expectativa.salarioEsperado * concession)),
    player.posicao
  );
  const counterLuvas = roundToStep(
    Math.max(offer.luvasBRL, expectativa.luvasEsperadas * (offer.rodada === 1 ? 1.0 : 0.85)),
    50_000
  );
  const counterYears =
    yearGap >= 2 ? expectativa.anosIdeais : Math.min(5, Math.max(1, offer.anosContrato));
  const counterRole: SquadRolePromise =
    roleDiff < 0 ? expectativa.papelEsperado : offer.papelElenco;

  const notes: string[] = [];
  if (roleDiff < 0) {
    notes.push(`exige status de "${SQUAD_ROLE_LABELS[counterRole]}"`);
  }
  if (offer.luvasBRL < expectativa.luvasEsperadas * 0.75) {
    notes.push(`pede luvas de ${formatCurrencyBRL(counterLuvas, true)}`);
  }
  if (yearGap >= 2) {
    notes.push(`prefere vínculo de ${counterYears} ano(s)`);
  }

  return {
    status: 'CONTRAPROPOSTA',
    mensagem: `O empresário de ${player.nome} apresentou uma contraproposta: ${formatCurrencyBRL(
      counterSalary,
      true
    )}/mês por ${counterYears} ano(s), com ${formatCurrencyBRL(counterLuvas, true)} de luvas${
      notes.length > 0 ? ` (${notes.join(' e ')})` : ''
    }.`,
    expectativa,
    contraproposta: {
      salarioMensal: counterSalary,
      anosContrato: counterYears,
      luvasBRL: counterLuvas,
      papelElenco: counterRole,
      clausulaRescisaoBRL: Math.min(offeredClause, roundTransferValue(expectativa.clausulaSugeridaBRL * 1.15)),
    },
  };
}

// ============================================================================
// RENOVAÇÃO DE CONTRATO (ATLETAS DO PRÓPRIO ELENCO)
// ============================================================================

export interface ContractRenewalExpectation {
  salarioEsperado: number;
  luvasEsperadas: number;
  anosIdeais: number;
  papelEsperado: SquadRolePromise;
  clausulaSugeridaBRL: number;
  disposicao: 'MUITO_DISPOSTO' | 'DISPOSTO' | 'HESITANTE' | 'INSATISFEITO';
  fatores: string[];
}

export interface ContractRenewalResponse {
  status: 'ACEITA' | 'CONTRAPROPOSTA' | 'RECUSADA_DEFINITIVA';
  mensagem: string;
  expectativa: ContractRenewalExpectation;
  contraproposta?: PlayerContractTerms;
  contratoFinal?: PlayerContractTerms;
  pediuListaTransferencia?: boolean;
}

export interface CompletedRenewalPayload {
  playerId: string;
  contract: PlayerContractTerms;
}

/**
 * Avalia o que um jogador do próprio elenco espera para renovar contrato:
 * considera moral, se pediu transferência, status no elenco, idade e tempo restante de vínculo.
 */
export function getContractRenewalExpectation(
  player: Player,
  userClub: Club,
  userSquad: Player[],
  currentYear: number,
  difficulty: GameDifficulty = 'FACIL'
): ContractRenewalExpectation {
  const sorted = [...userSquad].sort((a, b) => b.overall - a.overall);
  const top3Cutoff = sorted[2]?.overall ?? 76;
  const starterCutoff = sorted[10]?.overall ?? 70;
  const isStarter = userClub.tatica.titularesIds.includes(player.id);
  const anosRestantes = Math.max(0, player.contratoAteAno - currentYear);

  let papelEsperado: SquadRolePromise = 'ROTACAO';
  if (player.overall >= top3Cutoff) papelEsperado = 'ESTRELA';
  else if (player.overall >= starterCutoff || isStarter) papelEsperado = 'TITULAR';
  else if (player.idade <= 21) papelEsperado = 'PROMESSA';
  else papelEsperado = 'ROTACAO';

  const moral = player.atributos.moral;
  const isUnhappy = Boolean(player.pediuTransferencia) || moral <= 55;
  const isHesitant = !isUnhappy && moral <= 68;

  let disposicao: ContractRenewalExpectation['disposicao'] = 'DISPOSTO';
  let salaryMult = 1.08;
  const fatores: string[] = [];

  if (player.pediuTransferencia) {
    disposicao = 'INSATISFEITO';
    salaryMult = 1.28;
    fatores.push('Pediu para sair: exige valorização forte e projeto claro para mudar de ideia');
  } else if (moral <= 55) {
    disposicao = 'INSATISFEITO';
    salaryMult = 1.22;
    fatores.push(`Moral baixa (${moral}%): está insatisfeito e pode pedir transferência se não houver acordo`);
  } else if (moral >= 82) {
    disposicao = 'MUITO_DISPOSTO';
    salaryMult = 1.04;
    fatores.push(`Moral alta (${moral}%): feliz no ${userClub.nome} e aberto a renovar`);
  } else if (isHesitant) {
    disposicao = 'HESITANTE';
    salaryMult = 1.14;
    fatores.push(`Moral moderada (${moral}%): avalia garantias de minutos e reajuste`);
  } else {
    fatores.push('Relacionamento estável com a comissão técnica');
  }

  if (anosRestantes <= 1) {
    salaryMult *= 1.05;
    fatores.push(`Contrato encerra em ${player.contratoAteAno}: atleta tem poder de barganha`);
  } else if (anosRestantes >= 3) {
    salaryMult *= 0.98;
    fatores.push(`Ainda possui vínculo até ${player.contratoAteAno}`);
  }

  if (player.idade <= 23 && player.potencial - player.overall >= 5) {
    salaryMult *= 1.06;
    fatores.push('Jovem em ascensão busca contrato compatível com seu potencial');
  } else if (player.idade >= 34) {
    salaryMult *= 0.82;
    fatores.push('Veterano em declínio aceita redução salarial por novo vínculo');
  } else if (player.idade >= 32) {
    salaryMult *= 0.9;
    fatores.push('Atleta acima de 32 anos aceita adequação salarial na renovação');
  }

  if (difficulty === 'DIFICIL') {
    salaryMult *= 1.06;
  } else {
    salaryMult *= 0.95;
  }

  const clubRevenue = estimateClubMonthlyRevenue(userClub);
  const scaleRenewalSalary = calculateBaseMonthlySalary(
    player.posicao,
    player.overall,
    player.idade,
    userClub.reputacao,
    {
      potencial: player.potencial,
      divisao: userClub.divisao,
      clubMonthlyRevenueBRL: clubRevenue.receitaMensalTotal,
      isRenewal: true,
    }
  );
  const currentCapped = Math.min(getPositionSalaryCapBRL(player.posicao), player.salarioMensal);
  // Veteranos convergem para o salário-base de declínio; demais equilibram escala + contrato atual
  const renewalAnchor =
    player.idade >= 32
      ? Math.min(currentCapped * 0.94, scaleRenewalSalary * 0.65 + currentCapped * 0.35)
      : Math.max(scaleRenewalSalary * 0.9, currentCapped * 0.55 + scaleRenewalSalary * 0.45);

  const salarioEsperado = clampSalaryToPositionCap(
    roundSalary(Math.max(12_000, renewalAnchor * salaryMult)),
    player.posicao
  );
  const luvasMult = isUnhappy ? 2.8 : papelEsperado === 'ESTRELA' ? 2.2 : 1.4;
  const luvasEsperadas = roundToStep(salarioEsperado * luvasMult, 50_000);
  const anosIdeais = player.idade >= 34 ? 1 : player.idade >= 31 ? 2 : player.idade <= 24 ? 4 : 3;
  const clausulaSugeridaBRL = roundTransferValue(
    Math.max(450_000, salarioEsperado * 18, getPlayerReleaseClauseBRL(player, userClub.reputacao))
  );

  return {
    salarioEsperado,
    luvasEsperadas,
    anosIdeais,
    papelEsperado,
    clausulaSugeridaBRL,
    disposicao,
    fatores,
  };
}

/**
 * Avalia proposta de renovação de contrato para atleta do próprio elenco (até 3 rodadas).
 */
export function evaluateContractRenewalOffer(
  player: Player,
  userClub: Club,
  userSquad: Player[],
  currentYear: number,
  offer: PlayerOfferInput,
  difficulty: GameDifficulty = 'FACIL'
): ContractRenewalResponse {
  const expectativa = getContractRenewalExpectation(player, userClub, userSquad, currentYear, difficulty);

  const amortizedLuvas = offer.luvasBRL / Math.max(12, offer.anosContrato * 12);
  const expectedAmortized =
    expectativa.salarioEsperado + expectativa.luvasEsperadas / Math.max(12, expectativa.anosIdeais * 12);
  const offeredAmortized = offer.salarioMensal + amortizedLuvas;

  const packageRatio = offeredAmortized / Math.max(1, expectedAmortized);
  const salaryRatio = offer.salarioMensal / Math.max(1, expectativa.salarioEsperado);

  const roleDiff = ROLE_RANK[offer.papelElenco] - ROLE_RANK[expectativa.papelEsperado];
  const roleMod = roleDiff >= 1 ? 0.06 : roleDiff === 0 ? 0 : roleDiff === -1 ? -0.09 : -0.22;

  const yearGap = Math.abs(offer.anosContrato - expectativa.anosIdeais);
  const lengthMod = yearGap === 0 ? 0.03 : yearGap === 1 ? 0 : -0.05;

  const moodPenalty =
    expectativa.disposicao === 'INSATISFEITO'
      ? -0.08
      : expectativa.disposicao === 'HESITANTE'
        ? -0.03
        : expectativa.disposicao === 'MUITO_DISPOSTO'
          ? 0.04
          : 0;

  const offeredClause = offer.clausulaRescisaoBRL ?? expectativa.clausulaSugeridaBRL;
  const clauseMod =
    offeredClause > expectativa.clausulaSugeridaBRL * 1.45 && salaryRatio < 1.12 ? -0.04 : 0;

  const totalScore = packageRatio + roleMod + lengthMod + moodPenalty + clauseMod;

  // Oferta muito baixa encerra imediatamente (e pode disparar pedido de transferência)
  if (salaryRatio < 0.65 || totalScore < 0.7) {
    const wantsList =
      expectativa.disposicao === 'INSATISFEITO' ||
      player.atributos.moral <= 62 ||
      Boolean(player.pediuTransferencia);
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: wantsList
        ? `${player.nome} se sentiu desvalorizado com a proposta (${formatCurrencyBRL(
            offer.salarioMensal,
            true
          )}/mês), encerrou a renovação e pediu para ser colocado na lista de transferências!`
        : `O estafe de ${player.nome} recusou a renovação de imediato por considerar a proposta muito abaixo do esperado.`,
      expectativa,
      pediuListaTransferencia: wantsList,
    };
  }

  // Acordo fechado!
  const acceptThreshold = offer.rodada >= 2 ? 0.95 : 0.98;
  const cappedRenewalSalary = clampSalaryToPositionCap(offer.salarioMensal, player.posicao);
  if (totalScore >= acceptThreshold && salaryRatio >= 0.87 && roleDiff >= -1) {
    const stayedMsg = player.pediuTransferencia
      ? `${player.nome} voltou atrás no pedido de saída, aceitou renovar por ${offer.anosContrato} ano(s) recebendo ${formatCurrencyBRL(
          cappedRenewalSalary,
          true
        )}/mês e recuperou a confiança no projeto!`
      : `${player.nome} aceitou a renovação de contrato até ${
          currentYear + offer.anosContrato
        } com salário de ${formatCurrencyBRL(cappedRenewalSalary, true)}/mês (${
          SQUAD_ROLE_LABELS[offer.papelElenco]
        })!`;
    return {
      status: 'ACEITA',
      mensagem: stayedMsg,
      expectativa,
      contratoFinal: {
        salarioMensal: cappedRenewalSalary,
        anosContrato: offer.anosContrato,
        luvasBRL: offer.luvasBRL,
        papelElenco: offer.papelElenco,
        clausulaRescisaoBRL: offeredClause,
      },
    };
  }

  // Sem acordo após 3 rodadas
  if (offer.rodada >= 3) {
    const wantsList =
      expectativa.disposicao === 'INSATISFEITO' ||
      player.atributos.moral <= 66 ||
      Boolean(player.pediuTransferencia);
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: wantsList
        ? `Após ${offer.rodada} rodadas sem acordo, ${player.nome} demonstrou forte insatisfação e pediu oficialmente para ser colocado na lista de transferências.`
        : `As negociações de renovação com ${player.nome} foram encerradas sem acordo após ${offer.rodada} rodadas.`,
      expectativa,
      pediuListaTransferencia: wantsList,
    };
  }

  // Contraproposta (sempre respeitando o teto da posição)
  const concession = offer.rodada === 1 ? 1.01 : 0.96;
  const counterSalary = clampSalaryToPositionCap(
    roundSalary(Math.max(cappedRenewalSalary * 1.07, expectativa.salarioEsperado * concession)),
    player.posicao
  );
  const counterLuvas = roundToStep(
    Math.max(offer.luvasBRL, expectativa.luvasEsperadas * (offer.rodada === 1 ? 1.0 : 0.85)),
    50_000
  );
  const counterYears =
    yearGap >= 2 ? expectativa.anosIdeais : Math.min(5, Math.max(1, offer.anosContrato));
  const counterRole: SquadRolePromise =
    roleDiff < 0 ? expectativa.papelEsperado : offer.papelElenco;

  const notes: string[] = [];
  if (roleDiff < 0) notes.push(`pede garantia de "${SQUAD_ROLE_LABELS[counterRole]}"`);
  if (offer.luvasBRL < expectativa.luvasEsperadas * 0.75) {
    notes.push(`solicita luvas de ${formatCurrencyBRL(counterLuvas, true)}`);
  }
  if (yearGap >= 2) notes.push(`prefere contrato de ${counterYears} ano(s)`);

  return {
    status: 'CONTRAPROPOSTA',
    mensagem: `O empresário de ${player.nome} enviou uma contraproposta de renovação: ${formatCurrencyBRL(
      counterSalary,
      true
    )}/mês até ${currentYear + counterYears} com ${formatCurrencyBRL(counterLuvas, true)} de luvas${
      notes.length > 0 ? ` (${notes.join(' e ')})` : ''
    }.`,
    expectativa,
    contraproposta: {
      salarioMensal: counterSalary,
      anosContrato: counterYears,
      luvasBRL: counterLuvas,
      papelElenco: counterRole,
      clausulaRescisaoBRL: Math.min(offeredClause, roundTransferValue(expectativa.clausulaSugeridaBRL * 1.15)),
    },
  };
}

// ============================================================================
// EMPRÉSTIMO DE ENTRADA (COM DIVISÃO SALARIAL E OPÇÃO DE COMPRA)
// ============================================================================

export interface LoanOfferInput {
  taxaEmprestimoBRL: number;
  salarioPercentualUsuario: number; // 20..100
  opcaoCompraBRL: number | null;
  rodada: number; // 1, 2, 3
}

export interface LoanAgreementTerms {
  taxaEmprestimoBRL: number;
  salarioPercentualUsuario: number;
  opcaoCompraBRL: number | null;
  ateTemporada: number;
}

export interface LoanNegotiationResponse {
  status: 'ACEITA' | 'CONTRAPROPOSTA' | 'RECUSADA_DEFINITIVA';
  mensagem: string;
  contraproposta?: LoanAgreementTerms;
  acordoFinal?: LoanAgreementTerms;
}

export interface CompletedLoanInPayload {
  playerId: string;
  ownerClubId: string;
  loanTerms: LoanAgreementTerms;
}

/**
 * Avalia proposta de empréstimo de entrada (taxa, divisão salarial e opção de compra).
 */
export function evaluateLoanInOffer(
  player: Player,
  ownerClub: Club,
  ownerSquad: Player[],
  buyerClub: Club,
  currentYear: number,
  offer: LoanOfferInput,
  difficulty: GameDifficulty = 'FACIL'
): LoanNegotiationResponse {
  const valuation = getClubValuation(player, ownerClub, ownerSquad, buyerClub, currentYear, difficulty);

  if (player.emprestimo) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `${player.nome} já está cedido por empréstimo nesta temporada e não pode ser reemprestado.`,
    };
  }

  if (
    valuation.importancia === 'INEGOCIAVEL' ||
    (valuation.importancia === 'ESTRELA' && !player.listadoTransferencia)
  ) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `O ${ownerClub.nome} descartou ceder ${player.nome} por empréstimo — o atleta é peça fundamental e só sai em venda definitiva.`,
    };
  }

  if (valuation.importancia === 'TITULAR' && player.idade >= 25 && !player.listadoTransferencia) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `O ${ownerClub.nome} não tem interesse em emprestar um titular consolidado como ${player.nome}. Apenas propostas de compra definitiva serão analisadas.`,
    };
  }

  // Expectativas do clube detentor
  const isYouthSeekingMinutes = player.idade <= 22 && valuation.importancia !== 'TITULAR';
  const expectedFeeRatio =
    valuation.importancia === 'TITULAR'
      ? 0.14
      : isYouthSeekingMinutes
        ? 0.04
        : valuation.importancia === 'ROTACAO'
          ? 0.09
          : 0.06;
  const expectedFeeBRL = roundTransferValue(
    Math.max(100_000, player.valorMercado * expectedFeeRatio * (difficulty === 'DIFICIL' ? 1.15 : 0.95))
  );
  const expectedWagePct =
    valuation.importancia === 'TITULAR'
      ? 100
      : isYouthSeekingMinutes
        ? 60
        : valuation.importancia === 'ROTACAO'
          ? 80
          : 70;
  const minBuyOptionBRL = roundTransferValue(valuation.valorMinimoAceitavelBRL * 0.95);

  const feeScore =
    expectedFeeBRL <= 0 ? 1 : Math.min(1.3, (offer.taxaEmprestimoBRL + 50_000) / (expectedFeeBRL + 50_000));
  const wageScore = offer.salarioPercentualUsuario / Math.max(40, expectedWagePct);

  let optionPenalty = 0;
  if (offer.opcaoCompraBRL !== null) {
    if (offer.opcaoCompraBRL < minBuyOptionBRL * 0.72) {
      optionPenalty = -0.35;
    } else if (offer.opcaoCompraBRL < minBuyOptionBRL) {
      optionPenalty = -0.14;
    } else if (offer.opcaoCompraBRL >= valuation.valorPedidoBRL) {
      optionPenalty = 0.06;
    }
  }

  const totalScore = feeScore * 0.45 + wageScore * 0.55 + optionPenalty;

  if (offer.salarioPercentualUsuario < 35 || totalScore < 0.58) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `O ${ownerClub.nome} rejeitou o pedido de empréstimo por considerar a divisão salarial (${offer.salarioPercentualUsuario}%) ou a opção de compra fora da realidade.`,
    };
  }

  const threshold = offer.rodada >= 2 ? 0.9 : 0.94;
  if (totalScore >= threshold && offer.salarioPercentualUsuario >= Math.min(100, expectedWagePct - 15)) {
    return {
      status: 'ACEITA',
      mensagem: `Empréstimo fechado! O ${ownerClub.nome} aceitou ceder ${player.nome} até o fim de ${currentYear} (você paga ${offer.salarioPercentualUsuario}% do salário${
        offer.opcaoCompraBRL ? ` e opção de compra de ${formatCurrencyBRL(offer.opcaoCompraBRL, true)}` : ''
      }).`,
      acordoFinal: {
        taxaEmprestimoBRL: Math.max(0, offer.taxaEmprestimoBRL),
        salarioPercentualUsuario: offer.salarioPercentualUsuario,
        opcaoCompraBRL: offer.opcaoCompraBRL,
        ateTemporada: currentYear,
      },
    };
  }

  if (offer.rodada >= 3) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `O ${ownerClub.nome} encerrou as tratativas de empréstimo por ${player.nome} após ${offer.rodada} rodadas sem consenso.`,
    };
  }

  const counterFee = roundTransferValue(Math.max(offer.taxaEmprestimoBRL, expectedFeeBRL * (offer.rodada === 1 ? 1.05 : 0.92)));
  const counterWagePct = Math.min(100, Math.max(offer.salarioPercentualUsuario, expectedWagePct));
  const counterOption =
    offer.opcaoCompraBRL !== null
      ? Math.max(offer.opcaoCompraBRL, minBuyOptionBRL)
      : null;

  return {
    status: 'CONTRAPROPOSTA',
    mensagem: `O ${ownerClub.nome} enviou contraproposta de empréstimo: taxa de ${formatCurrencyBRL(
      counterFee,
      true
    )}, você assumindo ${counterWagePct}% do salário${
      counterOption ? ` e opção de compra fixada em ${formatCurrencyBRL(counterOption, true)}` : ' (sem opção de compra)'
    }.`,
    contraproposta: {
      taxaEmprestimoBRL: counterFee,
      salarioPercentualUsuario: counterWagePct,
      opcaoCompraBRL: counterOption,
      ateTemporada: currentYear,
    },
  };
}

// ============================================================================
// CONTRAPROPOSTA DO USUÁRIO EM PROPOSTAS RECEBIDAS DE CLUBES DA IA
// ============================================================================

export interface IncomingCounterofferResult {
  status: 'ACEITA' | 'CONTRAPROPOSTA' | 'RECUSADA';
  newValueBRL?: number;
  mensagem: string;
}

export function evaluateIncomingOfferCounter(
  player: Player,
  buyerClub: Club,
  offer: IncomingTransferOffer,
  requestedValueBRL: number,
  difficulty: GameDifficulty = 'FACIL'
): IncomingCounterofferResult {
  const isLoan = offer.tipo === 'EMPRESTIMO';
  const counterCount = offer.contrapropostaCount ?? 0;
  const maxByBudget = Math.max(
    offer.valorBRL,
    Math.round(buyerClub.orcamentoAtual * (isLoan ? 0.35 : 0.85))
  );
  const maxByValuation = isLoan
    ? roundTransferValue(Math.max(offer.valorBRL * 1.4, player.valorMercado * 0.14))
    : roundTransferValue(
        Math.max(
          offer.valorBRL * (difficulty === 'DIFICIL' ? 1.16 : 1.24),
          player.valorMercado * (difficulty === 'DIFICIL' ? 1.15 : 1.28)
        )
      );
  const maxWilling = Math.min(maxByBudget, maxByValuation);

  if (requestedValueBRL <= offer.valorBRL) {
    return {
      status: 'ACEITA',
      newValueBRL: requestedValueBRL,
      mensagem: `${buyerClub.nome} aceitou imediatamente o valor pedido de ${formatCurrencyBRL(requestedValueBRL, true)}.`,
    };
  }

  if (requestedValueBRL <= maxWilling * 0.97) {
    return {
      status: 'ACEITA',
      newValueBRL: roundTransferValue(requestedValueBRL),
      mensagem: `O ${buyerClub.nome} topou subir a proposta e aceitou pagar ${formatCurrencyBRL(
        requestedValueBRL,
        true
      )} por ${player.nome}!`,
    };
  }

  if (requestedValueBRL <= maxWilling * 1.18 && counterCount < 2 && maxWilling > offer.valorBRL * 1.03) {
    const improved = roundTransferValue((offer.valorBRL + maxWilling) / 2);
    return {
      status: 'CONTRAPROPOSTA',
      newValueBRL: improved,
      mensagem: `${buyerClub.nome} achou a pedida alta, mas melhorou a proposta para ${formatCurrencyBRL(
        improved,
        true
      )}.`,
    };
  }

  return {
    status: 'RECUSADA',
    mensagem: `${buyerClub.nome} considerou o valor pedido (${formatCurrencyBRL(
      requestedValueBRL,
      true
    )}) fora do orçamento e retirou a proposta por ${player.nome}.`,
  };
}

// ============================================================================
// EMPRÉSTIMO DE SAÍDA DIRETO (USUÁRIO EMPRESTA ATLETA PARA CLUBE INTERESSADO)
// ============================================================================

export interface LoanOutOfferInput {
  taxaEmprestimoBRL: number;
  salarioPercentualClubeDestino: number; // 40..100
  opcaoCompraBRL: number | null;
  rodada: number; // 1, 2, 3
}

export interface LoanOutTerms {
  taxaEmprestimoBRL: number;
  salarioPercentualClubeDestino: number;
  opcaoCompraBRL: number | null;
  ateTemporada: number;
}

export interface LoanOutNegotiationResponse {
  status: 'ACEITA' | 'CONTRAPROPOSTA' | 'RECUSADA_DEFINITIVA';
  mensagem: string;
  contraproposta?: LoanOutTerms;
  acordoFinal?: LoanOutTerms;
}

/**
 * Avalia proposta de empréstimo de saída enviada pelo usuário a um clube brasileiro interessado.
 * Considera orçamento real do clube destino, folha salarial sustentável, necessidade posicional e valor de mercado.
 */
export function evaluateLoanOutOffer(
  player: Player,
  destClub: Club,
  destSquad: Player[],
  currentYear: number,
  offer: LoanOutOfferInput,
  difficulty: GameDifficulty = 'FACIL'
): LoanOutNegotiationResponse {
  const requestedFee = Math.max(0, Math.round(offer.taxaEmprestimoBRL));
  const requestedWagePct = Math.max(40, Math.min(100, Math.round(offer.salarioPercentualClubeDestino)));
  const requestedOption =
    offer.opcaoCompraBRL !== null && offer.opcaoCompraBRL > 0 ? Math.round(offer.opcaoCompraBRL) : null;

  const samePos = destSquad.filter((p) => p.posicao === player.posicao).sort((a, b) => b.overall - a.overall);
  const bestAtPos = samePos[0]?.overall ?? 64;
  const improvesPos = player.overall >= bestAtPos;
  const lacksDepth = samePos.length < (player.posicao === 'GOL' ? 2 : 4);

  const destRevenue = estimateClubMonthlyRevenue(destClub);
  const currentPayroll = computeClubMonthlyPayroll(destClub, destSquad);
  const availableMonthlyHeadroom = Math.max(
    60_000,
    destRevenue.receitaMensalTotal * 0.72 - currentPayroll.folhaTotalMensal
  );

  // Teto realista do percentual salarial que o clube destino consegue/aceita pagar
  const maxWageByPayroll =
    player.salarioMensal > 0
      ? Math.floor((availableMonthlyHeadroom / player.salarioMensal) * 100 / 5) * 5
      : 100;
  const baseWillingWagePct = destClub.divisao === 'A' ? (improvesPos ? 95 : 80) : improvesPos ? 75 : 60;
  const maxWillingWagePct = Math.max(
    40,
    Math.min(100, Math.min(baseWillingWagePct + (lacksDepth ? 10 : 0), Math.max(45, maxWageByPayroll)))
  );

  // Teto realista da taxa de empréstimo que o clube destino paga
  const feeRatio =
    (improvesPos ? 0.1 : lacksDepth ? 0.08 : 0.055) * (difficulty === 'DIFICIL' ? 0.88 : 1.05);
  const maxFeeByBudget = Math.max(0, Math.floor((destClub.orcamentoAtual * 0.25) / 25_000) * 25_000);
  const maxWillingFeeBRL = Math.min(
    maxFeeByBudget,
    roundTransferValue(Math.max(50_000, player.valorMercado * feeRatio))
  );

  // Opção de compra: se for muito acima do mercado (> 1.45x), reduz o apetite do clube destino
  const fairOptionMax = roundTransferValue(player.valorMercado * (player.idade <= 23 ? 1.38 : 1.24));
  let optionResistance = 0;
  if (requestedOption !== null && requestedOption > fairOptionMax * 1.25) {
    optionResistance = 0.16;
  } else if (requestedOption !== null && requestedOption > fairOptionMax) {
    optionResistance = 0.07;
  } else if (requestedOption !== null && requestedOption <= player.valorMercado * 1.05) {
    optionResistance = -0.06; // opção atrativa ajuda a fechar!
  }

  // Checa se a taxa exigida simplesmente excede o caixa total do clube destino
  if (requestedFee > destClub.orcamentoAtual * 0.55) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `O ${destClub.nome} encerrou as conversas: a taxa de empréstimo (${formatCurrencyBRL(
        requestedFee,
        true
      )}) ultrapassa o caixa disponível do clube (${formatCurrencyBRL(destClub.orcamentoAtual, true)}).`,
    };
  }

  const feeStrain =
    maxWillingFeeBRL <= 0
      ? requestedFee > 0
        ? 1.8
        : 0.5
      : requestedFee / Math.max(50_000, maxWillingFeeBRL);
  const wageStrain = requestedWagePct / Math.max(40, maxWillingWagePct);
  const totalStrain = feeStrain * 0.45 + wageStrain * 0.55 + optionResistance;

  // Exigência absurdamente fora da realidade
  if (totalStrain > 1.75) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `A diretoria do ${destClub.nome} recusou o empréstimo de ${player.nome} por considerar o pacote (taxa + ${requestedWagePct}% de salário) inviável para o orçamento atual.`,
    };
  }

  // Aceitação!
  const acceptCeiling = offer.rodada >= 2 ? 1.08 : 1.02;
  if (
    totalStrain <= acceptCeiling &&
    requestedFee <= destClub.orcamentoAtual * 0.4 &&
    requestedWagePct <= Math.min(100, maxWillingWagePct + 10)
  ) {
    return {
      status: 'ACEITA',
      mensagem: `Acordo de empréstimo fechado com o ${destClub.nome}! O clube aceitou receber ${player.nome} até o fim de ${currentYear}${
        requestedFee > 0 ? ` pagando taxa de ${formatCurrencyBRL(requestedFee, true)}` : ' sem taxa'
      }, assumindo ${requestedWagePct}% do salário${
        requestedOption ? ` e opção de compra de ${formatCurrencyBRL(requestedOption, true)}` : ''
      }.`,
      acordoFinal: {
        taxaEmprestimoBRL: requestedFee,
        salarioPercentualClubeDestino: requestedWagePct,
        opcaoCompraBRL: requestedOption,
        ateTemporada: currentYear,
      },
    };
  }

  if (offer.rodada >= 3) {
    return {
      status: 'RECUSADA_DEFINITIVA',
      mensagem: `Após ${offer.rodada} rodadas sem acordo, o ${destClub.nome} desistiu do empréstimo de ${player.nome}.`,
    };
  }

  // Contraproposta realista dentro do que o clube destino realmente comporta
  const concession = offer.rodada === 1 ? 0.92 : 1.0;
  const counterFee =
    maxWillingFeeBRL <= 25_000
      ? 0
      : Math.min(requestedFee, roundTransferValue(Math.max(0, maxWillingFeeBRL * concession)));
  const counterWagePct = Math.max(
    40,
    Math.min(requestedWagePct, Math.round((maxWillingWagePct * (offer.rodada === 1 ? 0.95 : 1.0)) / 5) * 5)
  );
  const counterOption =
    requestedOption !== null ? Math.min(requestedOption, fairOptionMax) : null;

  return {
    status: 'CONTRAPROPOSTA',
    mensagem: `O ${destClub.nome} tem interesse em ${player.nome}, mas propôs ajustes: ${
      counterFee > 0 ? `taxa de ${formatCurrencyBRL(counterFee, true)}` : 'sem taxa de empréstimo'
    }, assumindo ${counterWagePct}% do salário${
      counterOption ? ` e opção de compra em ${formatCurrencyBRL(counterOption, true)}` : ' (sem opção de compra)'
    }.`,
    contraproposta: {
      taxaEmprestimoBRL: counterFee,
      salarioPercentualClubeDestino: counterWagePct,
      opcaoCompraBRL: counterOption,
      ateTemporada: currentYear,
    },
  };
}
