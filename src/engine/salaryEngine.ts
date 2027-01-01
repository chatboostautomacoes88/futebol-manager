import type { ActiveSponsorContract, Club, Division, PlayerPosition } from '../types/index.ts';

/**
 * Tetos máximos absolutos de salário mensal (R$) por posição (OVR 90+ no auge em clube gigante).
 * Nenhum caminho do jogo pode gerar ou assinar salário acima destes tetos.
 */
export const POSITION_SALARY_CAPS_BRL: Record<PlayerPosition, number> = {
  ATA: 2_000_000,
  MEI: 1_500_000,
  ZAG: 1_000_000,
  LAT: 1_000_000,
  GOL: 800_000,
};

/** Salário mínimo profissional (R$/mês) para atletas da base / jovens em formação */
export const MIN_PLAYER_SALARY_BRL = 12_000;

/** Limite saudável recomendado da folha mensal em relação à receita mensal média (70%) */
export const PAYROLL_WARNING_REVENUE_RATIO = 0.7;
export const PAYROLL_CRITICAL_REVENUE_RATIO = 0.85;
export const PAYROLL_RECOMMENDED_REVENUE_RATIO = 0.6;

/** Fração máxima da receita mensal típica que um único atleta pode consumir num clube */
const MAX_SINGLE_PLAYER_REVENUE_SHARE = 0.11;

export interface BaseSalaryOptions {
  /** Potencial do atleta (modula contratos de jovens promessas) */
  potencial?: number;
  /** Divisão do clube (refina o teto proporcional à receita do clube) */
  divisao?: Division;
  /** Receita mensal típica do clube em R$ (se conhecida, limita o salário à realidade do clube) */
  clubMonthlyRevenueBRL?: number;
  /** Marca contrato de formação / primeiro vínculo profissional vindo da base */
  isYouthContract?: boolean;
  /** Indica contexto de renovação (veteranos em declínio aceitam redução mais acentuada) */
  isRenewal?: boolean;
}

export interface ClubMonthlyRevenueEstimate {
  patrocinioMensal: number;
  cotaTvMensal: number;
  bilheteriaMensal: number;
  receitaMensalTotal: number;
  orcamentoSalarialRecomendado: number;
  limiteAlertaFolha70: number;
  tetoIndividualClube: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function roundSalaryBRL(value: number): number {
  if (value >= 500_000) return Math.round(value / 10_000) * 10_000;
  if (value >= 100_000) return Math.round(value / 5_000) * 5_000;
  if (value >= 30_000) return Math.round(value / 2_000) * 2_000;
  return Math.max(MIN_PLAYER_SALARY_BRL, Math.round(value / 1_000) * 1_000);
}

export function getPositionSalaryCapBRL(posicao: PlayerPosition): number {
  return POSITION_SALARY_CAPS_BRL[posicao] ?? 1_000_000;
}

export function getPositionSalaryCapLabel(posicao: PlayerPosition): string {
  switch (posicao) {
    case 'ATA':
      return 'Atacante (teto R$ 2,0M/mês)';
    case 'MEI':
      return 'Meio-campo (teto R$ 1,5M/mês)';
    case 'ZAG':
      return 'Zagueiro (teto R$ 1,0M/mês)';
    case 'LAT':
      return 'Lateral (teto R$ 1,0M/mês)';
    case 'GOL':
      return 'Goleiro (teto R$ 800 mil/mês)';
  }
}

/**
 * Garante que qualquer salário (gerado, negociado, renovado ou migrado) respeite o teto da posição.
 */
export function clampSalaryToPositionCap(
  salaryBRL: number,
  posicao: PlayerPosition,
  clubMonthlyRevenueBRL?: number
): number {
  const posCap = getPositionSalaryCapBRL(posicao);
  let effectiveCap = posCap;
  if (typeof clubMonthlyRevenueBRL === 'number' && clubMonthlyRevenueBRL > 0) {
    const clubCap = Math.max(
      MIN_PLAYER_SALARY_BRL * 2,
      roundSalaryBRL(clubMonthlyRevenueBRL * MAX_SINGLE_PLAYER_REVENUE_SHARE)
    );
    effectiveCap = Math.min(posCap, clubCap);
  }
  const rounded = roundSalaryBRL(Math.max(MIN_PLAYER_SALARY_BRL, salaryBRL));
  return Math.min(effectiveCap, rounded);
}

/**
 * Cota mensal de direitos de transmissão (TV + streaming + comercial liga) por divisão e reputação.
 * Escala realista do futebol brasileiro:
 * - Série A (rep 66–95): ~R$ 2,2M a R$ 7,5M/mês (R$ 26M a R$ 90M/ano)
 * - Série B (rep 58–76): ~R$ 0,72M a R$ 1,55M/mês (R$ 8,6M a R$ 18,6M/ano)
 */
export function computeClubMonthlyTvRevenueBRL(
  reputacao: number,
  divisao: Division
): number {
  if (divisao === 'A') {
    const norm = clamp((reputacao - 62) / 33, 0, 1);
    const raw = 2_200_000 + Math.pow(norm, 1.45) * 5_300_000;
    return Math.round(raw / 50_000) * 50_000;
  }
  const normB = clamp((reputacao - 58) / 18, 0, 1);
  const rawB = 720_000 + Math.pow(normB, 1.3) * 830_000;
  return Math.round(rawB / 20_000) * 20_000;
}

/**
 * Estimativa rápida de receita mensal típica a partir apenas de reputação e divisão
 * (usada quando não há objeto completo de clube disponível).
 */
export function estimateTypicalClubMonthlyRevenueByRep(
  reputacao: number,
  divisao?: Division
): number {
  const effectiveDiv: Division = divisao ?? (reputacao >= 72 ? 'A' : 'B');
  const norm = clamp((reputacao - 56) / 39, 0, 1);
  const sponsorAnnual =
    (7_500_000 + Math.pow(norm, 1.95) * 114_000_000) * (effectiveDiv === 'A' ? 1.0 : 0.58);
  const patrocinioMensal = Math.round(sponsorAnnual / 12);
  const cotaTvMensal = computeClubMonthlyTvRevenueBRL(reputacao, effectiveDiv);

  // Bilheteria média aproximada conforme porte e divisão
  const estimatedCap =
    effectiveDiv === 'A'
      ? 15_000 + Math.pow(norm, 1.2) * 48_000
      : 9_000 + norm * 16_000;
  const occ = clamp(0.45 + norm * 0.32, 0.32, 0.82);
  const ticket = effectiveDiv === 'A' ? 44 + norm * 36 : 26 + norm * 18;
  const homeGamesPerMonth = effectiveDiv === 'A' ? 2.4 : 2.05;
  const bilheteriaMensal = Math.round(estimatedCap * occ * ticket * 0.72 * homeGamesPerMonth);

  return patrocinioMensal + cotaTvMensal + bilheteriaMensal;
}

/**
 * Estimativa completa de receita mensal típica de um clube (Patrocínio + TV + Bilheteria),
 * orçamento salarial recomendado (60%), faixa de alerta (70%) e teto individual sustentável.
 */
export function estimateClubMonthlyRevenue(
  club: Pick<Club, 'divisao' | 'reputacao' | 'capacidade' | 'estado'>,
  activeSponsor?: ActiveSponsorContract | null,
  avgHomeNetMatchdayBRL?: number
): ClubMonthlyRevenueEstimate {
  const norm = clamp((club.reputacao - 56) / 39, 0, 1);
  const fallbackSponsorAnnual =
    (7_500_000 + Math.pow(norm, 1.95) * 114_000_000) * (club.divisao === 'A' ? 1.0 : 0.58);
  const patrocinioMensal =
    activeSponsor && activeSponsor.valorMensalBRL > 0
      ? activeSponsor.valorMensalBRL
      : Math.round(fallbackSponsorAnnual / 12);

  const cotaTvMensal = computeClubMonthlyTvRevenueBRL(club.reputacao, club.divisao);

  const homeGamesPerMonth = club.divisao === 'A' ? 2.4 : 2.05;
  let bilheteriaMensal: number;
  if (typeof avgHomeNetMatchdayBRL === 'number' && avgHomeNetMatchdayBRL >= 0) {
    bilheteriaMensal = Math.round(avgHomeNetMatchdayBRL * homeGamesPerMonth);
  } else {
    const prestigeFactor = (club.reputacao * 0.62 + Math.max(60, club.reputacao - 6) * 0.38) / 100;
    const occ = clamp(0.28 + prestigeFactor * 0.54, 0.2, 0.92);
    const repNormTicket = clamp((club.reputacao - 58) / 37, 0, 1);
    const ticket = club.divisao === 'A' ? 44 + repNormTicket * 36 : 26 + repNormTicket * 18;
    const avgNet = Math.round(club.capacidade * occ * ticket * 0.72);
    bilheteriaMensal = Math.round(avgNet * homeGamesPerMonth);
  }

  const receitaMensalTotal = patrocinioMensal + cotaTvMensal + bilheteriaMensal;
  const orcamentoSalarialRecomendado = Math.round(
    (receitaMensalTotal * PAYROLL_RECOMMENDED_REVENUE_RATIO) / 50_000
  ) * 50_000;
  const limiteAlertaFolha70 = Math.round(
    (receitaMensalTotal * PAYROLL_WARNING_REVENUE_RATIO) / 50_000
  ) * 50_000;
  const tetoIndividualClube = Math.min(
    POSITION_SALARY_CAPS_BRL.ATA,
    roundSalaryBRL(receitaMensalTotal * MAX_SINGLE_PLAYER_REVENUE_SHARE)
  );

  return {
    patrocinioMensal,
    cotaTvMensal,
    bilheteriaMensal,
    receitaMensalTotal,
    orcamentoSalarialRecomendado,
    limiteAlertaFolha70,
    tetoIndividualClube,
  };
}

/**
 * Curva progressiva de fração do teto da posição em função do Overall (40..99).
 * Referência para Atacante (teto R$ 2,0M, auge 26-31 anos, clube grande):
 * - OVR 70 ≈ 6,2%  (~R$ 125 mil)
 * - OVR 75 ≈ 16,5% (~R$ 330 mil)
 * - OVR 80 ≈ 37,5% (~R$ 750 mil)
 * - OVR 85 ≈ 70,0% (~R$ 1,40M)
 * - OVR 88 ≈ 88,5% (~R$ 1,77M)
 * - OVR 90+ ≈ 97,5%–100% (~R$ 1,95M–2,00M)
 */
const OVR_SALARY_ANCHORS: ReadonlyArray<[number, number]> = [
  [45, 0.005],
  [55, 0.011],
  [60, 0.018],
  [65, 0.032],
  [70, 0.062],
  [75, 0.165],
  [80, 0.375],
  [85, 0.700],
  [88, 0.885],
  [90, 0.975],
  [92, 1.0],
  [99, 1.0],
];

function getOvrCapFraction(overall: number): number {
  const ovr = clamp(overall, 40, 99);
  if (ovr <= OVR_SALARY_ANCHORS[0][0]) return OVR_SALARY_ANCHORS[0][1];
  for (let i = 1; i < OVR_SALARY_ANCHORS.length; i++) {
    const [o1, f1] = OVR_SALARY_ANCHORS[i - 1];
    const [o2, f2] = OVR_SALARY_ANCHORS[i];
    if (ovr <= o2) {
      const t = (ovr - o1) / Math.max(1, o2 - o1);
      // Interpolação levemente convexa para suavidade entre degraus
      const smooth = Math.pow(t, 1.08);
      return f1 + (f2 - f1) * smooth;
    }
  }
  return 1.0;
}

/**
 * Fator etário + potencial:
 * - Formação / sub-18: ~0.30x (primeiro contrato profissional bem abaixo)
 * - 19–20 anos: ~0.46x
 * - 21–22 anos: ~0.68x
 * - 23–25 anos: ~0.88x
 * - Auge (26–31 anos): 1.00x (valor cheio)
 * - Declínio (32–33 anos): ~0.88x (0.82x em renovação)
 * - Veterano (34–35 anos): ~0.74x (0.68x em renovação)
 * - 36+ anos: ~0.60x (0.54x em renovação)
 */
export function getAgePotentialSalaryFactor(
  idade: number,
  overall: number,
  potencial?: number,
  options?: { isYouthContract?: boolean; isRenewal?: boolean }
): number {
  if (options?.isYouthContract) {
    return idade <= 18 ? 0.28 : idade <= 20 ? 0.36 : 0.45;
  }

  let ageFactor: number;
  if (idade <= 18) ageFactor = 0.32;
  else if (idade <= 20) ageFactor = 0.48;
  else if (idade <= 22) ageFactor = 0.68;
  else if (idade <= 25) ageFactor = 0.88;
  else if (idade <= 31) ageFactor = 1.0;
  else if (idade <= 33) ageFactor = options?.isRenewal ? 0.82 : 0.88;
  else if (idade <= 35) ageFactor = options?.isRenewal ? 0.68 : 0.75;
  else ageFactor = options?.isRenewal ? 0.54 : 0.62;

  // Potencial modula discretamente dentro da faixa etária sem furar a regra de formação
  if (typeof potencial === 'number' && idade <= 24) {
    const gap = Math.max(0, potencial - overall);
    if (idade <= 20) {
      // Promessa jovem com gap alto ainda está em formação — mantém salário contido
      ageFactor *= gap >= 10 ? 0.92 : 0.96;
    } else if (overall >= 76 && gap >= 6) {
      // Jovem já provado em ascensão (21–24) ganha um pequeno prêmio dentro da faixa
      ageFactor *= 1.05;
    }
  }

  return clamp(ageFactor, 0.25, 1.02);
}

/**
 * Fator de reputação do clube (0.48 a 1.00):
 * Clube pequeno não paga teto da posição nem para craque.
 */
export function getClubReputationSalaryFactor(clubReputation: number): number {
  const norm = clamp((clubReputation - 58) / 36, 0, 1);
  return 0.48 + Math.pow(norm, 1.05) * 0.52;
}

/**
 * FUNÇÃO ÚNICA DE SALÁRIO-BASE DO JOGO.
 * Recebe posição, OVR, idade e reputação do clube (+ opções de potencial/receita)
 * e devolve o salário mensal (R$) garantidamente dentro do teto da posição e da realidade do clube.
 */
export function calculateBaseMonthlySalary(
  posicao: PlayerPosition,
  overall: number,
  idade: number,
  clubReputation: number,
  options?: BaseSalaryOptions
): number {
  const posCap = getPositionSalaryCapBRL(posicao);
  const ovrFraction = getOvrCapFraction(overall);
  const ageFactor = getAgePotentialSalaryFactor(idade, overall, options?.potencial, {
    isYouthContract: options?.isYouthContract,
    isRenewal: options?.isRenewal,
  });
  const repFactor = getClubReputationSalaryFactor(clubReputation);

  const rawSalary = posCap * ovrFraction * ageFactor * repFactor;

  const clubRevenueRef =
    options?.clubMonthlyRevenueBRL ??
    estimateTypicalClubMonthlyRevenueByRep(clubReputation, options?.divisao);

  return clampSalaryToPositionCap(rawSalary, posicao, clubRevenueRef);
}

/**
 * Calcula valor de mercado coerente com a nova escala salarial, posição, OVR, idade e potencial.
 */
export function calculateCoherentMarketValue(
  overall: number,
  idade: number,
  potencial: number,
  posicao: PlayerPosition = 'MEI'
): number {
  const posMultiplier: Record<PlayerPosition, number> = {
    ATA: 1.16,
    MEI: 1.05,
    LAT: 0.92,
    ZAG: 0.90,
    GOL: 0.78,
  };

  // Ancorado na curva de qualidade do atleta (proporcional à nova escala salarial)
  const ovrFrac = getOvrCapFraction(overall);
  let baseValue = (300_000 + ovrFrac * 86_000_000) * (posMultiplier[posicao] ?? 1.0);

  // Fator etário (pico de valor entre 20 e 26 anos, prêmio de revenda para joias sub-21)
  let ageFactor = 1.0;
  if (idade <= 19) ageFactor = 1.18 + Math.max(0, potencial - overall) * 0.032;
  else if (idade <= 22) ageFactor = 1.24 + Math.max(0, potencial - overall) * 0.025;
  else if (idade <= 26) ageFactor = 1.15;
  else if (idade <= 29) ageFactor = 0.96;
  else if (idade <= 32) ageFactor = 0.62;
  else if (idade <= 34) ageFactor = 0.36;
  else ageFactor = 0.22;

  const raw = baseValue * ageFactor;
  if (raw >= 10_000_000) return Math.round(raw / 250_000) * 250_000;
  if (raw >= 2_000_000) return Math.round(raw / 100_000) * 100_000;
  return Math.max(200_000, Math.round(raw / 50_000) * 50_000);
}
