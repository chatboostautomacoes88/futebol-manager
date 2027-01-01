import type { CareerSave, Club, Player } from '../types/index.ts';
import { EXTERNAL_CLUB_MAP } from '../data/externalClubs.ts';
import { MAX_BENCH_SIZE, generateSquadForClub, selectBestBench, selectBestStartingXI } from './squadGenerator.ts';

interface CachedExternalEntry {
  club: Club;
  players: Player[];
}

const externalSquadCache = new Map<string, CachedExternalEntry>();

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h % 9973) + 17;
}

/**
 * Resolve qualquer clube pelo ID — seja um dos clubes jogáveis (career.clubes),
 * um clube auxiliar editado no pacote da carreira (career.clubesAuxiliares),
 * ou um clube auxiliar do catálogo padrão.
 */
export function resolveClubById(
  clubId: string,
  careerClubs: Club[],
  extraClubs?: Club[]
): Club | undefined {
  const local = careerClubs.find((c) => c.id === clubId);
  if (local) return local;

  const customExt = extraClubs?.find((c) => c.id === clubId);
  if (customExt) {
    return ensureExternalClubEntry(customExt, 2026).club;
  }

  const cached = externalSquadCache.get(clubId);
  if (cached) return cached.club;

  const ext = EXTERNAL_CLUB_MAP.get(clubId);
  if (!ext) return undefined;

  return ensureExternalClubEntry(ext, 2026).club;
}

/**
 * Constrói um Map contendo os clubes jogáveis + clubes auxiliares customizados da carreira + catálogo padrão.
 */
export function buildAllClubsMap(careerClubs: Club[], extraClubs?: Club[]): Map<string, Club> {
  const map = new Map<string, Club>();
  for (const [id, ext] of EXTERNAL_CLUB_MAP.entries()) {
    const cached = externalSquadCache.get(id);
    map.set(id, cached ? cached.club : ext);
  }
  if (extraClubs) {
    for (const c of extraClubs) {
      map.set(c.id, c);
    }
  }
  for (const c of careerClubs) {
    map.set(c.id, c);
  }
  return map;
}

function ensureExternalClubEntry(extClub: Club, seasonYear: number): CachedExternalEntry {
  const existing = externalSquadCache.get(extClub.id);
  if (existing) {
    // Mantém elenco cacheado, mas reflete sempre nome/cores/escudo/reputação mais recentes do clube passado
    const syncedClub: Club = {
      ...existing.club,
      ...extClub,
      tatica: existing.club.tatica,
    };
    return { club: syncedClub, players: existing.players };
  }

  const seedOffset = hashString(extClub.id);
  const rawPlayers = generateSquadForClub(extClub, seasonYear, seedOffset);
  const players: Player[] = rawPlayers.map((p) => ({
    ...p,
    nacionalidade: extClub.pais ?? 'Brasil',
  }));

  const titularesIds = selectBestStartingXI(players, extClub.tatica.formacao);
  const reservasIds = selectBestBench(players, titularesIds, MAX_BENCH_SIZE);
  const hydratedClub: Club = {
    ...extClub,
    tatica: {
      ...extClub.tatica,
      titularesIds,
      reservasIds,
      capitaoId: titularesIds[0],
    },
  };

  const entry: CachedExternalEntry = { club: hydratedClub, players };
  externalSquadCache.set(extClub.id, entry);
  return entry;
}

/**
 * Resolve o clube e seu elenco completo para simulação ou exibição de Matchday / Inspeção.
 * Clubes auxiliares customizados na carreira (clubesAuxiliares) têm prioridade sobre o catálogo padrão.
 */
export function resolveClubWithSquad(
  clubId: string,
  career: CareerSave
): { club: Club; players: Player[] } | null {
  const careerClub = career.clubes.find((c) => c.id === clubId);
  if (careerClub) {
    return {
      club: careerClub,
      players: career.jogadores.filter((p) => p.clubId === clubId),
    };
  }

  const customExt = career.clubesAuxiliares?.find((c) => c.id === clubId);
  const ext = customExt ?? EXTERNAL_CLUB_MAP.get(clubId);
  if (!ext) return null;

  // Se o pacote também trouxe jogadores para este clube auxiliar em career.jogadores, usa-os
  const customPlayers = career.jogadores.filter((p) => p.clubId === clubId);
  if (customPlayers.length >= 11) {
    const titularesIds =
      ext.tatica.titularesIds.length === 11
        ? ext.tatica.titularesIds
        : selectBestStartingXI(customPlayers, ext.tatica.formacao);
    const reservasIds = selectBestBench(customPlayers, titularesIds, MAX_BENCH_SIZE);
    return {
      club: {
        ...ext,
        tatica: {
          ...ext.tatica,
          titularesIds,
          reservasIds,
          capitaoId: titularesIds[0],
        },
      },
      players: customPlayers,
    };
  }

  const entry = ensureExternalClubEntry(ext, career.temporada.ano);
  return {
    club: entry.club,
    players: entry.players,
  };
}
