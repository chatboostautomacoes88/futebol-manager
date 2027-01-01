import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { MatchEvent } from '../../types/game.ts';
import type {
  OnlineChallengeStatus,
  OnlineMatchHistoryEntry,
  OnlineProfileStats,
  OnlineSpeedPreset,
  OnlineTeamSnapshot,
} from '../../types/online.ts';

function getSupabaseEnv(): { url: string; anonKey: string; serviceRoleKey: string } | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !anonKey) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  } catch {
    return null;
  }
  return { url, anonKey, serviceRoleKey };
}

function createServerWriteClient(userClient?: SupabaseClient | null): SupabaseClient | null {
  const env = getSupabaseEnv();
  if (!env) return null;
  if (env.serviceRoleKey) {
    return createClient(env.url, env.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return userClient ?? null;
}

export interface PersistedChallengePatch {
  id: string;
  code: string;
  hostUserId: string;
  guestUserId: string | null;
  status: OnlineChallengeStatus;
  speedPreset: OnlineSpeedPreset;
  hostSnapshot: OnlineTeamSnapshot | null;
  guestSnapshot: OnlineTeamSnapshot | null;
  hostReady: boolean;
  guestReady: boolean;
  expiresAt: string;
  matchId: string | null;
  rematchOfMatchId: string | null;
}

export interface PersistedMatchPayload {
  id: string;
  challengeId: string;
  seed: string;
  hostUserId: string;
  guestUserId: string;
  hostClubId: string;
  hostClubName: string;
  guestClubId: string;
  guestClubName: string;
  status: 'live' | 'halftime' | 'finished' | 'abandoned';
  currentMinute: number;
  homeGoals: number;
  awayGoals: number;
  winnerUserId: string | null;
  abandonedByUserId: string | null;
  outcomeType: 'normal' | 'abandonment' | null;
  stateJson: unknown;
  statsJson: unknown;
  startedAt: string;
  finishedAt: string | null;
}

/**
 * Repositório híbrido (Supabase + memória autoritativa do servidor).
 * - Quando o Supabase está configurado e as tabelas existem, sincroniza tudo no PostgreSQL com RLS.
 * - Garante idempotência absoluta no histórico (cada partida é gravada UMA ÚNICA vez).
 * - Nunca modifica a tabela `careers`.
 */
export class OnlinePersistenceStore {
  private profiles = new Map<string, OnlineProfileStats>();
  private history: OnlineMatchHistoryEntry[] = [];
  private recordedMatchIds = new Set<string>();

  private ensureMemoryProfile(
    userId: string,
    managerName?: string,
    clubId?: string | null,
    clubName?: string | null
  ): OnlineProfileStats {
    const existing = this.profiles.get(userId);
    if (existing) {
      if (managerName) existing.managerName = managerName;
      if (clubId !== undefined) existing.activeClubId = clubId;
      if (clubName !== undefined) existing.activeClubName = clubName;
      return existing;
    }
    const created: OnlineProfileStats = {
      userId,
      managerName: managerName || 'Treinador',
      activeClubId: clubId ?? null,
      activeClubName: clubName ?? null,
      wins: 0,
      draws: 0,
      losses: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      matchesPlayed: 0,
      ratingElo: null,
      divisionTier: null,
    };
    this.profiles.set(userId, created);
    return created;
  }

  async syncProfileIdentity(
    userId: string,
    managerName: string,
    clubId: string | null,
    clubName: string | null,
    userClient?: SupabaseClient | null
  ): Promise<OnlineProfileStats> {
    const mem = this.ensureMemoryProfile(userId, managerName, clubId, clubName);
    const db = createServerWriteClient(userClient);
    if (!db) return { ...mem };

    try {
      const { data: existing } = await db
        .from('online_profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (existing) {
        const merged: OnlineProfileStats = {
          userId,
          managerName: managerName || existing.manager_name || 'Treinador',
          activeClubId: clubId ?? existing.active_club_id ?? null,
          activeClubName: clubName ?? existing.active_club_name ?? null,
          wins: Math.max(mem.wins, Number(existing.wins) || 0),
          draws: Math.max(mem.draws, Number(existing.draws) || 0),
          losses: Math.max(mem.losses, Number(existing.losses) || 0),
          goalsFor: Math.max(mem.goalsFor, Number(existing.goals_for) || 0),
          goalsAgainst: Math.max(mem.goalsAgainst, Number(existing.goals_against) || 0),
          matchesPlayed: Math.max(mem.matchesPlayed, Number(existing.matches_played) || 0),
          ratingElo: typeof existing.rating_elo === 'number' ? existing.rating_elo : null,
          divisionTier: typeof existing.division_tier === 'string' ? existing.division_tier : null,
        };
        this.profiles.set(userId, merged);

        await db
          .from('online_profiles')
          .update({
            manager_name: merged.managerName,
            active_club_id: merged.activeClubId,
            active_club_name: merged.activeClubName,
          })
          .eq('user_id', userId);

        return { ...merged };
      }

      await db.from('online_profiles').upsert(
        {
          user_id: userId,
          manager_name: mem.managerName,
          active_club_id: mem.activeClubId,
          active_club_name: mem.activeClubName,
        },
        { onConflict: 'user_id' }
      );
    } catch {
      // Fallback gracioso caso o schema online ainda não tenha sido aplicado no Supabase
    }
    return { ...mem };
  }

  async getProfileAndHistory(
    userId: string,
    managerName: string,
    userClient?: SupabaseClient | null
  ): Promise<{ profile: OnlineProfileStats; history: OnlineMatchHistoryEntry[] }> {
    const profile = await this.syncProfileIdentity(userId, managerName, null, null, userClient);
    const localHistory = this.history
      .filter((h) => h.hostUserId === userId || h.guestUserId === userId)
      .slice(0, 30);

    const db = createServerWriteClient(userClient);
    if (!db) {
      return { profile, history: localHistory };
    }

    try {
      const { data: rows } = await db
        .from('online_match_history')
        .select('*')
        .or(`host_user_id.eq.${userId},guest_user_id.eq.${userId}`)
        .order('played_at', { ascending: false })
        .limit(30);

      if (Array.isArray(rows) && rows.length > 0) {
        const mapped: OnlineMatchHistoryEntry[] = rows.map((row) => ({
          id: String(row.id),
          matchId: String(row.match_id),
          hostUserId: String(row.host_user_id),
          guestUserId: String(row.guest_user_id),
          hostManagerName: String(row.host_manager_name || 'Mandante'),
          guestManagerName: String(row.guest_manager_name || 'Visitante'),
          hostClubId: String(row.host_club_id || ''),
          hostClubName: String(row.host_club_name || 'Clube'),
          guestClubId: String(row.guest_club_id || ''),
          guestClubName: String(row.guest_club_name || 'Clube'),
          homeGoals: Number(row.home_goals) || 0,
          awayGoals: Number(row.away_goals) || 0,
          winnerUserId: row.winner_user_id ? String(row.winner_user_id) : null,
          outcomeType: row.outcome_type === 'abandonment' ? 'abandonment' : 'normal',
          playedAt: String(row.played_at || new Date().toISOString()),
        }));
        const seen = new Set(mapped.map((m) => m.matchId));
        for (const item of localHistory) {
          if (!seen.has(item.matchId)) {
            mapped.push(item);
          }
        }
        mapped.sort((a, b) => b.playedAt.localeCompare(a.playedAt));
        return { profile, history: mapped.slice(0, 30) };
      }
    } catch {
      // Fallback para histórico em memória do servidor
    }

    return { profile, history: localHistory };
  }

  async upsertChallenge(
    challenge: PersistedChallengePatch,
    userClient?: SupabaseClient | null
  ): Promise<void> {
    const db = createServerWriteClient(userClient);
    if (!db) return;
    try {
      await db.from('online_challenges').upsert(
        {
          id: challenge.id,
          code: challenge.code,
          mode: 'friendly',
          host_user_id: challenge.hostUserId,
          guest_user_id: challenge.guestUserId,
          status: challenge.status,
          speed_preset: challenge.speedPreset,
          host_snapshot: challenge.hostSnapshot,
          guest_snapshot: challenge.guestSnapshot,
          host_ready: challenge.hostReady,
          guest_ready: challenge.guestReady,
          expires_at: challenge.expiresAt,
          match_id: challenge.matchId,
          rematch_of_match_id: challenge.rematchOfMatchId,
        },
        { onConflict: 'id' }
      );
    } catch {
      // Silencioso para não interromper partida ao vivo caso a tabela ainda não exista no Supabase
    }
  }

  async upsertMatch(
    match: PersistedMatchPayload,
    userClient?: SupabaseClient | null
  ): Promise<void> {
    const db = createServerWriteClient(userClient);
    if (!db) return;
    try {
      await db.from('online_matches').upsert(
        {
          id: match.id,
          challenge_id: match.challengeId,
          seed: match.seed,
          host_user_id: match.hostUserId,
          guest_user_id: match.guestUserId,
          host_club_id: match.hostClubId,
          host_club_name: match.hostClubName,
          guest_club_id: match.guestClubId,
          guest_club_name: match.guestClubName,
          status: match.status,
          current_minute: match.currentMinute,
          home_goals: match.homeGoals,
          away_goals: match.awayGoals,
          winner_user_id: match.winnerUserId,
          abandoned_by_user_id: match.abandonedByUserId,
          outcome_type: match.outcomeType,
          state_json: match.stateJson,
          stats_json: match.statsJson,
          started_at: match.startedAt,
          finished_at: match.finishedAt,
        },
        { onConflict: 'id' }
      );
    } catch {
      // Silencioso
    }
  }

  async appendMatchEvents(
    matchId: string,
    events: Array<{ seq: number; event: MatchEvent }>,
    userClient?: SupabaseClient | null
  ): Promise<void> {
    if (events.length === 0) return;
    const db = createServerWriteClient(userClient);
    if (!db) return;
    try {
      await db.from('online_match_events').upsert(
        events.map(({ seq, event }) => ({
          match_id: matchId,
          seq,
          minute: event.minuto,
          event_type: event.tipo,
          club_id: event.clubId,
          payload: event,
        })),
        { onConflict: 'match_id,seq', ignoreDuplicates: true }
      );
    } catch {
      // Silencioso
    }
  }

  /**
   * Registra o resultado final do amistoso UMA ÚNICA VEZ no histórico online e nos perfis V/E/D.
   * Nunca toca na tabela `careers`.
   */
  async recordMatchResultOnce(
    entry: OnlineMatchHistoryEntry,
    userClient?: SupabaseClient | null
  ): Promise<boolean> {
    if (this.recordedMatchIds.has(entry.matchId)) {
      return false;
    }
    this.recordedMatchIds.add(entry.matchId);
    this.history.unshift(entry);
    if (this.history.length > 400) {
      this.history.length = 400;
    }

    const hostProfile = this.ensureMemoryProfile(
      entry.hostUserId,
      entry.hostManagerName,
      entry.hostClubId,
      entry.hostClubName
    );
    const guestProfile = this.ensureMemoryProfile(
      entry.guestUserId,
      entry.guestManagerName,
      entry.guestClubId,
      entry.guestClubName
    );

    const isDraw = entry.winnerUserId === null;
    const hostWon = entry.winnerUserId === entry.hostUserId;
    const guestWon = entry.winnerUserId === entry.guestUserId;

    hostProfile.matchesPlayed += 1;
    hostProfile.goalsFor += entry.homeGoals;
    hostProfile.goalsAgainst += entry.awayGoals;
    if (hostWon) hostProfile.wins += 1;
    else if (isDraw) hostProfile.draws += 1;
    else hostProfile.losses += 1;

    guestProfile.matchesPlayed += 1;
    guestProfile.goalsFor += entry.awayGoals;
    guestProfile.goalsAgainst += entry.homeGoals;
    if (guestWon) guestProfile.wins += 1;
    else if (isDraw) guestProfile.draws += 1;
    else guestProfile.losses += 1;

    const db = createServerWriteClient(userClient);
    if (!db) return true;

    try {
      const { error: histErr } = await db.from('online_match_history').upsert(
        {
          id: entry.id,
          match_id: entry.matchId,
          host_user_id: entry.hostUserId,
          guest_user_id: entry.guestUserId,
          host_manager_name: entry.hostManagerName,
          guest_manager_name: entry.guestManagerName,
          host_club_id: entry.hostClubId,
          host_club_name: entry.hostClubName,
          guest_club_id: entry.guestClubId,
          guest_club_name: entry.guestClubName,
          home_goals: entry.homeGoals,
          away_goals: entry.awayGoals,
          winner_user_id: entry.winnerUserId,
          outcome_type: entry.outcomeType,
          played_at: entry.playedAt,
        },
        { onConflict: 'match_id', ignoreDuplicates: true }
      );

      if (!histErr) {
        for (const prof of [hostProfile, guestProfile]) {
          await db.from('online_profiles').upsert(
            {
              user_id: prof.userId,
              manager_name: prof.managerName,
              active_club_id: prof.activeClubId,
              active_club_name: prof.activeClubName,
              wins: prof.wins,
              draws: prof.draws,
              losses: prof.losses,
              goals_for: prof.goalsFor,
              goals_against: prof.goalsAgainst,
              matches_played: prof.matchesPlayed,
            },
            { onConflict: 'user_id' }
          );
        }
      }
    } catch {
      // Silencioso
    }
    return true;
  }

  /**
   * Busca a carreira autoritativa do usuário no Supabase (para verificar propriedade/integridade quando disponível).
   */
  async loadAuthoritativeCareerSave(
    userId: string,
    careerId: string,
    userClient?: SupabaseClient | null
  ): Promise<Record<string, unknown> | null> {
    const db = userClient ?? createServerWriteClient(null);
    if (!db) return null;
    try {
      const { data } = await db
        .from('careers')
        .select('save_data')
        .eq('user_id', userId)
        .eq('client_career_id', careerId)
        .maybeSingle();
      if (data?.save_data && typeof data.save_data === 'object') {
        return data.save_data as Record<string, unknown>;
      }
    } catch {
      // Fallback
    }
    return null;
  }
}
