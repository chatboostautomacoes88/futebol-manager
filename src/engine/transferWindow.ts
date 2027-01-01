import type {
  CareerSave,
  Club,
  FinancialTransaction,
  IncomingTransferOffer,
  MarketTransferRecord,
  NewsItem,
  Player,
  PlayerPosition,
  SquadRolePromise,
  TransferObligation,
} from '../types/index.ts';
import { formatCurrencyBRL } from './formatters.ts';
import {
  computeClubMonthlyPayroll,
  processMonthlyFinancesTick,
  syncClubFinancialHealth,
} from './financeEngine.ts';
import { processSponsorshipTick } from './sponsorshipEngine.ts';
import {
  FREE_AGENT_CLUB_ID,
  MAX_BENCH_SIZE,
  selectBestBench,
  selectBestStartingXI,
} from './squadGenerator.ts';
import { upsertNewsItems } from './newsFeed.ts';
import { getPlayerReleaseClauseBRL } from './transferNegotiation.ts';
import {
  calculateBaseMonthlySalary,
  clampSalaryToPositionCap,
  estimateClubMonthlyRevenue,
} from './salaryEngine.ts';

/** Limite máximo de atletas no elenco de clubes da IA para evitar acúmulo irreal */
export const MAX_AI_SQUAD_SIZE = 30;
/** Mínimo de atletas que o clube do usuário precisa manter ao vender */
export const MIN_USER_SQUAD_SIZE = 16;
/** Desconto padrão da venda direta rápida dentro da janela de transferências */
export const DIRECT_SALE_STANDARD_RATIO = 0.85;
/** Desconto da venda de emergência para o exterior (sempre abaixo da venda direta nacional) */
export const FOREIGN_SALE_RATIO = 0.62;

interface ForeignClubDef {
  nome: string;
  tier: 'ELITE' | 'MID' | 'BASE';
}

const FOREIGN_CLUB_POOL: readonly ForeignClubDef[] = [
  // Elite (OVR 79+)
  { nome: 'Al-Hilal (Arábia Saudita)', tier: 'ELITE' },
  { nome: 'Al-Nassr (Arábia Saudita)', tier: 'ELITE' },
  { nome: 'FC Porto (Portugal)', tier: 'ELITE' },
  { nome: 'SL Benfica (Portugal)', tier: 'ELITE' },
  { nome: 'Zenit (Rússia)', tier: 'ELITE' },
  { nome: 'Sevilla FC (Espanha)', tier: 'ELITE' },
  { nome: 'Inter Miami (EUA)', tier: 'ELITE' },
  { nome: 'Tigres UANL (México)', tier: 'ELITE' },
  // Intermediário (OVR 71–78)
  { nome: 'SC Braga (Portugal)', tier: 'MID' },
  { nome: 'CF Monterrey (México)', tier: 'MID' },
  { nome: 'Orlando City (EUA)', tier: 'MID' },
  { nome: 'Olympiacos (Grécia)', tier: 'MID' },
  { nome: 'Shakhtar Donetsk (Ucrânia)', tier: 'MID' },
  { nome: 'Al-Ain (Emirados Árabes)', tier: 'MID' },
  { nome: 'FK Krasnodar (Rússia)', tier: 'MID' },
  { nome: 'LA Galaxy (EUA)', tier: 'MID' },
  // Base / emergente (OVR <= 70)
  { nome: 'Estoril Praia (Portugal)', tier: 'BASE' },
  { nome: 'FC Famalicão (Portugal)', tier: 'BASE' },
  { nome: 'FC Juárez (México)', tier: 'BASE' },
  { nome: 'Charlotte FC (EUA)', tier: 'BASE' },
  { nome: 'Al-Ettifaq (Arábia Saudita)', tier: 'BASE' },
  { nome: 'Kashima Antlers (Japão)', tier: 'BASE' },
];

export interface InterestedBuyerCandidate {
  club: Club;
  score: number;
  projectedSalaryBRL: number;
  maxAffordableBRL: number;
  needsPosition: boolean;
}

export interface DirectSaleReducedOption {
  priceBRL: number;
  discountPct: number;
  eligibleBuyersCount: number;
  sampleClubNames: string[];
}

export interface DirectSaleEvaluation {
  isWindowOpen: boolean;
  windowStatus: TransferWindowStatus;
  canSellMinimumSquad: boolean;
  standardPriceBRL: number;
  eligibleBuyersAtStandard: InterestedBuyerCandidate[];
  reducedDomesticOption: DirectSaleReducedOption | null;
  foreignOption: {
    priceBRL: number;
    discountPct: number;
    sampleDestinationLabel: string;
  };
  /** Motivo resumido quando não há comprador nacional nos 85% */
  noDomesticStandardReason: string | null;
}

export type DirectSaleMode =
  | { kind: 'DOMESTIC_STANDARD' }
  | { kind: 'DOMESTIC_REDUCED'; priceBRL: number }
  | { kind: 'FOREIGN' };

export interface DirectSaleExecutionResult {
  ok: boolean;
  career: CareerSave;
  message: string;
  buyerClubName?: string;
  buyerClubId?: string | null;
  salePriceBRL?: number;
  newPlayerSalaryBRL?: number;
  isForeignSale?: boolean;
  evaluation?: DirectSaleEvaluation;
}

export interface TransferWindowStatus {
  isMarketOpen: boolean;
  isInternationalOpen: boolean;
  isDomesticBrazilOpen: boolean;
  isLeapYear: boolean;
  daysUntilClose: number | null;
  daysUntilNextOpen: number | null;
  activeWindowLabel: string;
  periodLabel: string;
  nextWindowLabel: string;
  /** Intervalo completo da janela atual (ex.: "01/04/2028 a 19/04/2028") ou da última/próxima */
  activeRangeShort: string;
  /** Data curta DD/MM da próxima abertura (ex.: "10/07") */
  nextOpenDateBR: string;
  /** Intervalo completo da próxima janela (ex.: "10/07/2028 a 02/09/2028") */
  nextWindowRangeShort: string;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function addDaysISO(dateISO: string, days: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function diffDaysUTC(fromISO: string, toISO: string): number {
  const [y1, m1, d1] = fromISO.split('-').map(Number);
  const [y2, m2, d2] = toISO.split('-').map(Number);
  const t1 = Date.UTC(y1 || 2026, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2 || 2026, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / 86_400_000);
}

export function isBrazilianClub(club: Club | undefined): boolean {
  if (!club) return true;
  if (!club.pais) return true;
  const p = club.pais.trim().toLowerCase();
  return p === 'brasil' || p === 'brazil' || p === 'bra';
}

interface WindowPeriodDef {
  id: 'JANELA_1' | 'DOMESTICA' | 'JANELA_2';
  startISO: string;
  endISO: string;
  label: string;
  shortRange: string;
  isInternational: boolean;
}

function getWindowsForYear(year: number): WindowPeriodDef[] {
  return [
    {
      id: 'JANELA_1',
      startISO: `${year}-01-01`,
      endISO: `${year}-03-07`,
      label: '1ª Janela de Transferências Aberta',
      shortRange: `01/01/${year} a 07/03/${year}`,
      isInternational: true,
    },
    {
      id: 'DOMESTICA',
      startISO: `${year}-04-01`,
      endISO: `${year}-04-19`,
      label: 'Janela Doméstica Aberta (Pós-Estaduais)',
      shortRange: `01/04/${year} a 19/04/${year}`,
      isInternational: false,
    },
    {
      id: 'JANELA_2',
      startISO: `${year}-07-10`,
      endISO: `${year}-09-02`,
      label: '2ª Janela de Transferências Aberta (Meio de Ano)',
      shortRange: `10/07/${year} a 02/09/${year}`,
      isInternational: true,
    },
  ];
}

/**
 * Regras realistas de janelas de transferências no futebol brasileiro (calendário CBF):
 * - 1ª Janela: 01/01 a 07/03 (internacional + doméstica)
 * - Janela Doméstica (pós-estaduais): 01/04 a 19/04 (transferências entre clubes brasileiros)
 * - 2ª Janela (meio de ano): 10/07 a 02/09 (internacional + doméstica)
 * Fora desses períodos: transferências entre clubes ficam FECHADAS; apenas atletas livres e renovações seguem disponíveis.
 */
export function getTransferWindowStatus(dateISO: string): TransferWindowStatus {
  const cleanDate = (dateISO || '2026-01-14').split('T')[0];
  const [yearStr] = cleanDate.split('-');
  const year = Number(yearStr) || 2026;
  const leap = isLeapYear(year);

  const windows = [...getWindowsForYear(year), ...getWindowsForYear(year + 1)];
  const active = windows.find((w) => cleanDate >= w.startISO && cleanDate <= w.endISO);

  if (active) {
    const activeIdx = windows.findIndex((w) => w.startISO === active.startISO);
    const nextW = windows[activeIdx + 1];
    const daysUntilClose = Math.max(0, diffDaysUTC(cleanDate, active.endISO));
    const nextOpenParts = (nextW?.startISO ?? `${year + 1}-01-01`).split('-');
    const nextOpenDateBR = `${nextOpenParts[2]}/${nextOpenParts[1]}`;
    return {
      isMarketOpen: true,
      isInternationalOpen: active.isInternational,
      isDomesticBrazilOpen: true,
      isLeapYear: leap,
      daysUntilClose,
      daysUntilNextOpen: null,
      activeWindowLabel: active.label,
      periodLabel: `${active.shortRange} · ${daysUntilClose === 0 ? 'Encerra hoje' : `Fecha em ${daysUntilClose} dia${daysUntilClose === 1 ? '' : 's'}`}`,
      nextWindowLabel: nextW ? `Próxima janela: ${nextW.shortRange}` : `Próxima janela: 01/01/${year + 1}`,
      activeRangeShort: active.shortRange,
      nextOpenDateBR,
      nextWindowRangeShort: nextW ? nextW.shortRange : `01/01/${year + 1} a 07/03/${year + 1}`,
    };
  }

  const nextWindow = windows.find((w) => w.startISO > cleanDate) ?? getWindowsForYear(year + 1)[0];
  const daysUntilNextOpen = Math.max(1, diffDaysUTC(cleanDate, nextWindow.startISO));
  const nextOpenParts = nextWindow.startISO.split('-');
  const nextOpenDateBR = `${nextOpenParts[2]}/${nextOpenParts[1]}`;

  return {
    isMarketOpen: false,
    isInternationalOpen: false,
    isDomesticBrazilOpen: false,
    isLeapYear: leap,
    daysUntilClose: null,
    daysUntilNextOpen,
    activeWindowLabel: 'Janela de Transferências Fechada',
    periodLabel: `Transferências entre clubes fechadas · Livres e renovações seguem abertos`,
    nextWindowLabel: `Reabre em ${daysUntilNextOpen} dia${daysUntilNextOpen === 1 ? '' : 's'} (${nextWindow.shortRange})`,
    activeRangeShort: nextWindow.shortRange,
    nextOpenDateBR,
    nextWindowRangeShort: nextWindow.shortRange,
  };
}

function roundOfferValue(value: number): number {
  if (value >= 10_000_000) return Math.max(250_000, Math.round(value / 250_000) * 250_000);
  if (value >= 2_000_000) return Math.max(100_000, Math.round(value / 100_000) * 100_000);
  if (value >= 500_000) return Math.max(50_000, Math.round(value / 50_000) * 50_000);
  return Math.max(50_000, Math.round(value / 25_000) * 25_000);
}

function inferSquadRoleForBuyer(player: Player, buyerSquad: Player[]): SquadRolePromise {
  const sorted = [...buyerSquad].sort((a, b) => b.overall - a.overall);
  const top3 = sorted[2]?.overall ?? 76;
  const top11 = sorted[10]?.overall ?? 70;
  if (player.overall >= top3) return 'ESTRELA';
  if (player.overall >= top11) return 'TITULAR';
  if (player.idade <= 21 && player.potencial >= top11 + 2) return 'PROMESSA';
  return 'ROTACAO';
}

function allocateShirtNumber(preferred: number, squad: Player[]): number {
  const used = new Set(squad.map((p) => p.numeroCamisa));
  if (preferred > 0 && preferred <= 99 && !used.has(preferred)) return preferred;
  for (let n = 1; n <= 99; n++) {
    if (!used.has(n)) return n;
  }
  return Math.max(1, preferred);
}

/**
 * Sorteio ponderado sem reposição: clubes com maior interesse têm mais chance,
 * mas múltiplos interessados reais se alternam — nenhum clube monopoliza as compras.
 */
function weightedSampleWithoutReplacement<T extends { score: number }>(
  items: T[],
  count: number,
  rng: () => number = Math.random
): T[] {
  const pool = [...items];
  const picked: T[] = [];
  const limit = Math.min(count, pool.length);

  for (let k = 0; k < limit; k++) {
    const weights = pool.map((it) => Math.pow(Math.max(1, it.score), 1.35));
    const totalWeight = weights.reduce((acc, w) => acc + w, 0);
    let r = rng() * totalWeight;
    let chosenIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        chosenIdx = i;
        break;
      }
    }
    picked.push(pool[chosenIdx]);
    pool.splice(chosenIdx, 1);
  }

  return picked;
}

/**
 * Avalia todos os clubes brasileiros genuinamente interessados e aptos a contratar o jogador,
 * verificando:
 * 1) Limite máximo de elenco (< MAX_AI_SQUAD_SIZE)
 * 2) Compatibilidade realista de OVR com divisão/reputação (Série B não leva craque OVR 80+,
 *    clube grande não compra veterano muito abaixo do elenco, salvo promessa jovem barata)
 * 3) Folha salarial sustentável após recalcular o salário na escala do comprador (respeitando tetos)
 * 4) Caixa disponível real (com reserva mínima de segurança ou preço mínimo exigido)
 */
export function evaluateInterestedBuyerClubs(
  career: CareerSave,
  player: Player,
  options?: {
    excludeClubIds?: Set<string>;
    forLoan?: boolean;
    requiredPriceBRL?: number;
    allowBelowPriceQuote?: boolean;
  }
): InterestedBuyerCandidate[] {
  const sellerClubId = player.clubId;
  const excludeClubIds = options?.excludeClubIds ?? new Set<string>();
  const forLoan = Boolean(options?.forLoan);
  const minRequiredBudget =
    typeof options?.requiredPriceBRL === 'number'
      ? Math.max(0, options.requiredPriceBRL)
      : forLoan
        ? Math.max(150_000, player.salarioMensal * 6)
        : Math.max(200_000, Math.round(player.valorMercado * 0.58));

  // Agrupa jogadores por clube uma única vez
  const squadByClub = new Map<string, Player[]>();
  for (const p of career.jogadores) {
    const arr = squadByClub.get(p.clubId);
    if (arr) arr.push(p);
    else squadByClub.set(p.clubId, [p]);
  }

  const results: InterestedBuyerCandidate[] = [];

  for (const club of career.clubes) {
    if (club.id === sellerClubId || club.id === career.clubIdUsuario || excludeClubIds.has(club.id)) {
      continue;
    }
    if (!isBrazilianClub(club) || club.ehClubeAuxiliar) continue;
    if (club.orcamentoAtual <= 0) continue;

    const clubPlayers = squadByClub.get(club.id) ?? [];
    // 1) Limite de elenco: clube cheio não compra até liberar vaga
    if (clubPlayers.length >= MAX_AI_SQUAD_SIZE) continue;

    // 2) Compatibilidade de OVR, divisão e reputação
    // Série B não leva craque de OVR alto fora da realidade da divisão
    if (club.divisao === 'B' && (player.overall >= 79 || player.overall > club.reputacao + 7)) {
      continue;
    }
    // Nenhum clube compra craque muito acima da sua estatura esportiva
    if (player.overall > club.reputacao + 6) continue;

    const samePosGroup = clubPlayers
      .filter((p) => p.posicao === player.posicao)
      .sort((a, b) => b.overall - a.overall);
    const samePosBest = samePosGroup[0];
    const samePosSecond = samePosGroup[1];
    const minPosDepth = player.posicao === 'GOL' ? 2 : 4;
    const lacksDepth = samePosGroup.length < minPosDepth;

    const isCheapYouthProspect =
      player.idade <= 21 &&
      player.potencial >= Math.max(club.reputacao - 4, (samePosBest?.overall ?? 68) - 1) &&
      player.valorMercado <= club.orcamentoAtual * 0.35;

    // Evita que clube compre jogador muito abaixo do nível do elenco (salvo promessa jovem barata ou carência)
    const minUsefulOvr = lacksDepth
      ? Math.max(58, (samePosSecond?.overall ?? samePosBest?.overall ?? 64) - 5)
      : Math.max(60, (samePosBest?.overall ?? 65) - 5);

    if (!isCheapYouthProspect && player.overall < minUsefulOvr) {
      continue;
    }

    // Evita superlotar uma única posição específica (ex.: 5 goleiros ou 9 zagueiros)
    const maxSamePos = player.posicao === 'GOL' ? 4 : player.posicao === 'MEI' ? 9 : 7;
    if (samePosGroup.length >= maxSamePos && (!samePosBest || player.overall <= samePosBest.overall)) {
      continue;
    }

    // 3) Novo salário na escala do comprador + sustentabilidade da folha (<= 70% receita média)
    const buyerRevenue = estimateClubMonthlyRevenue(club);
    const rawProjectedSalary = forLoan
      ? Math.round(player.salarioMensal * (club.divisao === 'A' ? 0.8 : 0.6))
      : calculateBaseMonthlySalary(player.posicao, player.overall, player.idade, club.reputacao, {
          potencial: player.potencial,
          divisao: club.divisao,
          clubMonthlyRevenueBRL: buyerRevenue.receitaMensalTotal,
          isYouthContract: player.ehBaseOuCoringa && player.idade <= 19,
        });
    const projectedSalaryBRL = forLoan
      ? rawProjectedSalary
      : clampSalaryToPositionCap(rawProjectedSalary, player.posicao, buyerRevenue.receitaMensalTotal);

    const currentPayroll = computeClubMonthlyPayroll(
      club,
      clubPlayers,
      career.jogadores
    ).folhaTotalMensal;
    const maxSustainablePayroll = buyerRevenue.receitaMensalTotal * 0.7;
    if (currentPayroll + Math.round(projectedSalaryBRL * 1.12) > maxSustainablePayroll) {
      continue;
    }

    // 4) Caixa disponível real (mantém reserva mínima de 12% do caixa para não quebrar comprando)
    const maxAffordableBRL = roundOfferValue(Math.max(0, club.orcamentoAtual * 0.88));
    if (!options?.allowBelowPriceQuote && club.orcamentoAtual < minRequiredBudget) {
      continue;
    }
    if (!options?.allowBelowPriceQuote && maxAffordableBRL < minRequiredBudget && club.orcamentoAtual - minRequiredBudget < 500_000) {
      continue;
    }

    // 5) Pontuação de interesse (necessidade de posição + encaixe OVR/reputação + divisão + espaço no elenco)
    const isUpgrade = !samePosBest || player.overall > samePosBest.overall;
    const isCloseStarter = Boolean(samePosBest && player.overall >= samePosBest.overall - 2);
    const needsPosition = isUpgrade || isCloseStarter || lacksDepth;

    const positionScore = isUpgrade ? 10 : isCloseStarter ? 6.5 : lacksDepth ? 5.5 : isCheapYouthProspect ? 4.5 : 1.5;
    const repFit = 10 - Math.min(10, Math.abs(club.reputacao - (player.overall + 3)) / 3.5);
    const divisionFit = forLoan
      ? player.overall <= 72
        ? club.divisao === 'B'
          ? 5
          : 2
        : club.divisao === 'A'
          ? 4
          : 1
      : player.overall >= 74
        ? club.divisao === 'A'
          ? 5
          : -3
        : player.overall <= 70
          ? club.divisao === 'B'
            ? 4.5
            : 1.5
          : club.divisao === 'A'
            ? 3
            : 2.5;
    const squadRoomBonus = Math.min(3, Math.max(0, (MAX_AI_SQUAD_SIZE - clubPlayers.length) * 0.45));
    // Pequeno bônus de folga financeira (limitado a 2 pts para não dar monopólio aos clubes mais ricos)
    const budgetComfort = minRequiredBudget > 0
      ? Math.min(2, Math.max(0, (club.orcamentoAtual / Math.max(1, minRequiredBudget) - 1) * 0.6))
      : 1;

    const score = Math.max(1, positionScore + repFit + divisionFit + squadRoomBonus + budgetComfort);
    results.push({
      club,
      score,
      projectedSalaryBRL,
      maxAffordableBRL: Math.min(club.orcamentoAtual, maxAffordableBRL),
      needsPosition,
    });
  }

  return results.sort((a, b) => b.score - a.score);
}

export function pickInterestedBuyerClubs(
  career: CareerSave,
  player: Player,
  excludeClubIds: Set<string>,
  maxCount: number,
  forLoan = false,
  requiredPriceBRL?: number
): Club[] {
  const candidates = evaluateInterestedBuyerClubs(career, player, {
    excludeClubIds,
    forLoan,
    requiredPriceBRL,
  });
  if (candidates.length === 0) return [];
  // Sorteio ponderado entre os melhores interessados (top 8) para garantir variedade sem perder realismo
  const topPool = candidates.slice(0, Math.max(maxCount + 4, 8));
  return weightedSampleWithoutReplacement(topPool, maxCount).map((c) => c.club);
}

function pickForeignClubForPlayer(player: Player): ForeignClubDef {
  const tier: ForeignClubDef['tier'] =
    player.overall >= 79 ? 'ELITE' : player.overall >= 71 ? 'MID' : 'BASE';
  const tierClubs = FOREIGN_CLUB_POOL.filter((c) => c.tier === tier);
  const pool = tierClubs.length > 0 ? tierClubs : FOREIGN_CLUB_POOL;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Avalia em tempo real as opções reais de venda direta para um jogador do usuário:
 * - Dentro da janela: venda rápida a 85% se houver comprador nacional real;
 * - Sem comprador nacional nos 85%: calcula alternativa real de preço reduzido,
 *   venda ao exterior (62%, removendo o atleta do futebol brasileiro) ou listagem para propostas.
 */
export function evaluateDirectSaleOptions(
  career: CareerSave,
  player: Player
): DirectSaleEvaluation {
  const windowStatus = getTransferWindowStatus(career.temporada.dataAtual);
  const userSquadCount = career.jogadores.filter((p) => p.clubId === career.clubIdUsuario).length;
  const canSellMinimumSquad = userSquadCount > MIN_USER_SQUAD_SIZE;
  const standardPriceBRL = roundOfferValue(Math.max(100_000, player.valorMercado * DIRECT_SALE_STANDARD_RATIO));
  const foreignPriceBRL = roundOfferValue(Math.max(75_000, player.valorMercado * FOREIGN_SALE_RATIO));
  const foreignDiscountPct = Math.round((1 - FOREIGN_SALE_RATIO) * 100);
  const tierSample =
    player.overall >= 79
      ? 'Europa / Oriente Médio / EUA'
      : player.overall >= 71
        ? 'Portugal / México / MLS / Leste Europeu'
        : 'Exterior (Portugal / MLS / Ásia)';

  const eligibleBuyersAtStandard = windowStatus.isMarketOpen
    ? evaluateInterestedBuyerClubs(career, player, { requiredPriceBRL: standardPriceBRL })
    : [];

  let reducedDomesticOption: DirectSaleReducedOption | null = null;
  let noDomesticStandardReason: string | null = null;

  if (!windowStatus.isMarketOpen) {
    noDomesticStandardReason = `Janela de transferências fechada (${windowStatus.nextWindowLabel}). Liste o atleta para receber propostas assim que reabrir.`;
  } else if (eligibleBuyersAtStandard.length === 0) {
    // Busca compradores nacionais compatíveis que tenham caixa para um valor menor (>= 40% do valor de mercado)
    const minViableReduced = roundOfferValue(Math.max(100_000, player.valorMercado * 0.4));
    const allCompatibleDomestic = evaluateInterestedBuyerClubs(career, player, {
      allowBelowPriceQuote: true,
    }).filter((c) => c.maxAffordableBRL >= minViableReduced && c.maxAffordableBRL < standardPriceBRL);

    if (allCompatibleDomestic.length > 0) {
      // Escolhe um patamar de preço reduzido onde os melhores interessados possam pagar
      const sortedByCash = [...allCompatibleDomestic].sort((a, b) => b.maxAffordableBRL - a.maxAffordableBRL);
      const anchorOffer =
        sortedByCash.length >= 2
          ? Math.min(sortedByCash[0].maxAffordableBRL, roundOfferValue((sortedByCash[0].maxAffordableBRL + sortedByCash[1].maxAffordableBRL) * 0.52))
          : sortedByCash[0].maxAffordableBRL;
      const reducedPriceBRL = Math.min(
        standardPriceBRL - 50_000,
        Math.max(minViableReduced, roundOfferValue(anchorOffer))
      );
      const buyersAtReduced = allCompatibleDomestic.filter(
        (c) => c.club.orcamentoAtual >= reducedPriceBRL && (c.maxAffordableBRL >= reducedPriceBRL || c.club.orcamentoAtual - reducedPriceBRL >= 500_000)
      );
      if (buyersAtReduced.length > 0 && reducedPriceBRL > 0) {
        reducedDomesticOption = {
          priceBRL: reducedPriceBRL,
          discountPct: Math.max(16, Math.round((1 - reducedPriceBRL / Math.max(1, player.valorMercado)) * 100)),
          eligibleBuyersCount: buyersAtReduced.length,
          sampleClubNames: buyersAtReduced.slice(0, 3).map((b) => b.club.nome),
        };
      }
    }

    noDomesticStandardReason =
      'Nenhum clube brasileiro com interesse e espaço na folha/elenco tem caixa disponível para pagar 85% do valor de mercado agora.';
  }

  return {
    isWindowOpen: windowStatus.isMarketOpen,
    windowStatus,
    canSellMinimumSquad,
    standardPriceBRL,
    eligibleBuyersAtStandard,
    reducedDomesticOption,
    foreignOption: {
      priceBRL: foreignPriceBRL,
      discountPct: foreignDiscountPct,
      sampleDestinationLabel: tierSample,
    },
    noDomesticStandardReason,
  };
}

/**
 * Executa a venda direta com consistência financeira e esportiva 100% real:
 * - Nunca cria dinheiro sem pagador real;
 * - Sorteio ponderado entre compradores brasileiros interessados;
 * - Debita caixa do comprador, credita no usuário, transfere o jogador com salário recalibrado
 *   (dentro do teto da posição) e atualiza escalação/banco de ambos os clubes;
 * - Na venda para o exterior, o dinheiro entra de fora e o atleta sai do futebol brasileiro.
 */
export function executeDirectSale(
  career: CareerSave,
  playerId: string,
  mode: DirectSaleMode = { kind: 'DOMESTIC_STANDARD' }
): DirectSaleExecutionResult {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) {
    return { ok: false, career, message: 'Clube do usuário não encontrado.' };
  }

  const player = career.jogadores.find((p) => p.id === playerId && p.clubId === userClub.id);
  if (!player) {
    return { ok: false, career, message: 'Jogador não encontrado no seu elenco.' };
  }
  if (player.emprestimo) {
    return { ok: false, career, message: 'Jogadores emprestados não podem ser negociados por venda direta.' };
  }

  const evaluation = evaluateDirectSaleOptions(career, player);
  if (!evaluation.isWindowOpen) {
    return {
      ok: false,
      career,
      message: `Venda direta indisponível: janela de transferências fechada (${evaluation.windowStatus.nextWindowLabel}).`,
      evaluation,
    };
  }
  if (!evaluation.canSellMinimumSquad) {
    return {
      ok: false,
      career,
      message: `Elenco mínimo atingido (${MIN_USER_SQUAD_SIZE} atletas). Contrate antes de vender outro jogador.`,
      evaluation,
    };
  }

  const ts = Date.now();
  const currentDate = career.temporada.dataAtual;

  // Cancela propostas pendentes e pedidos de transferência do jogador vendido
  const nextOffers = (career.propostasRecebidas ?? []).map((o) =>
    o.playerId === player.id && o.status === 'PENDENTE'
      ? { ...o, status: 'RECUSADA' as const }
      : o
  );
  const nextRequests = (career.pedidosTransferencia ?? []).map((r) =>
    r.playerId === player.id && r.status === 'PENDENTE'
      ? { ...r, status: 'ATENDIDO' as const }
      : r
  );

  // ==================== CAMINHO B: VENDA PARA O EXTERIOR ====================
  if (mode.kind === 'FOREIGN') {
    const foreignClub = pickForeignClubForPlayer(player);
    const salePriceBRL = evaluation.foreignOption.priceBRL;
    const updatedPlayers = career.jogadores.filter((p) => p.id !== player.id);
    const remainingUserPlayers = updatedPlayers.filter((p) => p.clubId === userClub.id);
    const updatedUserStarters = userClub.tatica.titularesIds.filter((id) => id !== player.id);
    const nextXI =
      updatedUserStarters.length === 11
        ? updatedUserStarters
        : selectBestStartingXI(remainingUserPlayers, userClub.tatica.formacao);
    const nextBench = selectBestBench(remainingUserPlayers, nextXI, MAX_BENCH_SIZE);

    const updatedClubs = career.clubes.map((c) =>
      c.id === userClub.id
        ? {
            ...c,
            orcamentoAtual: c.orcamentoAtual + salePriceBRL,
            tatica: {
              ...c.tatica,
              titularesIds: nextXI,
              reservasIds: nextBench,
              capitaoId:
                c.tatica.capitaoId && nextXI.includes(c.tatica.capitaoId)
                  ? c.tatica.capitaoId
                  : nextXI[0],
            },
          }
        : c
    );

    const saleNews: NewsItem = {
      id: `news-sell-ext-${ts}`,
      eventKey: `transfer-lifecycle:${player.id}`,
      data: currentDate,
      titulo: `${userClub.nome} negocia ${player.nome} com ${foreignClub.nome}`,
      resumo: `Venda para o mercado internacional fechada por ${formatCurrencyBRL(salePriceBRL, true)}. O atleta deixa o futebol brasileiro.`,
      tipo: 'VENDA',
      playerId: player.id,
      clubId: userClub.id,
      fromClubId: userClub.id,
      valor: salePriceBRL,
    };

    const record: MarketTransferRecord = {
      id: `mkt-sell-ext-${ts}-${player.id.slice(-4)}`,
      data: currentDate,
      tipo: 'COMPRA',
      playerId: player.id,
      playerNome: player.nome,
      posicao: player.posicao,
      overall: player.overall,
      idade: player.idade,
      fromClubId: userClub.id,
      fromClubNome: userClub.nome,
      toClubId: null,
      toClubNome: foreignClub.nome,
      valorBRL: salePriceBRL,
      detalhe: 'Venda para o exterior',
      envolveUsuario: true,
    };

    const nextCareer: CareerSave = {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      propostasRecebidas: nextOffers,
      pedidosTransferencia: nextRequests,
      financasEstado: syncClubFinancialHealth(
        userClub.orcamentoAtual + salePriceBRL,
        career.financasEstado,
        currentDate,
        {
          club: { ...userClub, orcamentoAtual: userClub.orcamentoAtual + salePriceBRL },
          activeSponsor: career.patrocinioAtivo ?? null,
          loans: career.emprestimosBancarios ?? [],
          obligations: career.obrigacoesTransferencia ?? [],
        }
      ),
      movimentacoesMercado: [record, ...(career.movimentacoesMercado ?? [])].slice(0, 120),
      financasHistorico: [
        ...career.financasHistorico,
        {
          id: `tx-sell-ext-${ts}`,
          data: currentDate,
          descricao: `Venda para o exterior — ${player.nome} (${foreignClub.nome})`,
          categoria: 'TRANSFERENCIA',
          valor: salePriceBRL,
        },
      ],
      noticias: upsertNewsItems(career.noticias, saleNews, 50),
    };

    return {
      ok: true,
      career: nextCareer,
      message: `${player.nome} vendido ao exterior (${foreignClub.nome}) por ${formatCurrencyBRL(salePriceBRL, true)}.`,
      buyerClubName: foreignClub.nome,
      buyerClubId: null,
      salePriceBRL,
      isForeignSale: true,
      evaluation,
    };
  }

  // ==================== CAMINHO A: VENDA DIRETA NACIONAL (85% OU PREÇO REDUZIDO) ====================
  const targetPriceBRL =
    mode.kind === 'DOMESTIC_REDUCED'
      ? Math.max(50_000, roundOfferValue(mode.priceBRL))
      : evaluation.standardPriceBRL;

  const eligibleBuyers = evaluateInterestedBuyerClubs(career, player, {
    requiredPriceBRL: targetPriceBRL,
  });

  if (eligibleBuyers.length === 0) {
    return {
      ok: false,
      career,
      message:
        'Nenhum clube brasileiro interessado tem caixa e margem salarial para pagar esse valor. Reduza o preço, venda ao exterior ou liste o atleta para aguardar propostas.',
      evaluation,
    };
  }

  // Sorteio ponderado entre os clubes interessados (top 8 por pontuação de interesse)
  const [selected] = weightedSampleWithoutReplacement(
    eligibleBuyers.slice(0, 8),
    1
  );
  const buyer = selected.club;
  const buyerSquadBefore = career.jogadores.filter((p) => p.clubId === buyer.id);

  // Novo contrato coerente com a escala salarial e teto da posição
  const newSalaryBRL = selected.projectedSalaryBRL;
  const newContractYears = player.idade >= 33 ? 1 : player.idade >= 30 ? 2 : player.idade <= 23 ? 4 : 3;
  const newShirtNumber = allocateShirtNumber(player.numeroCamisa, buyerSquadBefore);
  const newRole = inferSquadRoleForBuyer(player, buyerSquadBefore);
  const newClauseBRL = getPlayerReleaseClauseBRL(
    { ...player, salarioMensal: newSalaryBRL },
    buyer.reputacao
  );

  const updatedPlayers = career.jogadores.map((p) =>
    p.id === player.id
      ? {
          ...p,
          clubId: buyer.id,
          numeroCamisa: newShirtNumber,
          salarioMensal: newSalaryBRL,
          contratoAteAno: career.temporada.ano + newContractYears,
          clausulaRescisaoBRL: newClauseBRL,
          papelElenco: newRole,
          listadoTransferencia: false,
          pediuTransferencia: false,
          motivoInsatisfacao: undefined,
          emprestimo: null,
          atributos: {
            ...p.atributos,
            moral: Math.min(95, Math.max(68, p.atributos.moral + 6)),
          },
        }
      : p
  );

  const remainingUserPlayers = updatedPlayers.filter((p) => p.clubId === userClub.id);
  const updatedUserStarters = userClub.tatica.titularesIds.filter((id) => id !== player.id);
  const nextUserXI =
    updatedUserStarters.length === 11
      ? updatedUserStarters
      : selectBestStartingXI(remainingUserPlayers, userClub.tatica.formacao);
  const nextUserBench = selectBestBench(remainingUserPlayers, nextUserXI, MAX_BENCH_SIZE);

  const buyerSquadAfter = updatedPlayers.filter((p) => p.clubId === buyer.id);
  const nextBuyerXI = selectBestStartingXI(buyerSquadAfter, buyer.tatica.formacao);
  const nextBuyerBench = selectBestBench(buyerSquadAfter, nextBuyerXI, MAX_BENCH_SIZE);

  // Conservação estrita de dinheiro: debita do comprador e credita no usuário
  const updatedClubs = career.clubes.map((c) => {
    if (c.id === userClub.id) {
      return {
        ...c,
        orcamentoAtual: c.orcamentoAtual + targetPriceBRL,
        tatica: {
          ...c.tatica,
          titularesIds: nextUserXI,
          reservasIds: nextUserBench,
          capitaoId:
            c.tatica.capitaoId && nextUserXI.includes(c.tatica.capitaoId)
              ? c.tatica.capitaoId
              : nextUserXI[0],
        },
      };
    }
    if (c.id === buyer.id) {
      return {
        ...c,
        orcamentoAtual: Math.max(0, c.orcamentoAtual - targetPriceBRL),
        tatica: {
          ...c.tatica,
          titularesIds: nextBuyerXI,
          reservasIds: nextBuyerBench,
          capitaoId:
            c.tatica.capitaoId && nextBuyerXI.includes(c.tatica.capitaoId)
              ? c.tatica.capitaoId
              : nextBuyerXI[0],
        },
      };
    }
    return c;
  });

  const saleDetail =
    mode.kind === 'DOMESTIC_REDUCED'
      ? `Venda direta (preço reduzido · contrato até ${career.temporada.ano + newContractYears})`
      : `Venda direta (contrato até ${career.temporada.ano + newContractYears})`;

  const saleNews: NewsItem = {
    id: `news-sell-${ts}`,
    eventKey: `transfer-lifecycle:${player.id}`,
    data: currentDate,
    titulo: `${userClub.nome} conclui venda de ${player.nome} para o ${buyer.nome}`,
    resumo: `Negócio fechado por ${formatCurrencyBRL(targetPriceBRL, true)}. O atleta assina com o ${buyer.nome} até ${
      career.temporada.ano + newContractYears
    } (${formatCurrencyBRL(newSalaryBRL, true)}/mês).`,
    tipo: 'VENDA',
    playerId: player.id,
    clubId: buyer.id,
    fromClubId: userClub.id,
    valor: targetPriceBRL,
  };

  const directSaleRecord: MarketTransferRecord = {
    id: `mkt-sell-${ts}-${player.id.slice(-4)}`,
    data: currentDate,
    tipo: 'COMPRA',
    playerId: player.id,
    playerNome: player.nome,
    posicao: player.posicao,
    overall: player.overall,
    idade: player.idade,
    fromClubId: userClub.id,
    fromClubNome: userClub.nome,
    toClubId: buyer.id,
    toClubNome: buyer.nome,
    valorBRL: targetPriceBRL,
    detalhe: saleDetail,
    envolveUsuario: true,
  };

  const nextCareer: CareerSave = {
    ...career,
    atualizadoEm: new Date().toISOString(),
    clubes: updatedClubs,
    jogadores: updatedPlayers,
    propostasRecebidas: nextOffers,
    pedidosTransferencia: nextRequests,
    financasEstado: syncClubFinancialHealth(
      userClub.orcamentoAtual + targetPriceBRL,
      career.financasEstado,
      currentDate,
      {
        club: { ...userClub, orcamentoAtual: userClub.orcamentoAtual + targetPriceBRL },
        activeSponsor: career.patrocinioAtivo ?? null,
        loans: career.emprestimosBancarios ?? [],
        obligations: career.obrigacoesTransferencia ?? [],
      }
    ),
    movimentacoesMercado: [directSaleRecord, ...(career.movimentacoesMercado ?? [])].slice(0, 120),
    financasHistorico: [
      ...career.financasHistorico,
      {
        id: `tx-sell-${ts}`,
        data: currentDate,
        descricao: `Venda de ${player.nome} para ${buyer.nome}`,
        categoria: 'TRANSFERENCIA',
        valor: targetPriceBRL,
      },
    ],
    noticias: upsertNewsItems(career.noticias, saleNews, 50),
  };

  return {
    ok: true,
    career: nextCareer,
    message: `${player.nome} vendido para o ${buyer.nome} por ${formatCurrencyBRL(targetPriceBRL, true)}.`,
    buyerClubName: buyer.nome,
    buyerClubId: buyer.id,
    salePriceBRL: targetPriceBRL,
    newPlayerSalaryBRL: newSalaryBRL,
    isForeignSale: false,
    evaluation,
  };
}

export interface InterestedLoanOutCandidate {
  club: Club;
  score: number;
  needsPosition: boolean;
  suggestedFeeBRL: number;
  suggestedWagePct: number;
  suggestedBuyOptionBRL: number;
}

/**
 * Retorna clubes brasileiros genuinamente interessados em receber o atleta por empréstimo,
 * filtrados por limite de elenco, divisão/reputação e folha salarial sustentável.
 */
export function evaluateInterestedLoanOutClubs(
  career: CareerSave,
  player: Player
): InterestedLoanOutCandidate[] {
  const candidates = evaluateInterestedBuyerClubs(career, player, {
    forLoan: true,
    requiredPriceBRL: 0,
  });

  return candidates.map((c) => {
    const rawFee = Math.min(
      c.club.orcamentoAtual * 0.2,
      Math.max(50_000, player.valorMercado * (c.needsPosition ? 0.08 : 0.05))
    );
    const suggestedFeeBRL = c.club.orcamentoAtual >= 100_000 ? roundOfferValue(rawFee) : 0;
    const suggestedWagePct =
      c.club.divisao === 'A'
        ? c.needsPosition
          ? 85
          : 75
        : c.needsPosition
          ? 70
          : 55;
    const suggestedBuyOptionBRL = roundOfferValue(player.valorMercado * (player.idade <= 23 ? 1.2 : 1.08));
    return {
      club: c.club,
      score: c.score,
      needsPosition: c.needsPosition,
      suggestedFeeBRL,
      suggestedWagePct,
      suggestedBuyOptionBRL,
    };
  });
}

export function createIncomingOffersForListedPlayer(
  career: CareerSave,
  player: Player,
  maxOffers = 2,
  options?: { allowLoan?: boolean; forceLoan?: boolean }
): { offers: IncomingTransferOffer[]; news: NewsItem[] } {
  const existingPending = (career.propostasRecebidas ?? []).filter(
    (o) => o.status === 'PENDENTE' && o.playerId === player.id
  );
  const excludeIds = new Set(existingPending.map((o) => o.buyerClubId));
  const remainingSlots = Math.max(0, maxOffers - existingPending.length);
  if (remainingSlots <= 0) return { offers: [], news: [] };

  const shouldOfferLoan = Boolean(
    !player.emprestimo &&
      (options?.forceLoan || player.listadoEmprestimo || (options?.allowLoan && player.idade <= 23))
  );
  const buyers = pickInterestedBuyerClubs(career, player, excludeIds, remainingSlots, shouldOfferLoan);
  if (buyers.length === 0) return { offers: [], news: [] };

  const difficulty = career.dificuldade ?? 'FACIL';
  const offers: IncomingTransferOffer[] = [];
  const news: NewsItem[] = [];

  for (let i = 0; i < buyers.length; i++) {
    const buyer = buyers[i];
    const id = `offer-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}-${player.id.slice(-4)}`;

    if (shouldOfferLoan) {
      const loanFee =
        buyer.orcamentoAtual >= 120_000
          ? roundOfferValue(
              Math.min(
                buyer.orcamentoAtual * 0.22,
                Math.max(75_000, player.valorMercado * (0.045 + Math.random() * 0.055))
              )
            )
          : 0;
      const wageSplit = buyer.divisao === 'A' ? (Math.random() < 0.5 ? 80 : 90) : Math.random() < 0.5 ? 60 : 70;
      const includeBuyOption = Math.random() < 0.72;
      const buyOption = includeBuyOption
        ? roundOfferValue(player.valorMercado * (1.06 + Math.random() * 0.16))
        : null;

      offers.push({
        id,
        playerId: player.id,
        buyerClubId: buyer.id,
        valorBRL: loanFee,
        data: career.temporada.dataAtual,
        expiraEm: addDaysISO(career.temporada.dataAtual, 12),
        status: 'PENDENTE',
        tipo: 'EMPRESTIMO',
        salarioPercentualClubeDestino: wageSplit,
        opcaoCompraBRL: buyOption,
        contrapropostaCount: 0,
        mensagem: `${buyer.nome} enviou proposta de empréstimo por ${player.nome} (${player.posicao}, OVR ${player.overall}): ${
          loanFee > 0 ? `taxa de ${formatCurrencyBRL(loanFee, true)}` : 'sem taxa'
        }, assumindo ${wageSplit}% do salário${
          buyOption ? ` e opção de compra de ${formatCurrencyBRL(buyOption, true)}` : ' (sem opção de compra)'
        }.`,
      });

      news.push({
        id: `news-offer-${id}`,
        eventKey: `transfer-lifecycle:${player.id}`,
        data: career.temporada.dataAtual,
        titulo: `${buyer.nome} propõe empréstimo por ${player.nome}`,
        resumo: `${loanFee > 0 ? `Taxa de ${formatCurrencyBRL(loanFee, true)}, ` : ''}divisão salarial de ${wageSplit}%${
          buyOption ? ` e opção de compra de ${formatCurrencyBRL(buyOption, true)}` : ''
        }. Responda na aba Propostas do Mercado.`,
        tipo: 'PROPOSTA',
        playerId: player.id,
        clubId: buyer.id,
        fromClubId: career.clubIdUsuario,
        valor: loanFee,
      });
    } else {
      const baseFactor = difficulty === 'FACIL' ? 0.96 + Math.random() * 0.18 : 0.82 + Math.random() * 0.16;
      const askingAnchor =
        player.listadoTransferencia && player.valorPedidoBRL && player.valorPedidoBRL > 0
          ? Math.min(player.valorMercado * 1.35, Math.max(player.valorMercado * 0.65, player.valorPedidoBRL))
          : player.valorMercado;
      const effectiveBase =
        player.listadoTransferencia && player.valorPedidoBRL && player.valorPedidoBRL > 0
          ? askingAnchor * (0.86 + Math.random() * 0.18)
          : player.valorMercado * baseFactor;
      const rawOffer = Math.min(buyer.orcamentoAtual * 0.9, Math.max(150_000, effectiveBase));
      const valorBRL = roundOfferValue(rawOffer);

      offers.push({
        id,
        playerId: player.id,
        buyerClubId: buyer.id,
        valorBRL,
        data: career.temporada.dataAtual,
        expiraEm: addDaysISO(career.temporada.dataAtual, 14),
        status: 'PENDENTE',
        tipo: 'COMPRA',
        contrapropostaCount: 0,
        mensagem: `${buyer.nome} demonstrou interesse oficial em ${player.nome} (${player.posicao}, OVR ${player.overall}) e enviou proposta de compra por ${formatCurrencyBRL(
          valorBRL,
          true
        )}.`,
      });

      news.push({
        id: `news-offer-${id}`,
        eventKey: `transfer-lifecycle:${player.id}`,
        data: career.temporada.dataAtual,
        titulo: `${buyer.nome} faz proposta por ${player.nome}`,
        resumo: `Proposta de compra recebida de ${formatCurrencyBRL(valorBRL, true)}. Acesse o Mercado para aceitar, recusar ou enviar contraproposta.`,
        tipo: 'PROPOSTA',
        playerId: player.id,
        clubId: buyer.id,
        fromClubId: career.clubIdUsuario,
        valor: valorBRL,
      });
    }
  }

  return { offers, news };
}

/**
 * Avalia se algum atleta insatisfeito do clube do usuário decide pedir oficialmente
 * para ser colocado na lista de transferências.
 */
function processUnhappyPlayersTick(career: CareerSave, currentDate: string): CareerSave {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) return career;

  const userPlayers = career.jogadores.filter((p) => p.clubId === userClub.id && !p.emprestimo);
  const existingRequests = career.pedidosTransferencia ?? [];
  const pendingReqPlayerIds = new Set(
    existingRequests.filter((r) => r.status === 'PENDENTE').map((r) => r.playerId)
  );

  if (pendingReqPlayerIds.size >= 3) return career;

  const starterIds = new Set(userClub.tatica.titularesIds);
  const starterPlayers = userPlayers.filter((p) => starterIds.has(p.id));
  const avgStarterOvr =
    starterPlayers.length > 0
      ? starterPlayers.reduce((sum, p) => sum + p.overall, 0) / starterPlayers.length
      : 72;

  const candidates: Array<{ player: Player; motivo: string; chance: number }> = [];

  for (const player of userPlayers) {
    if (player.listadoTransferencia || player.pediuTransferencia || pendingReqPlayerIds.has(player.id)) {
      continue;
    }

    const moral = player.atributos.moral;
    const isImportantOutOfXI =
      !starterIds.has(player.id) &&
      (player.overall >= avgStarterOvr - 2 ||
        player.papelElenco === 'ESTRELA' ||
        player.papelElenco === 'TITULAR');
    const isContractExpiring = player.contratoAteAno <= career.temporada.ano;

    if (moral <= 54) {
      candidates.push({
        player,
        motivo: `Insatisfeito com o momento no clube (moral em ${moral}%) e deseja novos ares.`,
        chance: 0.45,
      });
    } else if (isImportantOutOfXI && moral <= 65) {
      candidates.push({
        player,
        motivo: 'Insatisfeito por perder espaço no time titular e pede para ser negociado.',
        chance: 0.28,
      });
    } else if (isContractExpiring && moral <= 66) {
      candidates.push({
        player,
        motivo: `Contrato termina em ${player.contratoAteAno} sem renovação; atleta pede liberação no mercado.`,
        chance: 0.25,
      });
    }
  }

  if (candidates.length === 0) return career;

  candidates.sort((a, b) => a.player.atributos.moral - b.player.atributos.moral);
  const picked = candidates[0];
  if (Math.random() > picked.chance) return career;

  const reqId = `treq-${Date.now()}-${picked.player.id.slice(-6)}`;
  const newRequest = {
    id: reqId,
    playerId: picked.player.id,
    data: currentDate,
    motivo: picked.motivo,
    status: 'PENDENTE' as const,
  };

  const newsItem: NewsItem = {
    id: `news-treq-${reqId}`,
    eventKey: `contract-lifecycle:${picked.player.id}`,
    data: currentDate,
    titulo: `${picked.player.nome} pede para ser colocado na lista de transferências`,
    resumo: `${picked.motivo} Acesse o Mercado para atender o pedido, recusar ou tentar uma renovação de contrato.`,
    tipo: 'INSATISFACAO',
    playerId: picked.player.id,
    clubId: userClub.id,
  };

  return {
    ...career,
    jogadores: career.jogadores.map((p) =>
      p.id === picked.player.id
        ? {
            ...p,
            pediuTransferencia: true,
            motivoInsatisfacao: picked.motivo,
          }
        : p
    ),
    pedidosTransferencia: [newRequest, ...existingRequests].slice(0, 30),
    noticias: upsertNewsItems(career.noticias, newsItem, 50),
  };
}

/**
 * Liquida bônus por metas esportivas acordados em transferências anteriores
 * assim que o atleta atinge o número de jogos ou participações em gol previstos.
 */
export function processTransferGoalBonusesTick(career: CareerSave, currentDate: string): CareerSave {
  const obligations = career.obrigacoesTransferencia ?? [];
  const bonusObligations = obligations.filter((ob) => ob.tipo === 'BONUS_META' && ob.valorRestanteBRL > 0);
  if (bonusObligations.length === 0) return career;

  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) return career;

  const playerMap = new Map(career.jogadores.map((p) => [p.id, p]));
  const triggeredIds = new Set<string>();
  const clubCredits = new Map<string, number>();
  let totalUserDebit = 0;
  const newTxs: FinancialTransaction[] = [];
  const newNews: NewsItem[] = [];

  for (const ob of bonusObligations) {
    const player = playerMap.get(ob.playerId);
    if (!player || player.clubId !== userClub.id) continue;

    const gamesTarget = ob.metaJogosAlvo ?? 20;
    const gaTarget = ob.metaParticipacoesAlvo ?? 10;
    const ga = player.estatisticas.gols + player.estatisticas.assistencias;
    const hitGames = player.estatisticas.jogos >= gamesTarget;
    const hitGA = ga >= gaTarget;

    if (!hitGames && !hitGA) continue;

    triggeredIds.add(ob.id);
    totalUserDebit += ob.valorRestanteBRL;
    clubCredits.set(ob.otherClubId, (clubCredits.get(ob.otherClubId) ?? 0) + ob.valorRestanteBRL);

    const reason = hitGA
      ? `${ga} participações em gol (meta ${gaTarget})`
      : `${player.estatisticas.jogos} jogos disputados (meta ${gamesTarget})`;

    newTxs.push({
      id: `tx-bonus-${ob.id}-${Date.now()}`,
      data: currentDate,
      descricao: `Bônus por meta atingida — ${ob.playerNome} (${ob.otherClubNome}: ${reason})`,
      categoria: 'TRANSFERENCIA',
      valor: -ob.valorRestanteBRL,
    });

    newNews.push({
      id: `news-bonus-${ob.id}`,
      eventKey: `transfer-bonus:${ob.id}`,
      data: currentDate,
      tipo: 'FINANCEIRO',
      titulo: `Meta batida: ${userClub.nome} paga bônus por ${ob.playerNome}`,
      resumo: `${ob.playerNome} alcançou ${reason}, acionando o bônus contratual de ${formatCurrencyBRL(
        ob.valorRestanteBRL,
        true
      )} devido ao ${ob.otherClubNome}.`,
      playerId: ob.playerId,
      clubId: userClub.id,
      valor: ob.valorRestanteBRL,
    });
  }

  if (triggeredIds.size === 0) return career;

  const remainingObligations: TransferObligation[] = obligations.filter((ob) => !triggeredIds.has(ob.id));
  const updatedClubs = career.clubes.map((c) => {
    if (c.id === userClub.id) {
      return { ...c, orcamentoAtual: c.orcamentoAtual - totalUserDebit };
    }
    const credit = clubCredits.get(c.id);
    if (credit) {
      return { ...c, orcamentoAtual: c.orcamentoAtual + credit };
    }
    return c;
  });

  return {
    ...career,
    clubes: updatedClubs,
    obrigacoesTransferencia: remainingObligations,
    financasHistorico: [...career.financasHistorico, ...newTxs],
    noticias: upsertNewsItems(career.noticias, newNews, 60),
  };
}

/**
 * Simula movimentações autônomas entre clubes da IA durante a janela de transferências:
 * - Compras definitivas baseadas em caixa e carência posicional
 * - Empréstimos de jovens com divisão salarial e opção de compra
 * - Contratações de jogadores livres para clubes com elenco enxuto
 */
export function processAiClubTransfersTick(
  career: CareerSave,
  currentDate: string,
  options?: { forceRun?: boolean }
): CareerSave {
  const windowStatus = getTransferWindowStatus(currentDate);
  const existingFeed = career.movimentacoesMercado ?? [];

  // Evita repetir lote de negócios IA na mesma data
  const aiMovesToday = existingFeed.filter((r) => r.data === currentDate && !r.envolveUsuario).length;
  if (!options?.forceRun && aiMovesToday >= 2) return career;

  const yearPrefix = currentDate.slice(0, 4);
  const aiMovesThisYear = existingFeed.filter(
    (r) => r.data.startsWith(yearPrefix) && !r.envolveUsuario
  ).length;
  if (!options?.forceRun && aiMovesThisYear >= 34) return career;

  const aiClubs = career.clubes.filter(
    (c) => !c.ehClubeAuxiliar && c.id !== career.clubIdUsuario && isBrazilianClub(c)
  );
  if (aiClubs.length < 4) return career;

  let workingClubs = [...career.clubes];
  let workingPlayers = [...career.jogadores];
  const newRecords: MarketTransferRecord[] = [];
  const newNews: NewsItem[] = [];
  const touchedClubIds = new Set<string>();

  const clubMap = new Map(workingClubs.map((c) => [c.id, c]));
  const getSquad = (clubId: string) => workingPlayers.filter((p) => p.clubId === clubId);

  const positionsOrder: PlayerPosition[] = ['GOL', 'ZAG', 'LAT', 'MEI', 'ATA'];

  const findWeakestPosition = (club: Club): PlayerPosition => {
    const squad = getSquad(club.id);
    let weakest: PlayerPosition = 'ATA';
    let lowestScore = Infinity;
    for (const pos of positionsOrder) {
      const group = squad.filter((p) => p.posicao === pos).sort((a, b) => b.overall - a.overall);
      const minExpected = pos === 'GOL' ? 2 : 4;
      const topOvr = group[0]?.overall ?? 60;
      const depthPenalty = group.length < minExpected ? -12 : 0;
      const posScore = topOvr + depthPenalty;
      if (posScore < lowestScore) {
        lowestScore = posScore;
        weakest = pos;
      }
    }
    return weakest;
  };

  // Se janela estiver aberta, tenta 1 a 3 movimentações IA (compra / empréstimo / livre)
  const targetDeals = windowStatus.isMarketOpen
    ? options?.forceRun
      ? 2
      : Math.random() < 0.72
        ? 2
        : 1
    : Math.random() < 0.14
      ? 1
      : 0; // Fora da janela: apenas raras assinaturas de jogadores livres

  if (targetDeals === 0) return career;

  // Embaralha clubes compradores potenciais com caixa positivo
  const shuffledBuyers = [...aiClubs]
    .filter((c) => c.orcamentoAtual >= 2_500_000)
    .sort(() => Math.random() - 0.5);

  let completedDeals = 0;

  for (const buyerRef of shuffledBuyers) {
    if (completedDeals >= targetDeals) break;
    const buyer = clubMap.get(buyerRef.id);
    if (!buyer || buyer.orcamentoAtual < 2_500_000) continue;

    const neededPos = findWeakestPosition(buyer);
    const buyerSquad = getSquad(buyer.id);
    // Clube da IA com elenco cheio não contrata até liberar vaga
    if (buyerSquad.length >= MAX_AI_SQUAD_SIZE) continue;

    const buyerRevenue = estimateClubMonthlyRevenue(buyer);
    const buyerPayroll = computeClubMonthlyPayroll(buyer, buyerSquad, workingPlayers).folhaTotalMensal;
    const maxAiPayroll = buyerRevenue.receitaMensalTotal * 0.68;
    const computeAiSignedSalary = (p: Player) =>
      clampSalaryToPositionCap(
        calculateBaseMonthlySalary(p.posicao, p.overall, p.idade, buyer.reputacao, {
          potencial: p.potencial,
          divisao: buyer.divisao,
          clubMonthlyRevenueBRL: buyerRevenue.receitaMensalTotal,
          isYouthContract: p.ehBaseOuCoringa && p.idade <= 19,
        }),
        p.posicao,
        buyerRevenue.receitaMensalTotal
      );
    const canSustainNewWage = (addedMonthlyWage: number) =>
      buyerPayroll + Math.round(addedMonthlyWage * 1.12) <= maxAiPayroll;

    const buyerBestAtPos = buyerSquad
      .filter((p) => p.posicao === neededPos)
      .sort((a, b) => b.overall - a.overall)[0]?.overall ?? 65;

    // Fora da janela ou 20% das vezes na janela: tenta assinar jogador livre
    const tryFreeAgent = !windowStatus.isMarketOpen || Math.random() < 0.2;
    if (tryFreeAgent) {
      const freeCandidates = workingPlayers.filter((p) => {
        if (
          p.clubId !== FREE_AGENT_CLUB_ID ||
          p.posicao !== neededPos ||
          p.overall < Math.max(63, buyerBestAtPos - 4) ||
          p.overall > buyer.reputacao + 5 ||
          (buyer.divisao === 'B' && p.overall >= 79)
        ) {
          return false;
        }
        const newWage = computeAiSignedSalary(p);
        return newWage * 6 <= buyer.orcamentoAtual * 0.4 && canSustainNewWage(newWage);
      });
      if (freeCandidates.length > 0) {
        freeCandidates.sort((a, b) => b.overall - a.overall);
        const target = freeCandidates[Math.floor(Math.random() * Math.min(3, freeCandidates.length))];
        const signedSalary = computeAiSignedSalary(target);
        const luvas = roundOfferValue(Math.max(80_000, signedSalary * 3.5));
        if (buyer.orcamentoAtual < luvas) continue;
        const nextBudget = buyer.orcamentoAtual - luvas;
        const nextShirt = allocateShirtNumber(target.numeroCamisa, buyerSquad);

        clubMap.set(buyer.id, { ...buyer, orcamentoAtual: nextBudget });
        workingPlayers = workingPlayers.map((p) =>
          p.id === target.id
            ? {
                ...p,
                clubId: buyer.id,
                numeroCamisa: nextShirt,
                salarioMensal: signedSalary,
                listadoTransferencia: false,
                emprestimo: null,
                contratoAteAno: career.temporada.ano + (p.idade >= 32 ? 1 : 3),
                clausulaRescisaoBRL: getPlayerReleaseClauseBRL(
                  { ...p, salarioMensal: signedSalary },
                  buyer.reputacao
                ),
              }
            : p
        );
        touchedClubIds.add(buyer.id);
        completedDeals++;

        newRecords.push({
          id: `mkt-ai-free-${Date.now()}-${completedDeals}-${target.id.slice(-4)}`,
          data: currentDate,
          tipo: 'LIVRE',
          playerId: target.id,
          playerNome: target.nome,
          posicao: target.posicao,
          overall: target.overall,
          idade: target.idade,
          fromClubId: null,
          fromClubNome: 'Sem clube',
          toClubId: buyer.id,
          toClubNome: buyer.nome,
          valorBRL: 0,
          detalhe: `Luvas ${formatCurrencyBRL(luvas, true)}`,
          envolveUsuario: false,
        });

        if (target.overall >= 74) {
          newNews.push({
            id: `news-ai-free-${target.id}-${currentDate}`,
            eventKey: `ai-transfer:${target.id}:${currentDate.slice(0, 7)}`,
            data: currentDate,
            tipo: 'CONTRATACAO',
            titulo: `Mercado: ${buyer.nome} acerta com ${target.nome} sem custos`,
            resumo: `${target.nome} (${target.posicao}, Overall ${target.overall}) estava livre no mercado e assina com o ${buyer.nome}.`,
            playerId: target.id,
            clubId: buyer.id,
          });
        }
        continue;
      }
      if (!windowStatus.isMarketOpen) continue;
    }

    // 25% de chance na janela de fazer um empréstimo de jovem entre clubes da IA
    const tryAiLoan = Math.random() < 0.28;
    if (tryAiLoan) {
      const loanCandidates = workingPlayers.filter((p) => {
        if (
          p.clubId === FREE_AGENT_CLUB_ID ||
          p.clubId === career.clubIdUsuario ||
          p.clubId === buyer.id ||
          p.emprestimo ||
          p.idade > 23 ||
          p.posicao !== neededPos
        ) {
          return false;
        }
        const owner = clubMap.get(p.clubId);
        if (!owner || owner.ehClubeAuxiliar) return false;
        if (owner.tatica.titularesIds.includes(p.id)) return false;
        const ownerSquad = getSquad(owner.id);
        if (ownerSquad.length <= 22) return false;
        const wageShare = Math.round(p.salarioMensal * (buyer.divisao === 'A' ? 0.8 : 0.6));
        if (!canSustainNewWage(wageShare)) return false;
        return p.overall >= Math.max(62, buyerBestAtPos - 5) && p.overall <= buyer.reputacao + 2;
      });

      if (loanCandidates.length > 0) {
        const target = loanCandidates[Math.floor(Math.random() * Math.min(5, loanCandidates.length))];
        const owner = clubMap.get(target.clubId)!;
        const loanFee = roundOfferValue(
          Math.min(buyer.orcamentoAtual * 0.2, Math.max(100_000, target.valorMercado * 0.07))
        );
        const wageSplit = buyer.divisao === 'A' ? 80 : 60;
        const buyOption = roundOfferValue(target.valorMercado * 1.15);

        clubMap.set(buyer.id, { ...buyer, orcamentoAtual: Math.max(0, buyer.orcamentoAtual - loanFee) });
        clubMap.set(owner.id, { ...owner, orcamentoAtual: owner.orcamentoAtual + loanFee });
        workingPlayers = workingPlayers.map((p) =>
          p.id === target.id
            ? {
                ...p,
                clubId: buyer.id,
                listadoTransferencia: false,
                emprestimo: {
                  clubeOrigemId: owner.id,
                  clubeDestinoId: buyer.id,
                  ateTemporada: career.temporada.ano,
                  salarioPercentualClubeDestino: wageSplit,
                  iniciadoEm: currentDate,
                  taxaEmprestimoBRL: loanFee,
                  opcaoCompraBRL: buyOption,
                },
              }
            : p
        );
        touchedClubIds.add(buyer.id);
        touchedClubIds.add(owner.id);
        completedDeals++;

        newRecords.push({
          id: `mkt-ai-loan-${Date.now()}-${completedDeals}-${target.id.slice(-4)}`,
          data: currentDate,
          tipo: 'EMPRESTIMO',
          playerId: target.id,
          playerNome: target.nome,
          posicao: target.posicao,
          overall: target.overall,
          idade: target.idade,
          fromClubId: owner.id,
          fromClubNome: owner.nome,
          toClubId: buyer.id,
          toClubNome: buyer.nome,
          valorBRL: loanFee,
          detalhe: `${wageSplit}% salário · Opção ${formatCurrencyBRL(buyOption, true)}`,
          envolveUsuario: false,
        });
        continue;
      }
    }

    // Compra definitiva entre clubes da IA
    const maxAffordable = buyer.orcamentoAtual * 0.72;
    const buyCandidates = workingPlayers.filter((p) => {
      if (
        p.clubId === FREE_AGENT_CLUB_ID ||
        p.clubId === career.clubIdUsuario ||
        p.clubId === buyer.id ||
        p.emprestimo ||
        p.posicao !== neededPos
      ) {
        return false;
      }
      const seller = clubMap.get(p.clubId);
      if (!seller || seller.ehClubeAuxiliar || !isBrazilianClub(seller)) return false;
      if (p.valorMercado > maxAffordable || p.valorMercado < 400_000) return false;
      if (p.overall < Math.max(66, buyerBestAtPos - 2)) return false;
      if (p.overall > buyer.reputacao + 5) return false;
      if (buyer.divisao === 'B' && p.overall >= 79) return false;
      const sellerSquad = getSquad(seller.id);
      if (sellerSquad.length <= 21) return false;
      const sellerSamePos = sellerSquad.filter((x) => x.posicao === p.posicao).length;
      if (sellerSamePos <= (p.posicao === 'GOL' ? 2 : 3)) return false;
      // Protege os 2 melhores craques de clubes com caixa alto
      const topSellerIds = [...sellerSquad]
        .sort((a, b) => b.overall - a.overall)
        .slice(0, 2)
        .map((x) => x.id);
      if (topSellerIds.includes(p.id) && seller.orcamentoAtual >= 18_000_000 && !p.listadoTransferencia) {
        return false;
      }
      const projectedWage = computeAiSignedSalary(p);
      if (!canSustainNewWage(projectedWage)) return false;
      return true;
    });

    if (buyCandidates.length === 0) continue;

    buyCandidates.sort((a, b) => b.overall - a.overall);
    const target = buyCandidates[Math.floor(Math.random() * Math.min(4, buyCandidates.length))];
    const seller = clubMap.get(target.clubId)!;
    const fee = roundOfferValue(
      Math.min(maxAffordable, Math.max(400_000, target.valorMercado * (0.94 + Math.random() * 0.22)))
    );
    if (buyer.orcamentoAtual < fee) continue;

    clubMap.set(buyer.id, { ...buyer, orcamentoAtual: buyer.orcamentoAtual - fee });
    clubMap.set(seller.id, { ...seller, orcamentoAtual: seller.orcamentoAtual + fee });

    const newContractYears = target.idade >= 32 ? 2 : target.idade <= 23 ? 4 : 3;
    const signedSalary = computeAiSignedSalary(target);
    const nextShirt = allocateShirtNumber(target.numeroCamisa, buyerSquad);
    workingPlayers = workingPlayers.map((p) =>
      p.id === target.id
        ? {
            ...p,
            clubId: buyer.id,
            numeroCamisa: nextShirt,
            salarioMensal: signedSalary,
            listadoTransferencia: false,
            emprestimo: null,
            contratoAteAno: career.temporada.ano + newContractYears,
            clausulaRescisaoBRL: getPlayerReleaseClauseBRL(
              { ...p, salarioMensal: signedSalary },
              buyer.reputacao
            ),
          }
        : p
    );
    touchedClubIds.add(buyer.id);
    touchedClubIds.add(seller.id);
    completedDeals++;

    newRecords.push({
      id: `mkt-ai-buy-${Date.now()}-${completedDeals}-${target.id.slice(-4)}`,
      data: currentDate,
      tipo: 'COMPRA',
      playerId: target.id,
      playerNome: target.nome,
      posicao: target.posicao,
      overall: target.overall,
      idade: target.idade,
      fromClubId: seller.id,
      fromClubNome: seller.nome,
      toClubId: buyer.id,
      toClubNome: buyer.nome,
      valorBRL: fee,
      detalhe: `Contrato até ${career.temporada.ano + newContractYears}`,
      envolveUsuario: false,
    });

    if (target.overall >= 74 || fee >= 10_000_000) {
      newNews.push({
        id: `news-ai-buy-${target.id}-${currentDate}`,
        eventKey: `ai-transfer:${target.id}:${currentDate.slice(0, 7)}`,
        data: currentDate,
        tipo: 'CONTRATACAO',
        titulo: `Mercado agitado: ${buyer.nome} contrata ${target.nome} do ${seller.nome}`,
        resumo: `Negócio fechado por ${formatCurrencyBRL(fee, true)}. ${target.nome} (${target.posicao}, Overall ${target.overall}) assina até ${
          career.temporada.ano + newContractYears
        }.`,
        playerId: target.id,
        clubId: buyer.id,
        fromClubId: seller.id,
        valor: fee,
      });
    }
  }

  if (newRecords.length === 0) return career;

  // Reequilibra XI e banco dos clubes da IA afetados
  workingClubs = workingClubs.map((c) => {
    const updated = clubMap.get(c.id) ?? c;
    if (!touchedClubIds.has(c.id)) return updated;
    const squad = workingPlayers.filter((p) => p.clubId === c.id);
    const nextXI = selectBestStartingXI(squad, updated.tatica.formacao);
    const nextBench = selectBestBench(squad, nextXI, MAX_BENCH_SIZE);
    return {
      ...updated,
      tatica: {
        ...updated.tatica,
        titularesIds: nextXI,
        reservasIds: nextBench,
        capitaoId: nextXI.includes(updated.tatica.capitaoId ?? '')
          ? updated.tatica.capitaoId
          : nextXI[0],
      },
    };
  });

  return {
    ...career,
    clubes: workingClubs,
    jogadores: workingPlayers,
    movimentacoesMercado: [...newRecords, ...existingFeed].slice(0, 120),
    noticias: newNews.length > 0 ? upsertNewsItems(career.noticias, newNews, 60) : career.noticias,
  };
}

/**
 * Atualiza expiração de propostas, gera interesses de clubes brasileiros
 * (para listados E proativamente para destaques/jovens do usuário),
 * executa transferências entre clubes da IA na janela, liquida bônus de metas,
 * detecta insatisfação e processa patrocínio + finanças mensais.
 */
export function processMarketInterestTick(career: CareerSave, currentDate: string): CareerSave {
  const windowStatus = getTransferWindowStatus(currentDate);
  const existing = career.propostasRecebidas ?? [];
  const userPlayerIds = new Set(
    career.jogadores.filter((p) => p.clubId === career.clubIdUsuario).map((p) => p.id)
  );

  // Mantém propostas válidas (pendentes não expiradas + histórico recente das já respondidas)
  const validExisting = existing.filter((o) => {
    if (o.status === 'PENDENTE') {
      if (!userPlayerIds.has(o.playerId)) return false;
      if (!windowStatus.isMarketOpen) return false; // Propostas entre clubes expiram ao fechar a janela
      return o.expiraEm >= currentDate;
    }
    return true;
  });

  const newOffers: IncomingTransferOffer[] = [];
  const newNews: NewsItem[] = [];

  if (windowStatus.isMarketOpen) {
    const listedPlayers = career.jogadores.filter(
      (p) =>
        p.clubId === career.clubIdUsuario &&
        (p.listadoTransferencia || p.listadoEmprestimo) &&
        !p.emprestimo &&
        p.clubId !== FREE_AGENT_CLUB_ID
    );

    for (const player of listedPlayers) {
      const pendingCount = [...validExisting, ...newOffers].filter(
        (o) => o.status === 'PENDENTE' && o.playerId === player.id
      ).length;
      if (pendingCount >= 2) continue;

      const chance = pendingCount === 0 ? 0.68 : 0.32;
      if (Math.random() > chance) continue;

      const isLoanListed = Boolean(player.listadoEmprestimo);
      const generated = createIncomingOffersForListedPlayer(
        {
          ...career,
          temporada: { ...career.temporada, dataAtual: currentDate },
          propostasRecebidas: [...validExisting, ...newOffers],
        },
        player,
        2,
        isLoanListed ? { allowLoan: true, forceLoan: true } : undefined
      );
      newOffers.push(...generated.offers);
      newNews.push(...generated.news);
    }

    // Sondagens proativas da IA por atletas NÃO listados do usuário (destaques ou jovens para empréstimo)
    const totalPendingNow = [...validExisting, ...newOffers].filter((o) => o.status === 'PENDENTE').length;
    if (totalPendingNow < 3 && Math.random() < 0.36) {
      const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
      const starterIds = new Set(userClub?.tatica.titularesIds ?? []);
      const scoutableUserPlayers = career.jogadores.filter(
        (p) =>
          p.clubId === career.clubIdUsuario &&
          !p.listadoTransferencia &&
          !p.listadoEmprestimo &&
          !p.emprestimo &&
          p.overall >= 65 &&
          ![...validExisting, ...newOffers].some((o) => o.status === 'PENDENTE' && o.playerId === p.id)
      );

      // 45% empréstimo de jovem fora do XI; 55% proposta de compra por destaque/jovem valorizado
      const youthLoanTargets = scoutableUserPlayers.filter((p) => p.idade <= 23 && !starterIds.has(p.id));
      const buyTargets = scoutableUserPlayers.filter(
        (p) =>
          p.overall >= 72 ||
          (p.idade <= 23 && p.potencial - p.overall >= 5) ||
          p.contratoAteAno <= career.temporada.ano
      );

      const wantLoanOffer = youthLoanTargets.length > 0 && (buyTargets.length === 0 || Math.random() < 0.45);
      const pool = wantLoanOffer ? youthLoanTargets : buyTargets;
      if (pool.length > 0) {
        const picked = pool[Math.floor(Math.random() * pool.length)];
        const generated = createIncomingOffersForListedPlayer(
          {
            ...career,
            temporada: { ...career.temporada, dataAtual: currentDate },
            propostasRecebidas: [...validExisting, ...newOffers],
          },
          picked,
          1,
          { allowLoan: wantLoanOffer }
        );
        newOffers.push(...generated.offers);
        newNews.push(...generated.news);
      }
    }
  }

  let nextCareer: CareerSave =
    newOffers.length === 0 &&
    validExisting.length === existing.length &&
    career.temporada.janelaTransferenciasAberta === windowStatus.isMarketOpen
      ? career
      : {
          ...career,
          temporada: {
            ...career.temporada,
            janelaTransferenciasAberta: windowStatus.isMarketOpen,
          },
          propostasRecebidas: [...newOffers, ...validExisting].slice(0, 40),
          noticias: upsertNewsItems(career.noticias, newNews, 60),
        };

  nextCareer = processTransferGoalBonusesTick(nextCareer, currentDate);
  nextCareer = processAiClubTransfersTick(nextCareer, currentDate);
  nextCareer = processUnhappyPlayersTick(nextCareer, currentDate);
  nextCareer = processSponsorshipTick(nextCareer, currentDate);
  nextCareer = processMonthlyFinancesTick(nextCareer, currentDate);
  return nextCareer;
}
