import {
  CareerSave,
  Club,
  Competition,
  CompetitionCategory,
  Division,
  ExternalPlayerInput,
  ExternalSquadImportPayload,
  Player,
} from '../types';
import { createInitialClubs } from '../data/clubs';
import {
  MAX_BENCH_SIZE,
  ParsedExternalClubPatch,
  exportClubSquadToJson,
  generateAllSquads,
  parseExternalSquadJson,
  selectBestBench,
  selectBestStartingXI,
} from './squadGenerator';
import { sanitizeImageUrl } from './formatters';

export const CUSTOM_DB_STORAGE_KEY = 'brasileiro_manager_custom_db_v1';

export interface CompetitionTrophyCatalogItem {
  key: string;
  nome: string;
  nomeCurto: string;
  sigla: string;
  corDestaque: string;
  categoria: CompetitionCategory;
  divisao?: Division;
  grupo: 'Nacionais' | 'Internacionais' | 'Estaduais & Regionais';
}

export const COMPETITION_TROPHY_CATALOG: CompetitionTrophyCatalogItem[] = [
  // Nacionais
  {
    key: 'brasileirao-a',
    nome: 'Brasileirão Série A',
    nomeCurto: 'Série A',
    sigla: 'BSA',
    corDestaque: '#10B981',
    categoria: 'BRASILEIRAO',
    divisao: 'A',
    grupo: 'Nacionais',
  },
  {
    key: 'brasileirao-b',
    nome: 'Brasileirão Série B',
    nomeCurto: 'Série B',
    sigla: 'BSB',
    corDestaque: '#38BDF8',
    categoria: 'BRASILEIRAO',
    divisao: 'B',
    grupo: 'Nacionais',
  },
  {
    key: 'copa-brasil',
    nome: 'Copa do Brasil',
    nomeCurto: 'Copa do Brasil',
    sigla: 'CDB',
    corDestaque: '#22C55E',
    categoria: 'COPA_BRASIL',
    grupo: 'Nacionais',
  },
  {
    key: 'supercopa-brasil',
    nome: 'Supercopa do Brasil',
    nomeCurto: 'Supercopa do Brasil',
    sigla: 'SCB',
    corDestaque: '#FACC15',
    categoria: 'SUPERCOPA_BRASIL',
    grupo: 'Nacionais',
  },
  // Internacionais
  {
    key: 'libertadores',
    nome: 'Copa Libertadores',
    nomeCurto: 'Libertadores',
    sigla: 'LIB',
    corDestaque: '#F59E0B',
    categoria: 'LIBERTADORES',
    grupo: 'Internacionais',
  },
  {
    key: 'sulamericana',
    nome: 'Copa Sul-Americana',
    nomeCurto: 'Sul-Americana',
    sigla: 'SUL',
    corDestaque: '#6366F1',
    categoria: 'SUL_AMERICANA',
    grupo: 'Internacionais',
  },
  {
    key: 'recopa-sulamericana',
    nome: 'Recopa Sul-Americana',
    nomeCurto: 'Recopa Sul-Americana',
    sigla: 'REC',
    corDestaque: '#2DD4BF',
    categoria: 'RECOPA_SULAMERICANA',
    grupo: 'Internacionais',
  },
  {
    key: 'mundial',
    nome: 'Mundial de Clubes',
    nomeCurto: 'Mundial',
    sigla: 'MUN',
    corDestaque: '#EC4899',
    categoria: 'MUNDIAL',
    grupo: 'Internacionais',
  },
  // Estaduais & Regionais
  {
    key: 'estadual-paulistao',
    nome: 'Campeonato Paulista',
    nomeCurto: 'Paulistão',
    sigla: 'PAU',
    corDestaque: '#EF4444',
    categoria: 'ESTADUAL',
    grupo: 'Estaduais & Regionais',
  },
  {
    key: 'estadual-carioca',
    nome: 'Campeonato Carioca',
    nomeCurto: 'Carioca',
    sigla: 'CAR',
    corDestaque: '#38BDF8',
    categoria: 'ESTADUAL',
    grupo: 'Estaduais & Regionais',
  },
  {
    key: 'estadual-mineiro',
    nome: 'Campeonato Mineiro',
    nomeCurto: 'Mineiro',
    sigla: 'MIN',
    corDestaque: '#F97316',
    categoria: 'ESTADUAL',
    grupo: 'Estaduais & Regionais',
  },
  {
    key: 'estadual-gaucho',
    nome: 'Campeonato Gaúcho',
    nomeCurto: 'Gauchão',
    sigla: 'GAU',
    corDestaque: '#22C55E',
    categoria: 'ESTADUAL',
    grupo: 'Estaduais & Regionais',
  },
  {
    key: 'estadual-paranaense',
    nome: 'Campeonato Paranaense',
    nomeCurto: 'Paranaense',
    sigla: 'PAR',
    corDestaque: '#14B8A6',
    categoria: 'ESTADUAL',
    grupo: 'Estaduais & Regionais',
  },
  {
    key: 'estadual-catarinense',
    nome: 'Campeonato Catarinense',
    nomeCurto: 'Catarinense',
    sigla: 'CAT',
    corDestaque: '#84CC16',
    categoria: 'ESTADUAL',
    grupo: 'Estaduais & Regionais',
  },
  {
    key: 'estadual-goiano',
    nome: 'Campeonato Goiano',
    nomeCurto: 'Goiano',
    sigla: 'GOI',
    corDestaque: '#EAB308',
    categoria: 'ESTADUAL',
    grupo: 'Estaduais & Regionais',
  },
  {
    key: 'estadual-nordeste',
    nome: 'Copa do Nordeste',
    nomeCurto: 'Copa do Nordeste',
    sigla: 'CNE',
    corDestaque: '#F59E0B',
    categoria: 'ESTADUAL',
    grupo: 'Estaduais & Regionais',
  },
  {
    key: 'estadual-verde',
    nome: 'Copa Verde',
    nomeCurto: 'Copa Verde',
    sigla: 'CVE',
    corDestaque: '#10B981',
    categoria: 'ESTADUAL',
    grupo: 'Estaduais & Regionais',
  },
];

export function getCompetitionBaseKey(competitionId: string): string {
  return competitionId.replace(/-\d{4}$/, '').toLowerCase();
}

export interface CustomClubOverride {
  clubId: string;
  logoUrl?: string;
  nome?: string;
  nomeCompleto?: string;
  estadio?: string;
  capacidade?: number;
  reputacao?: number;
  customSquad?: ExternalPlayerInput[];
  playerPhotoOverrides?: Record<string, string>; // normalizedName -> photoUrl
}

export interface CustomDatabasePack {
  version: 1;
  updatedAt: string;
  clubs: Record<string, CustomClubOverride>;
  competitionTrophies?: Record<string, string>; // competition baseKey -> trophyUrl
}

export interface ParsedBulkClubEntry {
  club: Club;
  clubPatch: ParsedExternalClubPatch;
  fullSquadPlayers?: Player[];
  rawExternalPlayers?: ExternalPlayerInput[];
  playerPhotoPatches: Array<{
    playerName: string;
    normalizedName: string;
    photoUrl: string;
  }>;
  warnings: string[];
  sourceLabel?: string;
}

export interface BulkParseResult {
  entries: ParsedBulkClubEntry[];
  trophies?: Record<string, string>;
  unmatched: string[];
  warnings: string[];
  errors: string[];
}

export function normalizeTextKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function createEmptyCustomDatabase(): CustomDatabasePack {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    clubs: {},
    competitionTrophies: {},
  };
}

export function sanitizeCustomDatabasePack(rawPack: unknown): CustomDatabasePack {
  try {
    const parsed = rawPack as Partial<CustomDatabasePack>;
    if (!parsed || typeof parsed !== 'object') {
      return createEmptyCustomDatabase();
    }
    const sanitizedClubs: Record<string, CustomClubOverride> = {};
    if (parsed.clubs && typeof parsed.clubs === 'object') {
      for (const [clubId, override] of Object.entries(parsed.clubs)) {
        if (!override || typeof override !== 'object') continue;
        const cleanOverride: CustomClubOverride = {
          clubId,
        };
        const cleanLogo = sanitizeImageUrl(override.logoUrl);
        if (cleanLogo) cleanOverride.logoUrl = cleanLogo;
        if (typeof override.nome === 'string' && override.nome.trim()) {
          cleanOverride.nome = override.nome.trim();
        }
        if (typeof override.nomeCompleto === 'string' && override.nomeCompleto.trim()) {
          cleanOverride.nomeCompleto = override.nomeCompleto.trim();
        }
        if (typeof override.estadio === 'string' && override.estadio.trim()) {
          cleanOverride.estadio = override.estadio.trim();
        }
        if (typeof override.capacidade === 'number' && override.capacidade > 0) {
          cleanOverride.capacidade = Math.round(override.capacidade);
        }
        if (typeof override.reputacao === 'number' && override.reputacao >= 1 && override.reputacao <= 100) {
          cleanOverride.reputacao = Math.round(override.reputacao);
        }
        if (Array.isArray(override.customSquad) && override.customSquad.length >= 11) {
          cleanOverride.customSquad = override.customSquad.map((p) => ({
            ...p,
            photoUrl: sanitizeImageUrl(p.photoUrl),
          }));
        }
        if (override.playerPhotoOverrides && typeof override.playerPhotoOverrides === 'object') {
          const cleanPhotos: Record<string, string> = {};
          for (const [key, url] of Object.entries(override.playerPhotoOverrides)) {
            const safe = sanitizeImageUrl(url);
            if (safe && key.trim()) {
              cleanPhotos[normalizeTextKey(key)] = safe;
            }
          }
          if (Object.keys(cleanPhotos).length > 0) {
            cleanOverride.playerPhotoOverrides = cleanPhotos;
          }
        }
        if (hasAnyClubCustomization(cleanOverride)) {
          sanitizedClubs[clubId] = cleanOverride;
        }
      }
    }

    const sanitizedTrophies: Record<string, string> = {};
    if (parsed.competitionTrophies && typeof parsed.competitionTrophies === 'object') {
      for (const [key, url] of Object.entries(parsed.competitionTrophies)) {
        const safe = sanitizeImageUrl(url);
        if (safe && key.trim()) {
          sanitizedTrophies[getCompetitionBaseKey(key.trim())] = safe;
        }
      }
    }

    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      clubs: sanitizedClubs,
      competitionTrophies: sanitizedTrophies,
    };
  } catch {
    return createEmptyCustomDatabase();
  }
}

export function loadCustomDatabase(): CustomDatabasePack {
  return createEmptyCustomDatabase();
}

export function saveCustomDatabase(_pack: CustomDatabasePack): { ok: boolean; error?: string } {
  return { ok: true };
}

export function clearCustomDatabase(): CustomDatabasePack {
  return createEmptyCustomDatabase();
}

export function hasAnyClubCustomization(override?: CustomClubOverride): boolean {
  if (!override) return false;
  return Boolean(
    override.logoUrl ||
      override.nome ||
      override.nomeCompleto ||
      override.estadio ||
      override.capacidade ||
      override.reputacao ||
      (override.customSquad && override.customSquad.length >= 11) ||
      (override.playerPhotoOverrides && Object.keys(override.playerPhotoOverrides).length > 0)
  );
}

export function countCustomizedClubs(pack: CustomDatabasePack): number {
  return Object.values(pack.clubs).filter(hasAnyClubCustomization).length;
}

export function countCustomizedTrophies(pack: CustomDatabasePack): number {
  if (!pack.competitionTrophies) return 0;
  return Object.values(pack.competitionTrophies).filter((u) => Boolean(sanitizeImageUrl(u))).length;
}

export function updatePackTrophies(
  pack: CustomDatabasePack,
  trophyUpdates: Record<string, string>
): CustomDatabasePack {
  const nextTrophies: Record<string, string> = { ...(pack.competitionTrophies ?? {}) };

  for (const [rawKey, rawUrl] of Object.entries(trophyUpdates)) {
    const baseKey = getCompetitionBaseKey(rawKey);
    const clean = sanitizeImageUrl(rawUrl);
    if (clean) {
      nextTrophies[baseKey] = clean;
    } else {
      delete nextTrophies[baseKey];
    }
  }

  return {
    ...pack,
    version: 1,
    updatedAt: new Date().toISOString(),
    competitionTrophies: nextTrophies,
  };
}

export function applyTrophiesToCompetitions(
  competitions: Competition[],
  trophyMap?: Record<string, string>
): Competition[] {
  if (!trophyMap || Object.keys(trophyMap).length === 0) return competitions;
  return competitions.map((comp) => {
    const baseKey = getCompetitionBaseKey(comp.id);
    if (trophyMap[baseKey] === undefined) return comp;
    const clean = sanitizeImageUrl(trophyMap[baseKey]);
    return {
      ...comp,
      trophyUrl: clean,
    };
  });
}

export function extractTrophyMapFromCompetitions(
  competitions: Competition[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const comp of competitions) {
    const clean = sanitizeImageUrl(comp.trophyUrl);
    if (clean) {
      map[getCompetitionBaseKey(comp.id)] = clean;
    }
  }
  return map;
}

export function getCustomClubLogosMap(pack: CustomDatabasePack): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [clubId, override] of Object.entries(pack.clubs)) {
    if (override.logoUrl) {
      result[clubId] = override.logoUrl;
    }
  }
  return result;
}

/**
 * Localiza o clube correspondente no banco por id, sigla, nome ou nome completo.
 */
export function findMatchingClub(
  hint: {
    id?: string;
    clubId?: string;
    shortName?: string;
    clubSigla?: string;
    name?: string;
    nome?: string;
    keyHint?: string;
  },
  clubs: Club[]
): Club | null {
  const rawId = (hint.id ?? hint.clubId ?? hint.keyHint ?? '').trim().toLowerCase();
  if (rawId) {
    const exactId = clubs.find((c) => c.id.toLowerCase() === rawId);
    if (exactId) return exactId;
    const normId = normalizeTextKey(rawId);
    const byNormId = clubs.find((c) => normalizeTextKey(c.id) === normId);
    if (byNormId) return byNormId;
  }

  const rawSigla = (hint.shortName ?? hint.clubSigla ?? '').trim().toUpperCase();
  if (rawSigla) {
    const bySigla = clubs.find((c) => c.sigla.toUpperCase() === rawSigla);
    if (bySigla) return bySigla;
  }

  const rawName = (hint.name ?? hint.nome ?? hint.keyHint ?? '').trim();
  if (rawName) {
    const normName = normalizeTextKey(rawName);
    const exactName = clubs.find(
      (c) =>
        normalizeTextKey(c.nome) === normName ||
        normalizeTextKey(c.nomeCompleto) === normName
    );
    if (exactName) return exactName;

    // Fallback: corresponde quando o nome completo oficial contém o nome curto (ex.: "SE Palmeiras" -> "Palmeiras")
    const containsMatches = clubs.filter((c) => {
      const nShort = normalizeTextKey(c.nome);
      const nFull = normalizeTextKey(c.nomeCompleto);
      return (
        (nShort.length >= 4 && normName.includes(nShort)) ||
        (normName.length >= 4 && (nShort.includes(normName) || nFull.includes(normName)))
      );
    });
    if (containsMatches.length === 1) {
      return containsMatches[0];
    }
  }

  return null;
}

interface RawClubCandidate {
  keyHint?: string;
  payload: Record<string, unknown>;
}

function extractRawClubCandidates(parsed: unknown): RawClubCandidate[] {
  if (Array.isArray(parsed)) {
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((payload) => ({ payload }));
  }

  if (!parsed || typeof parsed !== 'object') {
    return [];
  }

  const obj = parsed as Record<string, unknown>;

  // Formato wrapper: { clubs: [...] } ou { clubes: [...] } ou { times: [...] }
  const wrappedArray = obj.clubs ?? obj.clubes ?? obj.times;
  if (Array.isArray(wrappedArray)) {
    return wrappedArray
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((payload) => ({ payload }));
  }

  // Formato clube único: contém players/jogadores ou identificadores diretos de clube
  const looksLikeSingleClub =
    Array.isArray(obj.players) ||
    Array.isArray(obj.jogadores) ||
    typeof obj.id === 'string' ||
    typeof obj.clubId === 'string' ||
    typeof obj.shortName === 'string' ||
    typeof obj.clubSigla === 'string' ||
    typeof obj.logoUrl === 'string' ||
    typeof obj.stadium === 'string';

  if (looksLikeSingleClub) {
    return [{ payload: obj }];
  }

  // Formato mapa indexado por clubId: { "palmeiras": { logoUrl: "...", players: [...] }, ... }
  const entries = Object.entries(obj).filter(
    ([, val]) => Boolean(val && typeof val === 'object' && !Array.isArray(val))
  );
  if (entries.length > 0) {
    return entries.map(([keyHint, val]) => ({
      keyHint,
      payload: val as Record<string, unknown>,
    }));
  }

  return [];
}

function parseSingleBulkClubCandidate(
  candidate: RawClubCandidate,
  availableClubs: Club[],
  seasonYear: number,
  sourceLabel?: string
): { entry?: ParsedBulkClubEntry; unmatchedHint?: string; error?: string } {
  const raw = candidate.payload as Partial<ExternalSquadImportPayload> & {
    nome?: string;
    estadio?: string;
    capacidade?: number;
    reputacao?: number;
  };

  const targetClub = findMatchingClub(
    {
      id: typeof raw.id === 'string' ? raw.id : undefined,
      clubId: typeof raw.clubId === 'string' ? raw.clubId : undefined,
      shortName: typeof raw.shortName === 'string' ? raw.shortName : undefined,
      clubSigla: typeof raw.clubSigla === 'string' ? raw.clubSigla : undefined,
      name: typeof raw.name === 'string' ? raw.name : undefined,
      nome: typeof raw.nome === 'string' ? raw.nome : undefined,
      keyHint: candidate.keyHint,
    },
    availableClubs
  );

  if (!targetClub) {
    const label =
      raw.name || raw.nome || raw.id || raw.clubId || raw.shortName || candidate.keyHint || 'Clube sem ID';
    return {
      unmatchedHint: sourceLabel ? `${label} (${sourceLabel})` : String(label),
    };
  }

  const warnings: string[] = [];
  const clubPatch: ParsedExternalClubPatch = {};

  if (typeof raw.name === 'string' && raw.name.trim()) {
    clubPatch.nomeCompleto = raw.name.trim();
  }
  const stadiumVal = typeof raw.stadium === 'string' ? raw.stadium : raw.estadio;
  if (typeof stadiumVal === 'string' && stadiumVal.trim()) {
    clubPatch.estadio = stadiumVal.trim();
  }
  const capacityVal = typeof raw.capacity === 'number' ? raw.capacity : raw.capacidade;
  if (typeof capacityVal === 'number' && capacityVal > 0) {
    clubPatch.capacidade = Math.round(capacityVal);
  }
  const repVal = typeof raw.reputation === 'number' ? raw.reputation : raw.reputacao;
  if (typeof repVal === 'number' && repVal >= 1 && repVal <= 100) {
    clubPatch.reputacao = Math.round(repVal);
  }
  if (typeof raw.logoUrl === 'string' && raw.logoUrl.trim()) {
    const cleanLogo = sanitizeImageUrl(raw.logoUrl);
    if (cleanLogo) {
      clubPatch.logoUrl = cleanLogo;
    } else {
      warnings.push(`${targetClub.sigla}: logoUrl ignorada por não ser uma URL http(s) válida.`);
    }
  }

  const rawPlayersList = Array.isArray(raw.players)
    ? raw.players
    : Array.isArray(raw.jogadores)
      ? raw.jogadores
      : null;

  let fullSquadPlayers: Player[] | undefined;
  let rawExternalPlayers: ExternalPlayerInput[] | undefined;
  const playerPhotoPatches: ParsedBulkClubEntry['playerPhotoPatches'] = [];

  if (rawPlayersList && rawPlayersList.length > 0) {
    const hasPositions = rawPlayersList.every(
      (item) =>
        item &&
        typeof item === 'object' &&
        typeof (item.position ?? item.posicao) === 'string' &&
        String(item.position ?? item.posicao).trim().length > 0
    );

    if (rawPlayersList.length >= 11 && hasPositions) {
      try {
        const parsedSquad = parseExternalSquadJson(
          JSON.stringify({
            ...raw,
            players: rawPlayersList,
          }),
          targetClub,
          seasonYear
        );
        fullSquadPlayers = parsedSquad.players;
        rawExternalPlayers = rawPlayersList.map((item) => ({
          ...item,
          photoUrl: sanitizeImageUrl(item.photoUrl),
        }));
        warnings.push(...parsedSquad.warnings.map((w) => `${targetClub.sigla}: ${w}`));
      } catch (err) {
        return {
          error: `${targetClub.nome}: ${
            err instanceof Error ? err.message : 'erro ao validar elenco'
          }`,
        };
      }
    } else {
      // Modo parcial: aplica atualizações de foto por nome do jogador
      for (const item of rawPlayersList) {
        if (!item || typeof item !== 'object') continue;
        const playerName = String(item.name ?? item.nome ?? '').trim();
        const photoUrl = sanitizeImageUrl(item.photoUrl);
        if (playerName && photoUrl) {
          playerPhotoPatches.push({
            playerName,
            normalizedName: normalizeTextKey(playerName),
            photoUrl,
          });
        }
      }
      if (rawPlayersList.length < 11 && playerPhotoPatches.length === 0) {
        warnings.push(
          `${targetClub.sigla}: lista com ${rawPlayersList.length} jogador(es) ignorada (para substituir o elenco completo são necessários pelo menos 11 atletas, ou informe photoUrl para atualizar fotos).`
        );
      }
    }
  }

  return {
    entry: {
      club: targetClub,
      clubPatch,
      fullSquadPlayers,
      rawExternalPlayers,
      playerPhotoPatches,
      warnings,
      sourceLabel,
    },
  };
}

/**
 * Analisa um JSON contendo 1, vários ou todos os 40 clubes de uma só vez.
 */
export function parseBulkClubsJson(
  rawJson: string,
  availableClubs: Club[],
  seasonYear = 2026,
  sourceLabel?: string
): BulkParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      entries: [],
      unmatched: [],
      warnings: [],
      errors: [
        sourceLabel
          ? `${sourceLabel}: JSON inválido. Verifique aspas, vírgulas e chaves.`
          : 'JSON inválido. Verifique a sintaxe (aspas, vírgulas e chaves).',
      ],
    };
  }

  const extractedTrophies: Record<string, string> = {};
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const rootObj = parsed as Record<string, unknown>;
    const rawTrophies = rootObj.trophies ?? rootObj.trofeus ?? rootObj.competitionTrophies;
    if (rawTrophies && typeof rawTrophies === 'object' && !Array.isArray(rawTrophies)) {
      const validKeys = new Set(COMPETITION_TROPHY_CATALOG.map((item) => item.key));
      for (const [k, v] of Object.entries(rawTrophies as Record<string, unknown>)) {
        if (typeof v !== 'string') continue;
        const baseKey = getCompetitionBaseKey(k.trim());
        const clean = sanitizeImageUrl(v);
        if (clean && validKeys.has(baseKey)) {
          extractedTrophies[baseKey] = clean;
        }
      }
    }
  }

  const candidates = extractRawClubCandidates(parsed);
  if (candidates.length === 0 && Object.keys(extractedTrophies).length === 0) {
    return {
      entries: [],
      unmatched: [],
      warnings: [],
      errors: [
        sourceLabel
          ? `${sourceLabel}: nenhum clube ou troféu encontrado no arquivo.`
          : 'Nenhum clube reconhecido. Use { "clubs": [...] }, um array [...] de clubes ou o objeto de um clube.',
      ],
    };
  }

  const entriesByClubId = new Map<string, ParsedBulkClubEntry>();
  const unmatched: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  for (const candidate of candidates) {
    const res = parseSingleBulkClubCandidate(candidate, availableClubs, seasonYear, sourceLabel);
    if (res.error) {
      errors.push(res.error);
      continue;
    }
    if (res.unmatchedHint) {
      unmatched.push(res.unmatchedHint);
      continue;
    }
    if (res.entry) {
      warnings.push(...res.entry.warnings);
      const prev = entriesByClubId.get(res.entry.club.id);
      if (prev) {
        entriesByClubId.set(res.entry.club.id, {
          ...prev,
          clubPatch: { ...prev.clubPatch, ...res.entry.clubPatch },
          fullSquadPlayers: res.entry.fullSquadPlayers ?? prev.fullSquadPlayers,
          rawExternalPlayers: res.entry.rawExternalPlayers ?? prev.rawExternalPlayers,
          playerPhotoPatches: [...prev.playerPhotoPatches, ...res.entry.playerPhotoPatches],
          warnings: [...prev.warnings, ...res.entry.warnings],
        });
      } else {
        entriesByClubId.set(res.entry.club.id, res.entry);
      }
    }
  }

  return {
    entries: Array.from(entriesByClubId.values()),
    trophies: Object.keys(extractedTrophies).length > 0 ? extractedTrophies : undefined,
    unmatched,
    warnings,
    errors,
  };
}

/**
 * Analisa múltiplos arquivos .json enviados simultaneamente (ex.: 40 arquivos, 1 por clube).
 */
export function parseMultipleBulkJsonFiles(
  files: Array<{ fileName: string; content: string }>,
  availableClubs: Club[],
  seasonYear = 2026
): BulkParseResult {
  const combinedByClub = new Map<string, ParsedBulkClubEntry>();
  const combinedTrophies: Record<string, string> = {};
  const unmatched: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  for (const file of files) {
    const res = parseBulkClubsJson(file.content, availableClubs, seasonYear, file.fileName);
    if (res.trophies) {
      Object.assign(combinedTrophies, res.trophies);
    }
    unmatched.push(...res.unmatched);
    warnings.push(...res.warnings);
    errors.push(...res.errors);
    for (const entry of res.entries) {
      const prev = combinedByClub.get(entry.club.id);
      if (prev) {
        combinedByClub.set(entry.club.id, {
          ...prev,
          clubPatch: { ...prev.clubPatch, ...entry.clubPatch },
          fullSquadPlayers: entry.fullSquadPlayers ?? prev.fullSquadPlayers,
          rawExternalPlayers: entry.rawExternalPlayers ?? prev.rawExternalPlayers,
          playerPhotoPatches: [...prev.playerPhotoPatches, ...entry.playerPhotoPatches],
          warnings: [...prev.warnings, ...entry.warnings],
        });
      } else {
        combinedByClub.set(entry.club.id, entry);
      }
    }
  }

  return {
    entries: Array.from(combinedByClub.values()),
    trophies: Object.keys(combinedTrophies).length > 0 ? combinedTrophies : undefined,
    unmatched,
    warnings,
    errors,
  };
}

export function mergeBulkEntriesIntoPack(
  pack: CustomDatabasePack,
  entries: ParsedBulkClubEntry[]
): CustomDatabasePack {
  const nextClubs: Record<string, CustomClubOverride> = { ...pack.clubs };

  for (const entry of entries) {
    const clubId = entry.club.id;
    const existing: CustomClubOverride = nextClubs[clubId]
      ? {
          ...nextClubs[clubId],
          playerPhotoOverrides: { ...(nextClubs[clubId].playerPhotoOverrides ?? {}) },
        }
      : { clubId };

    if (entry.clubPatch.logoUrl) existing.logoUrl = entry.clubPatch.logoUrl;
    if (entry.clubPatch.nomeCompleto) existing.nomeCompleto = entry.clubPatch.nomeCompleto;
    if (entry.clubPatch.estadio) existing.estadio = entry.clubPatch.estadio;
    if (entry.clubPatch.capacidade) existing.capacidade = entry.clubPatch.capacidade;
    if (entry.clubPatch.reputacao) existing.reputacao = entry.clubPatch.reputacao;

    if (entry.rawExternalPlayers && entry.rawExternalPlayers.length >= 11) {
      existing.customSquad = entry.rawExternalPlayers;
      // Preserva fotos vindas no elenco oficial também no mapa de fotos
      const photoMap = { ...(existing.playerPhotoOverrides ?? {}) };
      for (const p of entry.rawExternalPlayers) {
        const name = String(p.name ?? p.nome ?? '').trim();
        const safeUrl = sanitizeImageUrl(p.photoUrl);
        if (name && safeUrl) {
          photoMap[normalizeTextKey(name)] = safeUrl;
        }
      }
      if (Object.keys(photoMap).length > 0) {
        existing.playerPhotoOverrides = photoMap;
      }
    }

    if (entry.playerPhotoPatches.length > 0) {
      const photoMap = { ...(existing.playerPhotoOverrides ?? {}) };
      for (const patch of entry.playerPhotoPatches) {
        photoMap[patch.normalizedName] = patch.photoUrl;
      }
      existing.playerPhotoOverrides = photoMap;
    }

    if (hasAnyClubCustomization(existing)) {
      nextClubs[clubId] = existing;
    }
  }

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    clubs: nextClubs,
    competitionTrophies: pack.competitionTrophies ?? {},
  };
}

export function updatePackLogos(
  pack: CustomDatabasePack,
  logoUpdates: Record<string, string>
): CustomDatabasePack {
  const nextClubs: Record<string, CustomClubOverride> = { ...pack.clubs };

  for (const [clubId, rawUrl] of Object.entries(logoUpdates)) {
    const clean = sanitizeImageUrl(rawUrl);
    const existing: CustomClubOverride = nextClubs[clubId]
      ? { ...nextClubs[clubId] }
      : { clubId };

    if (clean) {
      existing.logoUrl = clean;
    } else {
      delete existing.logoUrl;
    }

    if (hasAnyClubCustomization(existing)) {
      nextClubs[clubId] = existing;
    } else {
      delete nextClubs[clubId];
    }
  }

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    clubs: nextClubs,
    competitionTrophies: pack.competitionTrophies ?? {},
  };
}

export function updatePackPlayerPhotos(
  pack: CustomDatabasePack,
  updates: Array<{ clubId: string; playerName: string; photoUrl: string }>
): CustomDatabasePack {
  const nextClubs: Record<string, CustomClubOverride> = { ...pack.clubs };

  for (const item of updates) {
    const existing: CustomClubOverride = nextClubs[item.clubId]
      ? {
          ...nextClubs[item.clubId],
          playerPhotoOverrides: { ...(nextClubs[item.clubId].playerPhotoOverrides ?? {}) },
        }
      : { clubId: item.clubId, playerPhotoOverrides: {} };

    const key = normalizeTextKey(item.playerName);
    const clean = sanitizeImageUrl(item.photoUrl);

    if (clean) {
      existing.playerPhotoOverrides = {
        ...(existing.playerPhotoOverrides ?? {}),
        [key]: clean,
      };
      // Se esse clube tiver customSquad salvo, sincroniza a foto no item também
      if (existing.customSquad) {
        existing.customSquad = existing.customSquad.map((rawPlayer) => {
          const rawName = String(rawPlayer.name ?? rawPlayer.nome ?? '');
          return normalizeTextKey(rawName) === key
            ? { ...rawPlayer, photoUrl: clean }
            : rawPlayer;
        });
      }
    } else {
      if (existing.playerPhotoOverrides) {
        delete existing.playerPhotoOverrides[key];
        if (Object.keys(existing.playerPhotoOverrides).length === 0) {
          delete existing.playerPhotoOverrides;
        }
      }
      if (existing.customSquad) {
        existing.customSquad = existing.customSquad.map((rawPlayer) => {
          const rawName = String(rawPlayer.name ?? rawPlayer.nome ?? '');
          if (normalizeTextKey(rawName) === key) {
            const copy = { ...rawPlayer };
            delete copy.photoUrl;
            return copy;
          }
          return rawPlayer;
        });
      }
    }

    if (hasAnyClubCustomization(existing)) {
      nextClubs[item.clubId] = existing;
    } else {
      delete nextClubs[item.clubId];
    }
  }

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    clubs: nextClubs,
    competitionTrophies: pack.competitionTrophies ?? {},
  };
}

/**
 * Sobrepõe escudos, metadados de clube, fotos de jogadores e troféus salvos no Supabase
 * sobre uma carreira já carregada, sem apagar transferências ou evolução da temporada.
 */
export function applyGlobalPackMetadataToCareer(
  career: CareerSave,
  pack: CustomDatabasePack
): { career: CareerSave; changed: boolean } {
  const clubOverrides = pack.clubs ?? {};
  const trophies = pack.competitionTrophies ?? {};
  const hasClubs = Object.keys(clubOverrides).length > 0;
  const hasTrophies = Object.keys(trophies).length > 0;

  if (!hasClubs && !hasTrophies) {
    return { career, changed: false };
  }

  let changed = false;

  // Constrói mapa de fotos por (clubId -> normalizedName -> photoUrl) e global fallback
  const clubPhotoMaps = new Map<string, Record<string, string>>();
  for (const [clubId, override] of Object.entries(clubOverrides)) {
    const map: Record<string, string> = {};
    if (override.playerPhotoOverrides) {
      for (const [k, url] of Object.entries(override.playerPhotoOverrides)) {
        const clean = sanitizeImageUrl(url);
        if (clean && k.trim()) map[normalizeTextKey(k)] = clean;
      }
    }
    if (Array.isArray(override.customSquad)) {
      for (const p of override.customSquad) {
        const name = String(p.name ?? p.nome ?? '').trim();
        const clean = sanitizeImageUrl(p.photoUrl);
        if (name && clean) map[normalizeTextKey(name)] = clean;
      }
    }
    if (Object.keys(map).length > 0) {
      clubPhotoMaps.set(clubId, map);
    }
  }

  const nextClubs = career.clubes.map((club) => {
    const override = clubOverrides[club.id];
    if (!override) return club;
    const cleanLogo = sanitizeImageUrl(override.logoUrl);
    if (cleanLogo && club.logoUrl !== cleanLogo) {
      changed = true;
      return { ...club, logoUrl: cleanLogo };
    }
    return club;
  });

  const nextPlayers = career.jogadores.map((player) => {
    const map = clubPhotoMaps.get(player.clubId);
    if (!map) return player;
    const matchedPhoto = map[normalizeTextKey(player.nome)];
    if (matchedPhoto && player.photoUrl !== matchedPhoto) {
      changed = true;
      return { ...player, photoUrl: matchedPhoto };
    }
    return player;
  });

  let nextCompetitions = career.temporada.competicoes;
  if (hasTrophies) {
    nextCompetitions = career.temporada.competicoes.map((comp) => {
      const baseKey = getCompetitionBaseKey(comp.id);
      const cleanTrophy = sanitizeImageUrl(trophies[baseKey]);
      if (cleanTrophy && comp.trophyUrl !== cleanTrophy) {
        changed = true;
        return { ...comp, trophyUrl: cleanTrophy };
      }
      return comp;
    });
  }

  if (!changed) {
    return { career, changed: false };
  }

  return {
    changed: true,
    career: {
      ...career,
      clubes: nextClubs,
      jogadores: nextPlayers,
      temporada: {
        ...career.temporada,
        competicoes: nextCompetitions,
      },
    },
  };
}

/**
 * Aplica o pacote global de personalizações sobre um conjunto de clubes e jogadores
 * (usado tanto na criação de uma nova carreira quanto na prévia do Editor pré-jogo).
 */
export function applyCustomDatabaseToData(
  clubs: Club[],
  players: Player[],
  pack: CustomDatabasePack,
  seasonYear = 2026
): { clubs: Club[]; players: Player[]; customSquadClubIds: string[] } {
  const customSquadClubIds: string[] = [];
  let workingPlayers = [...players];

  const updatedClubs = clubs.map((club) => {
    const override = pack.clubs[club.id];
    if (!override) return club;

    let nextClub: Club = {
      ...club,
      ...(override.logoUrl ? { logoUrl: override.logoUrl } : {}),
      ...(override.nome ? { nome: override.nome } : {}),
      ...(override.nomeCompleto ? { nomeCompleto: override.nomeCompleto } : {}),
      ...(override.estadio ? { estadio: override.estadio } : {}),
      ...(override.capacidade ? { capacidade: override.capacidade } : {}),
      ...(override.reputacao ? { reputacao: override.reputacao } : {}),
    };

    if (override.customSquad && override.customSquad.length >= 11) {
      try {
        const parsed = parseExternalSquadJson(
          JSON.stringify({
            id: nextClub.id,
            name: nextClub.nomeCompleto,
            shortName: nextClub.sigla,
            stadium: nextClub.estadio,
            capacity: nextClub.capacidade,
            reputation: nextClub.reputacao,
            logoUrl: nextClub.logoUrl,
            players: override.customSquad,
          }),
          nextClub,
          seasonYear
        );

        const photoMap = override.playerPhotoOverrides ?? {};
        const squadWithPhotos = parsed.players.map((p) => {
          const overridePhoto = photoMap[normalizeTextKey(p.nome)];
          return overridePhoto ? { ...p, photoUrl: overridePhoto } : p;
        });

        workingPlayers = [
          ...workingPlayers.filter((p) => p.clubId !== nextClub.id),
          ...squadWithPhotos,
        ];

        const bestXI = selectBestStartingXI(squadWithPhotos, nextClub.tatica.formacao);
        const bestBench = selectBestBench(squadWithPhotos, bestXI, MAX_BENCH_SIZE);
        nextClub = {
          ...nextClub,
          tatica: {
            ...nextClub.tatica,
            titularesIds: bestXI,
            reservasIds: bestBench,
            capitaoId: bestXI[0],
          },
        };
        customSquadClubIds.push(nextClub.id);
      } catch {
        // Mantém elenco padrão se houver corrupção inesperada no override salvo
      }
    } else if (override.playerPhotoOverrides && Object.keys(override.playerPhotoOverrides).length > 0) {
      const photoMap = override.playerPhotoOverrides;
      workingPlayers = workingPlayers.map((p) => {
        if (p.clubId !== nextClub.id) return p;
        const match = photoMap[normalizeTextKey(p.nome)];
        return match ? { ...p, photoUrl: match } : p;
      });
    }

    return nextClub;
  });

  return {
    clubs: updatedClubs,
    players: workingPlayers,
    customSquadClubIds,
  };
}

/**
 * Aplica entradas analisadas em massa diretamente na carreira ativa.
 */
export function applyBulkEntriesToCareer(
  career: CareerSave,
  entries: ParsedBulkClubEntry[]
): CareerSave {
  let workingPlayers = [...career.jogadores];
  let workingClubs = [...career.clubes];
  const customIds = new Set(career.elencosCustomizadosIds);

  for (const entry of entries) {
    const clubId = entry.club.id;

    if (entry.fullSquadPlayers && entry.fullSquadPlayers.length >= 11) {
      const squad = entry.fullSquadPlayers;
      workingPlayers = [
        ...workingPlayers.filter((p) => p.clubId !== clubId),
        ...squad,
      ];
      workingClubs = workingClubs.map((c) => {
        if (c.id !== clubId) return c;
        const bestXI = selectBestStartingXI(squad, c.tatica.formacao);
        const bestBench = selectBestBench(squad, bestXI, MAX_BENCH_SIZE);
        return {
          ...c,
          ...entry.clubPatch,
          tatica: {
            ...c.tatica,
            titularesIds: bestXI,
            reservasIds: bestBench,
            capitaoId: bestXI[0],
          },
        };
      });
      customIds.add(clubId);
    } else {
      if (Object.keys(entry.clubPatch).length > 0) {
        workingClubs = workingClubs.map((c) =>
          c.id === clubId ? { ...c, ...entry.clubPatch } : c
        );
      }
      if (entry.playerPhotoPatches.length > 0) {
        const photoByName = new Map(
          entry.playerPhotoPatches.map((p) => [p.normalizedName, p.photoUrl])
        );
        workingPlayers = workingPlayers.map((p) => {
          if (p.clubId !== clubId) return p;
          const nextPhoto = photoByName.get(normalizeTextKey(p.nome));
          return nextPhoto ? { ...p, photoUrl: nextPhoto } : p;
        });
      }
    }
  }

  return {
    ...career,
    atualizadoEm: new Date().toISOString(),
    clubes: workingClubs,
    jogadores: workingPlayers,
    elencosCustomizadosIds: Array.from(customIds),
  };
}

/**
 * Gera os dados determinísticos de pré-visualização dos 40 clubes + 960 atletas
 * com a base customizada global aplicada (para editar antes mesmo de iniciar uma carreira).
 */
export function buildPreviewDatabaseData(
  pack: CustomDatabasePack,
  seasonYear = 2026
): { clubs: Club[]; players: Player[]; customSquadClubIds: string[] } {
  const baseClubs = createInitialClubs();
  const { clubs, players } = generateAllSquads(baseClubs, seasonYear, 202601);
  return applyCustomDatabaseToData(clubs, players, pack, seasonYear);
}

/**
 * Exporta todos os 40 clubes (ou um subconjunto) em um único JSON oficial pronto para reimportação em massa.
 */
export function exportBulkClubsJson(
  clubs: Club[],
  players: Player[],
  onlyClubIds?: string[],
  competitionTrophies?: Record<string, string>
): string {
  const filterSet = onlyClubIds ? new Set(onlyClubIds) : null;
  const targetClubs = filterSet
    ? clubs.filter((c) => filterSet.has(c.id))
    : clubs;

  const serializedClubs = targetClubs.map((club) => {
    const clubPlayers = players.filter((p) => p.clubId === club.id);
    return JSON.parse(exportClubSquadToJson(club, clubPlayers));
  });

  const cleanTrophies: Record<string, string> = {};
  if (competitionTrophies) {
    for (const [k, v] of Object.entries(competitionTrophies)) {
      const safe = sanitizeImageUrl(v);
      if (safe) cleanTrophies[getCompetitionBaseKey(k)] = safe;
    }
  }

  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      totalClubs: serializedClubs.length,
      ...(Object.keys(cleanTrophies).length > 0 ? { trophies: cleanTrophies } : {}),
      clubs: serializedClubs,
    },
    null,
    2
  );
}

/**
 * Gera um modelo enxuto de JSON em massa com 2 clubes e troféus para referência rápida do usuário.
 */
export function getSampleBulkClubsJson(): string {
  return JSON.stringify(
    {
      trophies: {
        'brasileirao-a': 'https://exemplo.com/trofeu-brasileirao-a.png',
        'copa-brasil': 'https://exemplo.com/trofeu-copa-do-brasil.png',
        'supercopa-brasil': 'https://exemplo.com/trofeu-supercopa-do-brasil.png',
        libertadores: 'https://exemplo.com/trofeu-libertadores.png',
        'recopa-sulamericana': 'https://exemplo.com/trofeu-recopa-sul-americana.png',
      },
      clubs: [
        {
          id: 'palmeiras',
          name: 'SE Palmeiras',
          shortName: 'PAL',
          state: 'SP',
          division: 'A',
          reputation: 93,
          stadium: 'Allianz Parque',
          capacity: 43713,
          logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/1/10/Palmeiras_logo.svg',
          players: [
            {
              shirtNumber: 1,
              name: 'Weverton',
              position: 'GOL',
              detailedPosition: 'Goleiro',
              age: 38,
              nationality: ['Brasil'],
              contractUntil: 2027,
              marketValueEUR: 1500000,
              overall: 82,
              photoUrl: 'https://exemplo.com/foto-jogador.jpg',
            },
          ],
        },
        {
          id: 'flamengo',
          name: 'CR Flamengo',
          shortName: 'FLA',
          state: 'RJ',
          division: 'A',
          reputation: 94,
          stadium: 'Maracanã',
          capacity: 78838,
          logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/2/2e/Flamengo_braz_logo.svg',
        },
      ],
    },
    null,
    2
  );
}
