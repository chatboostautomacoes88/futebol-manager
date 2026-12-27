import {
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
  TransferObligation,
} from '../types';
import { formatCurrencyBRL } from './formatters';
import { upsertNewsItems } from './newsFeed';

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
    case 'PREMIACAO':
      return 'Premiação';
    case 'OPERACIONAL':
    case 'MANUTENCAO':
      return 'Operacional';
  }
}

export function inferCompetitionCategoryFromId(competitionId: string): CompetitionCategory {
  const id = competitionId.toLowerCase();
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
  const minStaff = club.divisao === 'A' ? 320_000 : 120_000;
  const repStaffRatio = 0.1 + clamp((club.reputacao - 60) / 35, 0, 1) * 0.04; // 10% a 14%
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
 * - Série A menor / Série B (rep 60-74): ~R$ 350 mil a R$ 1,0M/mês
 */
export function computeClubMonthlyOperatingCosts(
  club: Pick<Club, 'divisao' | 'reputacao' | 'capacidade'>
): ClubMonthlyOperatingBreakdown {
  const repNorm = clamp((club.reputacao - 56) / 39, 0, 1);
  const divMult = club.divisao === 'A' ? 1.0 : 0.58;

  // Manutenção de estádio/arena ligada à capacidade e divisão
  const stadiumBase = 110_000 + Math.min(85_000, Math.max(8_000, club.capacidade)) * (club.divisao === 'A' ? 21 : 11);
  const estadioArena = roundTo(stadiumBase * (0.78 + repNorm * 0.42), 10_000);

  // CT, base e departamentos técnicos
  const estruturaCtBase = roundTo((220_000 + Math.pow(repNorm, 1.55) * 1_450_000) * divMult, 10_000);

  // Administrativo, departamento médico, fisiologia, scouting
  const administrativoMedico = roundTo((140_000 + Math.pow(repNorm, 1.45) * 820_000) * divMult, 10_000);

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
  if (cat === 'LIBERTADORES' || cat === 'SUL_AMERICANA') {
    const baseIntl = cat === 'LIBERTADORES' ? 540_000 : 380_000;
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
  MUNDIAL_CAMPEAO: 30_000_000,
  MUNDIAL_VICE: 12_000_000,
} as const;

export function createInitialFinancialState(seasonStartDateISO: string): ClubFinancialState {
  return {
    ultimoMesFechado: getPreviousMonthKey(seasonStartDateISO),
    mesesCaixaNegativoConsecutivos: 0,
    bloqueioContratacoes: false,
    nivelCrise: 'SAUDAVEL',
    riscoDemissaoFinanceira: 0,
  };
}

export function isTransferEmbargoActive(orcamentoAtual: number): boolean {
  return orcamentoAtual < 0;
}

/**
 * Recalcula o estado de saúde financeira com base no saldo atual (sem incrementar contador mensal).
 * Útil para UI em tempo real e após vendas/compras/assinaturas no meio do mês.
 */
export function syncClubFinancialHealth(
  orcamentoAtual: number,
  currentState: ClubFinancialState | undefined,
  currentDateISO: string
): ClubFinancialState {
  const base: ClubFinancialState = currentState ?? createInitialFinancialState(currentDateISO);
  if (orcamentoAtual >= 0) {
    return {
      ...base,
      mesesCaixaNegativoConsecutivos: 0,
      bloqueioContratacoes: false,
      nivelCrise: 'SAUDAVEL',
      riscoDemissaoFinanceira: 0,
    };
  }

  const meses = base.mesesCaixaNegativoConsecutivos;
  let nivelCrise: FinancialCrisisLevel = 'ALERTA';
  let risco = 30;
  if (meses >= 3) {
    nivelCrise = 'RISCO_DEMISSAO';
    risco = clamp(85 + (meses - 3) * 5, 85, 100);
  } else if (meses === 2) {
    nivelCrise = 'CRITICO';
    risco = 68;
  } else if (meses === 1) {
    nivelCrise = 'ALERTA';
    risco = 38;
  }

  return {
    ...base,
    bloqueioContratacoes: true,
    nivelCrise,
    riscoDemissaoFinanceira: risco,
  };
}

/**
 * Processa o fechamento mensal de todos os meses concluídos antes de `currentDateISO`:
 * - Debita a folha salarial (elenco + comissão técnica) com lançamento "Folha salarial — Mês/Ano"
 * - Debita custos operacionais mensais (estádio, CT e estrutura) com lançamento "Custos operacionais — Mês/Ano"
 * - Atualiza também os clubes da IA para manter o ecossistema equilibrado
 * - Avalia consequências de caixa negativo (alerta da diretoria, bloqueio de contratações e risco de demissão)
 */
export function processMonthlyFinancesTick(
  career: CareerSave,
  currentDateISO: string,
  options?: { forceCloseMonthKey?: string }
): CareerSave {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) return career;

  const existingState = career.financasEstado ?? createInitialFinancialState(career.temporada.dataAtual);
  const lastClosed = existingState.ultimoMesFechado ?? getPreviousMonthKey(career.temporada.dataAtual);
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
    const synced = syncClubFinancialHealth(userClub.orcamentoAtual, existingState, currentDateISO);
    if (
      career.financasEstado &&
      synced.bloqueioContratacoes === career.financasEstado.bloqueioContratacoes &&
      synced.nivelCrise === career.financasEstado.nivelCrise &&
      synced.riscoDemissaoFinanceira === career.financasEstado.riscoDemissaoFinanceira &&
      synced.mesesCaixaNegativoConsecutivos === career.financasEstado.mesesCaixaNegativoConsecutivos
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
  let lastBoardAlertDate = existingState.ultimoAlertaDiretoriaEm;
  const newTransactions: FinancialTransaction[] = [];
  const newNews: NewsItem[] = [];
  let activeObligations: TransferObligation[] = (career.obrigacoesTransferencia ?? []).map((ob) => ({
    ...ob,
  }));
  const clubCreditsFromInstallments = new Map<string, number>();

  for (const closedMonthKey of monthsToClose) {
    const monthLabel = formatMonthKeyPT(closedMonthKey);
    const txDate = currentDateISO;
    const stamp = `${closedMonthKey}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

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

    // 2b. Débito de parcelas mensais de transferências contratadas
    activeObligations = activeObligations
      .map((ob) => {
        if (
          ob.tipo !== 'PARCELA' ||
          (ob.parcelasRestantes ?? 0) <= 0 ||
          ob.valorRestanteBRL <= 0 ||
          ob.ultimoMesCobrado === closedMonthKey
        ) {
          return ob;
        }
        const remainingCount = ob.parcelasRestantes ?? 1;
        const installmentValue =
          remainingCount <= 1
            ? ob.valorRestanteBRL
            : Math.min(ob.valorRestanteBRL, ob.parcelaMensalBRL ?? Math.round(ob.valorRestanteBRL / remainingCount));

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

        return {
          ...ob,
          valorRestanteBRL: Math.max(0, ob.valorRestanteBRL - installmentValue),
          parcelasRestantes: Math.max(0, remainingCount - 1),
          ultimoMesCobrado: closedMonthKey,
        };
      })
      .filter((ob) => ob.tipo !== 'PARCELA' || (ob.valorRestanteBRL > 0 && (ob.parcelasRestantes ?? 0) > 0));

    // 3. Consequências de caixa negativo no fechamento mensal
    if (nextUserBudget < 0) {
      consecutiveRed += 1;
      lastBoardAlertDate = txDate;

      if (consecutiveRed === 1) {
        newNews.push({
          id: `news-fin-warn-${stamp}`,
          eventKey: `finance:${closedMonthKey}`,
          data: txDate,
          titulo: `Diretoria alerta: ${userClub.nome} fechou ${monthLabel} no vermelho`,
          resumo: `Caixa atual em ${formatCurrencyBRL(nextUserBudget, true)}. Novas contratações foram bloqueadas até o saldo voltar ao positivo. Venda atletas ou reduza a folha.`,
          tipo: 'FINANCEIRO',
          clubId: userClub.id,
          valor: nextUserBudget,
        });
      } else if (consecutiveRed === 2) {
        newNews.push({
          id: `news-fin-crit-${stamp}`,
          eventKey: `finance:${closedMonthKey}`,
          data: txDate,
          titulo: `Crise financeira no ${userClub.nome}: 2º mês seguido com caixa negativo`,
          resumo: `Déficit de ${formatCurrencyBRL(nextUserBudget, true)}. Embargo de transferências mantido e diretoria exige recuperação imediata sob risco de demissão.`,
          tipo: 'FINANCEIRO',
          clubId: userClub.id,
          valor: nextUserBudget,
        });
      } else {
        newNews.push({
          id: `news-fin-sack-${stamp}`,
          eventKey: `finance:${closedMonthKey}`,
          data: txDate,
          titulo: `RISCO DE DEMISSÃO: ${userClub.nome} completa ${consecutiveRed} meses no vermelho`,
          resumo: `Saldo em ${formatCurrencyBRL(nextUserBudget, true)}. A diretoria avalia demissão por insolvência financeira caso o clube não reequilibre o caixa urgentemente.`,
          tipo: 'FINANCEIRO',
          clubId: userClub.id,
          valor: nextUserBudget,
        });
      }
    } else {
      if (consecutiveRed > 0) {
        newNews.push({
          id: `news-fin-ok-${stamp}`,
          eventKey: `finance:${closedMonthKey}`,
          data: txDate,
          titulo: `${userClub.nome} reequilibra as contas e encerra bloqueio de contratações`,
          resumo: `Fechamento de ${monthLabel} positivo (${formatCurrencyBRL(nextUserBudget, true)} em caixa). O clube volta a poder contratar no mercado.`,
          tipo: 'FINANCEIRO',
          clubId: userClub.id,
          valor: nextUserBudget,
        });
      }
      consecutiveRed = 0;
    }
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
    // Estimativa de receita mensal de patrocínio/comercial dos rivais IA (proporcional à reputação/divisão)
    const repNorm = clamp((c.reputacao - 56) / 39, 0, 1);
    const aiMonthlySponsor =
      ((5_000_000 + Math.pow(repNorm, 1.85) * 115_000_000) * (c.divisao === 'A' ? 1.0 : 0.45)) / 12;
    const netDelta = Math.round((aiMonthlySponsor - payroll - ops) * monthsCount) + installmentCredit;
    // Evita que clubes IA fiquem travados em dívidas irreais no mercado
    const minAiFloor = -Math.round(c.orcamentoInicial * 0.25);
    return {
      ...c,
      orcamentoAtual: Math.max(minAiFloor, c.orcamentoAtual + netDelta),
    };
  });

  const rawNextState: ClubFinancialState = {
    ultimoMesFechado: monthsToClose[monthsToClose.length - 1],
    mesesCaixaNegativoConsecutivos: consecutiveRed,
    bloqueioContratacoes: nextUserBudget < 0,
    nivelCrise: 'SAUDAVEL',
    riscoDemissaoFinanceira: 0,
    ultimoAlertaDiretoriaEm: lastBoardAlertDate,
  };
  const nextFinancialState = syncClubFinancialHealth(nextUserBudget, rawNextState, currentDateISO);

  return {
    ...career,
    clubes: updatedClubs,
    financasEstado: nextFinancialState,
    financasHistorico: [...career.financasHistorico, ...newTransactions],
    obrigacoesTransferencia: activeObligations,
    noticias:
      newNews.length > 0 ? upsertNewsItems(career.noticias, newNews, 50) : career.noticias,
  };
}

/**
 * Migração transparente para carreiras salvas antes da reforma econômica (cloud ou JSON):
 * - Reclassifica lançamentos "Orçamento inicial..." de PATROCINIO para ORCAMENTO_INICIAL
 * - Inicializa financasEstado sem cobrança retroativa de meses passados
 * - Sincroniza o status de bloqueio/crise com o saldo atual
 */
export function normalizeLegacyCareerFinances(career: CareerSave): CareerSave {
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

  const nextState = syncClubFinancialHealth(
    userClub?.orcamentoAtual ?? 0,
    career.financasEstado ?? createInitialFinancialState(currentDateISO),
    currentDateISO
  );

  const stateMissingOrChanged =
    !career.financasEstado ||
    career.financasEstado.bloqueioContratacoes !== nextState.bloqueioContratacoes ||
    career.financasEstado.nivelCrise !== nextState.nivelCrise ||
    career.financasEstado.riscoDemissaoFinanceira !== nextState.riscoDemissaoFinanceira ||
    career.financasEstado.ultimoMesFechado !== nextState.ultimoMesFechado;

  if (!ledgerChanged && !stateMissingOrChanged) {
    return career;
  }

  return {
    ...career,
    financasHistorico: ledgerChanged ? normalizedLedger : career.financasHistorico,
    financasEstado: nextState,
  };
}
