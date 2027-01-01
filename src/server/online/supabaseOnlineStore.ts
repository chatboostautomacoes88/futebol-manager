import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { MatchEvent } from '../../types/game.ts';
import type {
  OnlineChallengeStatus,
  OnlineClubSnapshot,
  OnlineInvitePrivacy,
  OnlineInviteStatus,
  OnlineMatchHistoryEntry,
  OnlineProfileStats,
  OnlineRoomVisibility,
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
  visibility?: OnlineRoomVisibility;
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

export interface PersistedChallengeRecord extends PersistedChallengePatch {
  visibility: OnlineRoomVisibility;
  createdAt: string;
  updatedAt: string;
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

export interface PersistedMatchRecord extends PersistedMatchPayload {
  updatedAt: string;
}

export interface PersistedDirectInvite {
  id: string;
  fromUserId: string;
  toUserId: string;
  fromManagerName: string;
  fromClub: OnlineClubSnapshot | null;
  fromOverallXI: number | null;
  toManagerName: string;
  toClub: OnlineClubSnapshot | null;
  toOverallXI: number | null;
  speedPreset: OnlineSpeedPreset;
  isRematch: boolean;
  roomCode: string | null;
  status: OnlineInviteStatus;
  createdAt: string;
  expiresAt: string;
  respondedAt: string | null;
}

export interface PersistedOnlineProfileRecord {
  userId: string;
  managerName: string;
  activeClubId: string | null;
  activeClubName: string | null;
  activeClubSnapshot: OnlineClubSnapshot | null;
  overallXI: number | null;
  invitePrivacy: OnlineInvitePrivacy;
  updatedAt: string;
}

function mapChallengeRow(row: Record<string, unknown>): PersistedChallengeRecord {
  return {
    id: String(row.id),
    code: String(row.code || '').toUpperCase(),
    visibility: row.visibility === 'public' ? 'public' : 'private',
    hostUserId: String(row.host_user_id),
    guestUserId: row.guest_user_id ? String(row.guest_user_id) : null,
    status: (row.status as OnlineChallengeStatus) || 'waiting',
    speedPreset:
      row.speed_preset === 'rapido' || row.speed_preset === 'classico'
        ? row.speed_preset
        : 'normal',
    hostSnapshot:
      row.host_snapshot && typeof row.host_snapshot === 'object'
        ? (row.host_snapshot as OnlineTeamSnapshot)
        : null,
    guestSnapshot:
      row.guest_snapshot && typeof row.guest_snapshot === 'object'
        ? (row.guest_snapshot as OnlineTeamSnapshot)
        : null,
    hostReady: Boolean(row.host_ready),
    guestReady: Boolean(row.guest_ready),
    expiresAt: String(row.expires_at || new Date(Date.now() + 30 * 60_000).toISOString()),
    matchId: row.match_id ? String(row.match_id) : null,
    rematchOfMatchId: row.rematch_of_match_id ? String(row.rematch_of_match_id) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

function mapMatchRow(row: Record<string, unknown>): PersistedMatchRecord {
  return {
    id: String(row.id),
    challengeId: String(row.challenge_id),
    seed: String(row.seed || ''),
    hostUserId: String(row.host_user_id),
    guestUserId: String(row.guest_user_id),
    hostClubId: String(row.host_club_id || ''),
    hostClubName: String(row.host_club_name || ''),
    guestClubId: String(row.guest_club_id || ''),
    guestClubName: String(row.guest_club_name || ''),
    status:
      row.status === 'halftime' || row.status === 'finished' || row.status === 'abandoned'
        ? row.status
        : 'live',
    currentMinute: Number(row.current_minute) || 0,
    homeGoals: Number(row.home_goals) || 0,
    awayGoals: Number(row.away_goals) || 0,
    winnerUserId: row.winner_user_id ? String(row.winner_user_id) : null,
    abandonedByUserId: row.abandoned_by_user_id ? String(row.abandoned_by_user_id) : null,
    outcomeType:
      row.outcome_type === 'normal' || row.outcome_type === 'abandonment'
        ? row.outcome_type
        : null,
    stateJson: row.state_json ?? null,
    statsJson: row.stats_json ?? null,
    startedAt: String(row.started_at || new Date().toISOString()),
    finishedAt: row.finished_at ? String(row.finished_at) : null,
    updatedAt: String(row.updated_at || row.started_at || new Date().toISOString()),
  };
}

function mapInviteRow(row: Record<string, unknown>): PersistedDirectInvite {
  const rawStatus = String(row.status || 'pending');
  const status: OnlineInviteStatus =
    rawStatus === 'accepted' ||
    rawStatus === 'declined' ||
    rawStatus === 'expired' ||
    rawStatus === 'cancelled'
      ? rawStatus
      : 'pending';
  return {
    id: String(row.id),
    fromUserId: String(row.from_user_id),
    toUserId: String(row.to_user_id),
    fromManagerName: String(row.from_manager_name || 'Treinador'),
    fromClub:
      row.from_club_snapshot && typeof row.from_club_snapshot === 'object'
        ? (row.from_club_snapshot as OnlineClubSnapshot)
        : null,
    fromOverallXI:
      row.from_overall_xi !== null && row.from_overall_xi !== undefined
        ? Number(row.from_overall_xi)
        : null,
    toManagerName: String(row.to_manager_name || 'Treinador'),
    toClub:
      row.to_club_snapshot && typeof row.to_club_snapshot === 'object'
        ? (row.to_club_snapshot as OnlineClubSnapshot)
        : null,
    toOverallXI:
      row.to_overall_xi !== null && row.to_overall_xi !== undefined
        ? Number(row.to_overall_xi)
        : null,
    speedPreset:
      row.speed_preset === 'rapido' || row.speed_preset === 'classico'
        ? row.speed_preset
        : 'normal',
    isRematch: Boolean(row.is_rematch),
    roomCode: row.room_code ? String(row.room_code).toUpperCase() : null,
    status,
    createdAt: String(row.created_at || new Date().toISOString()),
    expiresAt: String(row.expires_at || new Date(Date.now() + 120_000).toISOString()),
    respondedAt: row.responded_at ? String(row.responded_at) : null,
  };
}

function mapProfileRow(row: Record<string, unknown>): PersistedOnlineProfileRecord {
  const privacyRaw = String(row.invite_privacy || 'everyone');
  const invitePrivacy: OnlineInvitePrivacy =
    privacyRaw === 'friends' || privacyRaw === 'nobody' ? privacyRaw : 'everyone';
  return {
    userId: String(row.user_id),
    managerName: String(row.manager_name || 'Treinador'),
    activeClubId: row.active_club_id ? String(row.active_club_id) : null,
    activeClubName: row.active_club_name ? String(row.active_club_name) : null,
    activeClubSnapshot:
      row.active_club_snapshot && typeof row.active_club_snapshot === 'object'
        ? (row.active_club_snapshot as OnlineClubSnapshot)
        : null,
    overallXI:
      row.overall_xi !== null && row.overall_xi !== undefined ? Number(row.overall_xi) : null,
    invitePrivacy,
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

/**
 * Repositório híbrido (Supabase + memória autoritativa do servidor).
 * - Quando o Supabase está configurado e as tabelas existem, sincroniza perfis, convites,
 *   salas, partidas e histórico no PostgreSQL com RLS (compatível com serverless / multi-instância).
 * - Garante idempotência absoluta no histórico (cada partida é gravada UMA ÚNICA vez).
 * - Nunca modifica a tabela `careers`.
 */
export class OnlinePersistenceStore {
  private profiles = new Map<string, OnlineProfileStats>();
  private history: OnlineMatchHistoryEntry[] = [];
  private recordedMatchIds = new Set<string>();

  public hasDatabaseConfigured(): boolean {
    return getSupabaseEnv() !== null;
  }

  public hasServiceRoleKey(): boolean {
    return Boolean(getSupabaseEnv()?.serviceRoleKey);
  }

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
    userClient?: SupabaseClient | null,
    extras?: {
      clubSnapshot?: OnlineClubSnapshot | null;
      overallXI?: number | null;
      invitePrivacy?: OnlineInvitePrivacy;
    }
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

      const extraFields: Record<string, unknown> = {};
      if (extras?.clubSnapshot !== undefined) {
        extraFields.active_club_snapshot = extras.clubSnapshot;
      }
      if (extras?.overallXI !== undefined) {
        extraFields.overall_xi = extras.overallXI;
      }
      if (extras?.invitePrivacy !== undefined) {
        extraFields.invite_privacy = extras.invitePrivacy;
      }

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
          invitePrivacy:
            extras?.invitePrivacy ??
            (existing.invite_privacy === 'friends' || existing.invite_privacy === 'nobody'
              ? existing.invite_privacy
              : 'everyone'),
          ratingElo: typeof existing.rating_elo === 'number' ? existing.rating_elo : null,
          divisionTier: typeof existing.division_tier === 'string' ? existing.division_tier : null,
        };
        this.profiles.set(userId, merged);

        const { error: updErr } = await db
          .from('online_profiles')
          .update({
            manager_name: merged.managerName,
            active_club_id: merged.activeClubId,
            active_club_name: merged.activeClubName,
            ...extraFields,
          })
          .eq('user_id', userId);

        if (updErr && Object.keys(extraFields).length > 0) {
          await db
            .from('online_profiles')
            .update({
              manager_name: merged.managerName,
              active_club_id: merged.activeClubId,
              active_club_name: merged.activeClubName,
            })
            .eq('user_id', userId);
        }

        return { ...merged };
      }

      const { error: insErr } = await db.from('online_profiles').upsert(
        {
          user_id: userId,
          manager_name: mem.managerName,
          active_club_id: mem.activeClubId,
          active_club_name: mem.activeClubName,
          ...extraFields,
        },
        { onConflict: 'user_id' }
      );
      if (insErr && Object.keys(extraFields).length > 0) {
        await db.from('online_profiles').upsert(
          {
            user_id: userId,
            manager_name: mem.managerName,
            active_club_id: mem.activeClubId,
            active_club_name: mem.activeClubName,
          },
          { onConflict: 'user_id' }
        );
      }
    } catch {
      // Fallback gracioso caso o schema online ainda não tenha sido aplicado no Supabase
    }
    return { ...mem };
  }

  async loadOnlineProfile(
    userId: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedOnlineProfileRecord | null> {
    const db = createServerWriteClient(userClient);
    if (!db) return null;
    try {
      const { data } = await db
        .from('online_profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      if (data && typeof data === 'object') {
        return mapProfileRow(data as Record<string, unknown>);
      }
    } catch {
      // ignore
    }
    return null;
  }

  async listRecentOnlineProfiles(
    limit = 60,
    userClient?: SupabaseClient | null
  ): Promise<PersistedOnlineProfileRecord[]> {
    const db = createServerWriteClient(userClient);
    if (!db) return [];
    try {
      const { data } = await db
        .from('online_profiles')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(limit);
      if (Array.isArray(data)) {
        return data.map((row) => mapProfileRow(row as Record<string, unknown>));
      }
    } catch {
      // ignore
    }
    return [];
  }

  async loadUserSocialState(
    userId: string,
    userClient?: SupabaseClient | null
  ): Promise<{ friendIds: string[]; blockedIds: string[]; invitePrivacy?: OnlineInvitePrivacy }> {
    const db = createServerWriteClient(userClient);
    if (!db) return { friendIds: [], blockedIds: [] };
    try {
      const [friendsRes, blocksRes, profRes] = await Promise.all([
        db.from('online_friends').select('friend_user_id').eq('user_id', userId),
        db.from('online_blocks').select('blocked_user_id').eq('blocker_user_id', userId),
        db.from('online_profiles').select('invite_privacy').eq('user_id', userId).maybeSingle(),
      ]);
      const friendIds = Array.isArray(friendsRes.data)
        ? friendsRes.data.map((r) => String((r as Record<string, unknown>).friend_user_id))
        : [];
      const blockedIds = Array.isArray(blocksRes.data)
        ? blocksRes.data.map((r) => String((r as Record<string, unknown>).blocked_user_id))
        : [];
      const rawPriv = profRes.data ? String((profRes.data as Record<string, unknown>).invite_privacy || '') : '';
      const invitePrivacy: OnlineInvitePrivacy | undefined =
        rawPriv === 'everyone' || rawPriv === 'friends' || rawPriv === 'nobody'
          ? rawPriv
          : undefined;
      return { friendIds, blockedIds, invitePrivacy };
    } catch {
      return { friendIds: [], blockedIds: [] };
    }
  }

  async setFriendRelation(
    userId: string,
    friendUserId: string,
    add: boolean,
    userClient?: SupabaseClient | null
  ): Promise<void> {
    const db = createServerWriteClient(userClient);
    if (!db) return;
    try {
      if (add) {
        await db
          .from('online_friends')
          .upsert({ user_id: userId, friend_user_id: friendUserId }, { onConflict: 'user_id,friend_user_id' });
      } else {
        await db
          .from('online_friends')
          .delete()
          .eq('user_id', userId)
          .eq('friend_user_id', friendUserId);
      }
    } catch {
      // ignore
    }
  }

  async setBlockRelation(
    userId: string,
    blockedUserId: string,
    block: boolean,
    userClient?: SupabaseClient | null
  ): Promise<void> {
    const db = createServerWriteClient(userClient);
    if (!db) return;
    try {
      if (block) {
        await db
          .from('online_blocks')
          .upsert(
            { blocker_user_id: userId, blocked_user_id: blockedUserId },
            { onConflict: 'blocker_user_id,blocked_user_id' }
          );
      } else {
        await db
          .from('online_blocks')
          .delete()
          .eq('blocker_user_id', userId)
          .eq('blocked_user_id', blockedUserId);
      }
    } catch {
      // ignore
    }
  }

  async insertDirectInvite(
    invite: PersistedDirectInvite,
    userClient?: SupabaseClient | null
  ): Promise<boolean> {
    const db = createServerWriteClient(userClient);
    if (!db) return false;
    try {
      const { error } = await db.from('online_direct_invites').insert({
        id: invite.id,
        from_user_id: invite.fromUserId,
        to_user_id: invite.toUserId,
        from_manager_name: invite.fromManagerName,
        from_club_snapshot: invite.fromClub,
        from_overall_xi: invite.fromOverallXI,
        to_manager_name: invite.toManagerName,
        to_club_snapshot: invite.toClub,
        to_overall_xi: invite.toOverallXI,
        speed_preset: invite.speedPreset,
        is_rematch: invite.isRematch,
        room_code: invite.roomCode,
        status: invite.status,
        expires_at: invite.expiresAt,
        responded_at: invite.respondedAt,
        created_at: invite.createdAt,
      });
      return !error;
    } catch {
      return false;
    }
  }

  async updateDirectInviteStatus(
    inviteId: string,
    patch: { status: OnlineInviteStatus; roomCode?: string | null; respondedAt?: string | null },
    userClient?: SupabaseClient | null
  ): Promise<boolean> {
    const db = createServerWriteClient(userClient);
    if (!db) return false;
    try {
      const updateObj: Record<string, unknown> = { status: patch.status };
      if (patch.roomCode !== undefined) updateObj.room_code = patch.roomCode;
      if (patch.respondedAt !== undefined) updateObj.responded_at = patch.respondedAt;
      const { error } = await db
        .from('online_direct_invites')
        .update(updateObj)
        .eq('id', inviteId);
      return !error;
    } catch {
      return false;
    }
  }

  async getDirectInviteById(
    inviteId: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedDirectInvite | null> {
    const db = createServerWriteClient(userClient);
    if (!db) return null;
    try {
      const { data } = await db
        .from('online_direct_invites')
        .select('*')
        .eq('id', inviteId)
        .maybeSingle();
      if (data && typeof data === 'object') {
        return mapInviteRow(data as Record<string, unknown>);
      }
    } catch {
      // ignore
    }
    return null;
  }

  async listDirectInvitesForUser(
    userId: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedDirectInvite[]> {
    const db = createServerWriteClient(userClient);
    if (!db) return [];
    try {
      const { data } = await db
        .from('online_direct_invites')
        .select('*')
        .or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`)
        .order('created_at', { ascending: false })
        .limit(50);
      if (Array.isArray(data)) {
        return data.map((row) => mapInviteRow(row as Record<string, unknown>));
      }
    } catch {
      // ignore
    }
    return [];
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
    userClient?: SupabaseClient | null,
    mode: 'upsert' | 'update' = 'upsert'
  ): Promise<boolean> {
    const db = createServerWriteClient(userClient);
    if (!db) return false;

    const fullRow = {
      id: challenge.id,
      code: challenge.code,
      mode: 'friendly',
      visibility: challenge.visibility ?? 'private',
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
    };

    try {
      if (mode === 'update') {
        const { error: updErr } = await db
          .from('online_challenges')
          .update({
            visibility: fullRow.visibility,
            guest_user_id: fullRow.guest_user_id,
            status: fullRow.status,
            speed_preset: fullRow.speed_preset,
            host_snapshot: fullRow.host_snapshot,
            guest_snapshot: fullRow.guest_snapshot,
            host_ready: fullRow.host_ready,
            guest_ready: fullRow.guest_ready,
            expires_at: fullRow.expires_at,
            match_id: fullRow.match_id,
            rematch_of_match_id: fullRow.rematch_of_match_id,
          })
          .eq('id', challenge.id);
        if (!updErr) return true;
        // Fallback caso a coluna visibility ainda não exista no banco do usuário
        const { error: updFallbackErr } = await db
          .from('online_challenges')
          .update({
            guest_user_id: fullRow.guest_user_id,
            status: fullRow.status,
            speed_preset: fullRow.speed_preset,
            host_snapshot: fullRow.host_snapshot,
            guest_snapshot: fullRow.guest_snapshot,
            host_ready: fullRow.host_ready,
            guest_ready: fullRow.guest_ready,
            expires_at: fullRow.expires_at,
            match_id: fullRow.match_id,
            rematch_of_match_id: fullRow.rematch_of_match_id,
          })
          .eq('id', challenge.id);
        return !updFallbackErr;
      }

      const { error } = await db
        .from('online_challenges')
        .upsert(fullRow, { onConflict: 'id' });
      if (!error) return true;

      // Fallback caso a coluna visibility ainda não exista no banco do usuário
      const { visibility: _omit, ...legacyRow } = fullRow;
      const { error: fallbackErr } = await db
        .from('online_challenges')
        .upsert(legacyRow, { onConflict: 'id' });
      return !fallbackErr;
    } catch {
      return false;
    }
  }

  async loadChallengeByCode(
    code: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedChallengeRecord | null> {
    const db = createServerWriteClient(userClient);
    if (!db) return null;
    try {
      const { data } = await db
        .from('online_challenges')
        .select('*')
        .eq('code', code.toUpperCase())
        .maybeSingle();
      if (data && typeof data === 'object') {
        return mapChallengeRow(data as Record<string, unknown>);
      }
    } catch {
      // ignore
    }
    return null;
  }

  async listPublicWaitingChallenges(
    userClient?: SupabaseClient | null
  ): Promise<PersistedChallengeRecord[]> {
    const db = createServerWriteClient(userClient);
    if (!db) return [];
    try {
      const nowIso = new Date().toISOString();
      const { data } = await db
        .from('online_challenges')
        .select('*')
        .eq('visibility', 'public')
        .eq('status', 'waiting')
        .is('guest_user_id', null)
        .gt('expires_at', nowIso)
        .order('created_at', { ascending: true })
        .limit(30);
      if (Array.isArray(data)) {
        return data.map((row) => mapChallengeRow(row as Record<string, unknown>));
      }
    } catch {
      // ignore
    }
    return [];
  }

  async listActiveChallengesForUser(
    userId: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedChallengeRecord[]> {
    const db = createServerWriteClient(userClient);
    if (!db) return [];
    try {
      const { data } = await db
        .from('online_challenges')
        .select('*')
        .or(`host_user_id.eq.${userId},guest_user_id.eq.${userId}`)
        .in('status', ['waiting', 'ready_check', 'live', 'halftime'])
        .order('created_at', { ascending: false })
        .limit(15);
      if (Array.isArray(data)) {
        return data.map((row) => mapChallengeRow(row as Record<string, unknown>));
      }
    } catch {
      // ignore
    }
    return [];
  }

  async upsertMatch(
    match: PersistedMatchPayload,
    userClient?: SupabaseClient | null
  ): Promise<boolean> {
    const db = createServerWriteClient(userClient);
    if (!db) return false;
    try {
      const { error } = await db.from('online_matches').upsert(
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
      return !error;
    } catch {
      return false;
    }
  }

  async loadMatchById(
    matchId: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedMatchRecord | null> {
    const db = createServerWriteClient(userClient);
    if (!db) return null;
    try {
      const { data } = await db
        .from('online_matches')
        .select('*')
        .eq('id', matchId)
        .maybeSingle();
      if (data && typeof data === 'object') {
        return mapMatchRow(data as Record<string, unknown>);
      }
    } catch {
      // ignore
    }
    return null;
  }

  async loadMatchByChallengeId(
    challengeId: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedMatchRecord | null> {
    const db = createServerWriteClient(userClient);
    if (!db) return null;
    try {
      const { data } = await db
        .from('online_matches')
        .select('*')
        .eq('challenge_id', challengeId)
        .maybeSingle();
      if (data && typeof data === 'object') {
        return mapMatchRow(data as Record<string, unknown>);
      }
    } catch {
      // ignore
    }
    return null;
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
