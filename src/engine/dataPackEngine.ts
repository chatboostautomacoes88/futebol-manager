import {
  ActiveSponsorContract,
  CareerSave,
  Club,
  CompetitionCategory,
  CrestPattern,
  Division,
  FinancialTransaction,
  GameDifficulty,
  JerseyPattern,
  NewsItem,
  Player,
  PlayerPosition,
  SeasonState,
  SponsorOffer,
} from '../types';
import { createInitialClubs } from '../data/clubs';
import { ALL_EXTERNAL_CLUBS, CONMEBOL_CLUBS, EXTERNAL_STATE_CLUBS } from '../data/externalClubs';
import {
  FREE_AGENT_CLUB_ID,
  MAX_BENCH_SIZE,
  generateAllSquads,
  generateFreeAgents,
  selectBestBench,
  selectBestStartingXI,
} from './squadGenerator';
import {
  buildSeasonState,
  SeasonPackCompetitionOverride,
} from './fixtureGenerator';
import {
  COMPETITION_TROPHY_CATALOG,
  CustomDatabasePack,
  applyCustomDatabaseToData,
  getCompetitionBaseKey,
} from './customDatabase';
import {
  formatCurrencyBRL,
  sanitizeImageUrl,
  validateImageUrl,
} from './formatters';
import {
  ImageLinkHealthStatus,
  ImageLinkProbeResult,
  probeImageUrl,
  runConcurrentLinkAudit,
} from './imageResolver';
import { createInitialFinancialState } from './financeEngine';
import { calculateBaseMonthlySalary } from './salaryEngine';
import { activateSponsorOffer, generateInitialSponsorOffers } from './sponsorshipEngine';
import { getTransferWindowStatus } from './transferWindow';
import { ensureCareerDevelopmentState } from './developmentEngine';
import { ensureCareerBoardState } from './boardEngine';
import { resolveJerseyPattern } from '../components/PlayerJersey';

export const SEASON_PACKS_STORAGE_KEY = 'brazuka_season_packs_v1';

export type ClubPoolGroup = 'SERIE_A' | 'SERIE_B' | 'ESTADUAL' | 'COPA_BR' | 'CONMEBOL' | 'MUNDIAL';

export interface EditableClubRecord {
  id: string;
  nome: string;
  nomeCurto: string;
  nomeCompleto: string;
  sigla: string;
  escudoUrl?: string;
  corPrimaria: string;
  corSecundaria: string;
  corTerciaria?: string;
  padraoCamisa: JerseyPattern;
  padraoEscudo: CrestPattern;
  cidade: string;
  estado: string;
  pais: string;
  estadio: string;
  capacidade: number;
  reputacao: number;
  orcamentoInicial: number;
  divisao: Division;
  ehClubeAuxiliar: boolean;
  grupoPool: ClubPoolGroup;
  expectativaDiretoria?: string;
  confederacao?: Club['confederacao'];
}

/**
 * Registro editável de jogador no Pacote de Temporada.
 * DECISÃO 1: NÃO possui campo foto_url / photoUrl.
 */
export interface EditablePlayerRecord {
  id: string;
  nome: string;
  posicao: PlayerPosition;
  posicaoDetalhada?: string;
  numeroCamisa: number;
  idade: number;
  dataNascimento?: string;
  nacionalidade: string;
  pePreferido: 'Direito' | 'Esquerdo' | 'Ambidestro';
  overall: number;
  potencial: number;
  clubId: string; // ID de clube ou FREE_AGENT_CLUB_ID ('FREE_AGENT')
  salarioMensal: number;
  contratoAteAno: number;
  valorMercado: number;
  ehBaseOuCoringa?: boolean;
  atributos?: Player['atributos'];
}

export interface EditableCompetitionRecord {
  key: string; // ex.: 'brasileirao-a', 'estadual-paulistao', 'copa-brasil', 'libertadores'
  nome: string;
  nomeCurto: string;
  sigla: string;
  categoria: CompetitionCategory;
  corDestaque: string;
  divisao?: Division;
  formato: string;
  numeroParticipantes: number;
  logoUrl?: string;
  trofeuUrl?: string;
  clubIds: string[];
}

export interface SeasonTransitionConfig {
  promovidosSerieBIds: string[];
  rebaixadosSerieAIds: string[];
  libertadoresBrIds: string[];
  sulAmericanaBrIds: string[];
  supercopaIds: string[];
  recopaIds: string[];
}

export interface LinkCheckRecord {
  key: string; // `${entityType}:${entityId}:${field}`
  entityType: 'CLUB' | 'COMPETITION';
  entityId: string;
  entityName: string;
  field: 'escudoUrl' | 'logoUrl' | 'trofeuUrl';
  url: string;
  status: ImageLinkHealthStatus;
  httpStatus?: number | null;
  reason: string;
  checkedAt: string;
}

export interface EditorAuditEntry {
  id: string;
  at: string;
  author: string;
  action: string;
  targetType: 'PACK' | 'CLUB' | 'PLAYER' | 'COMPETITION' | 'SEASON' | 'LINKS' | 'IMPORT';
  targetLabel: string;
  summary: string;
}

export interface SeasonDataPack {
  id: string;
  name: string;
  seasonYear: number;
  version: string;
  status: 'draft' | 'published';
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
  clubs: EditableClubRecord[];
  players: EditablePlayerRecord[];
  competitions: EditableCompetitionRecord[];
  seasonConfig: SeasonTransitionConfig;
  linkChecks: Record<string, LinkCheckRecord>;
  auditLog: EditorAuditEntry[];
}

export interface SeasonPackRegistry {
  schemaVersion: 1;
  activePackId: string;
  packs: SeasonDataPack[];
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  entityId?: string;
  message: string;
}

export interface DeleteImpactReport {
  canDeleteSafely: boolean;
  warnings: string[];
  affectedCompetitionNames: string[];
  affectedPlayersCount: number;
  referencedInCareers: number;
}

export interface DuplicateShirtWarning {
  clubId: string;
  clubName: string;
  shirtNumber: number;
  playerNames: string[];
}

export interface BulkReplaceChangeItem {
  entityType: 'CLUB' | 'COMPETITION';
  entityId: string;
  entityName: string;
  field: 'escudoUrl' | 'logoUrl' | 'trofeuUrl';
  beforeUrl: string;
  afterUrl: string;
}

function crestToJerseyPattern(padraoEscudo: CrestPattern): JerseyPattern {
  return resolveJerseyPattern({ padraoEscudo });
}

function jerseyToCrestPattern(padraoCamisa: JerseyPattern, current?: CrestPattern): CrestPattern {
  switch (padraoCamisa) {
    case 'listrada-vertical':
      return 'vertical-stripes';
    case 'listrada-horizontal':
      return 'horizontal-hoops';
    case 'faixa-diagonal':
      return 'diagonal-sash';
    case 'faixa-horizontal':
      return 'horizontal-hoops';
    default:
      return current === 'halves' || current === 'tricolor' ? current : 'solid-border';
  }
}

function inferClubPool(club: Club): ClubPoolGroup {
  if (!club.ehClubeAuxiliar) {
    return club.divisao === 'A' ? 'SERIE_A' : 'SERIE_B';
  }
  if (club.id.startsWith('con-')) return 'CONMEBOL';
  if (club.id.startsWith('wld-')) return 'MUNDIAL';
  if (club.id.startsWith('ext-ne-csa') || club.id.startsWith('ext-ne-abc')) return 'COPA_BR';
  return 'ESTADUAL';
}

function inferCompetitionFormat(key: string): { formato: string; participantes: number } {
  if (key === 'brasileirao-a' || key === 'brasileirao-b') {
    return { formato: 'Pontos corridos (turno e returno)', participantes: 20 };
  }
  if (key === 'copa-brasil') {
    return { formato: 'Mata-mata ida e volta (6 fases)', participantes: 64 };
  }
  if (key === 'supercopa-brasil') {
    return { formato: 'Jogo único (Campeão Série A x Campeão Copa BR)', participantes: 2 };
  }
  if (key === 'libertadores' || key === 'sulamericana') {
    return { formato: '8 grupos de 4 + mata-mata', participantes: 32 };
  }
  if (key === 'recopa-sulamericana') {
    return { formato: 'Ida e volta (Campeão Libertadores x Campeão Sul-Americana)', participantes: 2 };
  }
  if (key === 'mundial') {
    return { formato: 'Mata-mata internacional', participantes: 12 };
  }
  if (key === 'estadual-paulistao') {
    return { formato: '2 grupos de 6 + mata-mata', participantes: 12 };
  }
  return { formato: 'Turno único + mata-mata', participantes: 8 };
}

function clubToEditable(club: Club): EditableClubRecord {
  const escudo = sanitizeImageUrl(club.escudoUrl ?? club.logoUrl);
  return {
    id: club.id,
    nome: club.nome,
    nomeCurto: club.nomeCurto ?? club.nome,
    nomeCompleto: club.nomeCompleto,
    sigla: club.sigla,
    ...(escudo ? { escudoUrl: escudo } : {}),
    corPrimaria: club.corPrimaria,
    corSecundaria: club.corSecundaria,
    ...(club.corTerciaria ? { corTerciaria: club.corTerciaria } : {}),
    padraoCamisa: club.padraoCamisa ?? crestToJerseyPattern(club.padraoEscudo),
    padraoEscudo: club.padraoEscudo,
    cidade: club.cidade,
    estado: club.estado,
    pais: club.pais ?? 'Brasil',
    estadio: club.estadio,
    capacidade: club.capacidade,
    reputacao: club.reputacao,
    orcamentoInicial: club.orcamentoInicial,
    divisao: club.divisao,
    ehClubeAuxiliar: Boolean(club.ehClubeAuxiliar),
    grupoPool: inferClubPool(club),
    expectativaDiretoria: club.expectativaDiretoria,
    confederacao: club.confederacao ?? 'CONMEBOL',
  };
}

export function editableClubToRuntimeClub(rec: EditableClubRecord, existing?: Club): Club {
  const escudo = sanitizeImageUrl(rec.escudoUrl);
  return {
    ...(existing ?? {
      tatica: {
        formacao: rec.reputacao >= 82 ? '4-2-3-1' : rec.reputacao >= 70 ? '4-3-3' : '4-4-2',
        mentalidade: rec.reputacao >= 80 ? 'Ofensivo' : rec.reputacao >= 66 ? 'Equilibrado' : 'Retranca',
        estiloPasse: rec.reputacao >= 78 ? 'Curto' : 'Misto',
        marcacao: rec.reputacao >= 80 ? 'Pressão Alta' : 'Normal',
        titularesIds: [],
        reservasIds: [],
      },
    }),
    id: rec.id,
    nome: rec.nome.trim(),
    nomeCurto: (rec.nomeCurto || rec.nome).trim(),
    nomeCompleto: (rec.nomeCompleto || rec.nome).trim(),
    sigla: rec.sigla.trim().toUpperCase().slice(0, 4),
    estado: rec.estado.trim().toUpperCase(),
    cidade: rec.cidade.trim(),
    pais: rec.pais.trim() || 'Brasil',
    confederacao: rec.confederacao ?? 'CONMEBOL',
    divisao: rec.divisao,
    corPrimaria: rec.corPrimaria,
    corSecundaria: rec.corSecundaria,
    corTerciaria: rec.corTerciaria,
    padraoEscudo: jerseyToCrestPattern(rec.padraoCamisa, rec.padraoEscudo),
    padraoCamisa: rec.padraoCamisa,
    estadio: rec.estadio.trim(),
    capacidade: Math.max(1000, Math.round(rec.capacidade)),
    reputacao: Math.max(30, Math.min(99, Math.round(rec.reputacao))),
    orcamentoInicial: Math.max(0, Math.round(rec.orcamentoInicial)),
    orcamentoAtual: existing ? existing.orcamentoAtual : Math.max(0, Math.round(rec.orcamentoInicial)),
    expectativaDiretoria: rec.expectativaDiretoria ?? existing?.expectativaDiretoria ?? 'Competir em alto nível',
    ehClubeAuxiliar: rec.ehClubeAuxiliar,
    logoUrl: escudo,
    escudoUrl: escudo,
  };
}

function playerToEditable(player: Player): EditablePlayerRecord {
  return {
    id: player.id,
    nome: player.nome,
    posicao: player.posicao,
    posicaoDetalhada: player.posicaoDetalhada,
    numeroCamisa: player.numeroCamisa,
    idade: player.idade,
    dataNascimento: player.dataNascimento,
    nacionalidade: player.nacionalidade,
    pePreferido: player.pePreferido,
    overall: player.overall,
    potencial: player.potencial,
    clubId: player.clubId || FREE_AGENT_CLUB_ID,
    salarioMensal: player.salarioMensal,
    contratoAteAno: player.contratoAteAno,
    valorMercado: player.valorMercado,
    ehBaseOuCoringa: player.ehBaseOuCoringa,
    atributos: player.atributos,
  };
}

export function buildDefaultAttributesForPlayer(
  posicao: PlayerPosition,
  overall: number
): Player['atributos'] {
  const clamp = (n: number) => Math.max(25, Math.min(99, Math.round(n)));
  const base = clamp(overall);
  if (posicao === 'GOL') {
    return {
      ataque: clamp(base - 36),
      defesa: clamp(base - 14),
      passe: clamp(base - 12),
      fisico: clamp(base - 4),
      goleiro: clamp(base + 3),
      moral: 75,
      energia: 100,
    };
  }
  if (posicao === 'ZAG') {
    return {
      ataque: clamp(base - 24),
      defesa: clamp(base + 4),
      passe: clamp(base - 8),
      fisico: clamp(base + 2),
      goleiro: 18,
      moral: 75,
      energia: 100,
    };
  }
  if (posicao === 'LAT') {
    return {
      ataque: clamp(base - 8),
      defesa: clamp(base - 1),
      passe: clamp(base + 1),
      fisico: clamp(base + 2),
      goleiro: 18,
      moral: 75,
      energia: 100,
    };
  }
  if (posicao === 'MEI') {
    return {
      ataque: clamp(base - 2),
      defesa: clamp(base - 7),
      passe: clamp(base + 4),
      fisico: clamp(base - 2),
      goleiro: 18,
      moral: 75,
      energia: 100,
    };
  }
  return {
    ataque: clamp(base + 4),
    defesa: clamp(base - 26),
    passe: clamp(base - 5),
    fisico: clamp(base - 1),
    goleiro: 18,
    moral: 75,
    energia: 100,
  };
}

export function estimateMarketValueBRL(overall: number, idade: number, potencial: number): number {
  const ovrFactor = Math.pow(Math.max(0.2, (overall - 50) / 10), 2.35);
  const ageMult = idade <= 21 ? 1.35 : idade <= 26 ? 1.15 : idade <= 30 ? 0.95 : idade <= 33 ? 0.65 : 0.38;
  const potBonus = Math.max(0, potencial - overall) * 180_000;
  return Math.max(250_000, Math.round((ovrFactor * 1_650_000 * ageMult + potBonus) / 50_000) * 50_000);
}

export function editablePlayerToRuntimePlayer(rec: EditablePlayerRecord): Player {
  const attrs = rec.atributos ?? buildDefaultAttributesForPlayer(rec.posicao, rec.overall);
  return {
    id: rec.id,
    clubId: rec.clubId || FREE_AGENT_CLUB_ID,
    nome: rec.nome.trim(),
    idade: Math.max(15, Math.min(48, Math.round(rec.idade))),
    ...(rec.dataNascimento ? { dataNascimento: rec.dataNascimento } : {}),
    nacionalidade: rec.nacionalidade || 'Brasil',
    pePreferido: rec.pePreferido || 'Direito',
    posicao: rec.posicao,
    posicoesSecundarias: [],
    posicaoDetalhada: rec.posicaoDetalhada,
    numeroCamisa: Math.max(0, Math.min(99, Math.round(rec.numeroCamisa))),
    ehBaseOuCoringa: Boolean(rec.ehBaseOuCoringa ?? rec.idade <= 20),
    atributos: {
      ...attrs,
      moral: attrs.moral ?? 75,
      energia: attrs.energia ?? 100,
    },
    overall: Math.max(40, Math.min(99, Math.round(rec.overall))),
    potencial: Math.max(
      Math.max(40, Math.min(99, Math.round(rec.overall))),
      Math.min(99, Math.round(rec.potencial))
    ),
    valorMercado:
      rec.valorMercado > 0
        ? Math.round(rec.valorMercado)
        : estimateMarketValueBRL(rec.overall, rec.idade, rec.potencial),
    salarioMensal: Math.max(8_000, Math.round(rec.salarioMensal)),
    contratoAteAno: Math.max(2025, Math.round(rec.contratoAteAno)),
    listadoTransferencia: false,
    lesionadoRodadas: 0,
    suspensoRodadas: 0,
    estatisticas: {
      jogos: 0,
      gols: 0,
      assistencias: 0,
      cartoesAmarelos: 0,
      cartoesVermelhos: 0,
      notaMedia: 0,
    },
  };
}

function appendAudit(
  pack: SeasonDataPack,
  entry: Omit<EditorAuditEntry, 'id' | 'at'>
): EditorAuditEntry[] {
  const next: EditorAuditEntry = {
    ...entry,
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
  };
  return [next, ...(pack.auditLog ?? [])].slice(0, 250);
}

/**
 * Constrói o pacote inicial oficial (ex.: "Brasil 2026") migrando automaticamente
 * clubes da Série A/B, clubes auxiliares (Estaduais, Copa BR, CONMEBOL, Mundial),
 * elencos (sem fotos), agentes livres e todas as competições com seus participantes reais.
 */
export function buildDefaultSeasonPack(
  seasonYear = 2026,
  legacyCustomDb?: CustomDatabasePack | null
): SeasonDataPack {
  const baseClubs = createInitialClubs();
  const generated = generateAllSquads(baseClubs, seasonYear, 202601);
  const freeAgents = generateFreeAgents(seasonYear);

  let workingClubs = generated.clubs;
  let workingPlayers = [...generated.players, ...freeAgents];

  if (legacyCustomDb && Object.keys(legacyCustomDb.clubs ?? {}).length > 0) {
    const applied = applyCustomDatabaseToData(workingClubs, workingPlayers, legacyCustomDb, seasonYear);
    workingClubs = applied.clubs;
    workingPlayers = applied.players;
  }

  const allEditableClubs: EditableClubRecord[] = [
    ...workingClubs.map(clubToEditable),
    ...ALL_EXTERNAL_CLUBS.map((ext) => {
      const legacyOv = legacyCustomDb?.clubs?.[ext.id];
      const merged: Club = legacyOv
        ? {
            ...ext,
            ...(legacyOv.logoUrl ? { logoUrl: legacyOv.logoUrl, escudoUrl: legacyOv.logoUrl } : {}),
            ...(legacyOv.nome ? { nome: legacyOv.nome } : {}),
            ...(legacyOv.estadio ? { estadio: legacyOv.estadio } : {}),
            ...(legacyOv.capacidade ? { capacidade: legacyOv.capacidade } : {}),
            ...(legacyOv.reputacao ? { reputacao: legacyOv.reputacao } : {}),
          }
        : ext;
      return clubToEditable(merged);
    }),
  ];

  // Gera temporada padrão para extrair participantes iniciais reais de cada competição
  const sampleSeason = buildSeasonState(workingClubs, seasonYear);
  const legacyTrophies = legacyCustomDb?.competitionTrophies ?? {};
  const legacyLogos = legacyCustomDb?.competitionLogos ?? {};

  const competitions: EditableCompetitionRecord[] = sampleSeason.competicoes.map((comp) => {
    const baseKey = getCompetitionBaseKey(comp.id);
    const meta = inferCompetitionFormat(baseKey);
    const catalog = COMPETITION_TROPHY_CATALOG.find((c) => c.key === baseKey);
    const trofeuUrl = sanitizeImageUrl(legacyTrophies[baseKey] ?? comp.trofeuUrl ?? comp.trophyUrl);
    const logoUrl = sanitizeImageUrl(legacyLogos[baseKey] ?? comp.logoUrl);

    return {
      key: baseKey,
      nome: catalog?.nome ?? comp.nome.replace(/\s+\d{4}$/, ''),
      nomeCurto: comp.nomeCurto,
      sigla: comp.sigla ?? catalog?.sigla ?? 'CMP',
      categoria: comp.categoria ?? 'BRASILEIRAO',
      corDestaque: comp.corDestaque ?? catalog?.corDestaque ?? '#10B981',
      divisao: comp.divisao,
      formato: comp.formato ?? meta.formato,
      numeroParticipantes: comp.clubIds.length > 0 ? comp.clubIds.length : meta.participantes,
      ...(logoUrl ? { logoUrl } : {}),
      ...(trofeuUrl ? { trofeuUrl } : {}),
      clubIds: [...comp.clubIds],
    };
  });

  const libComp = competitions.find((c) => c.key === 'libertadores');
  const sulComp = competitions.find((c) => c.key === 'sulamericana');
  const supComp = competitions.find((c) => c.key === 'supercopa-brasil');
  const recComp = competitions.find((c) => c.key === 'recopa-sulamericana');
  const playableSet = new Set(workingClubs.map((c) => c.id));

  const now = new Date().toISOString();

  return {
    id: `brasil-${seasonYear}`,
    name: `Brasil ${seasonYear}`,
    seasonYear,
    version: '1.0.0',
    status: 'published',
    createdAt: now,
    updatedAt: now,
    publishedAt: now,
    clubs: allEditableClubs,
    players: workingPlayers.map(playerToEditable),
    competitions,
    seasonConfig: {
      promovidosSerieBIds: [],
      rebaixadosSerieAIds: [],
      libertadoresBrIds: (libComp?.clubIds ?? []).filter((id) => playableSet.has(id)),
      sulAmericanaBrIds: (sulComp?.clubIds ?? []).filter((id) => playableSet.has(id)),
      supercopaIds: supComp?.clubIds ?? [],
      recopaIds: recComp?.clubIds ?? [],
    },
    linkChecks: {},
    auditLog: [
      {
        id: `aud-init-${seasonYear}`,
        at: now,
        author: 'Sistema',
        action: 'PACK_CREATED',
        targetType: 'PACK',
        targetLabel: `Brasil ${seasonYear}`,
        summary: `Pacote inicial Brasil ${seasonYear} criado com ${allEditableClubs.length} clubes, ${workingPlayers.length} jogadores e ${competitions.length} competições (sem fotos de jogadores).`,
      },
    ],
  };
}

/**
 * Sanitiza um pacote recebido do storage ou importação garantindo zero base64 e zero photoUrl.
 */
export function sanitizeSeasonDataPack(raw: unknown): SeasonDataPack | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<SeasonDataPack>;
  if (!candidate.id || !candidate.name || !Array.isArray(candidate.clubs) || !Array.isArray(candidate.players)) {
    return null;
  }

  const clubs: EditableClubRecord[] = candidate.clubs
    .filter((c): c is EditableClubRecord => Boolean(c && typeof c === 'object' && c.id && c.nome))
    .map((c) => {
      const safeEscudo = sanitizeImageUrl(c.escudoUrl ?? (c as { logoUrl?: string }).logoUrl);
      return {
        ...c,
        nome: String(c.nome).trim(),
        nomeCurto: String(c.nomeCurto || c.nome).trim(),
        nomeCompleto: String(c.nomeCompleto || c.nome).trim(),
        sigla: String(c.sigla || c.nome.slice(0, 3)).trim().toUpperCase().slice(0, 4),
        escudoUrl: safeEscudo,
        padraoCamisa: c.padraoCamisa ?? crestToJerseyPattern(c.padraoEscudo ?? 'solid-border'),
        padraoEscudo: c.padraoEscudo ?? 'solid-border',
        pais: c.pais || 'Brasil',
        ehClubeAuxiliar: Boolean(c.ehClubeAuxiliar),
        grupoPool: c.grupoPool ?? (c.ehClubeAuxiliar ? 'ESTADUAL' : c.divisao === 'A' ? 'SERIE_A' : 'SERIE_B'),
      };
    });

  const players: EditablePlayerRecord[] = candidate.players
    .filter((p): p is EditablePlayerRecord => Boolean(p && typeof p === 'object' && p.id && p.nome))
    .map((p) => {
      const copy = { ...p } as EditablePlayerRecord & { photoUrl?: unknown; foto_url?: unknown };
      delete copy.photoUrl;
      delete copy.foto_url;
      return {
        ...copy,
        nome: String(copy.nome).trim(),
        clubId: copy.clubId || FREE_AGENT_CLUB_ID,
        numeroCamisa: Number.isFinite(copy.numeroCamisa) ? Math.max(0, Math.min(99, Math.round(copy.numeroCamisa))) : 0,
        idade: Number.isFinite(copy.idade) ? Math.max(15, Math.min(48, Math.round(copy.idade))) : 23,
        overall: Number.isFinite(copy.overall) ? Math.max(40, Math.min(99, Math.round(copy.overall))) : 68,
        potencial: Number.isFinite(copy.potencial) ? Math.max(40, Math.min(99, Math.round(copy.potencial))) : 72,
        salarioMensal: Number.isFinite(copy.salarioMensal) ? Math.max(8_000, Math.round(copy.salarioMensal)) : 50_000,
        contratoAteAno: Number.isFinite(copy.contratoAteAno) ? Math.round(copy.contratoAteAno) : (candidate.seasonYear ?? 2026) + 2,
        valorMercado: Number.isFinite(copy.valorMercado) && copy.valorMercado > 0
          ? Math.round(copy.valorMercado)
          : estimateMarketValueBRL(copy.overall ?? 68, copy.idade ?? 23, copy.potencial ?? 72),
      };
    });

  const competitions: EditableCompetitionRecord[] = Array.isArray(candidate.competitions)
    ? candidate.competitions.map((comp) => {
        const safeLogo = sanitizeImageUrl(comp.logoUrl);
        const safeTrophy = sanitizeImageUrl(comp.trofeuUrl ?? (comp as { trophyUrl?: string }).trophyUrl);
        return {
          ...comp,
          logoUrl: safeLogo,
          trofeuUrl: safeTrophy,
          clubIds: Array.isArray(comp.clubIds) ? comp.clubIds.map(String) : [],
        };
      })
    : [];

  return {
    id: String(candidate.id),
    name: String(candidate.name),
    seasonYear: typeof candidate.seasonYear === 'number' ? candidate.seasonYear : 2026,
    version: String(candidate.version || '1.0.0'),
    status: candidate.status === 'draft' ? 'draft' : 'published',
    createdAt: candidate.createdAt || new Date().toISOString(),
    updatedAt: candidate.updatedAt || new Date().toISOString(),
    publishedAt: candidate.publishedAt,
    clubs,
    players,
    competitions,
    seasonConfig: candidate.seasonConfig ?? {
      promovidosSerieBIds: [],
      rebaixadosSerieAIds: [],
      libertadoresBrIds: [],
      sulAmericanaBrIds: [],
      supercopaIds: [],
      recopaIds: [],
    },
    linkChecks: candidate.linkChecks && typeof candidate.linkChecks === 'object' ? candidate.linkChecks : {},
    auditLog: Array.isArray(candidate.auditLog) ? candidate.auditLog.slice(0, 250) : [],
  };
}

export function loadSeasonPackRegistry(legacyCustomDb?: CustomDatabasePack | null): SeasonPackRegistry {
  // 1) Se o banco global do Supabase trouxer seasonPacks, prioriza os pacotes sanitizados
  const cloudSeasonPacks = legacyCustomDb?.seasonPacks as Partial<SeasonPackRegistry> | undefined;
  if (cloudSeasonPacks && Array.isArray(cloudSeasonPacks.packs) && cloudSeasonPacks.packs.length > 0) {
    const cleanPacks = cloudSeasonPacks.packs
      .map(sanitizeSeasonDataPack)
      .filter((p): p is SeasonDataPack => Boolean(p));
    if (cleanPacks.length > 0) {
      const activeId = cleanPacks.some((p) => p.id === cloudSeasonPacks.activePackId)
        ? String(cloudSeasonPacks.activePackId)
        : cleanPacks[0].id;
      return { schemaVersion: 1, activePackId: activeId, packs: cleanPacks };
    }
  }

  // 2) Tenta carregar do localStorage (em ambiente browser)
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(SEASON_PACKS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SeasonPackRegistry>;
        if (parsed && Array.isArray(parsed.packs) && parsed.packs.length > 0) {
          const cleanPacks = parsed.packs
            .map(sanitizeSeasonDataPack)
            .filter((p): p is SeasonDataPack => Boolean(p));
          if (cleanPacks.length > 0) {
            const activeId = cleanPacks.some((p) => p.id === parsed.activePackId)
              ? String(parsed.activePackId)
              : cleanPacks[0].id;
            return { schemaVersion: 1, activePackId: activeId, packs: cleanPacks };
          }
        }
      }
    } catch {
      // Fallback para criação do pacote padrão
    }
  }

  // 3) Auto-migra dados padrão + customDatabase legado para o pacote inicial Brasil 2026
  const defaultPack = buildDefaultSeasonPack(2026, legacyCustomDb);
  return {
    schemaVersion: 1,
    activePackId: defaultPack.id,
    packs: [defaultPack],
  };
}

export function saveSeasonPackRegistry(registry: SeasonPackRegistry): { ok: boolean; error?: string } {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ok: true };
  }
  try {
    window.localStorage.setItem(SEASON_PACKS_STORAGE_KEY, JSON.stringify(registry));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Falha ao salvar pacotes de temporada.',
    };
  }
}

/**
 * Converte o registro de pacotes para CustomDatabasePack compatível com o endpoint Supabase /global-db.
 */
export function buildLegacyCustomDbFromRegistry(registry: SeasonPackRegistry): CustomDatabasePack {
  const activePack =
    registry.packs.find((p) => p.id === registry.activePackId) ?? registry.packs[0];
  const clubs: CustomDatabasePack['clubs'] = {};
  const competitionTrophies: Record<string, string> = {};
  const competitionLogos: Record<string, string> = {};

  if (activePack) {
    for (const c of activePack.clubs) {
      const escudo = sanitizeImageUrl(c.escudoUrl);
      if (escudo || !c.ehClubeAuxiliar) {
        clubs[c.id] = {
          clubId: c.id,
          ...(escudo ? { logoUrl: escudo } : {}),
          nome: c.nome,
          nomeCompleto: c.nomeCompleto,
          estadio: c.estadio,
          capacidade: c.capacidade,
          reputacao: c.reputacao,
        };
      }
    }
    for (const comp of activePack.competitions) {
      const trophy = sanitizeImageUrl(comp.trofeuUrl);
      const logo = sanitizeImageUrl(comp.logoUrl);
      if (trophy) competitionTrophies[comp.key] = trophy;
      if (logo) competitionLogos[comp.key] = logo;
    }
  }

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    clubs,
    competitionTrophies,
    competitionLogos,
    seasonPacks: registry,
  };
}

// =========================================================================
// VERSIONAMENTO DE PACOTES (DUPLICAR / PUBLICAR)
// =========================================================================

function bumpSemverMinor(version: string): string {
  const parts = version.split('.').map((n) => Number(n));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '1.1.0';
  return `${parts[0]}.${parts[1] + 1}.0`;
}

export function duplicateSeasonPack(
  registry: SeasonPackRegistry,
  sourcePackId: string,
  options: { name: string; seasonYear: number; author?: string }
): { registry: SeasonPackRegistry; createdPack: SeasonDataPack } {
  const source = registry.packs.find((p) => p.id === sourcePackId) ?? registry.packs[0];
  const now = new Date().toISOString();
  const slugBase = options.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || `temporada-${options.seasonYear}`;

  let candidateId = slugBase;
  let suffix = 2;
  while (registry.packs.some((p) => p.id === candidateId)) {
    candidateId = `${slugBase}-${suffix++}`;
  }

  const cloned: SeasonDataPack = JSON.parse(JSON.stringify(source));
  const yearDelta = options.seasonYear - source.seasonYear;

  const createdPack: SeasonDataPack = {
    ...cloned,
    id: candidateId,
    name: options.name.trim(),
    seasonYear: options.seasonYear,
    version: '1.0.0',
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    publishedAt: undefined,
    players: cloned.players.map((p) => ({
      ...p,
      idade: Math.max(15, Math.min(46, p.idade + (yearDelta > 0 ? yearDelta : 0))),
      contratoAteAno: Math.max(options.seasonYear, p.contratoAteAno + (yearDelta > 0 ? yearDelta : 0)),
    })),
    auditLog: [
      {
        id: `aud-dup-${Date.now()}`,
        at: now,
        author: options.author || 'Editor',
        action: 'PACK_DUPLICATED',
        targetType: 'PACK',
        targetLabel: options.name.trim(),
        summary: `Duplicado de "${source.name}" (v${source.version}) para temporada ${options.seasonYear}.`,
      },
    ],
  };

  return {
    createdPack,
    registry: {
      ...registry,
      activePackId: createdPack.id,
      packs: [...registry.packs, createdPack],
    },
  };
}

export function publishSeasonPack(
  registry: SeasonPackRegistry,
  packId: string,
  author = 'Editor'
): SeasonPackRegistry {
  const now = new Date().toISOString();
  return {
    ...registry,
    packs: registry.packs.map((pack) => {
      if (pack.id !== packId) return pack;
      const nextVersion = pack.status === 'published' ? bumpSemverMinor(pack.version) : pack.version;
      return {
        ...pack,
        status: 'published',
        version: nextVersion,
        updatedAt: now,
        publishedAt: now,
        auditLog: appendAudit(pack, {
          author,
          action: 'PACK_PUBLISHED',
          targetType: 'PACK',
          targetLabel: pack.name,
          summary: `Versão v${nextVersion} publicada para novas carreiras (carreiras existentes permanecem na versão anterior).`,
        }),
      };
    }),
  };
}

// =========================================================================
// VALIDAÇÕES, INTEGRIDADE REFERENCIAL & ANÁLISE DE IMPACTO
// =========================================================================

export function findDuplicateShirtNumbers(
  players: EditablePlayerRecord[],
  clubs: EditableClubRecord[],
  filterClubId?: string
): DuplicateShirtWarning[] {
  const clubNameMap = new Map(clubs.map((c) => [c.id, c.nome]));
  const grouped = new Map<string, EditablePlayerRecord[]>();

  for (const p of players) {
    if (!p.clubId || p.clubId === FREE_AGENT_CLUB_ID) continue;
    if (filterClubId && p.clubId !== filterClubId) continue;
    if (!p.numeroCamisa || p.numeroCamisa <= 0) continue;
    const key = `${p.clubId}::${p.numeroCamisa}`;
    const arr = grouped.get(key) ?? [];
    arr.push(p);
    grouped.set(key, arr);
  }

  const warnings: DuplicateShirtWarning[] = [];
  for (const [key, list] of grouped.entries()) {
    if (list.length > 1) {
      const [clubId, shirtStr] = key.split('::');
      warnings.push({
        clubId,
        clubName: clubNameMap.get(clubId) ?? clubId,
        shirtNumber: Number(shirtStr),
        playerNames: list.map((p) => p.nome),
      });
    }
  }
  return warnings.sort((a, b) => a.clubName.localeCompare(b.clubName, 'pt-BR') || a.shirtNumber - b.shirtNumber);
}

export function validateSeasonPack(pack: SeasonDataPack): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // 1) IDs duplicados de clubes + validação de escudoUrl
  const seenClubIds = new Set<string>();
  for (const club of pack.clubs) {
    if (seenClubIds.has(club.id)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_CLUB_ID',
        entityId: club.id,
        message: `ID de clube duplicado: "${club.id}" (${club.nome}).`,
      });
    }
    seenClubIds.add(club.id);

    if (club.escudoUrl) {
      const check = validateImageUrl(club.escudoUrl);
      if (!check.valid) {
        issues.push({
          severity: 'error',
          code: 'INVALID_CLUB_URL',
          entityId: club.id,
          message: `Escudo inválido em ${club.nome}: ${check.error}`,
        });
      } else if (check.isMixedContent) {
        issues.push({
          severity: 'warning',
          code: 'MIXED_CONTENT_URL',
          entityId: club.id,
          message: `Escudo de ${club.nome} usa HTTP inseguro (prefira HTTPS).`,
        });
      }
    }
  }

  // 2) IDs duplicados de jogadores + clube obrigatório (exceto Agente Livre)
  const seenPlayerIds = new Set<string>();
  for (const player of pack.players) {
    if (seenPlayerIds.has(player.id)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_PLAYER_ID',
        entityId: player.id,
        message: `ID de jogador duplicado: "${player.id}" (${player.nome}).`,
      });
    }
    seenPlayerIds.add(player.id);

    if (!player.clubId) {
      issues.push({
        severity: 'error',
        code: 'PLAYER_MISSING_CLUB',
        entityId: player.id,
        message: `Jogador "${player.nome}" está sem clube e não foi marcado como Agente Livre.`,
      });
    } else if (player.clubId !== FREE_AGENT_CLUB_ID && !seenClubIds.has(player.clubId)) {
      issues.push({
        severity: 'error',
        code: 'PLAYER_UNKNOWN_CLUB',
        entityId: player.id,
        message: `Jogador "${player.nome}" aponta para o clube inexistente "${player.clubId}".`,
      });
    }
  }

  // 3) Números de camisa duplicados no mesmo elenco (warning)
  const dupShirts = findDuplicateShirtNumbers(pack.players, pack.clubs);
  for (const dup of dupShirts) {
    issues.push({
      severity: 'warning',
      code: 'DUPLICATE_SHIRT_NUMBER',
      entityId: dup.clubId,
      message: `${dup.clubName}: camisa #${dup.shirtNumber} repetida entre ${dup.playerNames.join(', ')}.`,
    });
  }

  // 4) Competições: participantes duplicados, clube inexistente, contagem vs formato, URLs
  for (const comp of pack.competitions) {
    const seenInComp = new Set<string>();
    for (const cid of comp.clubIds) {
      if (seenInComp.has(cid)) {
        issues.push({
          severity: 'error',
          code: 'DUPLICATE_COMP_PARTICIPANT',
          entityId: comp.key,
          message: `Competição "${comp.nome}" possui o clube "${cid}" repetido nos participantes.`,
        });
      }
      seenInComp.add(cid);
      if (!seenClubIds.has(cid)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_COMP_PARTICIPANT',
          entityId: comp.key,
          message: `Competição "${comp.nome}" referencia clube inexistente "${cid}".`,
        });
      }
    }

    if (
      comp.key !== 'mundial' &&
      comp.numeroParticipantes > 0 &&
      comp.clubIds.length !== comp.numeroParticipantes
    ) {
      issues.push({
        severity: 'warning',
        code: 'COMP_PARTICIPANT_COUNT_MISMATCH',
        entityId: comp.key,
        message: `"${comp.nome}" espera ${comp.numeroParticipantes} participantes pelo formato (${comp.formato}), mas tem ${comp.clubIds.length}.`,
      });
    }

    if (comp.logoUrl) {
      const check = validateImageUrl(comp.logoUrl);
      if (!check.valid) {
        issues.push({
          severity: 'error',
          code: 'INVALID_COMP_LOGO',
          entityId: comp.key,
          message: `Logo inválido em ${comp.nome}: ${check.error}`,
        });
      }
    }
    if (comp.trofeuUrl) {
      const check = validateImageUrl(comp.trofeuUrl);
      if (!check.valid) {
        issues.push({
          severity: 'error',
          code: 'INVALID_COMP_TROPHY',
          entityId: comp.key,
          message: `Foto de troféu inválida em ${comp.nome}: ${check.error}`,
        });
      }
    }
  }

  return issues;
}

export function analyzeClubDeleteImpact(
  pack: SeasonDataPack,
  clubId: string,
  activeCareerClubIds?: string[]
): DeleteImpactReport {
  const affectedCompetitionNames = pack.competitions
    .filter((c) => c.clubIds.includes(clubId))
    .map((c) => c.nome);
  const affectedPlayersCount = pack.players.filter((p) => p.clubId === clubId).length;
  const referencedInCareers = (activeCareerClubIds ?? []).filter((id) => id === clubId).length;

  const warnings: string[] = [];
  if (referencedInCareers > 0) {
    warnings.push('Este clube está em uso na carreira aberta (carreiras salvas não serão alteradas, mas ele sairá do pacote).');
  }
  if (affectedCompetitionNames.length > 0) {
    warnings.push(`Participa de ${affectedCompetitionNames.length} competição(ões): ${affectedCompetitionNames.join(', ')}.`);
  }
  if (affectedPlayersCount > 0) {
    warnings.push(`${affectedPlayersCount} jogador(es) serão movidos automaticamente para Agentes Livres.`);
  }

  return {
    canDeleteSafely: affectedCompetitionNames.length === 0 && referencedInCareers === 0,
    warnings,
    affectedCompetitionNames,
    affectedPlayersCount,
    referencedInCareers,
  };
}

// =========================================================================
// OPERAÇÕES DE EDIÇÃO NO PACOTE (CRUD + TRANSIÇÃO DE TEMPORADA)
// =========================================================================

export function upsertPackClub(
  pack: SeasonDataPack,
  record: EditableClubRecord,
  author = 'Editor'
): SeasonDataPack {
  const exists = pack.clubs.some((c) => c.id === record.id);
  const cleanRecord: EditableClubRecord = {
    ...record,
    nome: record.nome.trim(),
    nomeCurto: (record.nomeCurto || record.nome).trim(),
    nomeCompleto: (record.nomeCompleto || record.nome).trim(),
    sigla: record.sigla.trim().toUpperCase().slice(0, 4),
    escudoUrl: sanitizeImageUrl(record.escudoUrl),
    padraoEscudo: jerseyToCrestPattern(record.padraoCamisa, record.padraoEscudo),
  };

  const nextClubs = exists
    ? pack.clubs.map((c) => (c.id === cleanRecord.id ? cleanRecord : c))
    : [...pack.clubs, cleanRecord];

  // Mantém listas das Séries A/B sincronizadas se a divisão do clube jogável mudou
  let nextCompetitions = pack.competitions;
  if (!cleanRecord.ehClubeAuxiliar) {
    const serieAIds = nextClubs.filter((c) => !c.ehClubeAuxiliar && c.divisao === 'A').map((c) => c.id);
    const serieBIds = nextClubs.filter((c) => !c.ehClubeAuxiliar && c.divisao === 'B').map((c) => c.id);
    nextCompetitions = pack.competitions.map((comp) => {
      if (comp.key === 'brasileirao-a') return { ...comp, clubIds: serieAIds };
      if (comp.key === 'brasileirao-b') return { ...comp, clubIds: serieBIds };
      return comp;
    });
  }

  return {
    ...pack,
    updatedAt: new Date().toISOString(),
    clubs: nextClubs,
    competitions: nextCompetitions,
    auditLog: appendAudit(pack, {
      author,
      action: exists ? 'CLUB_UPDATED' : 'CLUB_CREATED',
      targetType: 'CLUB',
      targetLabel: cleanRecord.nome,
      summary: exists
        ? `Clube ${cleanRecord.nome} (${cleanRecord.sigla}) atualizado.`
        : `Novo clube ${cleanRecord.nome} (${cleanRecord.sigla}) criado.`,
    }),
  };
}

export function deletePackClub(
  pack: SeasonDataPack,
  clubId: string,
  author = 'Editor'
): SeasonDataPack {
  const club = pack.clubs.find((c) => c.id === clubId);
  if (!club) return pack;

  const nextClubs = pack.clubs.filter((c) => c.id !== clubId);
  // Move jogadores do clube removido para Agentes Livres (evita jogador órfão)
  const nextPlayers = pack.players.map((p) =>
    p.clubId === clubId ? { ...p, clubId: FREE_AGENT_CLUB_ID } : p
  );
  const nextCompetitions = pack.competitions.map((comp) => ({
    ...comp,
    clubIds: comp.clubIds.filter((id) => id !== clubId),
  }));

  return {
    ...pack,
    updatedAt: new Date().toISOString(),
    clubs: nextClubs,
    players: nextPlayers,
    competitions: nextCompetitions,
    auditLog: appendAudit(pack, {
      author,
      action: 'CLUB_DELETED',
      targetType: 'CLUB',
      targetLabel: club.nome,
      summary: `Clube ${club.nome} removido; atletas movidos para Agentes Livres.`,
    }),
  };
}

export function upsertPackPlayer(
  pack: SeasonDataPack,
  record: EditablePlayerRecord,
  author = 'Editor'
): SeasonDataPack {
  const exists = pack.players.some((p) => p.id === record.id);
  const targetClub = pack.clubs.find((c) => c.id === record.clubId);
  const cleanRecord: EditablePlayerRecord = {
    ...record,
    nome: record.nome.trim(),
    clubId: record.clubId && record.clubId !== FREE_AGENT_CLUB_ID && targetClub ? record.clubId : FREE_AGENT_CLUB_ID,
    numeroCamisa: Math.max(0, Math.min(99, Math.round(record.numeroCamisa || 0))),
    idade: Math.max(15, Math.min(48, Math.round(record.idade))),
    overall: Math.max(40, Math.min(99, Math.round(record.overall))),
    potencial: Math.max(
      Math.max(40, Math.min(99, Math.round(record.overall))),
      Math.min(99, Math.round(record.potencial))
    ),
    salarioMensal:
      record.salarioMensal > 0
        ? Math.round(record.salarioMensal)
        : calculateBaseMonthlySalary(
            record.posicao,
            record.overall,
            record.idade,
            targetClub?.reputacao ?? 70,
            {
              potencial: record.potencial,
              divisao: targetClub?.divisao ?? 'B',
            }
          ),
    valorMercado:
      record.valorMercado > 0
        ? Math.round(record.valorMercado)
        : estimateMarketValueBRL(record.overall, record.idade, record.potencial),
  };

  // Garante estritamente zero photoUrl
  delete (cleanRecord as EditablePlayerRecord & { photoUrl?: unknown }).photoUrl;

  const nextPlayers = exists
    ? pack.players.map((p) => (p.id === cleanRecord.id ? cleanRecord : p))
    : [...pack.players, cleanRecord];

  return {
    ...pack,
    updatedAt: new Date().toISOString(),
    players: nextPlayers,
    auditLog: appendAudit(pack, {
      author,
      action: exists ? 'PLAYER_UPDATED' : 'PLAYER_CREATED',
      targetType: 'PLAYER',
      targetLabel: cleanRecord.nome,
      summary: `${exists ? 'Atleta atualizado' : 'Novo atleta'}: ${cleanRecord.nome} (${cleanRecord.posicao}, OVR ${cleanRecord.overall}, ${targetClub ? targetClub.sigla : 'Agente Livre'}).`,
    }),
  };
}

export function deletePackPlayer(
  pack: SeasonDataPack,
  playerId: string,
  author = 'Editor'
): SeasonDataPack {
  const player = pack.players.find((p) => p.id === playerId);
  if (!player) return pack;
  return {
    ...pack,
    updatedAt: new Date().toISOString(),
    players: pack.players.filter((p) => p.id !== playerId),
    auditLog: appendAudit(pack, {
      author,
      action: 'PLAYER_DELETED',
      targetType: 'PLAYER',
      targetLabel: player.nome,
      summary: `Jogador ${player.nome} (${player.posicao}, OVR ${player.overall}) removido do pacote.`,
    }),
  };
}

export function upsertPackCompetition(
  pack: SeasonDataPack,
  record: EditableCompetitionRecord,
  author = 'Editor'
): SeasonDataPack {
  const cleanComp: EditableCompetitionRecord = {
    ...record,
    nome: record.nome.trim(),
    nomeCurto: (record.nomeCurto || record.nome).trim(),
    logoUrl: sanitizeImageUrl(record.logoUrl),
    trofeuUrl: sanitizeImageUrl(record.trofeuUrl),
    clubIds: Array.from(new Set(record.clubIds)),
  };

  const exists = pack.competitions.some((c) => c.key === cleanComp.key);
  const nextCompetitions = exists
    ? pack.competitions.map((c) => (c.key === cleanComp.key ? cleanComp : c))
    : [...pack.competitions, cleanComp];

  return {
    ...pack,
    updatedAt: new Date().toISOString(),
    competitions: nextCompetitions,
    auditLog: appendAudit(pack, {
      author,
      action: 'COMPETITION_UPDATED',
      targetType: 'COMPETITION',
      targetLabel: cleanComp.nome,
      summary: `Competição ${cleanComp.nome} atualizada (${cleanComp.clubIds.length} participantes).`,
    }),
  };
}

/**
 * Configura a transição da temporada (quem subiu, quem caiu, quem classificou para Libertadores,
 * Sul-Americana, Supercopa e Recopa) sem recriar clubes nem elencos.
 */
export function applySeasonTransitions(
  pack: SeasonDataPack,
  config: SeasonTransitionConfig,
  author = 'Editor'
): SeasonDataPack {
  const promoSet = new Set(config.promovidosSerieBIds);
  const relegSet = new Set(config.rebaixadosSerieAIds);

  const nextClubs = pack.clubs.map((club) => {
    if (club.ehClubeAuxiliar) return club;
    if (promoSet.has(club.id)) {
      return { ...club, divisao: 'A' as Division, grupoPool: 'SERIE_A' as ClubPoolGroup };
    }
    if (relegSet.has(club.id)) {
      return { ...club, divisao: 'B' as Division, grupoPool: 'SERIE_B' as ClubPoolGroup };
    }
    return club;
  });

  const serieAIds = nextClubs.filter((c) => !c.ehClubeAuxiliar && c.divisao === 'A').map((c) => c.id);
  const serieBIds = nextClubs.filter((c) => !c.ehClubeAuxiliar && c.divisao === 'B').map((c) => c.id);
  const playableSet = new Set(nextClubs.filter((c) => !c.ehClubeAuxiliar).map((c) => c.id));

  const nextCompetitions = pack.competitions.map((comp) => {
    if (comp.key === 'brasileirao-a') return { ...comp, clubIds: serieAIds };
    if (comp.key === 'brasileirao-b') return { ...comp, clubIds: serieBIds };
    if (comp.key === 'libertadores' && config.libertadoresBrIds.length > 0) {
      const foreignIds = comp.clubIds.filter((id) => !playableSet.has(id));
      const merged = Array.from(new Set([...config.libertadoresBrIds, ...foreignIds])).slice(0, 32);
      return { ...comp, clubIds: merged };
    }
    if (comp.key === 'sulamericana' && config.sulAmericanaBrIds.length > 0) {
      const libSet = new Set(config.libertadoresBrIds);
      const foreignIds = comp.clubIds.filter((id) => !playableSet.has(id) && !libSet.has(id));
      const merged = Array.from(new Set([...config.sulAmericanaBrIds, ...foreignIds])).slice(0, 32);
      return { ...comp, clubIds: merged };
    }
    if (comp.key === 'supercopa-brasil' && config.supercopaIds.length === 2) {
      return { ...comp, clubIds: [...config.supercopaIds] };
    }
    if (comp.key === 'recopa-sulamericana' && config.recopaIds.length === 2) {
      return { ...comp, clubIds: [...config.recopaIds] };
    }
    return comp;
  });

  return {
    ...pack,
    updatedAt: new Date().toISOString(),
    clubs: nextClubs,
    competitions: nextCompetitions,
    seasonConfig: config,
    auditLog: appendAudit(pack, {
      author,
      action: 'SEASON_TRANSITIONS_APPLIED',
      targetType: 'SEASON',
      targetLabel: pack.name,
      summary: `Temporada atualizada: ${config.promovidosSerieBIds.length} acesso(s), ${config.rebaixadosSerieAIds.length} rebaixamento(s), ${config.libertadoresBrIds.length} BR na Libertadores, ${config.sulAmericanaBrIds.length} BR na Sul-Americana.`,
    }),
  };
}

// =========================================================================
// MANUTENÇÃO DE LINKS (TESTE EM LOTE + CSV QUEBRADOS + TROCA DE DOMÍNIO)
// =========================================================================

export interface PackImageLinkItem {
  key: string;
  entityType: 'CLUB' | 'COMPETITION';
  entityId: string;
  entityName: string;
  field: 'escudoUrl' | 'logoUrl' | 'trofeuUrl';
  url: string;
}

export function collectPackImageLinks(pack: SeasonDataPack): PackImageLinkItem[] {
  const items: PackImageLinkItem[] = [];
  for (const club of pack.clubs) {
    if (club.escudoUrl?.trim()) {
      items.push({
        key: `CLUB:${club.id}:escudoUrl`,
        entityType: 'CLUB',
        entityId: club.id,
        entityName: club.nome,
        field: 'escudoUrl',
        url: club.escudoUrl.trim(),
      });
    }
  }
  for (const comp of pack.competitions) {
    if (comp.logoUrl?.trim()) {
      items.push({
        key: `COMPETITION:${comp.key}:logoUrl`,
        entityType: 'COMPETITION',
        entityId: comp.key,
        entityName: comp.nome,
        field: 'logoUrl',
        url: comp.logoUrl.trim(),
      });
    }
    if (comp.trofeuUrl?.trim()) {
      items.push({
        key: `COMPETITION:${comp.key}:trofeuUrl`,
        entityType: 'COMPETITION',
        entityId: comp.key,
        entityName: comp.nome,
        field: 'trofeuUrl',
        url: comp.trofeuUrl.trim(),
      });
    }
  }
  return items;
}

export interface LinkAuditSummary {
  totalChecked: number;
  okCount: number;
  mixedHttpCount: number;
  hotlinkBlockedCount: number;
  brokenCount: number;
  records: LinkCheckRecord[];
}

export async function scanPackImageLinks(
  pack: SeasonDataPack,
  options?: {
    concurrency?: number;
    author?: string;
    probeFn?: (url: string) => Promise<ImageLinkProbeResult>;
    onProgress?: (completed: number, total: number, record: LinkCheckRecord) => void;
  }
): Promise<{ pack: SeasonDataPack; summary: LinkAuditSummary }> {
  const items = collectPackImageLinks(pack);
  const nextChecks: Record<string, LinkCheckRecord> = { ...(pack.linkChecks ?? {}) };

  const audited = await runConcurrentLinkAudit(items, {
    concurrency: options?.concurrency ?? 5,
    probeFn: options?.probeFn ?? ((url) => probeImageUrl(url)),
    onProgress: (completed, total, current) => {
      const rec: LinkCheckRecord = {
        key: current.key,
        entityType: current.entityType,
        entityId: current.entityId,
        entityName: current.entityName,
        field: current.field,
        url: current.url,
        status: current.result.status,
        httpStatus: current.result.httpStatus ?? null,
        reason: current.result.reason,
        checkedAt: current.result.checkedAt,
      };
      options?.onProgress?.(completed, total, rec);
    },
  });

  const records: LinkCheckRecord[] = [];
  let okCount = 0;
  let mixedHttpCount = 0;
  let hotlinkBlockedCount = 0;
  let brokenCount = 0;

  for (const item of audited) {
    const rec: LinkCheckRecord = {
      key: item.key,
      entityType: item.entityType,
      entityId: item.entityId,
      entityName: item.entityName,
      field: item.field,
      url: item.url,
      status: item.result.status,
      httpStatus: item.result.httpStatus ?? null,
      reason: item.result.reason,
      checkedAt: item.result.checkedAt,
    };
    nextChecks[rec.key] = rec;
    records.push(rec);

    if (rec.status === 'ok') okCount++;
    else if (rec.status === 'mixed_http') mixedHttpCount++;
    else if (rec.status === 'hotlink_blocked') hotlinkBlockedCount++;
    else brokenCount++;
  }

  const nextPack: SeasonDataPack = {
    ...pack,
    updatedAt: new Date().toISOString(),
    linkChecks: nextChecks,
    auditLog: appendAudit(pack, {
      author: options?.author || 'Editor',
      action: 'LINKS_CHECKED',
      targetType: 'LINKS',
      targetLabel: pack.name,
      summary: `${records.length} links testados: ${okCount} OK, ${mixedHttpCount} HTTP misto, ${hotlinkBlockedCount} bloqueado(s) por hotlink, ${brokenCount} quebrado(s).`,
    }),
  };

  return {
    pack: nextPack,
    summary: {
      totalChecked: records.length,
      okCount,
      mixedHttpCount,
      hotlinkBlockedCount,
      brokenCount,
      records,
    },
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportBrokenLinksCsv(pack: SeasonDataPack): string {
  const header = 'tipo,entidade_id,entidade_nome,campo,url,status,http_status,motivo,verificado_em';
  const rows = Object.values(pack.linkChecks ?? {})
    .filter((r) => r.status !== 'ok')
    .sort((a, b) => a.entityName.localeCompare(b.entityName, 'pt-BR'))
    .map((r) =>
      [
        r.entityType === 'CLUB' ? 'CLUBE' : 'COMPETICAO',
        r.entityId,
        r.entityName,
        r.field,
        r.url,
        r.status,
        r.httpStatus ?? '',
        r.reason,
        r.checkedAt,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  return `\uFEFF${[header, ...rows].join('\n')}`;
}

export function previewBulkDomainReplace(
  pack: SeasonDataPack,
  findText: string,
  replaceText: string
): { changes: BulkReplaceChangeItem[]; invalidAfterCount: number } {
  const needle = findText.trim();
  if (!needle) return { changes: [], invalidAfterCount: 0 };

  const links = collectPackImageLinks(pack);
  const changes: BulkReplaceChangeItem[] = [];
  let invalidAfterCount = 0;

  for (const item of links) {
    if (!item.url.includes(needle)) continue;
    const afterUrl = item.url.split(needle).join(replaceText.trim());
    if (afterUrl === item.url) continue;
    const check = validateImageUrl(afterUrl);
    if (!check.valid) invalidAfterCount++;
    changes.push({
      entityType: item.entityType,
      entityId: item.entityId,
      entityName: item.entityName,
      field: item.field,
      beforeUrl: item.url,
      afterUrl,
    });
  }

  return { changes, invalidAfterCount };
}

export function applyBulkDomainReplace(
  pack: SeasonDataPack,
  findText: string,
  replaceText: string,
  author = 'Editor'
): { pack: SeasonDataPack; changedCount: number; error?: string } {
  const preview = previewBulkDomainReplace(pack, findText, replaceText);
  if (preview.changes.length === 0) {
    return { pack, changedCount: 0 };
  }
  if (preview.invalidAfterCount > 0) {
    return {
      pack,
      changedCount: 0,
      error: `${preview.invalidAfterCount} link(s) ficariam inválidos após a substituição. Operação cancelada (tudo-ou-nada).`,
    };
  }

  const changeByKey = new Map(
    preview.changes.map((c) => [`${c.entityType}:${c.entityId}:${c.field}`, c.afterUrl])
  );

  const nextClubs = pack.clubs.map((c) => {
    const nextUrl = changeByKey.get(`CLUB:${c.id}:escudoUrl`);
    return nextUrl !== undefined ? { ...c, escudoUrl: nextUrl } : c;
  });

  const nextCompetitions = pack.competitions.map((comp) => {
    const nextLogo = changeByKey.get(`COMPETITION:${comp.key}:logoUrl`);
    const nextTrophy = changeByKey.get(`COMPETITION:${comp.key}:trofeuUrl`);
    if (nextLogo === undefined && nextTrophy === undefined) return comp;
    return {
      ...comp,
      ...(nextLogo !== undefined ? { logoUrl: nextLogo } : {}),
      ...(nextTrophy !== undefined ? { trofeuUrl: nextTrophy } : {}),
    };
  });

  return {
    changedCount: preview.changes.length,
    pack: {
      ...pack,
      updatedAt: new Date().toISOString(),
      clubs: nextClubs,
      competitions: nextCompetitions,
      auditLog: appendAudit(pack, {
        author,
        action: 'BULK_URL_REPLACE',
        targetType: 'LINKS',
        targetLabel: `${preview.changes.length} link(s)`,
        summary: `Substituição em massa "${findText.trim()}" → "${replaceText.trim()}" aplicada em ${preview.changes.length} link(s).`,
      }),
    },
  };
}

// =========================================================================
// CRIAÇÃO DE CARREIRA FIXADA NA VERSÃO DO PACOTE + EDIÇÃO AO VIVO NA CARREIRA
// =========================================================================

export function createCareerFromSeasonPack(
  pack: SeasonDataPack,
  nomeTecnico: string,
  clubIdUsuario: string,
  dificuldade: GameDifficulty = 'FACIL',
  selectedSponsor?: SponsorOffer
): CareerSave {
  const seasonYear = pack.seasonYear;
  const playableRecords = pack.clubs.filter((c) => !c.ehClubeAuxiliar);
  const auxRecords = pack.clubs.filter((c) => c.ehClubeAuxiliar);

  const runtimePlayers = pack.players.map(editablePlayerToRuntimePlayer);
  const playersByClub = new Map<string, Player[]>();
  for (const p of runtimePlayers) {
    const arr = playersByClub.get(p.clubId) ?? [];
    arr.push(p);
    playersByClub.set(p.clubId, arr);
  }

  const playableClubsRaw: Club[] = playableRecords.map((rec) => {
    const club = editableClubToRuntimeClub(rec);
    const squad = playersByClub.get(club.id) ?? [];
    const titularesIds = selectBestStartingXI(squad, club.tatica.formacao);
    const reservasIds = selectBestBench(squad, titularesIds, MAX_BENCH_SIZE);
    return {
      ...club,
      tatica: {
        ...club.tatica,
        titularesIds,
        reservasIds,
        capitaoId: titularesIds[0],
      },
    };
  });

  const auxClubs: Club[] = auxRecords.map((rec) => editableClubToRuntimeClub(rec));

  const competitionOverrides: Record<string, SeasonPackCompetitionOverride> = {};
  for (const comp of pack.competitions) {
    competitionOverrides[comp.key] = {
      nome: `${comp.nome} ${seasonYear}`.replace(new RegExp(`(${seasonYear})\\s+\\1$`), '$1'),
      nomeCurto: comp.nomeCurto,
      formato: comp.formato,
      logoUrl: comp.logoUrl,
      trofeuUrl: comp.trofeuUrl,
      clubIds: comp.clubIds,
    };
  }

  const budgetMult = dificuldade === 'DIFICIL' ? 0.85 : 1.2;
  const baseUserClub = playableClubsRaw.find((c) => c.id === clubIdUsuario) ?? playableClubsRaw[0];
  const initialSponsorOffer =
    selectedSponsor ?? generateInitialSponsorOffers(baseUserClub, dificuldade)[0];

  const rawSeason = buildSeasonState(playableClubsRaw, seasonYear, undefined, {
    extraClubs: auxClubs,
    competitionOverrides,
  });

  const temporada: SeasonState = {
    ...rawSeason,
    janelaTransferenciasAberta: getTransferWindowStatus(rawSeason.dataAtual).isMarketOpen,
  };

  const activeSponsor: ActiveSponsorContract | null = initialSponsorOffer
    ? activateSponsorOffer(initialSponsorOffer, seasonYear, temporada.dataAtual)
    : null;

  const sponsorInitialCash = activeSponsor
    ? activeSponsor.luvasAssinaturaBRL + activeSponsor.valorMensalBRL
    : 0;

  const clubs = playableClubsRaw.map((c) =>
    c.id === baseUserClub.id
      ? {
          ...c,
          orcamentoInicial: Math.round(c.orcamentoInicial * budgetMult),
          orcamentoAtual: Math.round(c.orcamentoInicial * budgetMult) + sponsorInitialCash,
        }
      : c
  );
  const userClub = clubs.find((c) => c.id === baseUserClub.id) ?? clubs[0];

  const now = new Date().toISOString();
  const initialLedger: FinancialTransaction[] = [
    {
      id: `tx-init-${Date.now()}-1`,
      data: temporada.dataAtual,
      descricao: `Orçamento inicial aprovado pela diretoria (${userClub.nome} · Pacote ${pack.name} v${pack.version})`,
      categoria: 'ORCAMENTO_INICIAL',
      valor: userClub.orcamentoInicial,
    },
  ];

  const initialNews: NewsItem[] = [];
  if (activeSponsor) {
    if (activeSponsor.luvasAssinaturaBRL > 0) {
      initialLedger.push({
        id: `tx-init-spon-luvas-${Date.now()}`,
        data: temporada.dataAtual,
        descricao: `Bônus de assinatura Patrocínio Master — ${activeSponsor.empresa}`,
        categoria: 'PATROCINIO',
        valor: activeSponsor.luvasAssinaturaBRL,
      });
    }
    initialLedger.push({
      id: `tx-init-spon-m1-${Date.now()}`,
      data: temporada.dataAtual,
      descricao: `1ª parcela mensal Patrocínio Master — ${activeSponsor.empresa}`,
      categoria: 'PATROCINIO',
      valor: activeSponsor.valorMensalBRL,
    });
    initialNews.push({
      id: `news-init-spon-${Date.now()}`,
      data: temporada.dataAtual,
      titulo: `${userClub.nome} fecha patrocínio master com ${activeSponsor.empresa}`,
      resumo: `Contrato de ${formatCurrencyBRL(activeSponsor.valorAnualBRL, true)}/ano por ${activeSponsor.duracaoAnos} temporada(s) (${activeSponsor.setorLabel}).`,
      tipo: 'PATROCINIO',
      clubId: userClub.id,
      valor: activeSponsor.valorAnualBRL,
    });
  }

  return ensureCareerBoardState(
    ensureCareerDevelopmentState({
      schemaVersion: 3,
      id: `career-${Date.now()}`,
      criadoEm: now,
      atualizadoEm: now,
      nomeTecnico: nomeTecnico.trim() || 'Treinador',
      clubIdUsuario: userClub.id,
      clubes: clubs,
      clubesAuxiliares: auxClubs,
      jogadores: runtimePlayers,
      temporada,
      financasHistorico: initialLedger,
      elencosCustomizadosIds: [],
      historicoTemporadas: [],
      noticias: initialNews,
      dificuldade,
      propostasRecebidas: [],
      patrocinioAtivo: activeSponsor,
      ofertasPatrocinio: [],
      pedidosTransferencia: [],
      financasEstado: createInitialFinancialState(temporada.dataAtual),
      dataPackId: pack.id,
      dataPackName: pack.name,
      dataPackVersion: pack.version,
    })
  );
}

/**
 * Aplica explicitamente uma edição de clube/competição/jogador na carreira ABERTA
 * (somente quando o usuário clica explicitamente em "Aplicar na Carreira Atual" no Editor).
 * Nunca afeta outras carreiras salvas.
 */
export function applyPackVisualAndClubEditsToOpenCareer(
  career: CareerSave,
  pack: SeasonDataPack
): CareerSave {
  const packClubMap = new Map(pack.clubs.map((c) => [c.id, c]));
  const packCompMap = new Map(pack.competitions.map((c) => [c.key, c]));

  const nextClubs = career.clubes.map((club) => {
    const edited = packClubMap.get(club.id);
    if (!edited) return club;
    return {
      ...editableClubToRuntimeClub(edited, club),
      // Preserva caixa e divisão da carreira em andamento
      divisao: club.divisao,
      orcamentoAtual: club.orcamentoAtual,
      tatica: club.tatica,
    };
  });

  const existingAuxMap = new Map((career.clubesAuxiliares ?? []).map((c) => [c.id, c]));
  const nextAuxClubs: Club[] = pack.clubs
    .filter((c) => c.ehClubeAuxiliar)
    .map((rec) => editableClubToRuntimeClub(rec, existingAuxMap.get(rec.id)));

  // Atualiza estádio nas partidas ainda agendadas caso o estádio do mandante tenha sido renomeado
  const updatedAllMap = new Map<string, Club>([
    ...nextAuxClubs.map((c) => [c.id, c] as const),
    ...nextClubs.map((c) => [c.id, c] as const),
  ]);

  const nextFixtures = career.temporada.partidas.map((f) => {
    if (f.status !== 'AGENDADO') return f;
    const home = updatedAllMap.get(f.homeClubId);
    if (!home || !home.estadio || f.estadio === home.estadio) return f;
    return { ...f, estadio: home.estadio };
  });

  const nextCompetitions = career.temporada.competicoes.map((comp) => {
    const baseKey = getCompetitionBaseKey(comp.id);
    const edited = packCompMap.get(baseKey);
    if (!edited) return comp;
    return {
      ...comp,
      nome: `${edited.nome} ${comp.temporada}`.replace(new RegExp(`(${comp.temporada})\\s+\\1$`), '$1'),
      nomeCurto: edited.nomeCurto,
      formato: edited.formato,
      logoUrl: edited.logoUrl,
      trofeuUrl: edited.trofeuUrl,
      trophyUrl: edited.trofeuUrl,
    };
  });

  return {
    ...career,
    atualizadoEm: new Date().toISOString(),
    clubes: nextClubs,
    clubesAuxiliares: nextAuxClubs,
    temporada: {
      ...career.temporada,
      competicoes: nextCompetitions,
      partidas: nextFixtures,
    },
  };
}

/**
 * Garante que nenhum dado de imagem binário, base64 ou campo photoUrl exista em um objeto serializado.
 */
export function auditPayloadForForbiddenMedia(payload: unknown): {
  clean: boolean;
  violations: string[];
} {
  const violations: string[] = [];
  const walk = (node: unknown, path: string, depth: number) => {
    if (depth > 14 || node === null || node === undefined) return;
    if (typeof node === 'string') {
      const lower = node.trim().toLowerCase();
      if (lower.startsWith('data:image') || lower.includes(';base64,')) {
        violations.push(`${path}: contém base64/data URI proibido.`);
      } else if (lower.startsWith('javascript:') || lower.startsWith('blob:')) {
        violations.push(`${path}: contém esquema proibido (${lower.slice(0, 16)}).`);
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, `${path}[${idx}]`, depth + 1));
      return;
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (k === 'photoUrl' || k === 'foto_url' || k === 'playerPhotoOverrides') {
          violations.push(`${path}.${k}: campo de foto de jogador proibido.`);
          continue;
        }
        walk(v, `${path}.${k}`, depth + 1);
      }
    }
  };
  walk(payload, '$', 0);
  return { clean: violations.length === 0, violations };
}

export { CONMEBOL_CLUBS, EXTERNAL_STATE_CLUBS };
