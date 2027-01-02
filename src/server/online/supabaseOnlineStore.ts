import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { MatchEvent } from '../../types/game.ts';
import type {
  OnlineChallengeStatus,
  OnlineClubSnapshot,
  OnlineInvitePrivacy,
  OnlineInviteStatus,
  OnlineMatchHistoryEntry,
  OnlineProfileStats,
  OnlineRoomErrorCode,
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

export interface DbWriteResult {
  ok: boolean;
  dbConfigured: boolean;
  record?: PersistedChallengeRecord;
  dbNow?: string;
  errorCode?: OnlineRoomErrorCode;
  error?: string;
}

export interface DbLoadResult<T> {
  ok: boolean;
  data: T | null;
  dbError?: boolean;
  errorCode?: OnlineRoomErrorCode;
  error?: string;
  dbNow?: string;
  meta?: {
    status?: OnlineChallengeStatus;
    expiresAt?: string;
    createdAt?: string;
    isFull?: boolean;
    visibility?: OnlineRoomVisibility;
  };
}

export interface DbJoinResult {
  ok: boolean;
  dbConfigured: boolean;
  rpcAvailable: boolean;
  alreadyParticipant?: boolean;
  record?: PersistedChallengeRecord;
  dbNow?: string;
  errorCode?: OnlineRoomErrorCode;
  error?: string;
}

function logDbDiagnostic(
  op: string,
  details: { code?: string; pgCode?: string | null; message?: string; hint?: string | null; note?: string }
): void {
  const payload = {
    op,
    ...(details.code ? { roomCode: details.code } : {}),
    ...(details.pgCode ? { pgCode: details.pgCode } : {}),
    ...(details.message ? { message: details.message } : {}),
    ...(details.hint ? { hint: details.hint } : {}),
    ...(details.note ? { note: details.note } : {}),
    at: new Date().toISOString(),
  };
  console.error('[online-db]', JSON.stringify(payload));
}

function isMissingRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

function isMissingColumnError(
  err: { code?: string; message?: string } | null | undefined,
  col: string
): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    (code === '42703' || code === 'PGRST204') &&
    msg.includes(col.toLowerCase())
  );
}

function isMissingTableError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

const MISSING_TABLE_RETRY_MS = 60_000;
const MISSING_ONLINE_SCHEMA_MESSAGE =
  'As tabelas do modo Online ainda não foram criadas no Supabase. Execute o arquivo supabase/schema.sql no SQL Editor do Supabase.';

function normalizeErrorCode(raw: unknown): OnlineRoomErrorCode | undefined {
  switch (raw) {
    case 'INVALID_CODE':
    case 'ROOM_NOT_FOUND':
    case 'ROOM_EXPIRED':
    case 'ROOM_CANCELLED':
    case 'ROOM_FULL':
    case 'ROOM_STARTED':
    case 'FORBIDDEN':
    case 'CONNECTION_ERROR':
    case 'DB_ERROR':
    case 'INVITE_NOT_FOUND':
    case 'INVITE_EXPIRED':
    case 'RATE_LIMITED':
    case 'VALIDATION_ERROR':
      return raw;
    default:
      return undefined;
  }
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
  private missingTableUntilMs = new Map<string, number>();

  private isTableTemporarilyUnavailable(table: string): boolean {
    const until = this.missingTableUntilMs.get(table);
    if (!until) return false;
    if (Date.now() >= until) {
      this.missingTableUntilMs.delete(table);
      return false;
    }
    return true;
  }

  private markTableMissing(table: string, op: string, pgCode?: string | null): void {
    const alreadyWarned = this.isTableTemporarilyUnavailable(table);
    this.missingTableUntilMs.set(table, Date.now() + MISSING_TABLE_RETRY_MS);
    if (!alreadyWarned) {
      console.warn(
        '[online-db]',
        JSON.stringify({
          op,
          table,
          pgCode: pgCode ?? 'PGRST205',
          note: 'Tabela ausente no Supabase; execute supabase/schema.sql no SQL Editor. Nova verificação automática em 60s.',
          at: new Date().toISOString(),
        })
      );
    }
  }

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
  ): Promise<{ ok: boolean; dbConfigured: boolean; error?: string }> {
    const db = createServerWriteClient(userClient);
    if (!db) return { ok: false, dbConfigured: false };
    if (this.isTableTemporarilyUnavailable('online_direct_invites')) {
      return { ok: false, dbConfigured: true, error: MISSING_ONLINE_SCHEMA_MESSAGE };
    }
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
      if (error) {
        if (isMissingTableError(error)) {
          this.markTableMissing('online_direct_invites', 'insertDirectInvite', error.code);
          return { ok: false, dbConfigured: true, error: MISSING_ONLINE_SCHEMA_MESSAGE };
        }
        logDbDiagnostic('insertDirectInvite', {
          code: invite.roomCode ?? undefined,
          pgCode: error.code,
          message: error.message,
          hint: error.hint,
        });
        return { ok: false, dbConfigured: true, error: error.message };
      }
      return { ok: true, dbConfigured: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logDbDiagnostic('insertDirectInvite:exception', { code: invite.roomCode ?? undefined, message });
      return { ok: false, dbConfigured: true, error: message };
    }
  }

  async updateDirectInviteStatus(
    inviteId: string,
    patch: { status: OnlineInviteStatus; roomCode?: string | null; respondedAt?: string | null },
    userClient?: SupabaseClient | null
  ): Promise<boolean> {
    const db = createServerWriteClient(userClient);
    if (!db || this.isTableTemporarilyUnavailable('online_direct_invites')) return false;
    try {
      const updateObj: Record<string, unknown> = { status: patch.status };
      if (patch.roomCode !== undefined) updateObj.room_code = patch.roomCode;
      if (patch.respondedAt !== undefined) updateObj.responded_at = patch.respondedAt;
      const { error } = await db
        .from('online_direct_invites')
        .update(updateObj)
        .eq('id', inviteId);
      if (error) {
        if (isMissingTableError(error)) {
          this.markTableMissing('online_direct_invites', 'updateDirectInviteStatus', error.code);
          return false;
        }
        logDbDiagnostic('updateDirectInviteStatus', {
          code: patch.roomCode ?? undefined,
          pgCode: error.code,
          message: error.message,
          hint: error.hint,
        });
        return false;
      }
      return true;
    } catch (err) {
      logDbDiagnostic('updateDirectInviteStatus:exception', {
        message: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  }

  async getDirectInviteById(
    inviteId: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedDirectInvite | null> {
    const db = createServerWriteClient(userClient);
    if (!db || this.isTableTemporarilyUnavailable('online_direct_invites')) return null;
    try {
      const { data, error } = await db
        .from('online_direct_invites')
        .select('*')
        .eq('id', inviteId)
        .maybeSingle();
      if (error) {
        if (isMissingTableError(error)) {
          this.markTableMissing('online_direct_invites', 'getDirectInviteById', error.code);
          return null;
        }
        logDbDiagnostic('getDirectInviteById', {
          pgCode: error.code,
          message: error.message,
          hint: error.hint,
        });
        return null;
      }
      if (data && typeof data === 'object') {
        return mapInviteRow(data as Record<string, unknown>);
      }
    } catch (err) {
      logDbDiagnostic('getDirectInviteById:exception', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
    return null;
  }

  async listDirectInvitesForUser(
    userId: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedDirectInvite[]> {
    const db = createServerWriteClient(userClient);
    if (!db || this.isTableTemporarilyUnavailable('online_direct_invites')) return [];
    try {
      const { data, error } = await db
        .from('online_direct_invites')
        .select('*')
        .or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) {
        if (isMissingTableError(error)) {
          this.markTableMissing('online_direct_invites', 'listDirectInvitesForUser', error.code);
          return [];
        }
        logDbDiagnostic('listDirectInvitesForUser', {
          pgCode: error.code,
          message: error.message,
          hint: error.hint,
        });
        return [];
      }
      if (Array.isArray(data)) {
        return data.map((row) => mapInviteRow(row as Record<string, unknown>));
      }
    } catch (err) {
      logDbDiagnostic('listDirectInvitesForUser:exception', {
        message: err instanceof Error ? err.message : String(err),
      });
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

  /**
   * Cria sala usando o relógio UTC do PostgreSQL (created_at = now(), expires_at = now() + 30 min).
   * Nunca esconde falha de gravação: retorna { ok: false, errorCode: 'DB_ERROR' } se o banco recusar.
   */
  async createChallengeInDb(
    challenge: PersistedChallengePatch,
    userClient?: SupabaseClient | null
  ): Promise<DbWriteResult> {
    const db = createServerWriteClient(userClient);
    if (!db) {
      return { ok: false, dbConfigured: false };
    }
    if (this.isTableTemporarilyUnavailable('online_challenges')) {
      return {
        ok: false,
        dbConfigured: true,
        errorCode: 'DB_ERROR',
        error: MISSING_ONLINE_SCHEMA_MESSAGE,
      };
    }

    try {
      const rpcClient = userClient ?? db;
      const { data: rpcData, error: rpcErr } = await rpcClient.rpc('online_create_challenge', {
        p_id: challenge.id,
        p_code: challenge.code,
        p_visibility: challenge.visibility ?? 'private',
        p_speed_preset: challenge.speedPreset,
        p_host_snapshot: challenge.hostSnapshot,
        p_host_ready: challenge.hostReady,
        p_rematch_of_match_id: challenge.rematchOfMatchId,
      });

      if (!rpcErr && rpcData && typeof rpcData === 'object') {
        const resObj = rpcData as Record<string, unknown>;
        if (resObj.ok && resObj.challenge && typeof resObj.challenge === 'object') {
          let record = mapChallengeRow(resObj.challenge as Record<string, unknown>);
          const dbNow = typeof resObj.db_now === 'string' ? resObj.db_now : undefined;

          // A RPC online_create_challenge sempre cria com guest_user_id = NULL e status = 'waiting'.
          // Em salas de 2 jogadores (aceite de convite direto, revanche, fila), gravamos o visitante
          // e o status imediatamente via UPDATE autorizado pelo RLS do mandante (host_user_id = auth.uid()).
          const needsTwoPlayerUpdate =
            Boolean(challenge.guestUserId) ||
            Boolean(challenge.guestSnapshot) ||
            challenge.status !== 'waiting' ||
            Boolean(challenge.guestReady) ||
            Boolean(challenge.matchId);

          if (needsTwoPlayerUpdate) {
            const attachPayload: Record<string, unknown> = {
              guest_user_id: challenge.guestUserId,
              guest_snapshot: challenge.guestSnapshot,
              status: challenge.status,
              guest_ready: challenge.guestReady,
              match_id: challenge.matchId,
            };
            const { data: updated, error: updErr } = await db
              .from('online_challenges')
              .update(attachPayload)
              .eq('id', record.id)
              .select('*')
              .single();

            if (updErr || !updated || typeof updated !== 'object') {
              logDbDiagnostic('createChallengeInDb:attachGuestFailed', {
                code: challenge.code,
                pgCode: updErr?.code,
                message: updErr?.message ?? 'Falha ao vincular visitante na sala recém-criada.',
                hint: updErr?.hint,
              });
              // Evita deixar sala órfã visível como waiting caso o vínculo do oponente falhe
              try {
                await db
                  .from('online_challenges')
                  .update({ status: 'cancelled' })
                  .eq('id', record.id);
              } catch {
                // ignore cleanup error
              }
              return {
                ok: false,
                dbConfigured: true,
                errorCode: 'DB_ERROR',
                error: updErr?.message || 'Não foi possível vincular o adversário à sala no banco.',
              };
            }
            record = mapChallengeRow(updated as Record<string, unknown>);
          }

          return {
            ok: true,
            dbConfigured: true,
            record,
            dbNow,
          };
        }
        const errorCode = normalizeErrorCode(resObj.error_code) ?? 'DB_ERROR';
        const errorMsg =
          typeof resObj.error === 'string'
            ? resObj.error
            : 'O banco recusou a criação da sala.';
        logDbDiagnostic('createChallengeInDb:rpcRejected', {
          code: challenge.code,
          pgCode: errorCode,
          message: errorMsg,
        });
        return {
          ok: false,
          dbConfigured: true,
          errorCode,
          error: errorMsg,
        };
      }

      if (rpcErr && !isMissingRpcError(rpcErr)) {
        logDbDiagnostic('createChallengeInDb:rpcError', {
          code: challenge.code,
          pgCode: rpcErr.code,
          message: rpcErr.message,
          hint: rpcErr.hint,
        });
        return {
          ok: false,
          dbConfigured: true,
          errorCode: 'DB_ERROR',
          error: rpcErr.message,
        };
      }

      // Fallback caso o script SQL v8 ainda não tenha sido rodado: omite created_at/expires_at para usar defaults do banco
      const insertRow: Record<string, unknown> = {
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
        match_id: challenge.matchId,
        rematch_of_match_id: challenge.rematchOfMatchId,
      };

      const { data: inserted, error: insErr } = await db
        .from('online_challenges')
        .insert(insertRow)
        .select('*')
        .single();

      if (!insErr && inserted && typeof inserted === 'object') {
        return {
          ok: true,
          dbConfigured: true,
          record: mapChallengeRow(inserted as Record<string, unknown>),
        };
      }

      if (isMissingTableError(insErr)) {
        this.markTableMissing('online_challenges', 'createChallengeInDb', insErr?.code);
        return {
          ok: false,
          dbConfigured: true,
          errorCode: 'DB_ERROR',
          error: MISSING_ONLINE_SCHEMA_MESSAGE,
        };
      }

      // Fallback específico apenas se a coluna visibility ou default de expires_at ainda não existir
      if (insErr && (isMissingColumnError(insErr, 'visibility') || String(insErr.code) === '23502')) {
        const legacyRow: Record<string, unknown> = { ...insertRow };
        if (isMissingColumnError(insErr, 'visibility')) {
          delete legacyRow.visibility;
          logDbDiagnostic('createChallengeInDb:missingVisibility', {
            code: challenge.code,
            pgCode: insErr.code,
            message: insErr.message,
            note: 'Re-execute supabase/schema.sql para habilitar salas públicas e RPCs atômicas.',
          });
        }
        if (String(insErr.code) === '23502') {
          legacyRow.expires_at = challenge.expiresAt;
          logDbDiagnostic('createChallengeInDb:missingExpiresDefault', {
            code: challenge.code,
            pgCode: insErr.code,
            message: insErr.message,
            note: 'Re-execute supabase/schema.sql para definir default UTC de 30 minutos no banco.',
          });
        }
        const { data: legData, error: legErr } = await db
          .from('online_challenges')
          .insert(legacyRow)
          .select('*')
          .single();

        if (!legErr && legData && typeof legData === 'object') {
          return {
            ok: true,
            dbConfigured: true,
            record: mapChallengeRow(legData as Record<string, unknown>),
          };
        }
        logDbDiagnostic('createChallengeInDb:legacyInsertFailed', {
          code: challenge.code,
          pgCode: legErr?.code,
          message: legErr?.message,
          hint: legErr?.hint,
        });
        return {
          ok: false,
          dbConfigured: true,
          errorCode: 'DB_ERROR',
          error: legErr?.message || 'Erro ao gravar a sala no banco.',
        };
      }

      logDbDiagnostic('createChallengeInDb:insertFailed', {
        code: challenge.code,
        pgCode: insErr?.code,
        message: insErr?.message,
        hint: insErr?.hint,
      });
      return {
        ok: false,
        dbConfigured: true,
        errorCode: 'DB_ERROR',
        error: insErr?.message || 'Erro ao gravar a sala no banco.',
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logDbDiagnostic('createChallengeInDb:exception', { code: challenge.code, message });
      return { ok: false, dbConfigured: true, errorCode: 'CONNECTION_ERROR', error: message };
    }
  }

  async upsertChallenge(
    challenge: PersistedChallengePatch,
    userClient?: SupabaseClient | null,
    mode: 'upsert' | 'update' = 'upsert'
  ): Promise<DbWriteResult> {
    const db = createServerWriteClient(userClient);
    if (!db) return { ok: false, dbConfigured: false };

    // Em update: NUNCA sobrescreve created_at nem expires_at (o relógio do banco é autoritativo e imutável).
    const mutableFields: Record<string, unknown> = {
      visibility: challenge.visibility ?? 'private',
      guest_user_id: challenge.guestUserId,
      status: challenge.status,
      speed_preset: challenge.speedPreset,
      host_snapshot: challenge.hostSnapshot,
      guest_snapshot: challenge.guestSnapshot,
      host_ready: challenge.hostReady,
      guest_ready: challenge.guestReady,
      match_id: challenge.matchId,
      rematch_of_match_id: challenge.rematchOfMatchId,
    };

    try {
      if (mode === 'update') {
        const { data: updData, error: updErr } = await db
          .from('online_challenges')
          .update(mutableFields)
          .eq('id', challenge.id)
          .select('*')
          .maybeSingle();

        if (!updErr && updData && typeof updData === 'object') {
          return {
            ok: true,
            dbConfigured: true,
            record: mapChallengeRow(updData as Record<string, unknown>),
          };
        }

        if (updErr && isMissingColumnError(updErr, 'visibility')) {
          const { visibility: _omit, ...legacyUpd } = mutableFields;
          const { data: legData, error: legErr } = await db
            .from('online_challenges')
            .update(legacyUpd)
            .eq('id', challenge.id)
            .select('*')
            .maybeSingle();
          if (!legErr && legData && typeof legData === 'object') {
            return {
              ok: true,
              dbConfigured: true,
              record: mapChallengeRow(legData as Record<string, unknown>),
            };
          }
          logDbDiagnostic('upsertChallenge:legacyUpdateFailed', {
            code: challenge.code,
            pgCode: legErr?.code,
            message: legErr?.message,
            hint: legErr?.hint,
          });
          return {
            ok: false,
            dbConfigured: true,
            errorCode: 'DB_ERROR',
            error: legErr?.message || 'Erro ao atualizar a sala no banco.',
          };
        }

        logDbDiagnostic('upsertChallenge:updateFailed', {
          code: challenge.code,
          pgCode: updErr?.code,
          message: updErr?.message ?? 'Nenhuma linha atualizada (verifique RLS ou se a sala existe).',
          hint: updErr?.hint,
        });
        return {
          ok: false,
          dbConfigured: true,
          errorCode: updErr ? 'DB_ERROR' : 'ROOM_NOT_FOUND',
          error: updErr?.message || 'Sala não encontrada para atualização no banco.',
        };
      }

      // mode === 'upsert' (ex.: revanche/matchmaking): delega criação para createChallengeInDb se não existir
      return await this.createChallengeInDb(challenge, userClient);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logDbDiagnostic('upsertChallenge:exception', { code: challenge.code, message });
      return { ok: false, dbConfigured: true, errorCode: 'CONNECTION_ERROR', error: message };
    }
  }

  /**
   * Entrada atômica no banco por código (resolve salas privadas + concorrência via FOR UPDATE na RPC).
   */
  async joinChallengeAtomicInDb(
    code: string,
    guestUserId: string,
    guestSnapshot: OnlineTeamSnapshot | null,
    userClient?: SupabaseClient | null
  ): Promise<DbJoinResult> {
    const db = createServerWriteClient(userClient);
    if (!db) {
      return { ok: false, dbConfigured: false, rpcAvailable: false };
    }
    if (this.isTableTemporarilyUnavailable('online_challenges')) {
      return {
        ok: false,
        dbConfigured: true,
        rpcAvailable: false,
        errorCode: 'DB_ERROR',
        error: MISSING_ONLINE_SCHEMA_MESSAGE,
      };
    }
    const cleanCode = code.toUpperCase();

    try {
      const rpcClient = userClient ?? db;
      const { data: rpcData, error: rpcErr } = await rpcClient.rpc('online_join_challenge_by_code', {
        p_code: cleanCode,
        p_guest_snapshot: guestSnapshot,
      });

      if (!rpcErr && rpcData && typeof rpcData === 'object') {
        const resObj = rpcData as Record<string, unknown>;
        const dbNow = typeof resObj.db_now === 'string' ? resObj.db_now : undefined;
        if (resObj.ok && resObj.challenge && typeof resObj.challenge === 'object') {
          return {
            ok: true,
            dbConfigured: true,
            rpcAvailable: true,
            alreadyParticipant: Boolean(resObj.already_participant),
            record: mapChallengeRow(resObj.challenge as Record<string, unknown>),
            dbNow,
          };
        }
        const errorCode = normalizeErrorCode(resObj.error_code) ?? 'DB_ERROR';
        const errorMsg =
          typeof resObj.error === 'string' ? resObj.error : undefined;
        logDbDiagnostic('joinChallengeAtomicInDb:rejected', {
          code: cleanCode,
          pgCode: errorCode,
          message: errorMsg ?? `status=${String(resObj.status ?? '')}`,
        });
        return {
          ok: false,
          dbConfigured: true,
          rpcAvailable: true,
          errorCode,
          error: errorMsg,
          dbNow,
        };
      }

      if (rpcErr && !isMissingRpcError(rpcErr)) {
        logDbDiagnostic('joinChallengeAtomicInDb:rpcError', {
          code: cleanCode,
          pgCode: rpcErr.code,
          message: rpcErr.message,
          hint: rpcErr.hint,
        });
        return {
          ok: false,
          dbConfigured: true,
          rpcAvailable: true,
          errorCode: 'DB_ERROR',
          error: rpcErr.message,
        };
      }

      // Fallback atômico condicional via REST (se a RPC ainda não foi instalada)
      const nowIso = new Date().toISOString();
      const { data: updated, error: updErr } = await db
        .from('online_challenges')
        .update({
          guest_user_id: guestUserId,
          guest_snapshot: guestSnapshot,
          status: 'ready_check',
        })
        .eq('code', cleanCode)
        .eq('status', 'waiting')
        .is('guest_user_id', null)
        .gt('expires_at', nowIso)
        .select('*')
        .maybeSingle();

      if (updErr) {
        if (isMissingTableError(updErr)) {
          this.markTableMissing('online_challenges', 'joinChallengeAtomicInDb', updErr.code);
          return {
            ok: false,
            dbConfigured: true,
            rpcAvailable: false,
            errorCode: 'DB_ERROR',
            error: MISSING_ONLINE_SCHEMA_MESSAGE,
          };
        }
        logDbDiagnostic('joinChallengeAtomicInDb:fallbackUpdateError', {
          code: cleanCode,
          pgCode: updErr.code,
          message: updErr.message,
          hint: updErr.hint,
        });
        return {
          ok: false,
          dbConfigured: true,
          rpcAvailable: false,
          errorCode: 'DB_ERROR',
          error: updErr.message,
        };
      }

      if (updated && typeof updated === 'object') {
        return {
          ok: true,
          dbConfigured: true,
          rpcAvailable: false,
          alreadyParticipant: false,
          record: mapChallengeRow(updated as Record<string, unknown>),
        };
      }

      // 0 linhas atualizadas -> inspeciona o motivo exato sem fingir "expirada"
      const state = await this.loadChallengeStateByCode(cleanCode, userClient);
      if (state.dbError) {
        return {
          ok: false,
          dbConfigured: true,
          rpcAvailable: false,
          errorCode: state.errorCode ?? 'DB_ERROR',
          error: state.error,
        };
      }
      if (!state.data && state.errorCode) {
        return {
          ok: false,
          dbConfigured: true,
          rpcAvailable: false,
          errorCode: state.errorCode,
          error: state.error,
          dbNow: state.dbNow,
        };
      }
      if (state.data) {
        if (state.data.hostUserId === guestUserId || state.data.guestUserId === guestUserId) {
          return {
            ok: true,
            dbConfigured: true,
            rpcAvailable: false,
            alreadyParticipant: true,
            record: state.data,
            dbNow: state.dbNow,
          };
        }
        if (state.data.status === 'cancelled') {
          return { ok: false, dbConfigured: true, rpcAvailable: false, errorCode: 'ROOM_CANCELLED' };
        }
        if (state.data.status === 'expired' || Date.parse(state.data.expiresAt) <= Date.now()) {
          return { ok: false, dbConfigured: true, rpcAvailable: false, errorCode: 'ROOM_EXPIRED' };
        }
        if (state.data.guestUserId) {
          return { ok: false, dbConfigured: true, rpcAvailable: false, errorCode: 'ROOM_FULL' };
        }
        if (state.data.status !== 'waiting' && state.data.status !== 'ready_check') {
          return { ok: false, dbConfigured: true, rpcAvailable: false, errorCode: 'ROOM_STARTED' };
        }
      }
      return {
        ok: false,
        dbConfigured: true,
        rpcAvailable: false,
        errorCode: 'ROOM_NOT_FOUND',
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logDbDiagnostic('joinChallengeAtomicInDb:exception', { code: cleanCode, message });
      return {
        ok: false,
        dbConfigured: true,
        rpcAvailable: true,
        errorCode: 'CONNECTION_ERROR',
        error: message,
      };
    }
  }

  /**
   * Lê o estado completo da sala distinguindo: erro de banco/conexão, código inexistente,
   * expirada de verdade, cancelada, lotada, já iniciada ou acesso restrito.
   */
  async loadChallengeStateByCode(
    code: string,
    userClient?: SupabaseClient | null
  ): Promise<DbLoadResult<PersistedChallengeRecord>> {
    const db = createServerWriteClient(userClient);
    if (!db) return { ok: true, data: null };
    if (this.isTableTemporarilyUnavailable('online_challenges')) {
      return {
        ok: false,
        data: null,
        dbError: true,
        errorCode: 'DB_ERROR',
        error: MISSING_ONLINE_SCHEMA_MESSAGE,
      };
    }
    const cleanCode = code.toUpperCase();

    try {
      const rpcClient = userClient ?? db;
      const { data: rpcData, error: rpcErr } = await rpcClient.rpc('online_get_challenge_state', {
        p_code: cleanCode,
      });

      if (!rpcErr && rpcData && typeof rpcData === 'object') {
        const resObj = rpcData as Record<string, unknown>;
        const dbNow = typeof resObj.db_now === 'string' ? resObj.db_now : undefined;
        if (resObj.ok && resObj.challenge && typeof resObj.challenge === 'object') {
          return {
            ok: true,
            data: mapChallengeRow(resObj.challenge as Record<string, unknown>),
            dbNow,
          };
        }
        return {
          ok: false,
          data: null,
          errorCode: normalizeErrorCode(resObj.error_code) ?? 'ROOM_NOT_FOUND',
          error: typeof resObj.error === 'string' ? resObj.error : undefined,
          dbNow,
          meta: {
            status: typeof resObj.status === 'string' ? (resObj.status as OnlineChallengeStatus) : undefined,
            expiresAt: typeof resObj.expires_at === 'string' ? resObj.expires_at : undefined,
            createdAt: typeof resObj.created_at === 'string' ? resObj.created_at : undefined,
            isFull: typeof resObj.is_full === 'boolean' ? resObj.is_full : undefined,
            visibility:
              resObj.visibility === 'public' || resObj.visibility === 'private'
                ? resObj.visibility
                : undefined,
          },
        };
      }

      if (rpcErr && !isMissingRpcError(rpcErr)) {
        logDbDiagnostic('loadChallengeStateByCode:rpcError', {
          code: cleanCode,
          pgCode: rpcErr.code,
          message: rpcErr.message,
          hint: rpcErr.hint,
        });
        return {
          ok: false,
          data: null,
          dbError: true,
          errorCode: 'DB_ERROR',
          error: rpcErr.message,
        };
      }

      // Fallback direto na tabela (caso RPC ainda não exista)
      const { data, error } = await db
        .from('online_challenges')
        .select('*')
        .eq('code', cleanCode)
        .maybeSingle();

      if (error) {
        if (isMissingTableError(error)) {
          this.markTableMissing('online_challenges', 'loadChallengeStateByCode', error.code);
          return {
            ok: false,
            data: null,
            dbError: true,
            errorCode: 'DB_ERROR',
            error: MISSING_ONLINE_SCHEMA_MESSAGE,
          };
        }
        logDbDiagnostic('loadChallengeStateByCode:selectError', {
          code: cleanCode,
          pgCode: error.code,
          message: error.message,
          hint: error.hint,
        });
        return {
          ok: false,
          data: null,
          dbError: true,
          errorCode: 'DB_ERROR',
          error: error.message,
        };
      }

      if (data && typeof data === 'object') {
        return { ok: true, data: mapChallengeRow(data as Record<string, unknown>) };
      }
      return { ok: false, data: null, errorCode: 'ROOM_NOT_FOUND' };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logDbDiagnostic('loadChallengeStateByCode:exception', { code: cleanCode, message });
      return {
        ok: false,
        data: null,
        dbError: true,
        errorCode: 'CONNECTION_ERROR',
        error: message,
      };
    }
  }

  async loadChallengeByCode(
    code: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedChallengeRecord | null> {
    const res = await this.loadChallengeStateByCode(code, userClient);
    return res.data;
  }

  async expireStaleWaitingChallenges(userClient?: SupabaseClient | null): Promise<number> {
    const db = createServerWriteClient(userClient);
    if (!db || this.isTableTemporarilyUnavailable('online_challenges')) return 0;
    try {
      const { data, error } = await db.rpc('online_expire_stale_challenges');
      if (!error && typeof data === 'number') {
        return data;
      }
      if (error && !isMissingRpcError(error)) {
        logDbDiagnostic('expireStaleWaitingChallenges:rpcError', {
          pgCode: error.code,
          message: error.message,
        });
        return 0;
      }
      const nowIso = new Date().toISOString();
      const { data: rows, error: updErr } = await db
        .from('online_challenges')
        .update({ status: 'expired' })
        .in('status', ['waiting', 'ready_check'])
        .lte('expires_at', nowIso)
        .select('id');
      if (updErr) {
        if (isMissingTableError(updErr)) {
          this.markTableMissing('online_challenges', 'expireStaleWaitingChallenges', updErr.code);
          return 0;
        }
        logDbDiagnostic('expireStaleWaitingChallenges:fallbackError', {
          pgCode: updErr.code,
          message: updErr.message,
        });
        return 0;
      }
      return Array.isArray(rows) ? rows.length : 0;
    } catch (err) {
      logDbDiagnostic('expireStaleWaitingChallenges:exception', {
        message: err instanceof Error ? err.message : String(err),
      });
      return 0;
    }
  }

  async listPublicWaitingChallenges(
    userClient?: SupabaseClient | null
  ): Promise<PersistedChallengeRecord[]> {
    const db = createServerWriteClient(userClient);
    if (!db || this.isTableTemporarilyUnavailable('online_challenges')) return [];
    try {
      const { data: rpcRows, error: rpcErr } = await db.rpc('online_list_public_waiting_challenges');
      if (!rpcErr && Array.isArray(rpcRows)) {
        return rpcRows
          .map((item) => {
            const raw =
              item && typeof item === 'object' && 'challenge' in item
                ? (item as Record<string, unknown>).challenge
                : item;
            return raw && typeof raw === 'object'
              ? mapChallengeRow(raw as Record<string, unknown>)
              : null;
          })
          .filter((r): r is PersistedChallengeRecord => Boolean(r));
      }
      if (rpcErr && !isMissingRpcError(rpcErr)) {
        logDbDiagnostic('listPublicWaitingChallenges:rpcError', {
          pgCode: rpcErr.code,
          message: rpcErr.message,
        });
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from('online_challenges')
        .select('*')
        .eq('visibility', 'public')
        .eq('status', 'waiting')
        .is('guest_user_id', null)
        .gt('expires_at', nowIso)
        .order('created_at', { ascending: true })
        .limit(30);
      if (error) {
        if (isMissingTableError(error)) {
          this.markTableMissing('online_challenges', 'listPublicWaitingChallenges', error.code);
          return [];
        }
        logDbDiagnostic('listPublicWaitingChallenges:selectError', {
          pgCode: error.code,
          message: error.message,
          hint: error.hint,
        });
        return [];
      }
      if (Array.isArray(data)) {
        return data.map((row) => mapChallengeRow(row as Record<string, unknown>));
      }
    } catch (err) {
      logDbDiagnostic('listPublicWaitingChallenges:exception', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
    return [];
  }

  async listActiveChallengesForUser(
    userId: string,
    userClient?: SupabaseClient | null
  ): Promise<PersistedChallengeRecord[]> {
    const db = createServerWriteClient(userClient);
    if (!db || this.isTableTemporarilyUnavailable('online_challenges')) return [];
    try {
      const { data, error } = await db
        .from('online_challenges')
        .select('*')
        .or(`host_user_id.eq.${userId},guest_user_id.eq.${userId}`)
        .in('status', ['waiting', 'ready_check', 'live', 'halftime'])
        .order('created_at', { ascending: false })
        .limit(15);
      if (error) {
        if (isMissingTableError(error)) {
          this.markTableMissing('online_challenges', 'listActiveChallengesForUser', error.code);
          return [];
        }
        logDbDiagnostic('listActiveChallengesForUser:selectError', {
          pgCode: error.code,
          message: error.message,
          hint: error.hint,
        });
        return [];
      }
      if (Array.isArray(data)) {
        return data.map((row) => mapChallengeRow(row as Record<string, unknown>));
      }
    } catch (err) {
      logDbDiagnostic('listActiveChallengesForUser:exception', {
        message: err instanceof Error ? err.message : String(err),
      });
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
      if (error) {
        logDbDiagnostic('upsertMatch:error', {
          code: match.challengeId,
          pgCode: error.code,
          message: error.message,
          hint: error.hint,
        });
        return false;
      }
      return true;
    } catch (err) {
      logDbDiagnostic('upsertMatch:exception', {
        code: match.challengeId,
        message: err instanceof Error ? err.message : String(err),
      });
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
