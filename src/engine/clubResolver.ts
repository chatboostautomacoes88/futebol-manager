import { CareerSave, Club, Player } from '../types';
import { EXTERNAL_CLUB_MAP } from '../data/externalClubs';
import { MAX_BENCH_SIZE, generateSquadForClub, selectBestBench, selectBestStartingXI } from './squadGenerator';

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
 * Resolve qualquer clube pelo ID — seja um dos 40 clubes jogáveis do Brasileirão (career.clubes)
 * ou um clube auxiliar (Estadual, Copa do Brasil, Libertadores, Sul-Americana ou Mundial).
 */
export function resolveClubById(clubId: string, careerClubs: Club[]): Club | undefined {
  const local = careerClubs.find((c) => c.id === clubId);
  if (local) return local;

  const cached = externalSquadCache.get(clubId);
  if (cached) return cached.club;

  const ext = EXTERNAL_CLUB_MAP.get(clubId);
  if (!ext) return undefined;

  return ensureExternalClubEntry(ext, 2026).club;
}

/**
 * Constrói um Map contendo os 40 clubes da carreira + todos os clubes auxiliares do catálogo.
 */
export function buildAllClubsMap(careerClubs: Club[]): Map<string, Club> {
  const map = new Map<string, Club>();
  for (const [id, ext] of EXTERNAL_CLUB_MAP.entries()) {
    const cached = externalSquadCache.get(id);
    map.set(id, cached ? cached.club : ext);
  }
  for (const c of careerClubs) {
    map.set(c.id, c);
  }
  return map;
}

function ensureExternalClubEntry(extClub: Club, seasonYear: number): CachedExternalEntry {
  const existing = externalSquadCache.get(extClub.id);
  if (existing) return existing;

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
 * Clubes auxiliares têm elencos gerados deterministicamente e cacheados em memória,
 * mantendo o localStorage leve e rápido.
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

  const ext = EXTERNAL_CLUB_MAP.get(clubId);
  if (!ext) return null;

  const entry = ensureExternalClubEntry(ext, career.temporada.ano);
  return {
    club: entry.club,
    players: entry.players,
  };
}
