import type {
  ActiveSponsorContract,
  CareerSave,
  Club,
  FinancialTransaction,
  GameDifficulty,
  NewsItem,
  SponsorOffer,
  SponsorshipSector,
} from '../types/index.ts';
import { formatCurrencyBRL } from './formatters.ts';
import { getMonthKey, getNextMonthKey } from './financeEngine.ts';
import { upsertNewsItems } from './newsFeed.ts';

export const MIN_SPONSOR_ANNUAL_BRL = 4_000_000;
export const MAX_SPONSOR_ANNUAL_BRL = 150_000_000;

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

function roundSponsorAnnual(value: number): number {
  const clamped = Math.max(MIN_SPONSOR_ANNUAL_BRL, Math.min(MAX_SPONSOR_ANNUAL_BRL, value));
  if (clamped >= 20_000_000) return Math.round(clamped / 1_000_000) * 1_000_000;
  if (clamped >= 10_000_000) return Math.round(clamped / 500_000) * 500_000;
  return Math.round(clamped / 250_000) * 250_000;
}

function roundSponsorChunk(value: number): number {
  if (value <= 0) return 0;
  if (value >= 5_000_000) return Math.round(value / 500_000) * 500_000;
  if (value >= 1_000_000) return Math.round(value / 100_000) * 100_000;
  return Math.max(100_000, Math.round(value / 50_000) * 50_000);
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
 * Calcula multiplicador de desempenho esportivo (0.82 a 1.22) com base na campanha atual
 * (posição na tabela da liga, aproveitamento e títulos recentes na carreira).
 */
export function computeClubSponsorPerformanceMultiplier(
  career: CareerSave | undefined,
  club: Pick<Club, 'id' | 'divisao'>
): number {
  if (!career) return 1.0;

  let mult = 1.0;
  const leagueComp = career.temporada.competicoes.find(
    (c) => c.tipo === 'LEAGUE' && c.divisao === club.divisao
  );
  const table = leagueComp ? career.temporada.classificacoes[leagueComp.id] ?? [] : [];
  const row = table.find((r) => r.clubId === club.id);

  if (row && row.jogos >= 3) {
    if (row.posicao === 1) mult += 0.11;
    else if (row.posicao <= 4) mult += 0.07;
    else if (row.posicao <= 6) mult += 0.03;
    else if (row.posicao >= 17) mult -= 0.12;
    else if (row.posicao >= 14) mult -= 0.05;

    if (row.aproveitamento >= 68) mult += 0.04;
    else if (row.aproveitamento <= 33) mult -= 0.04;
  }

  // Bônus por títulos conquistados na temporada atual ou última temporada
  const wonCurrentTitle = career.temporada.competicoes.some((c) => c.campeaoClubId === club.id);
  if (wonCurrentTitle) mult += 0.07;

  const lastHistory = career.historicoTemporadas?.[career.historicoTemporadas.length - 1];
  if (lastHistory) {
    if (
      lastHistory.campeaoLibertadoresId === club.id ||
      lastHistory.campeaoSerieAId === club.id ||
      lastHistory.campeaoCopaBrasilId === club.id
    ) {
      mult += 0.06;
    }
  }

  return Math.max(0.82, Math.min(1.22, mult));
}

/**
 * Calcula o valor base anual (R$ 4M a R$ 150M) de patrocínio master conforme reputação, divisão e desempenho.
 * Escala plausível do futebol brasileiro (2025/2026):
 * - Série B (rep 60–73): ~R$ 5M a R$ 18M/ano
 * - Série A menor/médio (rep 70–82): ~R$ 18M a R$ 55M/ano
 * - Grande Série A (rep 83–88): ~R$ 55M a R$ 88M/ano
 * - Gigante Série A (rep 89–95): ~R$ 90M a R$ 125M/ano (até R$ 150M com campanha campeã)
 */
export function computeClubBaseSponsorAnnualBRL(
  reputacao: number,
  divisao: 'A' | 'B',
  difficulty: GameDifficulty = 'FACIL',
  performanceMultiplier = 1.0
): number {
  const norm = Math.max(0, Math.min(1, (reputacao - 56) / 39));
  const curve = Math.pow(norm, 1.95);
  const divisionBoost = divisao === 'A' ? 1.0 : 0.58;
  const diffFactor = difficulty === 'DIFICIL' ? 0.92 : 1.02;

  const raw =
    (7_500_000 + curve * 114_000_000) * divisionBoost * diffFactor * performanceMultiplier;

  return roundSponsorAnnual(raw);
}

function buildSponsorOfferFromBrand(
  brand: SponsorBrandTemplate,
  club: Pick<Club, 'id' | 'reputacao' | 'divisao'>,
  perfil: SponsorOffer['perfilContrato'],
  difficulty: GameDifficulty,
  seedOffset: number,
  currentDate?: string,
  performanceMultiplier = 1.0
): SponsorOffer {
  const baseAnnual = computeClubBaseSponsorAnnualBRL(
    club.reputacao,
    club.divisao,
    difficulty,
    performanceMultiplier
  );
  const jitter = 0.94 + ((hashSeed(`${club.id}-${brand.empresa}-${seedOffset}`) % 13) / 100); // 0.94..1.06

  let duracaoAnos: 1 | 2 | 3 = 2;
  let annualMult = 1.0;
  let luvasRatio = 0.08;
  let bonusRatio = 0.14;
  let penaltyRate = 0.28;

  if (perfil === 'CURTO_AGRESSIVO') {
    duracaoAnos = 1;
    annualMult = 1.06;
    luvasRatio = 0.04;
    bonusRatio = 0.09;
    penaltyRate = 0.22;
  } else if (perfil === 'EQUILIBRADO') {
    duracaoAnos = 2;
    annualMult = 1.0;
    luvasRatio = 0.06;
    bonusRatio = 0.12;
    penaltyRate = 0.27;
  } else if (perfil === 'LONGO_ESTAVEL') {
    duracaoAnos = 3;
    annualMult = 0.95;
    luvasRatio = 0.07;
    bonusRatio = 0.15;
    penaltyRate = 0.32;
  } else {
    // BONUS_PERFORMANCE
    duracaoAnos = 2;
    annualMult = 0.92;
    luvasRatio = 0.08;
    bonusRatio = 0.22;
    penaltyRate = 0.24;
  }

  const valorAnualBRL = roundSponsorAnnual(baseAnnual * brand.poderFinanceiro * annualMult * jitter);
  const valorMensalBRL = Math.round(valorAnualBRL / 12);
  const luvasAssinaturaBRL = roundSponsorChunk(valorAnualBRL * luvasRatio);
  const bonusTituloBRL = roundSponsorChunk(valorAnualBRL * bonusRatio);
  const multaRescisoriaBRL = roundSponsorChunk(valorAnualBRL * duracaoAnos * penaltyRate);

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
  return roundSponsorChunk(rawFee);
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
 * Monta uma proposta de renovação do patrocinador atual ajustada à reputação e desempenho vigentes do clube.
 */
export function buildActiveSponsorRenewalOffer(
  contract: ActiveSponsorContract,
  club: Club,
  currentDateISO: string,
  difficulty: GameDifficulty = 'FACIL',
  career?: CareerSave
): SponsorOffer {
  const perfMult = computeClubSponsorPerformanceMultiplier(career, club);
  const marketBase = computeClubBaseSponsorAnnualBRL(
    club.reputacao,
    club.divisao,
    difficulty,
    perfMult
  );
  // Evita perpetuar contratos legados inflados: converge gradualmente para o valor real de mercado/desempenho
  const blended = marketBase * 0.65 + Math.min(contract.valorAnualBRL, marketBase * 1.15) * 0.35;
  const targetAnnual = roundSponsorAnnual(blended * (perfMult >= 1.05 ? 1.05 : 1.0));
  const duracaoAnos: 1 | 2 | 3 = 2;
  const luvasAssinaturaBRL = roundSponsorChunk(targetAnnual * 0.06);
  const bonusTituloBRL = roundSponsorChunk(targetAnnual * 0.14);
  const multaRescisoriaBRL = roundSponsorChunk(targetAnnual * duracaoAnos * 0.25);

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
  count = 3,
  career?: CareerSave
): SponsorOffer[] {
  const excludedNames = new Set<string>();
  if (activeContract) excludedNames.add(activeContract.empresa);
  for (const o of existingOffers) excludedNames.add(o.empresa);

  const candidates = SPONSOR_CATALOG.filter((b) => !excludedNames.has(b.empresa));
  if (candidates.length === 0) return [];

  const perfMult = computeClubSponsorPerformanceMultiplier(career, club);
  const marketCap = computeClubBaseSponsorAnnualBRL(club.reputacao, club.divisao, difficulty, perfMult) * 1.24;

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
      currentDateISO,
      perfMult
    );

    // Se o clube está em bom desempenho e o contrato atual está abaixo do teto de mercado, gera 1 oferta competitiva
    if (
      activeContract &&
      idx === 0 &&
      perfMult >= 1.0 &&
      activeContract.valorAnualBRL < marketCap * 0.96
    ) {
      const boosted = roundSponsorAnnual(
        Math.min(
          marketCap,
          Math.max(
            offer.valorAnualBRL,
            activeContract.valorAnualBRL * (1.06 + Math.random() * 0.1)
          )
        )
      );
      if (boosted > offer.valorAnualBRL) {
        return {
          ...offer,
          valorAnualBRL: boosted,
          valorMensalBRL: Math.round(boosted / 12),
          luvasAssinaturaBRL: roundSponsorChunk(boosted * 0.06),
          bonusTituloBRL: roundSponsorChunk(boosted * 0.14),
          multaRescisoriaBRL: roundSponsorChunk(boosted * offer.duracaoAnos * 0.26),
        };
      }
    }

    return offer;
  });
}

/**
 * Executa o ciclo de patrocínio ao avançar datas:
 * - Credita a(s) parcela(s) mensal(is) pendente(s) quando vira o mês (sem duplicidade)
 * - Remove ofertas expiradas
 * - Gera espontaneamente novas propostas ajustadas à reputação e ao desempenho do clube
 */
export function processSponsorshipTick(career: CareerSave, currentDateISO: string): CareerSave {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) return career;

  const currentMonthKey = getMonthKey(currentDateISO);
  const currentYear = career.temporada.ano;
  let active = career.patrocinioAtivo ?? null;
  let budgetDelta = 0;
  const newTransactions: FinancialTransaction[] = [];
  const newNews: NewsItem[] = [];

  // 1. Pagamento mensal automático de cada mês vigente pendente (suporta saltos de mais de 1 mês)
  if (active && currentYear <= active.anoFim) {
    const lastPaid = active.ultimoMesPago;
    const monthsToPay: string[] = [];
    if (!lastPaid) {
      monthsToPay.push(currentMonthKey);
    } else if (currentMonthKey > lastPaid) {
      let cursor = getNextMonthKey(lastPaid);
      let safety = 0;
      while (cursor <= currentMonthKey && safety < 12) {
        const cursorYear = Number(cursor.slice(0, 4)) || currentYear;
        if (cursorYear <= active.anoFim) {
          monthsToPay.push(cursor);
        }
        cursor = getNextMonthKey(cursor);
        safety++;
      }
    }

    const monthlyPay: number = active.valorMensalBRL;
    for (const payMonth of monthsToPay) {
      budgetDelta += monthlyPay;
      active = {
        ...active,
        ultimoMesPago: payMonth,
        totalRecebidoBRL: active.totalRecebidoBRL + monthlyPay,
      };
      newTransactions.push({
        id: `tx-spon-${payMonth}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        data: currentDateISO,
        descricao: `Parcela mensal Patrocínio Master — ${active.empresa}`,
        categoria: 'PATROCINIO',
        valor: monthlyPay,
      });
    }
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
      toGenerate,
      career
    );
    if (fresh.length > 0) {
      nextOffers = [...fresh, ...existingOffers].slice(0, 4);
      const top = fresh[0];
      const isBetter = active ? top.valorAnualBRL > active.valorAnualBRL : true;
      if (isBetter) {
        newNews.push({
          id: `news-spon-offer-${top.id}`,
          eventKey: `sponsor-lifecycle:${top.empresa.toLowerCase().trim()}`,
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
    noticias: newNews.length > 0 ? upsertNewsItems(career.noticias, newNews, 50) : career.noticias,
  };
}
