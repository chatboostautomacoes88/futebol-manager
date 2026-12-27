import {
  ActiveSponsorContract,
  CareerSave,
  Club,
  FinancialTransaction,
  GameDifficulty,
  NewsItem,
  SponsorOffer,
  SponsorshipSector,
} from '../types';
import { formatCurrencyBRL } from './formatters';

export const MIN_SPONSOR_ANNUAL_BRL = 30_000_000;
export const MAX_SPONSOR_ANNUAL_BRL = 300_000_000;

interface SponsorBrandTemplate {
  empresa: string;
  sigla: string;
  setor: SponsorshipSector;
  setorLabel: string;
  corMarca: string;
  descricao: string;
  /** Fator de agressividade financeira da marca (0.88 - 1.18) */
  poderFinanceiro: number;
  /** Reputação mínima para interesse preferencial */
  repPreferida: number;
}

const SPONSOR_CATALOG: SponsorBrandTemplate[] = [
  // Inteligência Artificial & Cloud
  {
    empresa: 'NeuroCore AI',
    sigla: 'NC',
    setor: 'INTELIGENCIA_ARTIFICIAL',
    setorLabel: 'Inteligência Artificial',
    corMarca: '#38BDF8',
    descricao: 'Gigante de modelos generativos e computação em nuvem interessada em projeção global.',
    poderFinanceiro: 1.15,
    repPreferida: 76,
  },
  {
    empresa: 'SynthMind Labs',
    sigla: 'SM',
    setor: 'INTELIGENCIA_ARTIFICIAL',
    setorLabel: 'Inteligência Artificial',
    corMarca: '#818CF8',
    descricao: 'Laboratório internacional de IA aplicada à análise esportiva e automação corporativa.',
    poderFinanceiro: 1.08,
    repPreferida: 68,
  },
  {
    empresa: 'VertexIA Brasil',
    sigla: 'VX',
    setor: 'INTELIGENCIA_ARTIFICIAL',
    setorLabel: 'Inteligência Artificial',
    corMarca: '#22D3EE',
    descricao: 'Plataforma latino-americana de agentes autônomos e dados em tempo real.',
    poderFinanceiro: 0.98,
    repPreferida: 60,
  },
  {
    empresa: 'Aether Intelligence',
    sigla: 'AE',
    setor: 'INTELIGENCIA_ARTIFICIAL',
    setorLabel: 'Inteligência Artificial',
    corMarca: '#A78BFA',
    descricao: 'Multinacional de chips neurais e infraestrutura de inteligência artificial.',
    poderFinanceiro: 1.18,
    repPreferida: 82,
  },

  // Casas de Apostas
  {
    empresa: 'BetBrasil Prime',
    sigla: 'BP',
    setor: 'CASA_APOSTAS',
    setorLabel: 'Casa de Apostas',
    corMarca: '#10B981',
    descricao: 'Líder em apostas esportivas no Brasil com forte investimento em patrocínio master.',
    poderFinanceiro: 1.16,
    repPreferida: 72,
  },
  {
    empresa: 'SuperOdd 365',
    sigla: 'SO',
    setor: 'CASA_APOSTAS',
    setorLabel: 'Casa de Apostas',
    corMarca: '#F59E0B',
    descricao: 'Operadora europeia em rápida expansão no futebol sul-americano.',
    poderFinanceiro: 1.12,
    repPreferida: 68,
  },
  {
    empresa: 'GolMaster Bet',
    sigla: 'GM',
    setor: 'CASA_APOSTAS',
    setorLabel: 'Casa de Apostas',
    corMarca: '#34D399',
    descricao: 'Casa de apostas focada em clubes de grande torcida e ativações em dia de jogo.',
    poderFinanceiro: 1.04,
    repPreferida: 58,
  },
  {
    empresa: 'ArenaPlay Bet',
    sigla: 'AP',
    setor: 'CASA_APOSTAS',
    setorLabel: 'Casa de Apostas',
    corMarca: '#FB923C',
    descricao: 'Grupo internacional de entretenimento esportivo com contratos de alto fluxo.',
    poderFinanceiro: 1.09,
    repPreferida: 64,
  },

  // Multinacionais & Indústria Tech
  {
    empresa: 'Hyperion Global Tech',
    sigla: 'HG',
    setor: 'MULTINACIONAL',
    setorLabel: 'Multinacional Tech',
    corMarca: '#60A5FA',
    descricao: 'Conglomerado global de eletrônicos, semicondutores e dispositivos conectados.',
    poderFinanceiro: 1.14,
    repPreferida: 78,
  },
  {
    empresa: 'Krono Semiconductors',
    sigla: 'KS',
    setor: 'MULTINACIONAL',
    setorLabel: 'Multinacional Industrial',
    corMarca: '#94A3B8',
    descricao: 'Fabricante multinacional asiática de processadores e componentes de alta precisão.',
    poderFinanceiro: 1.06,
    repPreferida: 70,
  },
  {
    empresa: 'Atlas Global Corp',
    sigla: 'AG',
    setor: 'MULTINACIONAL',
    setorLabel: 'Multinacional',
    corMarca: '#38BDF8',
    descricao: 'Grupo diversificado de logística, infraestrutura e tecnologia corporativa.',
    poderFinanceiro: 0.96,
    repPreferida: 56,
  },

  // Finanças & Fintechs
  {
    empresa: 'Banco Atlântico',
    sigla: 'BA',
    setor: 'FINANCAS_FINTECH',
    setorLabel: 'Banco & Finanças',
    corMarca: '#3B82F6',
    descricao: 'Instituição financeira sólida com tradição em parcerias esportivas de longo prazo.',
    poderFinanceiro: 1.1,
    repPreferida: 74,
  },
  {
    empresa: 'VeloPay Digital',
    sigla: 'VP',
    setor: 'FINANCAS_FINTECH',
    setorLabel: 'Fintech',
    corMarca: '#2DD4BF',
    descricao: 'Fintech de pagamentos instantâneos e conta global com forte apelo jovem.',
    poderFinanceiro: 1.0,
    repPreferida: 60,
  },

  // Automotivo & Aviação
  {
    empresa: 'AeroSul Airways',
    sigla: 'AS',
    setor: 'AUTOMOTIVO_AVIACAO',
    setorLabel: 'Aviação Internacional',
    corMarca: '#F43F5E',
    descricao: 'Companhia aérea internacional parceira de grandes delegações sul-americanas.',
    poderFinanceiro: 1.13,
    repPreferida: 78,
  },
  {
    empresa: 'OmniMotors EV',
    sigla: 'OM',
    setor: 'AUTOMOTIVO_AVIACAO',
    setorLabel: 'Automotivo Elétrico',
    corMarca: '#E2E8F0',
    descricao: 'Montadora multinacional de veículos elétricos expandindo fábricas no Brasil.',
    poderFinanceiro: 1.08,
    repPreferida: 70,
  },

  // Energia & Telecom
  {
    empresa: 'NovaGrid Energy',
    sigla: 'NG',
    setor: 'ENERGIA_TELECOM',
    setorLabel: 'Energia Renovável',
    corMarca: '#4ADE80',
    descricao: 'Multinacional de energia limpa e mobilidade sustentável presente em 30 países.',
    poderFinanceiro: 1.02,
    repPreferida: 62,
  },
  {
    empresa: 'GlobalSky 5G',
    sigla: 'GS',
    setor: 'ENERGIA_TELECOM',
    setorLabel: 'Telecomunicações',
    corMarca: '#0EA5E9',
    descricao: 'Operadora multinacional de fibra óptica, telefonia 5G e streaming esportivo.',
    poderFinanceiro: 1.05,
    repPreferida: 66,
  },

  // Consumo & Varejo
  {
    empresa: 'Apex E-Commerce',
    sigla: 'AX',
    setor: 'CONSUMO_VAREJO',
    setorLabel: 'Varejo Digital',
    corMarca: '#FBBF24',
    descricao: 'Marketplace nacional de entregas rápidas com grande presença em transmissões.',
    poderFinanceiro: 0.99,
    repPreferida: 58,
  },
  {
    empresa: 'BioForce Nutrition',
    sigla: 'BF',
    setor: 'CONSUMO_VAREJO',
    setorLabel: 'Nutrição Esportiva',
    corMarca: '#FB7185',
    descricao: 'Marca global de suplementação e bebidas esportivas de alta performance.',
    poderFinanceiro: 0.92,
    repPreferida: 55,
  },
];

function roundMillion(value: number): number {
  const clamped = Math.max(MIN_SPONSOR_ANNUAL_BRL, Math.min(MAX_SPONSOR_ANNUAL_BRL, value));
  return Math.round(clamped / 1_000_000) * 1_000_000;
}

function roundHalfMillion(value: number): number {
  if (value <= 0) return 0;
  return Math.max(500_000, Math.round(value / 500_000) * 500_000);
}

function addDaysISO(dateISO: string, days: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Calcula o valor base anual (R$ 30M a R$ 300M) de patrocínio master conforme reputação e divisão.
 */
export function computeClubBaseSponsorAnnualBRL(
  reputacao: number,
  divisao: 'A' | 'B',
  difficulty: GameDifficulty = 'FACIL'
): number {
  // Normaliza reputação típica do jogo (55 a 95) para curva realista 0..1
  const norm = Math.max(0, Math.min(1, (reputacao - 54) / 38));
  // Curva quadrática suave: clubes médios ~60-120M, gigantes (rep 86-94) chegam a 230-290M+
  const curve = Math.pow(norm, 1.48);
  const divisionBoost = divisao === 'A' ? 1.0 : 0.78;
  const diffFactor = difficulty === 'DIFICIL' ? 0.92 : 1.04;

  const raw =
    (MIN_SPONSOR_ANNUAL_BRL + curve * (MAX_SPONSOR_ANNUAL_BRL - MIN_SPONSOR_ANNUAL_BRL) * 0.92) *
    divisionBoost *
    diffFactor;

  return roundMillion(raw);
}

function buildSponsorOfferFromBrand(
  brand: SponsorBrandTemplate,
  club: Pick<Club, 'id' | 'reputacao' | 'divisao'>,
  perfil: SponsorOffer['perfilContrato'],
  difficulty: GameDifficulty,
  seedOffset: number,
  currentDate?: string
): SponsorOffer {
  const baseAnnual = computeClubBaseSponsorAnnualBRL(club.reputacao, club.divisao, difficulty);
  const jitter = 0.94 + ((hashSeed(`${club.id}-${brand.empresa}-${seedOffset}`) % 13) / 100); // 0.94..1.06

  let duracaoAnos: 1 | 2 | 3 = 2;
  let annualMult = 1.0;
  let luvasRatio = 0.08;
  let bonusRatio = 0.14;
  let penaltyRate = 0.28;

  if (perfil === 'CURTO_AGRESSIVO') {
    duracaoAnos = 1;
    annualMult = 1.08;
    luvasRatio = 0.05;
    bonusRatio = 0.1;
    penaltyRate = 0.22;
  } else if (perfil === 'EQUILIBRADO') {
    duracaoAnos = 2;
    annualMult = 1.01;
    luvasRatio = 0.08;
    bonusRatio = 0.14;
    penaltyRate = 0.27;
  } else if (perfil === 'LONGO_ESTAVEL') {
    duracaoAnos = 3;
    annualMult = 0.96;
    luvasRatio = 0.1;
    bonusRatio = 0.18;
    penaltyRate = 0.32;
  } else {
    // BONUS_PERFORMANCE
    duracaoAnos = 2;
    annualMult = 0.92;
    luvasRatio = 0.14;
    bonusRatio = 0.28;
    penaltyRate = 0.24;
  }

  const valorAnualBRL = roundMillion(baseAnnual * brand.poderFinanceiro * annualMult * jitter);
  const valorMensalBRL = Math.round(valorAnualBRL / 12);
  const luvasAssinaturaBRL = roundHalfMillion(valorAnualBRL * luvasRatio);
  const bonusTituloBRL = roundHalfMillion(valorAnualBRL * bonusRatio);
  const multaRescisoriaBRL = roundHalfMillion(valorAnualBRL * duracaoAnos * penaltyRate);

  return {
    id: `spon-${club.id}-${brand.sigla.toLowerCase()}-${seedOffset}`,
    empresa: brand.empresa,
    sigla: brand.sigla,
    setor: brand.setor,
    setorLabel: brand.setorLabel,
    corMarca: brand.corMarca,
    descricao: brand.descricao,
    valorAnualBRL,
    valorMensalBRL,
    luvasAssinaturaBRL,
    bonusTituloBRL,
    duracaoAnos,
    multaRescisoriaBRL,
    perfilContrato: perfil,
    recebidaEm: currentDate,
    expiraEm: currentDate ? addDaysISO(currentDate, 45) : undefined,
  };
}

/**
 * Gera exatamente 4 opções distintas de patrocinadores (sempre setores variados:
 * IA, Casa de Apostas, Multinacional e Finanças/Aviação/Energia/Varejo)
 * para o treinador escolher ao iniciar uma nova carreira.
 */
export function generateInitialSponsorOffers(
  club: Pick<Club, 'id' | 'reputacao' | 'divisao'>,
  difficulty: GameDifficulty = 'FACIL'
): SponsorOffer[] {
  const seed = hashSeed(`${club.id}-${club.reputacao}-${difficulty}`);

  const pickBySectors = (sectors: SponsorshipSector[], salt: number): SponsorBrandTemplate => {
    const pool = SPONSOR_CATALOG.filter((b) => sectors.includes(b.setor));
    // Prefere marcas compatíveis com a reputação do clube
    const sorted = [...pool].sort((a, b) => {
      const diffA = Math.abs(club.reputacao - a.repPreferida);
      const diffB = Math.abs(club.reputacao - b.repPreferida);
      return diffA - diffB;
    });
    const topSlice = sorted.slice(0, Math.min(3, sorted.length));
    return topSlice[(seed + salt) % topSlice.length] ?? pool[0];
  };

  const brandAI = pickBySectors(['INTELIGENCIA_ARTIFICIAL'], 1);
  const brandBet = pickBySectors(['CASA_APOSTAS'], 2);
  const brandMulti = pickBySectors(['MULTINACIONAL'], 3);
  const brandOther = pickBySectors(
    ['FINANCAS_FINTECH', 'AUTOMOTIVO_AVIACAO', 'ENERGIA_TELECOM', 'CONSUMO_VAREJO'],
    4
  );

  const profiles: SponsorOffer['perfilContrato'][] = [
    'CURTO_AGRESSIVO',
    'EQUILIBRADO',
    'LONGO_ESTAVEL',
    'BONUS_PERFORMANCE',
  ];

  const chosen = [brandAI, brandBet, brandMulti, brandOther];
  return chosen
    .map((brand, idx) =>
      buildSponsorOfferFromBrand(
        brand,
        club,
        profiles[(idx + (seed % 4)) % profiles.length],
        difficulty,
        idx + 1
      )
    )
    .sort((a, b) => b.valorAnualBRL - a.valorAnualBRL);
}

/**
 * Calcula a multa rescisória atual proporcional ao tempo restante do contrato ativo.
 * Se o contrato já está vencido (anoFim < anoAtual), a multa é zero.
 */
export function calculateSponsorBreakFee(
  contract: ActiveSponsorContract | null | undefined,
  currentDateISO: string
): number {
  if (!contract) return 0;
  const [yStr, mStr] = currentDateISO.split('-');
  const currentYear = Number(yStr) || contract.anoInicio;
  const currentMonth = Number(mStr) || 1;

  if (currentYear > contract.anoFim) return 0;

  const remainingMonths = Math.max(
    1,
    (contract.anoFim - currentYear) * 12 + (12 - currentMonth + 1)
  );
  const totalMonths = Math.max(12, contract.duracaoAnos * 12);
  const remainingRatio = Math.min(1, remainingMonths / totalMonths);
  const rawFee = contract.multaRescisoriaBaseBRL * Math.max(0.25, remainingRatio);
  return roundHalfMillion(rawFee);
}

export function isSponsorContractExpired(
  contract: ActiveSponsorContract | null | undefined,
  currentYear: number
): boolean {
  if (!contract) return true;
  return currentYear > contract.anoFim;
}

export function canRenewActiveSponsor(
  contract: ActiveSponsorContract | null | undefined,
  currentYear: number
): boolean {
  if (!contract) return false;
  return currentYear >= contract.anoFim;
}

/**
 * Monta uma proposta de renovação do patrocinador atual ajustada à reputação vigente do clube.
 */
export function buildActiveSponsorRenewalOffer(
  contract: ActiveSponsorContract,
  club: Club,
  currentDateISO: string,
  difficulty: GameDifficulty = 'FACIL'
): SponsorOffer {
  const marketBase = computeClubBaseSponsorAnnualBRL(club.reputacao, club.divisao, difficulty);
  const targetAnnual = roundMillion(
    Math.max(contract.valorAnualBRL * 1.07, (contract.valorAnualBRL + marketBase) * 0.54)
  );
  const duracaoAnos: 1 | 2 | 3 = 2;
  const luvasAssinaturaBRL = roundHalfMillion(targetAnnual * 0.08);
  const bonusTituloBRL = roundHalfMillion(targetAnnual * 0.16);
  const multaRescisoriaBRL = roundHalfMillion(targetAnnual * duracaoAnos * 0.25);

  return {
    id: `spon-renew-${contract.sigla.toLowerCase()}-${Date.now()}`,
    empresa: contract.empresa,
    sigla: contract.sigla,
    setor: contract.setor,
    setorLabel: contract.setorLabel,
    corMarca: contract.corMarca,
    descricao: `Proposta oficial de renovação da ${contract.empresa} valorizando a parceria com o ${club.nome}.`,
    valorAnualBRL: targetAnnual,
    valorMensalBRL: Math.round(targetAnnual / 12),
    luvasAssinaturaBRL,
    bonusTituloBRL,
    duracaoAnos,
    multaRescisoriaBRL,
    perfilContrato: 'EQUILIBRADO',
    recebidaEm: currentDateISO,
    expiraEm: addDaysISO(currentDateISO, 60),
    ehRenovacao: true,
  };
}

/**
 * Cria o contrato ativo a partir de uma oferta escolhida.
 */
export function activateSponsorOffer(
  offer: SponsorOffer,
  seasonYear: number,
  currentDateISO: string
): ActiveSponsorContract {
  const monthKey = currentDateISO.slice(0, 7);
  return {
    id: `active-${offer.id}-${Date.now()}`,
    empresa: offer.empresa,
    sigla: offer.sigla,
    setor: offer.setor,
    setorLabel: offer.setorLabel,
    corMarca: offer.corMarca,
    descricao: offer.descricao,
    valorAnualBRL: offer.valorAnualBRL,
    valorMensalBRL: offer.valorMensalBRL,
    luvasAssinaturaBRL: offer.luvasAssinaturaBRL,
    bonusTituloBRL: offer.bonusTituloBRL,
    duracaoAnos: offer.duracaoAnos,
    anoInicio: seasonYear,
    anoFim: seasonYear + offer.duracaoAnos - 1,
    assinadoEm: currentDateISO,
    multaRescisoriaBaseBRL: offer.multaRescisoriaBRL,
    ultimoMesPago: monthKey,
    totalRecebidoBRL: offer.luvasAssinaturaBRL + offer.valorMensalBRL,
  };
}

/**
 * Gera novas propostas competitivas de patrocínio durante a carreira (ex: para troca/quebra de contrato
 * ou quando o contrato atual está perto do fim).
 */
export function generateMarketSponsorOffers(
  club: Club,
  activeContract: ActiveSponsorContract | null | undefined,
  existingOffers: SponsorOffer[],
  currentDateISO: string,
  difficulty: GameDifficulty = 'FACIL',
  count = 3
): SponsorOffer[] {
  const excludedNames = new Set<string>();
  if (activeContract) excludedNames.add(activeContract.empresa);
  for (const o of existingOffers) excludedNames.add(o.empresa);

  const candidates = SPONSOR_CATALOG.filter((b) => !excludedNames.has(b.empresa));
  if (candidates.length === 0) return [];

  // Embaralha com leve preferência por marcas de alto poder financeiro / reputação compatível
  const ranked = [...candidates]
    .map((brand) => ({
      brand,
      score:
        brand.poderFinanceiro * 25 -
        Math.abs(club.reputacao - brand.repPreferida) * 0.4 +
        Math.random() * 16,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, count);

  const profiles: SponsorOffer['perfilContrato'][] = [
    'CURTO_AGRESSIVO',
    'EQUILIBRADO',
    'LONGO_ESTAVEL',
    'BONUS_PERFORMANCE',
  ];

  return ranked.map((item, idx) => {
    const perfil = profiles[Math.floor(Math.random() * profiles.length)];
    const offer = buildSponsorOfferFromBrand(
      item.brand,
      club,
      perfil,
      difficulty,
      Date.now() + idx * 31,
      currentDateISO
    );

    // Se já existe um contrato ativo, dá chance real de aparecer proposta mais lucrativa (para justificar quebra)
    if (activeContract && idx === 0 && activeContract.valorAnualBRL < MAX_SPONSOR_ANNUAL_BRL - 5_000_000) {
      const boosted = roundMillion(
        Math.max(
          offer.valorAnualBRL,
          activeContract.valorAnualBRL * (1.1 + Math.random() * 0.16)
        )
      );
      if (boosted > offer.valorAnualBRL) {
        return {
          ...offer,
          valorAnualBRL: boosted,
          valorMensalBRL: Math.round(boosted / 12),
          luvasAssinaturaBRL: roundHalfMillion(boosted * 0.1),
          bonusTituloBRL: roundHalfMillion(boosted * 0.16),
          multaRescisoriaBRL: roundHalfMillion(boosted * offer.duracaoAnos * 0.26),
        };
      }
    }

    return offer;
  });
}

/**
 * Executa o ciclo de patrocínio ao avançar datas:
 * - Credita a parcela mensal quando vira o mês (sem duplicidade)
 * - Remove ofertas expiradas
 * - Gera espontaneamente novas propostas atraentes ao longo da temporada
 */
export function processSponsorshipTick(career: CareerSave, currentDateISO: string): CareerSave {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) return career;

  const currentMonthKey = currentDateISO.slice(0, 7);
  const currentYear = career.temporada.ano;
  let active = career.patrocinioAtivo ?? null;
  let budgetDelta = 0;
  const newTransactions: FinancialTransaction[] = [];
  const newNews: NewsItem[] = [];

  // 1. Pagamento mensal automático se o contrato estiver vigente
  if (
    active &&
    currentYear <= active.anoFim &&
    active.ultimoMesPago !== currentMonthKey
  ) {
    const monthlyPay = active.valorMensalBRL;
    budgetDelta += monthlyPay;
    active = {
      ...active,
      ultimoMesPago: currentMonthKey,
      totalRecebidoBRL: active.totalRecebidoBRL + monthlyPay,
    };
    newTransactions.push({
      id: `tx-spon-${currentMonthKey}-${Date.now()}`,
      data: currentDateISO,
      descricao: `Parcela mensal Patrocínio Master — ${active.empresa}`,
      categoria: 'PATROCINIO',
      valor: monthlyPay,
    });
  }

  // 2. Limpa ofertas expiradas
  const existingOffers = (career.ofertasPatrocinio ?? []).filter(
    (o) => !o.expiraEm || o.expiraEm >= currentDateISO
  );

  // 3. Gera novas propostas espontâneas quando vira o mês (ou se não houver nenhuma e contrato vencido)
  const monthChanged =
    career.temporada.dataAtual.slice(0, 7) !== currentMonthKey ||
    newTransactions.length > 0;
  let nextOffers = existingOffers;

  const needsOffers =
    (!active || isSponsorContractExpired(active, currentYear)) && existingOffers.length < 3;
  const spontaneousOfferChance = monthChanged && existingOffers.length < 3 && Math.random() < 0.45;

  if (needsOffers || spontaneousOfferChance) {
    const toGenerate = needsOffers ? Math.max(1, 3 - existingOffers.length) : 1;
    const fresh = generateMarketSponsorOffers(
      userClub,
      active,
      existingOffers,
      currentDateISO,
      career.dificuldade ?? 'FACIL',
      toGenerate
    );
    if (fresh.length > 0) {
      nextOffers = [...fresh, ...existingOffers].slice(0, 4);
      const top = fresh[0];
      const isBetter = active ? top.valorAnualBRL > active.valorAnualBRL : true;
      if (isBetter) {
        newNews.push({
          id: `news-spon-offer-${top.id}`,
          data: currentDateISO,
          titulo: `${top.empresa} oferece patrocínio de ${formatCurrencyBRL(top.valorAnualBRL, true)}/ano`,
          resumo: `Proposta de ${top.setorLabel} por ${top.duracaoAnos} ano(s)${
            active
              ? ` (supera o contrato atual com ${active.empresa}). Confira em Finanças para avaliar quebra ou troca.`
              : `. Confira em Finanças para assinar.`
          }`,
          tipo: 'PATROCINIO',
          clubId: userClub.id,
          valor: top.valorAnualBRL,
        });
      }
    }
  }

  if (
    budgetDelta === 0 &&
    newTransactions.length === 0 &&
    newNews.length === 0 &&
    nextOffers.length === (career.ofertasPatrocinio ?? []).length &&
    active === (career.patrocinioAtivo ?? null)
  ) {
    return career;
  }

  return {
    ...career,
    clubes:
      budgetDelta !== 0
        ? career.clubes.map((c) =>
            c.id === userClub.id ? { ...c, orcamentoAtual: c.orcamentoAtual + budgetDelta } : c
          )
        : career.clubes,
    patrocinioAtivo: active,
    ofertasPatrocinio: nextOffers,
    financasHistorico:
      newTransactions.length > 0
        ? [...career.financasHistorico, ...newTransactions]
        : career.financasHistorico,
    noticias: newNews.length > 0 ? [...newNews, ...(career.noticias ?? [])].slice(0, 40) : career.noticias,
  };
}
