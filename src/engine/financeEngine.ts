import type {
  ActiveSponsorContract,
  BankLoanContract,
  BankLoanLineId,
  CareerSave,
  Club,
  ClubFinancialState,
  Competition,
  CompetitionCategory,
  Division,
  FinancialCrisisLevel,
  FinancialTransaction,
  FinancialTransactionCategory,
  NewsItem,
  Player,
  SalaryCapAdjustmentEntry,
  TransferBanReason,
  TransferBanState,
  TransferObligation,
} from '../types/index.ts';
import { formatCurrencyBRL } from './formatters.ts';
import { upsertNewsItems } from './newsFeed.ts';
import {
  type ClubMonthlyRevenueEstimate,
  PAYROLL_CRITICAL_REVENUE_RATIO,
  PAYROLL_WARNING_REVENUE_RATIO,
  clampSalaryToPositionCap,
  computeClubMonthlyTvRevenueBRL,
  estimateClubMonthlyRevenue,
  getPositionSalaryCapBRL,
} from './salaryEngine.ts';

const MONTH_NAMES_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

export interface ClubPayrollBreakdown {
  folhaJogadores: number;
  comissaoTecnica: number;
  folhaTotalMensal: number;
  folhaAnualEstimada: number;
  totalAtletas: number;
}

export interface ClubMonthlyOperatingBreakdown {
  estadioArena: number;
  estruturaCtBase: number;
  administrativoMedico: number;
  totalMensal: number;
}

export interface MatchdayFinanceEstimate {
  publico: number;
  precoMedioIngresso: number;
  rendaBruta: number;
  custosBordero: number;
  rendaLiquida: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function roundTo(val: number, step: number): number {
  return Math.round(val / step) * step;
}

export function getMonthKey(dateISO: string): string {
  const parts = dateISO.split('T')[0].split('-');
  const y = Number(parts[0]) || 2026;
  const m = clamp(Number(parts[1]) || 1, 1, 12);
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function getPreviousMonthKey(dateOrMonthISO: string): string {
  const key = dateOrMonthISO.length === 7 ? dateOrMonthISO : getMonthKey(dateOrMonthISO);
  const [yStr, mStr] = key.split('-');
  let y = Number(yStr) || 2026;
  let m = Number(mStr) || 1;
  m -= 1;
  if (m < 1) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function getNextMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  let y = Number(yStr) || 2026;
  let m = Number(mStr) || 1;
  m += 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function formatMonthKeyPT(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const mIdx = clamp((Number(mStr) || 1) - 1, 0, 11);
  return `${MONTH_NAMES_PT[mIdx]}/${yStr}`;
}

export function getFinancialCategoryLabel(category: FinancialTransactionCategory): string {
  switch (category) {
    case 'ORCAMENTO_INICIAL':
      return 'Orçamento Inicial';
    case 'BILHETERIA':
      return 'Bilheteria';
    case 'TRANSFERENCIA':
      return 'Transferência';
    case 'SALARIOS':
      return 'Folha Salarial';
    case 'PATROCINIO':
      return 'Patrocínio';
    case 'COTA_TV':
      return 'Direitos de TV';
    case 'PREMIACAO':
      return 'Premiação';
    case 'OPERACIONAL':
    case 'MANUTENCAO':
      return 'Operacional';
    case 'EMPRESTIMO_BANCARIO':
      return 'Empréstimo Bancário';
  }
}

export function inferCompetitionCategoryFromId(competitionId: string): CompetitionCategory {
  const id = competitionId.toLowerCase();
  if (id.includes('supercopa')) return 'SUPERCOPA_BRASIL';
  if (id.includes('recopa')) return 'RECOPA_SULAMERICANA';
  if (id.includes('libertadores')) return 'LIBERTADORES';
  if (id.includes('sul-americana') || id.includes('sulamericana')) return 'SUL_AMERICANA';
  if (id.includes('copa-brasil') || id.includes('copadobrasil')) return 'COPA_BRASIL';
  if (id.includes('mundial')) return 'MUNDIAL';
  if (
    id.includes('estadual') ||
    id.includes('paulist') ||
    id.includes('carioca') ||
    id.includes('mineiro') ||
    id.includes('gaucho') ||
    id.includes('nordeste')
  ) {
    return 'ESTADUAL';
  }
  return 'BRASILEIRAO';
}

/**
 * Fonte única de verdade para a folha salarial mensal de um clube:
 * soma dos salários do elenco + comissão técnica proporcional ao porte do clube.
 */
export function computeClubMonthlyPayroll(
  club: Pick<Club, 'divisao' | 'reputacao'> & { id?: string },
  clubPlayers: Player[],
  allPlayers?: Player[]
): ClubPayrollBreakdown {
  const clubId = club.id;
  const folhaJogadoresAtivos = clubPlayers.reduce((sum, p) => {
    const base = p.salarioMensal || 0;
    if (clubId && p.emprestimo && p.emprestimo.clubeDestinoId === clubId) {
      const pct = clamp(p.emprestimo.salarioPercentualClubeDestino, 0, 100) / 100;
      return sum + Math.round(base * pct);
    }
    return sum + base;
  }, 0);

  // Parcela residual de salário paga pelo clube de origem em jogadores emprestados para fora
  const folhaEmprestadosSaida =
    clubId && allPlayers
      ? allPlayers.reduce((sum, p) => {
          if (p.emprestimo && p.emprestimo.clubeOrigemId === clubId && p.clubId !== clubId) {
            const pctOrigem = clamp(100 - p.emprestimo.salarioPercentualClubeDestino, 0, 100) / 100;
            return sum + Math.round((p.salarioMensal || 0) * pctOrigem);
          }
          return sum;
        }, 0)
      : 0;

  const folhaJogadores = folhaJogadoresAtivos + folhaEmprestadosSaida;
  const minStaff = club.divisao === 'A' ? 280_000 : 75_000;
  const repStaffRatio = 0.095 + clamp((club.reputacao - 60) / 35, 0, 1) * 0.04; // 9.5% a 13.5%
  const comissaoTecnica =
    folhaJogadores > 0
      ? Math.max(minStaff, roundTo(folhaJogadores * repStaffRatio, 10_000))
      : 0;
  const folhaTotalMensal = folhaJogadores + comissaoTecnica;

  return {
    folhaJogadores,
    comissaoTecnica,
    folhaTotalMensal,
    folhaAnualEstimada: folhaTotalMensal * 12,
    totalAtletas: clubPlayers.length,
  };
}

/**
 * Fonte única de verdade para custos operacionais mensais fixos do clube:
 * manutenção de estádio/arena, CT/categorias de base e estrutura administrativa/médica.
 * Escala plausível do futebol brasileiro:
 * - Gigante Série A (rep 90-95, arena 45k-78k): ~R$ 2,8M a R$ 4,0M/mês
 * - Grande/Médio Série A (rep 76-86): ~R$ 1,2M a R$ 2,5M/mês
 * - Série A menor / Série B (rep 60-74): ~R$ 260 mil a R$ 950 mil/mês
 */
export function computeClubMonthlyOperatingCosts(
  club: Pick<Club, 'divisao' | 'reputacao' | 'capacidade'>
): ClubMonthlyOperatingBreakdown {
  const repNorm = clamp((club.reputacao - 56) / 39, 0, 1);
  const divMult = club.divisao === 'A' ? 1.0 : 0.5;

  // Manutenção de estádio/arena ligada à capacidade e divisão
  const stadiumBase =
    (club.divisao === 'A' ? 105_000 : 55_000) +
    Math.min(85_000, Math.max(6_000, club.capacidade)) * (club.divisao === 'A' ? 20 : 8);
  const estadioArena = roundTo(stadiumBase * (0.76 + repNorm * 0.42), 10_000);

  // CT, base e departamentos técnicos
  const estruturaCtBase = roundTo((180_000 + Math.pow(repNorm, 1.55) * 1_450_000) * divMult, 10_000);

  // Administrativo, departamento médico, fisiologia, scouting
  const administrativoMedico = roundTo((120_000 + Math.pow(repNorm, 1.45) * 820_000) * divMult, 10_000);

  return {
    estadioArena,
    estruturaCtBase,
    administrativoMedico,
    totalMensal: estadioArena + estruturaCtBase + administrativoMedico,
  };
}

/**
 * Custo logístico por jogo fora de casa (voo/fretamento, hotel, alimentação, delegação).
 * Proporcional ao tamanho do clube e ao âmbito da competição (estadual, nacional ou internacional).
 */
export function computeAwayMatchTravelCost(
  awayClub: Pick<Club, 'divisao' | 'reputacao' | 'estado'>,
  homeClub: Pick<Club, 'estado' | 'pais'>,
  competition?: Pick<Competition, 'categoria' | 'nomeCurto'>
): number {
  const repFactor = 0.72 + clamp((awayClub.reputacao - 58) / 36, 0, 1) * 0.65; // 0.72..1.37
  const cat = competition?.categoria;

  if (cat === 'MUNDIAL') {
    return roundTo(950_000 * repFactor, 10_000);
  }
  if (cat === 'LIBERTADORES' || cat === 'SUL_AMERICANA' || cat === 'RECOPA_SULAMERICANA') {
    const baseIntl = cat === 'LIBERTADORES' ? 540_000 : cat === 'RECOPA_SULAMERICANA' ? 480_000 : 380_000;
    return roundTo(baseIntl * repFactor, 10_000);
  }

  const sameState =
    Boolean(awayClub.estado && homeClub.estado) &&
    awayClub.estado.toUpperCase() === homeClub.estado.toUpperCase();

  if (cat === 'ESTADUAL' || sameState) {
    const baseLocal = awayClub.divisao === 'A' ? 115_000 : 65_000;
    return roundTo(baseLocal * repFactor, 5_000);
  }

  // Viagem interestadual (Brasileirão / Copa do Brasil)
  const baseDomestic = awayClub.divisao === 'A' ? 270_000 : 145_000;
  return roundTo(baseDomestic * repFactor, 10_000);
}

/**
 * Fonte única de verdade para público, preço médio do ingresso e renda líquida (descontado borderô).
 * Usada tanto no motor de partidas (`matchEngine.ts`) quanto na estimativa de `FinancesView.tsx`.
 */
export function calculateMatchdayFinance(
  homeClub: Pick<Club, 'divisao' | 'reputacao' | 'capacidade' | 'estado'>,
  awayClub?: Pick<Club, 'reputacao' | 'estado'>,
  competition?: Pick<Competition, 'categoria'>,
  options?: { isKnockout?: boolean; deterministic?: boolean }
): MatchdayFinanceEstimate {
  const awayRep = awayClub?.reputacao ?? Math.max(60, homeClub.reputacao - 6);
  const prestigeFactor = (homeClub.reputacao * 0.62 + awayRep * 0.38) / 100;
  const isDerby =
    Boolean(awayClub?.estado && homeClub.estado) &&
    awayClub!.estado === homeClub.estado &&
    awayRep >= 76 &&
    homeClub.reputacao >= 76;

  let occMult = 1.0;
  let ticketMult = 1.0;
  const cat = competition?.categoria;

  if (cat === 'ESTADUAL') {
    occMult = options?.isKnockout ? 0.96 : 0.72;
    ticketMult = options?.isKnockout ? 0.95 : 0.78;
  } else if (cat === 'LIBERTADORES') {
    occMult = options?.isKnockout ? 1.16 : 1.04;
    ticketMult = options?.isKnockout ? 1.28 : 1.12;
  } else if (cat === 'COPA_BRASIL') {
    occMult = options?.isKnockout ? 1.05 : 0.9;
    ticketMult = options?.isKnockout ? 1.12 : 0.95;
  } else if (cat === 'SUL_AMERICANA') {
    occMult = options?.isKnockout ? 1.02 : 0.85;
    ticketMult = options?.isKnockout ? 1.05 : 0.9;
  } else if (cat === 'SUPERCOPA_BRASIL') {
    occMult = 1.16;
    ticketMult = 1.25;
  } else if (cat === 'RECOPA_SULAMERICANA') {
    occMult = 1.14;
    ticketMult = 1.24;
  } else if (cat === 'MUNDIAL') {
    occMult = 1.15;
    ticketMult = 1.25;
  }

  if (isDerby) {
    occMult += 0.1;
    ticketMult += 0.1;
  }

  const jitter = options?.deterministic ? 0 : Math.random() * 0.12 - 0.05;
  const rawOccupancy = (0.28 + prestigeFactor * 0.54 + jitter) * occMult;
  const occupancy = clamp(rawOccupancy, 0.2, 0.97);
  const publico = Math.round(homeClub.capacidade * occupancy);

  // Preço médio realista do ingresso no futebol brasileiro (2025/2026)
  const repNorm = clamp((homeClub.reputacao - 58) / 37, 0, 1);
  const baseTicket =
    homeClub.divisao === 'A'
      ? 44 + repNorm * 36 // R$ 44 a R$ 80
      : 26 + repNorm * 18; // R$ 26 a R$ 44
  const precoMedioIngresso = Math.round(baseTicket * ticketMult);

  const rendaBruta = publico * precoMedioIngresso;
  // Borderô brasileiro típico: ~28% de custos operacionais de estádio, segurança, taxas federação e impostos
  const custosBordero = Math.round(rendaBruta * 0.28);
  const rendaLiquida = Math.max(0, rendaBruta - custosBordero);

  return {
    publico,
    precoMedioIngresso,
    rendaBruta,
    custosBordero,
    rendaLiquida,
  };
}

/**
 * Estimativa média determinística de jogo em casa (Brasileirão) para exibição nas telas financeiras.
 */
export function estimateAverageHomeMatchday(
  club: Pick<Club, 'divisao' | 'reputacao' | 'capacidade' | 'estado'>
): MatchdayFinanceEstimate {
  return calculateMatchdayFinance(club, undefined, { categoria: 'BRASILEIRAO' }, { deterministic: true });
}

/**
 * Fonte única de verdade para a receita mensal média estimada de um clube
 * (Patrocínio Master + Direitos de TV + Bilheteria líquida média) e orçamento salarial recomendado.
 */
export function computeClubMonthlyRevenueEstimate(
  club: Pick<Club, 'divisao' | 'reputacao' | 'capacidade' | 'estado'>,
  activeSponsor?: ActiveSponsorContract | null
): ClubMonthlyRevenueEstimate {
  const avgMatch = estimateAverageHomeMatchday(club);
  return estimateClubMonthlyRevenue(club, activeSponsor, avgMatch.rendaLiquida);
}

export type PayrollHealthLevel = 'SAUDAVEL' | 'ATENCAO' | 'ALERTA_70' | 'CRITICO_85';

export interface PayrollImpactAssessment {
  folhaAtualMensal: number;
  folhaProjetadaMensal: number;
  deltaMensalTotal: number;
  receitaMensalMedia: number;
  orcamentoSalarialRecomendado: number;
  limiteAlerta70: number;
  percentualAtual: number;
  percentualProjetado: number;
  nivelProjetado: PayrollHealthLevel;
  excedeLimite70: boolean;
  excedeCritico85: boolean;
}

/**
 * Avalia o impacto de um novo salário (ou ajuste em renovação) na folha mensal em relação
 * à receita mensal média do clube, sinalizando alerta acima de 70% e risco crítico acima de 85%.
 */
export function evaluatePayrollHealthImpact(
  club: Pick<Club, 'divisao' | 'reputacao' | 'capacidade' | 'estado'> & { id?: string },
  clubPlayers: Player[],
  addedPlayerSalaryDeltaBRL: number,
  options?: {
    activeSponsor?: ActiveSponsorContract | null;
    allPlayers?: Player[];
  }
): PayrollImpactAssessment {
  const currentPayroll = computeClubMonthlyPayroll(club, clubPlayers, options?.allPlayers);
  const rev = computeClubMonthlyRevenueEstimate(club, options?.activeSponsor);
  const repStaffRatio = 0.095 + clamp((club.reputacao - 60) / 35, 0, 1) * 0.04;
  const projectedPlayersPayroll = Math.max(0, currentPayroll.folhaJogadores + addedPlayerSalaryDeltaBRL);
  const minStaff = club.divisao === 'A' ? 280_000 : 75_000;
  const projectedStaff =
    projectedPlayersPayroll > 0
      ? Math.max(minStaff, roundTo(projectedPlayersPayroll * repStaffRatio, 10_000))
      : 0;
  const folhaProjetadaMensal = projectedPlayersPayroll + projectedStaff;
  const deltaMensalTotal = folhaProjetadaMensal - currentPayroll.folhaTotalMensal;

  const denom = Math.max(1, rev.receitaMensalTotal);
  const currentRatio = currentPayroll.folhaTotalMensal / denom;
  const projectedRatio = folhaProjetadaMensal / denom;

  let nivelProjetado: PayrollHealthLevel = 'SAUDAVEL';
  if (projectedRatio >= PAYROLL_CRITICAL_REVENUE_RATIO) {
    nivelProjetado = 'CRITICO_85';
  } else if (projectedRatio > PAYROLL_WARNING_REVENUE_RATIO) {
    nivelProjetado = 'ALERTA_70';
  } else if (projectedRatio >= 0.6) {
    nivelProjetado = 'ATENCAO';
  }

  return {
    folhaAtualMensal: currentPayroll.folhaTotalMensal,
    folhaProjetadaMensal,
    deltaMensalTotal,
    receitaMensalMedia: rev.receitaMensalTotal,
    orcamentoSalarialRecomendado: rev.orcamentoSalarialRecomendado,
    limiteAlerta70: rev.limiteAlertaFolha70,
    percentualAtual: Math.round(currentRatio * 100),
    percentualProjetado: Math.round(projectedRatio * 100),
    nivelProjetado,
    excedeLimite70: projectedRatio > PAYROLL_WARNING_REVENUE_RATIO,
    excedeCritico85: projectedRatio >= PAYROLL_CRITICAL_REVENUE_RATIO,
  };
}

/**
 * Premiação de fim de temporada do Brasileirão (escala CBF plausível).
 * Clubes rebaixados na Série A recebem cota mínima de desempenho.
 */
export function calculateBrasileiraoSeasonPrize(divisao: Division, posicao: number): number {
  if (divisao === 'A') {
    if (posicao === 1) return 48_000_000;
    if (posicao === 2) return 42_000_000;
    if (posicao === 3) return 38_000_000;
    if (posicao === 4) return 34_000_000;
    if (posicao <= 6) return 28_000_000 - (posicao - 5) * 2_000_000;
    if (posicao <= 12) return 22_000_000 - (posicao - 7) * 1_200_000;
    if (posicao <= 16) return 15_000_000 - (posicao - 13) * 1_000_000;
    return 4_000_000; // Z-4 rebaixado
  }

  // Série B
  if (posicao === 1) return 10_000_000;
  if (posicao <= 4) return 7_000_000;
  if (posicao <= 10) return 4_200_000;
  if (posicao <= 16) return 2_600_000;
  return 1_200_000;
}

/**
 * Tabela centralizada de premiações por competição/fase (escala CBF / CONMEBOL).
 */
export const TOURNAMENT_PRIZES_BRL = {
  ESTADUAL_SP_CAMPEAO: 5_000_000,
  ESTADUAL_SP_VICE: 1_800_000,
  ESTADUAL_OUTRO_CAMPEAO: 2_200_000,
  ESTADUAL_OUTRO_VICE: 900_000,
  COPA_BRASIL: {
    '1ª Fase': 1_500_000,
    '2ª Fase': 2_500_000,
    Oitavas: 3_500_000,
    Quartas: 4_500_000,
    Semifinal: 9_500_000,
    FinalCampeao: 42_000_000,
    FinalVice: 16_000_000,
  },
  LIBERTADORES: {
    OitavasClassificacao: 5_000_000,
    Oitavas: 7_000_000,
    Quartas: 10_000_000,
    Semifinal: 16_000_000,
    FinalCampeao: 58_000_000,
    FinalVice: 20_000_000,
  },
  SUL_AMERICANA: {
    OitavasClassificacao: 2_200_000,
    Oitavas: 3_000_000,
    Quartas: 4_200_000,
    Semifinal: 6_500_000,
    FinalCampeao: 22_000_000,
    FinalVice: 8_000_000,
  },
  SUPERCOPA_BRASIL_CAMPEAO: 12_000_000,
  SUPERCOPA_BRASIL_VICE: 6_000_000,
  RECOPA_SULAMERICANA_CAMPEAO: 10_000_000,
  RECOPA_SULAMERICANA_VICE: 5_000_000,
  MUNDIAL_CAMPEAO: 30_000_000,
  MUNDIAL_VICE: 12_000_000,
} as const;

export const MAX_ACTIVE_BANK_LOANS = 3;
export const LATE_PAYMENT_PENALTY_RATE = 0.04; // 4% multa de mora ao atrasar parcela
export const MONTHLY_ARREARS_MORA_RATE = 0.02; // 2% a.m. sobre dívida vencida não regularizada

export interface ClubCreditProfile {
  limiteTotalBRL: number;
  dividaPrincipalAtivaBRL: number;
  dividaAtrasadaBancosBRL: number;
  dividaAtrasadaTransferenciasBRL: number;
  dividaTotalAtrasadaBRL: number;
  limiteDisponivelBRL: number;
  percentualUtilizado: number; // 0..100
  parcelaMensalBancosBRL: number;
  parcelaMensalTransferenciasBRL: number;
  contratosAtivos: number;
  maxMesesAtrasoBancario: number;
  maxMesesAtrasoTransferencia: number;
  maxMesesAtrasoGeral: number;
  podeContratarNovoCredito: boolean;
  motivoBloqueioCredito?: string;
}

export interface BankLoanOffer {
  linha: BankLoanLineId;
  titulo: string;
  subtitulo: string;
  bancoNome: string;
  valorBRL: number;
  prazoMeses: number;
  taxaJurosMensal: number;
  parcelaMensalBRL: number;
  totalPagarBRL: number;
  totalJurosBRL: number;
  disponivel: boolean;
  motivoIndisponivel?: string;
}

export interface EarlyLoanPayoffPreview {
  principalRestanteBRL: number;
  valorAtrasadoBRL: number;
  totalQuitarBRL: number;
  jurosEconomizadosBRL: number;
}

export interface FinancialHealthContext {
  club?: Club;
  activeSponsor?: ActiveSponsorContract | null;
  loans?: BankLoanContract[];
  obligations?: TransferObligation[];
}

export function createInactiveTransferBan(resolvidoEm?: string): TransferBanState {
  return {
    ativo: false,
    motivo: null,
    descricao: 'Sem restrições de registro no mercado.',
    dividaPendenteBRL: 0,
    mesesCaloteConsecutivos: 0,
    ...(resolvidoEm ? { resolvidoEm } : {}),
  };
}

export function createInitialFinancialState(seasonStartDateISO: string): ClubFinancialState {
  return {
    ultimoMesFechado: getPreviousMonthKey(seasonStartDateISO),
    mesesCaixaNegativoConsecutivos: 0,
    bloqueioContratacoes: false,
    transferBan: createInactiveTransferBan(),
    nivelCrise: 'SAUDAVEL',
    riscoDemissaoFinanceira: 0,
    mesesInsolvenciaGraveConsecutivos: 0,
  };
}

export function computePriceInstallment(
  principalBRL: number,
  monthlyRate: number,
  months: number
): number {
  const cleanPrincipal = Math.max(0, principalBRL);
  const cleanMonths = Math.max(1, Math.round(months));
  if (cleanPrincipal <= 0) return 0;
  if (monthlyRate <= 0) return Math.round(cleanPrincipal / cleanMonths);
  const factor = Math.pow(1 + monthlyRate, cleanMonths);
  return Math.round((cleanPrincipal * (monthlyRate * factor)) / (factor - 1));
}

export function computeEarlyLoanPayoff(loan: BankLoanContract): EarlyLoanPayoffPreview {
  const principalRestanteBRL = Math.max(0, Math.round(loan.saldoPrincipalBRL));
  const valorAtrasadoBRL = Math.max(0, Math.round(loan.valorAtrasadoBRL));
  const totalQuitarBRL = principalRestanteBRL + valorAtrasadoBRL;
  const remainingScheduled = Math.max(0, loan.totalParcelas - loan.parcelasPagas);
  const futureScheduledTotal = remainingScheduled * loan.parcelaMensalBRL;
  const jurosEconomizadosBRL = Math.max(0, futureScheduledTotal - principalRestanteBRL);
  return {
    principalRestanteBRL,
    valorAtrasadoBRL,
    totalQuitarBRL,
    jurosEconomizadosBRL,
  };
}

export function getClubCreditProfile(
  club: Club,
  activeSponsor?: ActiveSponsorContract | null,
  loans: BankLoanContract[] = [],
  obligations: TransferObligation[] = []
): ClubCreditProfile {
  const revenue = computeClubMonthlyRevenueEstimate(club, activeSponsor);
  const annualRevenue = revenue.receitaMensalTotal * 12;
  const divFactor = club.divisao === 'A' ? 1.0 : 0.75;
  const repFactor = clamp(0.75 + ((club.reputacao - 55) / 40) * 0.4, 0.75, 1.15);
  const floorBRL = club.divisao === 'A' ? 20_000_000 : 8_000_000;
  const ceilingBRL = club.divisao === 'A' ? 240_000_000 : 65_000_000;
  const limiteTotalBRL = roundTo(
    clamp(annualRevenue * 0.42 * divFactor * repFactor, floorBRL, ceilingBRL),
    500_000
  );

  const activeLoans = loans.filter((l) => l.status !== 'QUITADO');
  const dividaPrincipalAtivaBRL = activeLoans.reduce(
    (sum, l) => sum + Math.max(0, l.saldoPrincipalBRL),
    0
  );
  const dividaAtrasadaBancosBRL = activeLoans.reduce(
    (sum, l) => sum + Math.max(0, l.valorAtrasadoBRL),
    0
  );
  const parcelaMensalBancosBRL = activeLoans.reduce(
    (sum, l) => sum + (l.parcelasPagas < l.totalParcelas ? l.parcelaMensalBRL : 0),
    0
  );
  const maxMesesAtrasoBancario = activeLoans.reduce(
    (max, l) => Math.max(max, l.valorAtrasadoBRL > 0 ? Math.max(1, l.mesesEmAtraso) : 0),
    0
  );

  const transferInstallments = obligations.filter((o) => o.tipo === 'PARCELA');
  const dividaAtrasadaTransferenciasBRL = transferInstallments.reduce(
    (sum, ob) => sum + Math.max(0, ob.valorAtrasadoBRL ?? 0),
    0
  );
  const parcelaMensalTransferenciasBRL = transferInstallments.reduce(
    (sum, ob) =>
      sum +
      ((ob.parcelasRestantes ?? 0) > 0 && ob.valorRestanteBRL > 0
        ? ob.parcelaMensalBRL ?? Math.round(ob.valorRestanteBRL / Math.max(1, ob.parcelasRestantes ?? 1))
        : 0),
    0
  );
  const maxMesesAtrasoTransferencia = transferInstallments.reduce(
    (max, ob) =>
      Math.max(max, (ob.valorAtrasadoBRL ?? 0) > 0 ? Math.max(1, ob.mesesEmAtraso ?? 1) : 0),
    0
  );

  const dividaTotalAtrasadaBRL = dividaAtrasadaBancosBRL + dividaAtrasadaTransferenciasBRL;
  const maxMesesAtrasoGeral = Math.max(maxMesesAtrasoBancario, maxMesesAtrasoTransferencia);
  const limiteDisponivelBRL = Math.max(0, limiteTotalBRL - dividaPrincipalAtivaBRL);
  const percentualUtilizado =
    limiteTotalBRL > 0 ? clamp(Math.round((dividaPrincipalAtivaBRL / limiteTotalBRL) * 100), 0, 100) : 0;

  let podeContratarNovoCredito = true;
  let motivoBloqueioCredito: string | undefined;

  if (activeLoans.length >= MAX_ACTIVE_BANK_LOANS) {
    podeContratarNovoCredito = false;
    motivoBloqueioCredito = `Limite de ${MAX_ACTIVE_BANK_LOANS} contratos bancários ativos atingido.`;
  } else if (maxMesesAtrasoBancario >= 2) {
    podeContratarNovoCredito = false;
    motivoBloqueioCredito =
      'Bancos suspenderam novas linhas por inadimplência bancária grave (2+ meses em atraso). Quite os atrasos primeiro.';
  } else if (limiteDisponivelBRL < 1_000_000) {
    podeContratarNovoCredito = false;
    motivoBloqueioCredito =
      'Limite de crédito do clube esgotado. Amortize empréstimos ativos para liberar nova margem.';
  }

  return {
    limiteTotalBRL,
    dividaPrincipalAtivaBRL,
    dividaAtrasadaBancosBRL,
    dividaAtrasadaTransferenciasBRL,
    dividaTotalAtrasadaBRL,
    limiteDisponivelBRL,
    percentualUtilizado,
    parcelaMensalBancosBRL,
    parcelaMensalTransferenciasBRL,
    contratosAtivos: activeLoans.length,
    maxMesesAtrasoBancario,
    maxMesesAtrasoTransferencia,
    maxMesesAtrasoGeral,
    podeContratarNovoCredito,
    motivoBloqueioCredito,
  };
}

export function getBankLoanLineOffers(
  club: Club,
  activeSponsor?: ActiveSponsorContract | null,
  loans: BankLoanContract[] = [],
  obligations: TransferObligation[] = []
): BankLoanOffer[] {
  const credit = getClubCreditProfile(club, activeSponsor, loans, obligations);
  const avail = credit.limiteDisponivelBRL;

  // Linha Emergencial se adapta ao déficit + pendências em atraso para viabilizar saída do vermelho / Transfer Ban
  const neededToRegularize =
    Math.max(0, -club.orcamentoAtual) + credit.dividaTotalAtrasadaBRL + 1_500_000;
  const emergencyBase = roundTo(credit.limiteTotalBRL * 0.25, 250_000);
  const emergencyRaw =
    club.orcamentoAtual < 0 || credit.dividaTotalAtrasadaBRL > 0
      ? Math.max(emergencyBase, roundTo(neededToRegularize, 250_000))
      : emergencyBase;

  const specs: Array<{
    linha: BankLoanLineId;
    titulo: string;
    subtitulo: string;
    bancoNome: string;
    targetAmount: number;
    prazoMeses: number;
    taxaJurosMensal: number;
  }> = [
    {
      linha: 'EMERGENCIAL',
      titulo: 'Crédito Emergencial',
      subtitulo: 'Curto prazo · Liberação imediata para cobrir déficit ou quitar Transfer Ban',
      bancoNome: 'Banco Paulista Esportivo',
      targetAmount: emergencyRaw,
      prazoMeses: 6,
      taxaJurosMensal: 0.028,
    },
    {
      linha: 'CAPITAL_GIRO',
      titulo: 'Capital de Giro',
      subtitulo: 'Médio prazo · Equilíbrio de folha salarial e fluxo de caixa na temporada',
      bancoNome: 'Caixa Nacional de Crédito',
      targetAmount: roundTo(credit.limiteTotalBRL * 0.45, 250_000),
      prazoMeses: 12,
      taxaJurosMensal: 0.018,
    },
    {
      linha: 'REESTRUTURACAO',
      titulo: 'Reestruturação de Dívida',
      subtitulo: 'Longo prazo · Maior volume com juros mensais reduzidos e parcelas diluídas',
      bancoNome: 'Banco Atlântico Corporativo',
      targetAmount: roundTo(credit.limiteTotalBRL * 0.7, 250_000),
      prazoMeses: 24,
      taxaJurosMensal: 0.0125,
    },
  ];

  return specs.map((spec) => {
    const valorBRL = credit.podeContratarNovoCredito
      ? Math.min(avail, Math.max(500_000, Math.min(spec.targetAmount, avail)))
      : 0;
    const disponivel = credit.podeContratarNovoCredito && valorBRL >= 500_000;
    const displayValor = disponivel ? valorBRL : Math.max(500_000, spec.targetAmount);
    const parcelaMensalBRL = computePriceInstallment(
      displayValor,
      spec.taxaJurosMensal,
      spec.prazoMeses
    );
    const totalPagarBRL = parcelaMensalBRL * spec.prazoMeses;
    const totalJurosBRL = Math.max(0, totalPagarBRL - displayValor);

    return {
      linha: spec.linha,
      titulo: spec.titulo,
      subtitulo: spec.subtitulo,
      bancoNome: spec.bancoNome,
      valorBRL: disponivel ? valorBRL : displayValor,
      prazoMeses: spec.prazoMeses,
      taxaJurosMensal: spec.taxaJurosMensal,
      parcelaMensalBRL,
      totalPagarBRL,
      totalJurosBRL,
      disponivel,
      motivoIndisponivel: disponivel
        ? undefined
        : credit.motivoBloqueioCredito ?? 'Limite disponível insuficiente para esta linha.',
    };
  });
}

function buildTransferBanDescription(
  motivo: TransferBanReason,
  dividaPendenteBRL: number,
  credorNome?: string,
  mesesNegativos?: number
): string {
  if (motivo === 'CALOTE_TRANSFERENCIA') {
    return `Transfer Ban (CNRD/FIFA) por atraso de ${formatCurrencyBRL(dividaPendenteBRL, true)} em parcela de transferência${
      credorNome ? ` com ${credorNome}` : ''
    }. Quite as pendências e regularize o caixa para voltar a registrar atletas.`;
  }
  if (motivo === 'CALOTE_BANCARIO') {
    return `Transfer Ban por inadimplência bancária de ${formatCurrencyBRL(dividaPendenteBRL, true)}${
      credorNome ? ` junto ao ${credorNome}` : ''
    }. Quite os atrasos e regularize o caixa para liberar contratações.`;
  }
  return `Transfer Ban (Fair Play Financeiro) após ${Math.max(
    2,
    mesesNegativos ?? 2
  )} meses consecutivos no vermelho. Reequilibre o caixa para saldo positivo (via vendas, patrocínio ou crédito bancário) para encerrar a punição.`;
}

/**
 * Recalcula o estado de saúde financeira e o Transfer Ban com base no saldo atual,
 * empréstimos bancários e parcelas de transferência (sem incrementar contadores mensais).
 */
export function syncClubFinancialHealth(
  orcamentoAtual: number,
  currentState: ClubFinancialState | undefined,
  currentDateISO: string,
  context?: FinancialHealthContext
): ClubFinancialState {
  const base: ClubFinancialState = currentState ?? createInitialFinancialState(currentDateISO);
  const prevBan = base.transferBan ?? createInactiveTransferBan();
  const loans = context?.loans ?? [];
  const obligations = context?.obligations ?? [];

  const overdueObligations = obligations.filter(
    (o) => o.tipo === 'PARCELA' && (o.valorAtrasadoBRL ?? 0) > 0
  );
  const overdueLoans = loans.filter((l) => l.status !== 'QUITADO' && l.valorAtrasadoBRL > 0);
  const totalOverdueObligations = overdueObligations.reduce(
    (sum, o) => sum + Math.max(0, o.valorAtrasadoBRL ?? 0),
    0
  );
  const totalOverdueLoans = overdueLoans.reduce(
    (sum, l) => sum + Math.max(0, l.valorAtrasadoBRL),
    0
  );
  const totalOverdueBRL = totalOverdueObligations + totalOverdueLoans;

  const maxOverdueMonths = Math.max(
    overdueObligations.reduce((m, o) => Math.max(m, Math.max(1, o.mesesEmAtraso ?? 1)), 0),
    overdueLoans.reduce((m, l) => Math.max(m, Math.max(1, l.mesesEmAtraso)), 0)
  );

  const creditProfile = context?.club
    ? getClubCreditProfile(context.club, context.activeSponsor, loans, obligations)
    : null;

  // Se o caixa voltou ao positivo, zera a sequência de meses no vermelho
  const mesesNegativos = orcamentoAtual >= 0 ? 0 : base.mesesCaixaNegativoConsecutivos;

  // 1. Determina estado do Transfer Ban
  let transferBan: TransferBanState;
  if (totalOverdueObligations > 0) {
    const firstCreditor = overdueObligations[0]?.otherClubNome;
    transferBan = {
      ativo: true,
      motivo: 'CALOTE_TRANSFERENCIA',
      descricao: buildTransferBanDescription('CALOTE_TRANSFERENCIA', totalOverdueBRL, firstCreditor),
      iniciadoEm: prevBan.ativo ? prevBan.iniciadoEm ?? currentDateISO : currentDateISO,
      dividaPendenteBRL: totalOverdueBRL,
      credorNome: firstCreditor,
      mesesCaloteConsecutivos: maxOverdueMonths,
    };
  } else if (totalOverdueLoans > 0) {
    const firstBank = overdueLoans[0]?.bancoNome;
    transferBan = {
      ativo: true,
      motivo: 'CALOTE_BANCARIO',
      descricao: buildTransferBanDescription('CALOTE_BANCARIO', totalOverdueBRL, firstBank),
      iniciadoEm: prevBan.ativo ? prevBan.iniciadoEm ?? currentDateISO : currentDateISO,
      dividaPendenteBRL: totalOverdueBRL,
      credorNome: firstBank,
      mesesCaloteConsecutivos: maxOverdueMonths,
    };
  } else if (orcamentoAtual < 0 && mesesNegativos >= 2) {
    transferBan = {
      ativo: true,
      motivo: 'CAIXA_NEGATIVO_PROLONGADO',
      descricao: buildTransferBanDescription(
        'CAIXA_NEGATIVO_PROLONGADO',
        Math.abs(orcamentoAtual),
        undefined,
        mesesNegativos
      ),
      iniciadoEm: prevBan.ativo ? prevBan.iniciadoEm ?? currentDateISO : currentDateISO,
      dividaPendenteBRL: Math.abs(orcamentoAtual),
      mesesCaloteConsecutivos: 0,
    };
  } else if (prevBan.ativo && orcamentoAtual < 0) {
    // Mesmo quitando parcelas em atraso, o caixa precisa voltar ao >= 0 para regularizar o ban
    transferBan = {
      ...prevBan,
      ativo: true,
      motivo: 'CAIXA_NEGATIVO_PROLONGADO',
      dividaPendenteBRL: Math.abs(orcamentoAtual),
      mesesCaloteConsecutivos: 0,
      descricao: buildTransferBanDescription(
        'CAIXA_NEGATIVO_PROLONGADO',
        Math.abs(orcamentoAtual),
        undefined,
        Math.max(2, mesesNegativos)
      ),
    };
  } else {
    transferBan = createInactiveTransferBan(prevBan.ativo ? currentDateISO : prevBan.resolvidoEm);
  }

  // 2. Escada de gravidade financeira (mais tolerante — demissão só em calote grave ou insolvência estrutural)
  const creditExhausted = creditProfile
    ? creditProfile.percentualUtilizado >= 90 || !creditProfile.podeContratarNovoCredito
    : mesesNegativos >= 5;
  const severeInsolvency =
    maxOverdueMonths >= 3 || (orcamentoAtual < 0 && mesesNegativos >= 5 && creditExhausted);

  const highLeverage = Boolean(creditProfile && creditProfile.percentualUtilizado > 65);

  let nivelCrise: FinancialCrisisLevel = 'SAUDAVEL';
  let risco = 0;

  if (severeInsolvency) {
    nivelCrise = 'RISCO_DEMISSAO';
    risco = clamp(
      75 + Math.max(0, maxOverdueMonths - 3) * 8 + Math.max(0, mesesNegativos - 5) * 6,
      75,
      100
    );
  } else if (transferBan.ativo || (orcamentoAtual < 0 && mesesNegativos >= 2)) {
    nivelCrise = 'CRITICO';
    risco = clamp(25 + mesesNegativos * 6 + maxOverdueMonths * 10, 25, 55);
  } else if (orcamentoAtual < 0 || highLeverage) {
    nivelCrise = 'ALERTA';
    risco = orcamentoAtual < 0 ? 12 : 8;
  }

  return {
    ...base,
    mesesCaixaNegativoConsecutivos: mesesNegativos,
    bloqueioContratacoes: transferBan.ativo,
    transferBan,
    nivelCrise,
    riscoDemissaoFinanceira: risco,
    mesesInsolvenciaGraveConsecutivos: severeInsolvency
      ? base.mesesInsolvenciaGraveConsecutivos ?? 0
      : 0,
  };
}

export function syncCareerFinancialHealth(
  career: CareerSave,
  currentDateISO?: string
): ClubFinancialState {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  const dateISO = currentDateISO ?? career.temporada.dataAtual;
  if (!userClub) {
    return career.financasEstado ?? createInitialFinancialState(dateISO);
  }
  return syncClubFinancialHealth(userClub.orcamentoAtual, career.financasEstado, dateISO, {
    club: userClub,
    activeSponsor: career.patrocinioAtivo ?? null,
    loans: career.emprestimosBancarios ?? [],
    obligations: career.obrigacoesTransferencia ?? [],
  });
}

export function isTransferBanActive(
  careerOrState: CareerSave | ClubFinancialState | undefined
): boolean {
  if (!careerOrState) return false;
  if ('clubes' in careerOrState) {
    return Boolean(syncCareerFinancialHealth(careerOrState).transferBan?.ativo);
  }
  return Boolean(careerOrState.transferBan?.ativo ?? careerOrState.bloqueioContratacoes);
}

/**
 * Compatibilidade retroativa: quando recebe CareerSave usa o estado real do Transfer Ban;
 * quando recebe apenas número (legado) mantém a checagem de saldo negativo.
 */
export function isTransferEmbargoActive(careerOrBudget: CareerSave | number): boolean {
  if (typeof careerOrBudget === 'number') {
    return careerOrBudget < 0;
  }
  return isTransferBanActive(careerOrBudget);
}

export interface BankActionResult {
  ok: boolean;
  career: CareerSave;
  message: string;
  loan?: BankLoanContract;
  banLifted?: boolean;
  interestSavedBRL?: number;
  paidAmountBRL?: number;
}

/**
 * Contrata uma das 3 linhas de empréstimo bancário disponíveis para o clube do usuário.
 */
export function contractBankLoan(
  career: CareerSave,
  lineId: BankLoanLineId
): BankActionResult {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) {
    return { ok: false, career, message: 'Clube do usuário não encontrado.' };
  }

  const loans = career.emprestimosBancarios ?? [];
  const obligations = career.obrigacoesTransferencia ?? [];
  const offers = getBankLoanLineOffers(userClub, career.patrocinioAtivo ?? null, loans, obligations);
  const offer = offers.find((o) => o.linha === lineId);
  if (!offer || !offer.disponivel || offer.valorBRL < 500_000) {
    return {
      ok: false,
      career,
      message: offer?.motivoIndisponivel ?? 'Linha de crédito indisponível no momento.',
    };
  }

  const currentDateISO = career.temporada.dataAtual;
  const prevHealth = syncCareerFinancialHealth(career, currentDateISO);
  const wasBanActive = Boolean(prevHealth.transferBan?.ativo);
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

  const newLoan: BankLoanContract = {
    id: `loan-${lineId.toLowerCase()}-${stamp}`,
    linha: offer.linha,
    linhaLabel: offer.titulo,
    bancoNome: offer.bancoNome,
    principalOriginalBRL: offer.valorBRL,
    saldoPrincipalBRL: offer.valorBRL,
    taxaJurosMensal: offer.taxaJurosMensal,
    parcelaMensalBRL: offer.parcelaMensalBRL,
    totalParcelas: offer.prazoMeses,
    parcelasPagas: 0,
    valorAtrasadoBRL: 0,
    mesesEmAtraso: 0,
    contratadoEm: currentDateISO,
    // Pula a cobrança no mesmo mês de contratação; 1ª parcela vence no próximo fechamento
    ultimoMesCobrado: getMonthKey(currentDateISO),
    status: 'ATIVO',
  };

  const nextBudget = userClub.orcamentoAtual + offer.valorBRL;
  const nextLoans = [...loans, newLoan];
  const updatedClubs = career.clubes.map((c) =>
    c.id === userClub.id ? { ...c, orcamentoAtual: nextBudget } : c
  );

  const nextHealth = syncClubFinancialHealth(nextBudget, prevHealth, currentDateISO, {
    club: { ...userClub, orcamentoAtual: nextBudget },
    activeSponsor: career.patrocinioAtivo ?? null,
    loans: nextLoans,
    obligations,
  });

  const banLifted = wasBanActive && !nextHealth.transferBan?.ativo;
  const tx: FinancialTransaction = {
    id: `tx-loan-in-${stamp}`,
    data: currentDateISO,
    descricao: `${offer.titulo} (${offer.bancoNome}) — ${offer.prazoMeses}x de ${formatCurrencyBRL(
      offer.parcelaMensalBRL,
      true
    )}`,
    categoria: 'EMPRESTIMO_BANCARIO',
    valor: offer.valorBRL,
  };

  const newsItems: NewsItem[] = [
    {
      id: `news-loan-${stamp}`,
      eventKey: `loan:${newLoan.id}`,
      data: currentDateISO,
      tipo: 'FINANCEIRO',
      titulo: `${userClub.nome} contrata ${offer.titulo} de ${formatCurrencyBRL(offer.valorBRL, true)}`,
      resumo: `Crédito liberado pelo ${offer.bancoNome} em ${offer.prazoMeses} parcelas de ${formatCurrencyBRL(
        offer.parcelaMensalBRL,
        true
      )}/mês (${(offer.taxaJurosMensal * 100).toFixed(2).replace('.', ',')}% a.m.).`,
      clubId: userClub.id,
      valor: offer.valorBRL,
    },
  ];

  if (banLifted) {
    newsItems.push({
      id: `news-ban-lifted-${stamp}`,
      eventKey: `transferban:lifted:${currentDateISO}`,
      data: currentDateISO,
      tipo: 'FINANCEIRO',
      titulo: `TRANSFER BAN REVOGADO: ${userClub.nome} regulariza o caixa e volta ao mercado`,
      resumo: `Com o aporte bancário e saldo positivo (${formatCurrencyBRL(nextBudget, true)}), o clube está novamente liberado para registrar reforços.`,
      clubId: userClub.id,
      valor: nextBudget,
    });
  }

  const nextCareer: CareerSave = {
    ...career,
    atualizadoEm: new Date().toISOString(),
    clubes: updatedClubs,
    emprestimosBancarios: nextLoans,
    financasEstado: nextHealth,
    financasHistorico: [...career.financasHistorico, tx],
    noticias: upsertNewsItems(career.noticias, newsItems, 60),
  };

  return {
    ok: true,
    career: nextCareer,
    loan: newLoan,
    banLifted,
    message: banLifted
      ? `${offer.titulo} de ${formatCurrencyBRL(offer.valorBRL, true)} creditado! Transfer Ban revogado.`
      : `${offer.titulo} de ${formatCurrencyBRL(offer.valorBRL, true)} creditado no caixa.`,
  };
}

/**
 * Quita antecipadamente um contrato de empréstimo bancário pagando apenas saldo principal + atrasos,
 * economizando os juros futuros ainda não incorridos.
 */
export function payOffBankLoanEarly(career: CareerSave, loanId: string): BankActionResult {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) {
    return { ok: false, career, message: 'Clube do usuário não encontrado.' };
  }

  const loans = career.emprestimosBancarios ?? [];
  const target = loans.find((l) => l.id === loanId && l.status !== 'QUITADO');
  if (!target) {
    return { ok: false, career, message: 'Empréstimo ativo não encontrado.' };
  }

  const preview = computeEarlyLoanPayoff(target);
  if (userClub.orcamentoAtual < preview.totalQuitarBRL) {
    return {
      ok: false,
      career,
      message: `Saldo insuficiente para quitar (necessário ${formatCurrencyBRL(preview.totalQuitarBRL, true)}).`,
    };
  }

  const currentDateISO = career.temporada.dataAtual;
  const prevHealth = syncCareerFinancialHealth(career, currentDateISO);
  const wasBanActive = Boolean(prevHealth.transferBan?.ativo);
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

  const nextBudget = userClub.orcamentoAtual - preview.totalQuitarBRL;
  const nextLoans: BankLoanContract[] = loans.map((l) =>
    l.id === target.id
      ? {
          ...l,
          saldoPrincipalBRL: 0,
          valorAtrasadoBRL: 0,
          mesesEmAtraso: 0,
          parcelasPagas: l.totalParcelas,
          status: 'QUITADO',
        }
      : l
  );
  const updatedClubs = career.clubes.map((c) =>
    c.id === userClub.id ? { ...c, orcamentoAtual: nextBudget } : c
  );

  const nextHealth = syncClubFinancialHealth(nextBudget, prevHealth, currentDateISO, {
    club: { ...userClub, orcamentoAtual: nextBudget },
    activeSponsor: career.patrocinioAtivo ?? null,
    loans: nextLoans,
    obligations: career.obrigacoesTransferencia ?? [],
  });
  const banLifted = wasBanActive && !nextHealth.transferBan?.ativo;

  const tx: FinancialTransaction = {
    id: `tx-loan-payoff-${stamp}`,
    data: currentDateISO,
    descricao: `Quitação antecipada — ${target.linhaLabel} (${target.bancoNome})${
      preview.jurosEconomizadosBRL > 0
        ? ` · economia de ${formatCurrencyBRL(preview.jurosEconomizadosBRL, true)} em juros`
        : ''
    }`,
    categoria: 'EMPRESTIMO_BANCARIO',
    valor: -preview.totalQuitarBRL,
  };

  const newsItems: NewsItem[] = [
    {
      id: `news-loan-payoff-${stamp}`,
      eventKey: `loan-payoff:${target.id}`,
      data: currentDateISO,
      tipo: 'FINANCEIRO',
      titulo: `${userClub.nome} quita ${target.linhaLabel} junto ao ${target.bancoNome}`,
      resumo: `Amortização total de ${formatCurrencyBRL(preview.totalQuitarBRL, true)}${
        preview.jurosEconomizadosBRL > 0
          ? `, economizando ${formatCurrencyBRL(preview.jurosEconomizadosBRL, true)} em juros futuros`
          : ''
      }.`,
      clubId: userClub.id,
      valor: -preview.totalQuitarBRL,
    },
  ];

  if (banLifted) {
    newsItems.push({
      id: `news-ban-lifted-${stamp}`,
      eventKey: `transferban:lifted:${currentDateISO}`,
      data: currentDateISO,
      tipo: 'FINANCEIRO',
      titulo: `TRANSFER BAN REVOGADO: ${userClub.nome} quita pendências e volta a contratar`,
      resumo: `Com as dívidas regularizadas e saldo em dia, o clube está liberado no mercado de transferências.`,
      clubId: userClub.id,
      valor: nextBudget,
    });
  }

  const nextCareer: CareerSave = {
    ...career,
    atualizadoEm: new Date().toISOString(),
    clubes: updatedClubs,
    emprestimosBancarios: nextLoans,
    financasEstado: nextHealth,
    financasHistorico: [...career.financasHistorico, tx],
    noticias: upsertNewsItems(career.noticias, newsItems, 60),
  };

  return {
    ok: true,
    career: nextCareer,
    banLifted,
    interestSavedBRL: preview.jurosEconomizadosBRL,
    paidAmountBRL: preview.totalQuitarBRL,
    message: banLifted
      ? `Empréstimo quitado! Economia de ${formatCurrencyBRL(preview.jurosEconomizadosBRL, true)} e Transfer Ban revogado.`
      : `Empréstimo quitado antecipadamente! Economia de ${formatCurrencyBRL(preview.jurosEconomizadosBRL, true)} em juros.`,
  };
}

/**
 * Quita parcelas vencidas (de transferências e/ou empréstimos bancários) para remover Transfer Ban.
 * Se `target` não for informado, quita todas as pendências em atraso de uma vez.
 */
export function settleOverdueDebts(
  career: CareerSave,
  target?: { kind: 'LOAN' | 'OBLIGATION'; id: string }
): BankActionResult {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) {
    return { ok: false, career, message: 'Clube do usuário não encontrado.' };
  }

  const loans = career.emprestimosBancarios ?? [];
  const obligations = career.obrigacoesTransferencia ?? [];

  const loansToSettle = loans.filter(
    (l) =>
      l.status !== 'QUITADO' &&
      l.valorAtrasadoBRL > 0 &&
      (!target || (target.kind === 'LOAN' && target.id === l.id))
  );
  const obsToSettle = obligations.filter(
    (o) =>
      o.tipo === 'PARCELA' &&
      (o.valorAtrasadoBRL ?? 0) > 0 &&
      (!target || (target.kind === 'OBLIGATION' && target.id === o.id))
  );

  const totalToPay =
    loansToSettle.reduce((sum, l) => sum + l.valorAtrasadoBRL, 0) +
    obsToSettle.reduce((sum, o) => sum + (o.valorAtrasadoBRL ?? 0), 0);

  if (totalToPay <= 0) {
    return { ok: false, career, message: 'Não há parcelas em atraso para quitar.' };
  }
  if (userClub.orcamentoAtual < totalToPay) {
    return {
      ok: false,
      career,
      message: `Saldo insuficiente para quitar pendências (necessário ${formatCurrencyBRL(totalToPay, true)}).`,
    };
  }

  const currentDateISO = career.temporada.dataAtual;
  const prevHealth = syncCareerFinancialHealth(career, currentDateISO);
  const wasBanActive = Boolean(prevHealth.transferBan?.ativo);
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

  const settledLoanIds = new Set(loansToSettle.map((l) => l.id));
  const settledObIds = new Set(obsToSettle.map((o) => o.id));

  const newTransactions: FinancialTransaction[] = [];
  const clubCredits = new Map<string, number>();

  for (const l of loansToSettle) {
    newTransactions.push({
      id: `tx-settle-loan-${l.id}-${stamp}`,
      data: currentDateISO,
      descricao: `Quitação de atraso bancário — ${l.linhaLabel} (${l.bancoNome})`,
      categoria: 'EMPRESTIMO_BANCARIO',
      valor: -l.valorAtrasadoBRL,
    });
  }

  for (const ob of obsToSettle) {
    const due = ob.valorAtrasadoBRL ?? 0;
    clubCredits.set(ob.otherClubId, (clubCredits.get(ob.otherClubId) ?? 0) + due);
    newTransactions.push({
      id: `tx-settle-ob-${ob.id}-${stamp}`,
      data: currentDateISO,
      descricao: `Quitação de parcela vencida (CNRD) — ${ob.playerNome} (${ob.otherClubNome})`,
      categoria: 'TRANSFERENCIA',
      valor: -due,
    });
  }

  const nextLoans: BankLoanContract[] = loans.map((l) => {
    if (!settledLoanIds.has(l.id)) return l;
    const finished = l.saldoPrincipalBRL <= 0 && l.parcelasPagas >= l.totalParcelas;
    return {
      ...l,
      valorAtrasadoBRL: 0,
      mesesEmAtraso: 0,
      status: finished ? 'QUITADO' : 'ATIVO',
    };
  });

  const nextObligations: TransferObligation[] = obligations
    .map((ob) =>
      settledObIds.has(ob.id)
        ? { ...ob, valorAtrasadoBRL: 0, mesesEmAtraso: 0 }
        : ob
    )
    .filter(
      (ob) =>
        ob.tipo !== 'PARCELA' ||
        (ob.valorRestanteBRL > 0 && (ob.parcelasRestantes ?? 0) > 0) ||
        (ob.valorAtrasadoBRL ?? 0) > 0
    );

  const nextBudget = userClub.orcamentoAtual - totalToPay;
  const updatedClubs = career.clubes.map((c) => {
    if (c.id === userClub.id) {
      return { ...c, orcamentoAtual: nextBudget };
    }
    const credit = clubCredits.get(c.id);
    if (credit) {
      return { ...c, orcamentoAtual: c.orcamentoAtual + credit };
    }
    return c;
  });

  const nextHealth = syncClubFinancialHealth(nextBudget, prevHealth, currentDateISO, {
    club: { ...userClub, orcamentoAtual: nextBudget },
    activeSponsor: career.patrocinioAtivo ?? null,
    loans: nextLoans,
    obligations: nextObligations,
  });
  const banLifted = wasBanActive && !nextHealth.transferBan?.ativo;

  const newsItems: NewsItem[] = [];
  if (banLifted) {
    newsItems.push({
      id: `news-ban-lifted-${stamp}`,
      eventKey: `transferban:lifted:${currentDateISO}`,
      data: currentDateISO,
      tipo: 'FINANCEIRO',
      titulo: `TRANSFER BAN REVOGADO: ${userClub.nome} quita dívidas e volta ao mercado`,
      resumo: `Clube pagou ${formatCurrencyBRL(totalToPay, true)} em pendências vencidas e retomou o direito de registrar novos atletas.`,
      clubId: userClub.id,
      valor: -totalToPay,
    });
  }

  const nextCareer: CareerSave = {
    ...career,
    atualizadoEm: new Date().toISOString(),
    clubes: updatedClubs,
    emprestimosBancarios: nextLoans,
    obrigacoesTransferencia: nextObligations,
    financasEstado: nextHealth,
    financasHistorico: [...career.financasHistorico, ...newTransactions],
    noticias:
      newsItems.length > 0 ? upsertNewsItems(career.noticias, newsItems, 60) : career.noticias,
  };

  return {
    ok: true,
    career: nextCareer,
    paidAmountBRL: totalToPay,
    banLifted,
    message: banLifted
      ? `Pendências de ${formatCurrencyBRL(totalToPay, true)} quitadas! Transfer Ban revogado.`
      : `Pendência de ${formatCurrencyBRL(totalToPay, true)} quitada com sucesso.`,
  };
}

/**
 * Processa o fechamento mensal de todos os meses concluídos antes de `currentDateISO`:
 * - Credita cota de TV e debita folha salarial + custos operacionais
 * - Cobra parcelas de transferências e empréstimos bancários (com detecção de calote e ativação de Transfer Ban)
 * - Atualiza também os clubes da IA para manter o ecossistema equilibrado
 * - Avalia consequências financeiras na nova escada tolerante (Alerta → Transfer Ban → Insolvência Grave)
 */
export function processMonthlyFinancesTick(
  career: CareerSave,
  currentDateISO: string,
  options?: { forceCloseMonthKey?: string }
): CareerSave {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) return career;

  const existingState =
    career.financasEstado ?? createInitialFinancialState(career.temporada.dataAtual);
  const lastClosed =
    existingState.ultimoMesFechado ?? getPreviousMonthKey(career.temporada.dataAtual);
  const targetClosedMonth = options?.forceCloseMonthKey ?? getPreviousMonthKey(currentDateISO);

  // Monta lista ordenada de meses fechados pendentes (máx. 12 para segurança)
  const monthsToClose: string[] = [];
  if (targetClosedMonth > lastClosed) {
    let cursor = getNextMonthKey(lastClosed);
    let safety = 0;
    while (cursor <= targetClosedMonth && safety < 12) {
      monthsToClose.push(cursor);
      cursor = getNextMonthKey(cursor);
      safety++;
    }
  }

  if (monthsToClose.length === 0) {
    const synced = syncCareerFinancialHealth(career, currentDateISO);
    if (
      career.financasEstado &&
      synced.bloqueioContratacoes === career.financasEstado.bloqueioContratacoes &&
      synced.nivelCrise === career.financasEstado.nivelCrise &&
      synced.riscoDemissaoFinanceira === career.financasEstado.riscoDemissaoFinanceira &&
      synced.mesesCaixaNegativoConsecutivos === career.financasEstado.mesesCaixaNegativoConsecutivos &&
      Boolean(synced.transferBan?.ativo) === Boolean(career.financasEstado.transferBan?.ativo) &&
      (synced.transferBan?.dividaPendenteBRL ?? 0) ===
        (career.financasEstado.transferBan?.dividaPendenteBRL ?? 0)
    ) {
      return career;
    }
    return {
      ...career,
      financasEstado: synced,
    };
  }

  // Agrupa jogadores por clube uma única vez
  const playersByClub = new Map<string, Player[]>();
  for (const p of career.jogadores) {
    const arr = playersByClub.get(p.clubId);
    if (arr) arr.push(p);
    else playersByClub.set(p.clubId, [p]);
  }

  const userPlayers = playersByClub.get(userClub.id) ?? [];
  const userPayroll = computeClubMonthlyPayroll(userClub, userPlayers, career.jogadores);
  const userOps = computeClubMonthlyOperatingCosts(userClub);

  let nextUserBudget = userClub.orcamentoAtual;
  let consecutiveRed = existingState.mesesCaixaNegativoConsecutivos;
  let severeInsolvencyMonths = existingState.mesesInsolvenciaGraveConsecutivos ?? 0;
  let lastBoardAlertDate = existingState.ultimoAlertaDiretoriaEm;
  let prevBanState = existingState.transferBan ?? createInactiveTransferBan();

  const newTransactions: FinancialTransaction[] = [];
  const newNews: NewsItem[] = [];
  let activeObligations: TransferObligation[] = (career.obrigacoesTransferencia ?? []).map((ob) => ({
    ...ob,
  }));
  let activeLoans: BankLoanContract[] = (career.emprestimosBancarios ?? []).map((loan) => ({
    ...loan,
  }));
  const clubCreditsFromInstallments = new Map<string, number>();

  const userTvMonthly = computeClubMonthlyTvRevenueBRL(userClub.reputacao, userClub.divisao);

  for (const closedMonthKey of monthsToClose) {
    const monthLabel = formatMonthKeyPT(closedMonthKey);
    const txDate = currentDateISO;
    const stamp = `${closedMonthKey}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    // 0. Crédito mensal da cota de direitos de transmissão (TV / Brasileirão)
    if (userTvMonthly > 0) {
      nextUserBudget += userTvMonthly;
      newTransactions.push({
        id: `tx-tv-${stamp}`,
        data: txDate,
        descricao: `Direitos de TV (${userClub.divisao === 'A' ? 'Série A' : 'Série B'}) — ${monthLabel}`,
        categoria: 'COTA_TV',
        valor: userTvMonthly,
      });
    }

    // 1. Débito da folha salarial (jogadores + comissão técnica)
    if (userPayroll.folhaTotalMensal > 0) {
      nextUserBudget -= userPayroll.folhaTotalMensal;
      newTransactions.push({
        id: `tx-payroll-${stamp}`,
        data: txDate,
        descricao: `Folha salarial — ${monthLabel} (${userPayroll.totalAtletas} atletas + comissão técnica)`,
        categoria: 'SALARIOS',
        valor: -userPayroll.folhaTotalMensal,
      });
    }

    // 2. Débito de custos operacionais mensais (estádio, CT e estrutura)
    if (userOps.totalMensal > 0) {
      nextUserBudget -= userOps.totalMensal;
      newTransactions.push({
        id: `tx-ops-${stamp}`,
        data: txDate,
        descricao: `Custos operacionais — ${monthLabel} (estádio, CT e estrutura)`,
        categoria: 'OPERACIONAL',
        valor: -userOps.totalMensal,
      });
    }

    // 2b. Cobrança de parcelas mensais de transferências (com detecção de calote CNRD/FIFA)
    activeObligations = activeObligations
      .map((ob) => {
        if (ob.tipo !== 'PARCELA' || ob.ultimoMesCobrado === closedMonthKey) {
          return ob;
        }
        const remainingCount = ob.parcelasRestantes ?? 0;
        const hasScheduledDue = remainingCount > 0 && ob.valorRestanteBRL > 0;
        const currentOverdue = Math.max(0, ob.valorAtrasadoBRL ?? 0);

        if (!hasScheduledDue && currentOverdue <= 0) {
          return ob;
        }

        if (hasScheduledDue) {
          const installmentValue =
            remainingCount <= 1
              ? ob.valorRestanteBRL
              : Math.min(
                  ob.valorRestanteBRL,
                  ob.parcelaMensalBRL ?? Math.round(ob.valorRestanteBRL / remainingCount)
                );

          if (nextUserBudget >= installmentValue) {
            // Pagamento regular da parcela
            nextUserBudget -= installmentValue;
            clubCreditsFromInstallments.set(
              ob.otherClubId,
              (clubCreditsFromInstallments.get(ob.otherClubId) ?? 0) + installmentValue
            );
            newTransactions.push({
              id: `tx-parcela-${ob.id}-${closedMonthKey}`,
              data: txDate,
              descricao: `Parcela transferência — ${ob.playerNome} (${ob.otherClubNome}) · ${monthLabel}`,
              categoria: 'TRANSFERENCIA',
              valor: -installmentValue,
            });
            // Se ainda havia atraso anterior não quitado, corrige mora e conta mês
            const escalatedOverdue =
              currentOverdue > 0
                ? Math.round(currentOverdue * (1 + MONTHLY_ARREARS_MORA_RATE))
                : 0;
            return {
              ...ob,
              valorRestanteBRL: Math.max(0, ob.valorRestanteBRL - installmentValue),
              parcelasRestantes: Math.max(0, remainingCount - 1),
              valorAtrasadoBRL: escalatedOverdue,
              mesesEmAtraso: currentOverdue > 0 ? (ob.mesesEmAtraso ?? 1) + 1 : 0,
              ultimoMesCobrado: closedMonthKey,
            };
          } else {
            // CALOTE em parcela de transferência → entra em atraso com multa de mora e dispara Transfer Ban
            const moraBase =
              currentOverdue > 0
                ? Math.round(currentOverdue * (1 + MONTHLY_ARREARS_MORA_RATE))
                : 0;
            const penalty = Math.round(installmentValue * LATE_PAYMENT_PENALTY_RATE);
            const nextOverdue = moraBase + installmentValue + penalty;
            const nextDelayMonths = (ob.mesesEmAtraso ?? 0) + 1;
            newNews.push({
              id: `news-default-ob-${ob.id}-${closedMonthKey}`,
              eventKey: `default-ob:${ob.id}:${closedMonthKey}`,
              data: txDate,
              titulo: `TRANSFER BAN (CNRD): ${userClub.nome} atrasa parcela de ${ob.playerNome}`,
              resumo: `Falta de caixa no fechamento de ${monthLabel} gerou atraso de ${formatCurrencyBRL(
                nextOverdue,
                true
              )} com ${ob.otherClubNome} (com multa de mora). Quite a pendência em Finanças para voltar a registrar atletas.`,
              tipo: 'FINANCEIRO',
              clubId: userClub.id,
              valor: -nextOverdue,
            });
            return {
              ...ob,
              valorRestanteBRL: Math.max(0, ob.valorRestanteBRL - installmentValue),
              parcelasRestantes: Math.max(0, remainingCount - 1),
              valorAtrasadoBRL: nextOverdue,
              mesesEmAtraso: nextDelayMonths,
              ultimoMesCobrado: closedMonthKey,
            };
          }
        }

        // Sem novas parcelas programadas, mas ainda há atraso aberto não quitado
        const escalatedOverdue = Math.round(currentOverdue * (1 + MONTHLY_ARREARS_MORA_RATE));
        return {
          ...ob,
          valorAtrasadoBRL: escalatedOverdue,
          mesesEmAtraso: (ob.mesesEmAtraso ?? 1) + 1,
          ultimoMesCobrado: closedMonthKey,
        };
      })
      .filter(
        (ob) =>
          ob.tipo !== 'PARCELA' ||
          (ob.valorRestanteBRL > 0 && (ob.parcelasRestantes ?? 0) > 0) ||
          (ob.valorAtrasadoBRL ?? 0) > 0
      );

    // 2c. Cobrança de parcelas mensais de empréstimos bancários (Tabela Price + detecção de inadimplência)
    activeLoans = activeLoans.map((loan) => {
      if (loan.status === 'QUITADO' || loan.ultimoMesCobrado === closedMonthKey) {
        return loan;
      }
      const hasScheduledDue = loan.parcelasPagas < loan.totalParcelas && loan.saldoPrincipalBRL > 0;
      const currentOverdue = Math.max(0, loan.valorAtrasadoBRL);

      if (!hasScheduledDue && currentOverdue <= 0) {
        return { ...loan, status: 'QUITADO' as const };
      }

      if (hasScheduledDue) {
        const jurosMes = Math.round(loan.saldoPrincipalBRL * loan.taxaJurosMensal);
        const isLast = loan.parcelasPagas + 1 >= loan.totalParcelas;
        const dueAmount = isLast
          ? loan.saldoPrincipalBRL + jurosMes
          : Math.min(loan.parcelaMensalBRL, loan.saldoPrincipalBRL + jurosMes);
        const amortizacao = isLast
          ? loan.saldoPrincipalBRL
          : clamp(dueAmount - jurosMes, 0, loan.saldoPrincipalBRL);
        const nextPrincipal = Math.max(0, loan.saldoPrincipalBRL - amortizacao);
        const nextPaidCount = loan.parcelasPagas + 1;

        if (nextUserBudget >= dueAmount) {
          nextUserBudget -= dueAmount;
          newTransactions.push({
            id: `tx-loan-inst-${loan.id}-${closedMonthKey}`,
            data: txDate,
            descricao: `Parcela ${nextPaidCount}/${loan.totalParcelas} — ${loan.linhaLabel} (${loan.bancoNome}) · ${monthLabel}`,
            categoria: 'EMPRESTIMO_BANCARIO',
            valor: -dueAmount,
          });
          const escalatedOverdue =
            currentOverdue > 0
              ? Math.round(currentOverdue * (1 + MONTHLY_ARREARS_MORA_RATE))
              : 0;
          const nextDelayMonths = currentOverdue > 0 ? Math.max(1, loan.mesesEmAtraso) + 1 : 0;
          const isFinished = nextPrincipal <= 0 && escalatedOverdue <= 0;
          return {
            ...loan,
            saldoPrincipalBRL: nextPrincipal,
            parcelasPagas: nextPaidCount,
            valorAtrasadoBRL: escalatedOverdue,
            mesesEmAtraso: nextDelayMonths,
            ultimoMesCobrado: closedMonthKey,
            status: isFinished ? 'QUITADO' : escalatedOverdue > 0 ? 'EM_ATRASO' : 'ATIVO',
          };
        } else {
          // CALOTE bancário → parcela vencida + multa de mora → Transfer Ban
          const moraBase =
            currentOverdue > 0
              ? Math.round(currentOverdue * (1 + MONTHLY_ARREARS_MORA_RATE))
              : 0;
          const penalty = Math.round(dueAmount * LATE_PAYMENT_PENALTY_RATE);
          const nextOverdue = moraBase + dueAmount + penalty;
          const nextDelayMonths = loan.mesesEmAtraso + 1;
          newNews.push({
            id: `news-default-loan-${loan.id}-${closedMonthKey}`,
            eventKey: `default-loan:${loan.id}:${closedMonthKey}`,
            data: txDate,
            titulo: `TRANSFER BAN: ${userClub.nome} entra em atraso com ${loan.bancoNome}`,
            resumo: `Sem caixa para a parcela ${nextPaidCount}/${loan.totalParcelas} (${formatCurrencyBRL(
              dueAmount,
              true
            )}) em ${monthLabel}. Pendência bancária acumulada: ${formatCurrencyBRL(
              nextOverdue,
              true
            )}.`,
            tipo: 'FINANCEIRO',
            clubId: userClub.id,
            valor: -nextOverdue,
          });
          return {
            ...loan,
            saldoPrincipalBRL: nextPrincipal,
            parcelasPagas: nextPaidCount,
            valorAtrasadoBRL: nextOverdue,
            mesesEmAtraso: nextDelayMonths,
            ultimoMesCobrado: closedMonthKey,
            status: 'EM_ATRASO',
          };
        }
      }

      // Todas as parcelas já venceram, mas ainda há atraso não pago
      const escalatedOverdue = Math.round(currentOverdue * (1 + MONTHLY_ARREARS_MORA_RATE));
      return {
        ...loan,
        valorAtrasadoBRL: escalatedOverdue,
        mesesEmAtraso: Math.max(1, loan.mesesEmAtraso) + 1,
        ultimoMesCobrado: closedMonthKey,
        status: 'EM_ATRASO',
      };
    });

    // 3. Avalia saldo final do mês, Transfer Ban e nível de crise
    if (nextUserBudget < 0) {
      consecutiveRed += 1;
      lastBoardAlertDate = txDate;
    } else {
      consecutiveRed = 0;
    }

    const monthHealth = syncClubFinancialHealth(
      nextUserBudget,
      {
        ...existingState,
        ultimoMesFechado: closedMonthKey,
        mesesCaixaNegativoConsecutivos: consecutiveRed,
        transferBan: prevBanState,
        mesesInsolvenciaGraveConsecutivos: severeInsolvencyMonths,
        ultimoAlertaDiretoriaEm: lastBoardAlertDate,
      },
      txDate,
      {
        club: { ...userClub, orcamentoAtual: nextUserBudget },
        activeSponsor: career.patrocinioAtivo ?? null,
        loans: activeLoans,
        obligations: activeObligations,
      }
    );

    if (monthHealth.nivelCrise === 'RISCO_DEMISSAO') {
      severeInsolvencyMonths += 1;
    } else {
      severeInsolvencyMonths = 0;
    }

    const banNowActive = Boolean(monthHealth.transferBan?.ativo);
    const banWasActive = Boolean(prevBanState.ativo);

    if (monthHealth.nivelCrise === 'RISCO_DEMISSAO') {
      newNews.push({
        id: `news-fin-insolvency-${stamp}`,
        eventKey: `finance:${closedMonthKey}`,
        data: txDate,
        titulo: `INSOLVÊNCIA GRAVE: diretoria avalia demissão no ${userClub.nome}`,
        resumo: `Clube acumula crise financeira severa (${formatCurrencyBRL(
          nextUserBudget,
          true
        )} em caixa${
          (monthHealth.transferBan?.dividaPendenteBRL ?? 0) > 0
            ? ` · ${formatCurrencyBRL(monthHealth.transferBan!.dividaPendenteBRL, true)} em pendências`
            : ''
        }). Regularize urgentemente vendendo atletas ou quitando atrasos.`,
        tipo: 'FINANCEIRO',
        clubId: userClub.id,
        valor: nextUserBudget,
      });
    } else if (banNowActive && !banWasActive && monthHealth.transferBan?.motivo === 'CAIXA_NEGATIVO_PROLONGADO') {
      newNews.push({
        id: `news-fin-ban-${stamp}`,
        eventKey: `finance:${closedMonthKey}`,
        data: txDate,
        titulo: `TRANSFER BAN: ${userClub.nome} completa ${consecutiveRed} meses no vermelho`,
        resumo: `Saldo em ${formatCurrencyBRL(nextUserBudget, true)}. Compras, empréstimos de entrada e agentes livres estão bloqueados até regularizar o caixa (base e renovações seguem liberados).`,
        tipo: 'FINANCEIRO',
        clubId: userClub.id,
        valor: nextUserBudget,
      });
    } else if (!banNowActive && banWasActive) {
      newNews.push({
        id: `news-fin-ok-${stamp}`,
        eventKey: `finance:${closedMonthKey}`,
        data: txDate,
        titulo: `${userClub.nome} regulariza as contas e encerra o Transfer Ban`,
        resumo: `Fechamento de ${monthLabel} positivo (${formatCurrencyBRL(nextUserBudget, true)} em caixa) e sem parcelas atrasadas. Mercado novamente liberado.`,
        tipo: 'FINANCEIRO',
        clubId: userClub.id,
        valor: nextUserBudget,
      });
    } else if (nextUserBudget < 0 && consecutiveRed === 1 && !banNowActive) {
      newNews.push({
        id: `news-fin-warn-${stamp}`,
        eventKey: `finance:${closedMonthKey}`,
        data: txDate,
        titulo: `Alerta financeiro: ${userClub.nome} fechou ${monthLabel} no vermelho`,
        resumo: `Caixa em ${formatCurrencyBRL(nextUserBudget, true)}. Novo mês seguido no negativo ativará Transfer Ban — avalie vendas ou uma linha de crédito bancário em Finanças.`,
        tipo: 'FINANCEIRO',
        clubId: userClub.id,
        valor: nextUserBudget,
      });
    }

    prevBanState = monthHealth.transferBan ?? createInactiveTransferBan();
  }

  // Atualiza também os clubes da IA (folha + operacional - estimativa mensal de patrocínio para manter equilíbrio)
  const monthsCount = monthsToClose.length;
  const updatedClubs = career.clubes.map((c) => {
    if (c.id === userClub.id) {
      return { ...c, orcamentoAtual: nextUserBudget };
    }
    if (c.ehClubeAuxiliar) return c;

    const squad = playersByClub.get(c.id) ?? [];
    const payroll = computeClubMonthlyPayroll(c, squad, career.jogadores).folhaTotalMensal;
    const ops = computeClubMonthlyOperatingCosts(c).totalMensal;
    const installmentCredit = clubCreditsFromInstallments.get(c.id) ?? 0;
    const repNorm = clamp((c.reputacao - 56) / 39, 0, 1);
    const aiMonthlySponsor =
      ((7_500_000 + Math.pow(repNorm, 1.95) * 114_000_000) * (c.divisao === 'A' ? 1.0 : 0.58)) / 12;
    const aiMonthlyTv = computeClubMonthlyTvRevenueBRL(c.reputacao, c.divisao);
    const netDelta =
      Math.round((aiMonthlySponsor + aiMonthlyTv - payroll - ops) * monthsCount) + installmentCredit;
    const minAiFloor = -Math.round(c.orcamentoInicial * 0.25);
    return {
      ...c,
      orcamentoAtual: Math.max(minAiFloor, c.orcamentoAtual + netDelta),
    };
  });

  const rawNextState: ClubFinancialState = {
    ultimoMesFechado: monthsToClose[monthsToClose.length - 1],
    mesesCaixaNegativoConsecutivos: consecutiveRed,
    bloqueioContratacoes: prevBanState.ativo,
    transferBan: prevBanState,
    nivelCrise: 'SAUDAVEL',
    riscoDemissaoFinanceira: 0,
    mesesInsolvenciaGraveConsecutivos: severeInsolvencyMonths,
    ultimoAlertaDiretoriaEm: lastBoardAlertDate,
    migracaoSalarial: existingState.migracaoSalarial,
  };
  const nextFinancialState = syncClubFinancialHealth(nextUserBudget, rawNextState, currentDateISO, {
    club: { ...userClub, orcamentoAtual: nextUserBudget },
    activeSponsor: career.patrocinioAtivo ?? null,
    loans: activeLoans,
    obligations: activeObligations,
  });

  return {
    ...career,
    clubes: updatedClubs,
    financasEstado: nextFinancialState,
    financasHistorico: [...career.financasHistorico, ...newTransactions],
    obrigacoesTransferencia: activeObligations,
    emprestimosBancarios: activeLoans,
    noticias:
      newNews.length > 0 ? upsertNewsItems(career.noticias, newNews, 50) : career.noticias,
  };
}

/**
 * Migração de carreiras salvas para os novos tetos salariais por posição:
 * - Ajusta imediatamente qualquer contrato vigente que ultrapasse o teto da posição
 *   (ATA <= R$ 2,0M, MEI <= R$ 1,5M, ZAG/LAT <= R$ 1,0M, GOL <= R$ 800 mil).
 * - Para clubes da IA, também ajusta salários acima do teto individual sustentável do clube.
 * - Registra relatório detalhado em `financasEstado.migracaoSalarial` para exibição em Finanças.
 * - Nunca quebra o save nem apaga histórico.
 */
export function migrateCareerSalaryCaps(career: CareerSave): CareerSave {
  const clubById = new Map(career.clubes.map((c) => [c.id, c]));
  const clubRevenueById = new Map<string, number>();
  for (const club of career.clubes) {
    if (!club.ehClubeAuxiliar) {
      clubRevenueById.set(club.id, computeClubMonthlyRevenueEstimate(club).receitaMensalTotal);
    }
  }

  let totalAjustadosGlobal = 0;
  let economiaMensalUsuarioBRL = 0;
  const ajustadosUsuario: SalaryCapAdjustmentEntry[] = [];
  let playersChanged = false;

  const updatedPlayers: Player[] = career.jogadores.map((p) => {
    const posCap = getPositionSalaryCapBRL(p.posicao);
    const isUserPlayer = p.clubId === career.clubIdUsuario;
    const isAiClubPlayer = !isUserPlayer && clubById.has(p.clubId);
    const aiClubRev = isAiClubPlayer ? clubRevenueById.get(p.clubId) : undefined;

    const targetCap = isUserPlayer
      ? posCap
      : clampSalaryToPositionCap(posCap, p.posicao, aiClubRev);

    if (p.salarioMensal > targetCap) {
      playersChanged = true;
      totalAjustadosGlobal += 1;
      const salarioNovo = targetCap;
      if (isUserPlayer) {
        economiaMensalUsuarioBRL += p.salarioMensal - salarioNovo;
        ajustadosUsuario.push({
          playerId: p.id,
          playerNome: p.nome,
          posicao: p.posicao,
          overall: p.overall,
          clubId: p.clubId,
          salarioAnterior: p.salarioMensal,
          salarioNovo,
          tetoPosicao: posCap,
        });
      }
      return {
        ...p,
        salarioMensal: salarioNovo,
      };
    }

    return p;
  });

  if (!playersChanged) {
    return career;
  }

  const currentDateISO = career.temporada.dataAtual || `${career.temporada.ano || 2026}-01-14`;
  const existingState = career.financasEstado ?? createInitialFinancialState(currentDateISO);
  const prevReport = existingState.migracaoSalarial;
  const mergedUserAdjustments = prevReport
    ? [
        ...prevReport.ajustadosUsuario.filter(
          (old) => !ajustadosUsuario.some((cur) => cur.playerId === old.playerId)
        ),
        ...ajustadosUsuario,
      ]
    : ajustadosUsuario;

  return {
    ...career,
    jogadores: updatedPlayers,
    financasEstado: {
      ...existingState,
      migracaoSalarial: {
        aplicadoEm: currentDateISO,
        totalAjustadosGlobal: (prevReport?.totalAjustadosGlobal ?? 0) + totalAjustadosGlobal,
        economiaMensalUsuarioBRL:
          (prevReport?.economiaMensalUsuarioBRL ?? 0) + economiaMensalUsuarioBRL,
        ajustadosUsuario: mergedUserAdjustments,
        dispensado: false,
      },
    },
  };
}

/**
 * Migração transparente para carreiras salvas antes da reforma econômica (cloud ou JSON):
 * - Reclassifica lançamentos "Orçamento inicial..." de PATROCINIO para ORCAMENTO_INICIAL
 * - Inicializa financasEstado sem cobrança retroativa de meses passados
 * - Ajusta contratos acima dos novos tetos por posição preservando todo o histórico
 * - Sincroniza o status de bloqueio/crise com o saldo atual
 */
export function normalizeLegacyCareerFinances(rawCareer: CareerSave): CareerSave {
  const career = migrateCareerSalaryCaps(rawCareer);
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  const currentDateISO = career.temporada.dataAtual || `${career.temporada.ano || 2026}-01-14`;
  let ledgerChanged = false;

  const normalizedLedger: FinancialTransaction[] = (career.financasHistorico ?? []).map((tx) => {
    if (
      tx.categoria === 'PATROCINIO' &&
      typeof tx.descricao === 'string' &&
      tx.descricao.toLowerCase().startsWith('orçamento inicial')
    ) {
      ledgerChanged = true;
      return { ...tx, categoria: 'ORCAMENTO_INICIAL' };
    }
    return tx;
  });

  const normalizedLoans = Array.isArray(career.emprestimosBancarios)
    ? career.emprestimosBancarios
    : [];
  const nextState = syncClubFinancialHealth(
    userClub?.orcamentoAtual ?? 0,
    career.financasEstado ?? createInitialFinancialState(currentDateISO),
    currentDateISO,
    {
      club: userClub,
      activeSponsor: career.patrocinioAtivo ?? null,
      loans: normalizedLoans,
      obligations: career.obrigacoesTransferencia ?? [],
    }
  );

  const stateMissingOrChanged =
    !career.financasEstado ||
    !Array.isArray(career.emprestimosBancarios) ||
    career.financasEstado.bloqueioContratacoes !== nextState.bloqueioContratacoes ||
    career.financasEstado.nivelCrise !== nextState.nivelCrise ||
    career.financasEstado.riscoDemissaoFinanceira !== nextState.riscoDemissaoFinanceira ||
    career.financasEstado.ultimoMesFechado !== nextState.ultimoMesFechado ||
    Boolean(career.financasEstado.transferBan?.ativo) !== Boolean(nextState.transferBan?.ativo);

  if (!ledgerChanged && !stateMissingOrChanged) {
    return career;
  }

  return {
    ...career,
    financasHistorico: ledgerChanged ? normalizedLedger : career.financasHistorico,
    emprestimosBancarios: normalizedLoans,
    financasEstado: nextState,
  };
}
