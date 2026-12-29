import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FolderUp,
  Loader2,
  RotateCcw,
  Save,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { Club, Division, Player, PlayerPosition } from '../../types';
import {
  BulkParseResult,
  COMPETITION_TROPHY_CATALOG,
  CompetitionTrophyCatalogItem,
  CustomDatabasePack,
  ParsedBulkClubEntry,
  countCustomizedClubs,
  countCustomizedTrophies,
  exportBulkClubsJson,
  getSampleBulkClubsJson,
  parseBulkClubsJson,
  parseMultipleBulkJsonFiles,
} from '../../engine/customDatabase';
import {
  prepareImageUrlForSave,
  useDebouncedImagePreview,
} from '../../engine/imageResolver';
import { ClubBadge } from '../ClubBadge';
import { CompetitionTrophyIcon } from '../CompetitionBadge';
import { PlayerAvatar } from '../PlayerAvatar';

interface DatabaseEditorViewProps {
  mode: 'pre-game' | 'in-career';
  clubs: Club[];
  players: Player[];
  customSquadClubIds: string[];
  competitionTrophies: Record<string, string>;
  customDbPack: CustomDatabasePack;
  seasonYear: number;
  onApplyBulkLogos: (logoUpdates: Record<string, string>, alsoSaveGlobal: boolean) => void;
  onApplyBulkTrophies: (trophyUpdates: Record<string, string>, alsoSaveGlobal: boolean) => void;
  onApplyBulkPlayerPhotos: (
    updates: Array<{ playerId: string; clubId: string; playerName: string; photoUrl: string }>,
    alsoSaveGlobal: boolean
  ) => void;
  onApplyBulkJsonEntries: (
    entries: ParsedBulkClubEntry[],
    trophies: Record<string, string> | undefined,
    alsoSaveGlobal: boolean
  ) => void;
  onResetCustomDatabase: () => void;
  onBack?: () => void;
}

type EditorTab = 'logos' | 'trophies' | 'photos' | 'json';

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

interface ClubLogoEditorCardProps {
  club: Club;
  draftUrl: string;
  isDirty: boolean;
  isCustomSquad: boolean;
  errorMsg?: string;
  onChangeUrl: (clubId: string, value: string) => void;
}

function ClubLogoEditorCard({
  club,
  draftUrl,
  isDirty,
  isCustomSquad,
  errorMsg,
  onChangeUrl,
}: ClubLogoEditorCardProps) {
  const debouncedUrl = useDebouncedImagePreview(draftUrl, 450);
  const previewClub = useMemo(
    () => ({
      ...club,
      logoUrl: debouncedUrl || undefined,
    }),
    [club, debouncedUrl]
  );

  return (
    <div
      className={`rounded-xl border p-3.5 transition-colors space-y-2.5 ${
        errorMsg
          ? 'bg-rose-950/20 border-rose-500/50'
          : isDirty
            ? 'bg-[#152132] border-emerald-500/50'
            : 'bg-[#121824] border-slate-800/90'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <ClubBadge club={previewClub} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-sm text-slate-100 truncate">{club.nome}</span>
            <span className="font-mono text-[11px] font-semibold text-slate-400 shrink-0">
              {club.sigla} · Série {club.divisao}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
            <span className="truncate">{club.estadio}</span>
            {isCustomSquad && (
              <span className="text-emerald-400 font-medium shrink-0">· JSON Oficial</span>
            )}
            {isDirty && (
              <span className="text-amber-300 font-semibold shrink-0">· Alterado</span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <input
          type="url"
          value={draftUrl}
          onChange={(e) => onChangeUrl(club.id, e.target.value)}
          placeholder="URL do escudo (https://... ou share.google/...)"
          aria-label={`URL do escudo do ${club.nome}`}
          className="flex-1 min-w-0 bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
        />
        {draftUrl.trim() && (
          <button
            type="button"
            onClick={() => onChangeUrl(club.id, '')}
            title="Limpar URL (voltar ao escudo padrão)"
            aria-label={`Limpar escudo do ${club.nome}`}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {errorMsg && (
        <p className="text-[11px] text-rose-300 flex items-start gap-1.5 leading-snug">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </p>
      )}
    </div>
  );
}

interface PlayerPhotoEditorRowProps {
  player: Player;
  club: Club | undefined;
  draftUrl: string;
  isDirty: boolean;
  errorMsg?: string;
  onChangeUrl: (playerId: string, value: string) => void;
}

function PlayerPhotoEditorRow({
  player,
  club,
  draftUrl,
  isDirty,
  errorMsg,
  onChangeUrl,
}: PlayerPhotoEditorRowProps) {
  const debouncedUrl = useDebouncedImagePreview(draftUrl, 450);
  const previewPlayer = useMemo(
    () => ({
      ...player,
      photoUrl: debouncedUrl || undefined,
    }),
    [player, debouncedUrl]
  );

  return (
    <div
      className={`rounded-xl border p-3 transition-colors space-y-2 ${
        errorMsg
          ? 'bg-rose-950/20 border-rose-500/50'
          : isDirty
            ? 'bg-[#152132] border-emerald-500/50'
            : 'bg-[#121824] border-slate-800/90'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <PlayerAvatar player={previewPlayer} club={club} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-sm text-slate-100 truncate">
              <span className="font-mono text-slate-400 mr-1.5">#{player.numeroCamisa}</span>
              {player.nome}
            </span>
            <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums shrink-0">
              OVR {player.overall}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
            <span className="font-semibold text-slate-300">{club?.sigla ?? 'LIVRE'}</span>
            <span aria-hidden="true">·</span>
            <span>{player.posicaoDetalhada ?? player.posicao}</span>
            <span aria-hidden="true">·</span>
            <span>{player.idade} anos</span>
            {isDirty && <span className="text-amber-300 font-semibold">· Alterado</span>}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <input
          type="url"
          value={draftUrl}
          onChange={(e) => onChangeUrl(player.id, e.target.value)}
          placeholder="URL da foto (https://... ou share.google/...)"
          aria-label={`URL da foto de ${player.nome}`}
          className="flex-1 min-w-0 bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
        />
        {draftUrl.trim() && (
          <button
            type="button"
            onClick={() => onChangeUrl(player.id, '')}
            title="Limpar foto"
            aria-label={`Limpar foto de ${player.nome}`}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {errorMsg && (
        <p className="text-[11px] text-rose-300 flex items-start gap-1.5 leading-snug">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </p>
      )}
    </div>
  );
}

interface TrophyEditorCardProps {
  item: CompetitionTrophyCatalogItem;
  draftUrl: string;
  isDirty: boolean;
  errorMsg?: string;
  onChangeUrl: (key: string, value: string) => void;
}

function TrophyEditorCard({
  item,
  draftUrl,
  isDirty,
  errorMsg,
  onChangeUrl,
}: TrophyEditorCardProps) {
  const debouncedUrl = useDebouncedImagePreview(draftUrl, 450);
  const previewComp = useMemo(
    () => ({
      id: item.key,
      nome: item.nome,
      nomeCurto: item.nomeCurto,
      sigla: item.sigla,
      corDestaque: item.corDestaque,
      categoria: item.categoria,
      divisao: item.divisao,
      trophyUrl: debouncedUrl || undefined,
    }),
    [item, debouncedUrl]
  );

  return (
    <div
      className={`rounded-xl border p-3.5 transition-colors space-y-2.5 ${
        errorMsg
          ? 'bg-rose-950/20 border-rose-500/50'
          : isDirty
            ? 'bg-[#152132] border-emerald-500/50'
            : 'bg-[#121824] border-slate-800/90'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <CompetitionTrophyIcon competition={previewComp} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-sm text-slate-100 truncate">{item.nome}</span>
            <span
              className="font-mono text-[11px] font-bold shrink-0"
              style={{ color: item.corDestaque }}
            >
              {item.sigla}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
            <span>{item.grupo}</span>
            {draftUrl.trim() && !isDirty && (
              <span className="text-emerald-400 font-medium">· Troféu customizado</span>
            )}
            {isDirty && <span className="text-amber-300 font-semibold">· Alterado</span>}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <input
          type="url"
          value={draftUrl}
          onChange={(e) => onChangeUrl(item.key, e.target.value)}
          placeholder="URL da foto do troféu (https://... ou share.google/...)"
          aria-label={`URL do troféu ${item.nome}`}
          className="flex-1 min-w-0 bg-[#0B0F17] border border-slate-700/90 rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
        />
        {draftUrl.trim() && (
          <button
            type="button"
            onClick={() => onChangeUrl(item.key, '')}
            title="Limpar URL (voltar ao ícone padrão)"
            aria-label={`Limpar troféu ${item.nome}`}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {errorMsg && (
        <p className="text-[11px] text-rose-300 flex items-start gap-1.5 leading-snug">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </p>
      )}
    </div>
  );
}

export function DatabaseEditorView({
  mode,
  clubs,
  players,
  customSquadClubIds,
  competitionTrophies,
  customDbPack,
  seasonYear,
  onApplyBulkLogos,
  onApplyBulkTrophies,
  onApplyBulkPlayerPhotos,
  onApplyBulkJsonEntries,
  onResetCustomDatabase,
  onBack,
}: DatabaseEditorViewProps) {
  const [activeTab, setActiveTab] = useState<EditorTab>('logos');
  const [alsoSaveGlobal, setAlsoSaveGlobal] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // --- Tab 1: Logos state ---
  const [logoDivision, setLogoDivision] = useState<'ALL' | Division>('ALL');
  const [logoSearch, setLogoSearch] = useState('');
  const [logoOnlyMissing, setLogoOnlyMissing] = useState(false);
  const [logoDrafts, setLogoDrafts] = useState<Record<string, string>>({});
  const [logoErrors, setLogoErrors] = useState<Record<string, string>>({});
  const [savingLogos, setSavingLogos] = useState(false);

  // --- Tab 2: Competition Trophies state ---
  const [trophyGroup, setTrophyGroup] = useState<
    'ALL' | 'Nacionais' | 'Internacionais' | 'Estaduais & Regionais'
  >('ALL');
  const [trophyDrafts, setTrophyDrafts] = useState<Record<string, string>>({});
  const [trophyErrors, setTrophyErrors] = useState<Record<string, string>>({});
  const [savingTrophies, setSavingTrophies] = useState(false);

  // --- Tab 2: Player photos state ---
  const [photoClubId, setPhotoClubId] = useState<string>(clubs[0]?.id ?? 'ALL');
  const [photoPosition, setPhotoPosition] = useState<'ALL' | PlayerPosition>('ALL');
  const [photoSearch, setPhotoSearch] = useState('');
  const [photoVisibleCount, setPhotoVisibleCount] = useState(30);
  const [photoDrafts, setPhotoDrafts] = useState<Record<string, string>>({});
  const [photoErrors, setPhotoErrors] = useState<Record<string, string>>({});
  const [savingPhotos, setSavingPhotos] = useState(false);

  // --- Tab 3: Bulk JSON state ---
  const [jsonText, setJsonText] = useState('');
  const [parseResult, setParseResult] = useState<BulkParseResult | null>(null);
  const [uploadedFileCount, setUploadedFileCount] = useState(0);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const multiFileInputRef = useRef<HTMLInputElement>(null);

  const clubsById = useMemo(() => {
    const map = new Map<string, Club>();
    for (const c of clubs) map.set(c.id, c);
    return map;
  }, [clubs]);

  const sortedClubs = useMemo(
    () =>
      [...clubs].sort((a, b) => {
        if (a.divisao !== b.divisao) return a.divisao === 'A' ? -1 : 1;
        return a.nome.localeCompare(b.nome, 'pt-BR');
      }),
    [clubs]
  );

  // Summary metrics
  const stats = useMemo(() => {
    const clubsWithLogo = clubs.filter((c) => Boolean(c.logoUrl)).length;
    const trophiesConfigured = COMPETITION_TROPHY_CATALOG.filter((item) =>
      Boolean(competitionTrophies[item.key])
    ).length;
    const playersWithPhoto = players.filter((p) => p.clubId !== 'FREE_AGENT' && Boolean(p.photoUrl)).length;
    const globalCustomized = countCustomizedClubs(customDbPack) + countCustomizedTrophies(customDbPack);
    return {
      clubsWithLogo,
      trophiesConfigured,
      playersWithPhoto,
      customSquads: customSquadClubIds.length,
      globalCustomized,
    };
  }, [clubs, players, customSquadClubIds, competitionTrophies, customDbPack]);

  // --- Trophies helpers ---
  const getEffectiveTrophyDraft = (key: string) =>
    trophyDrafts[key] !== undefined ? trophyDrafts[key] : competitionTrophies[key] ?? '';

  const dirtyTrophyKeys = useMemo(() => {
    return Object.keys(trophyDrafts).filter((key) => {
      return trophyDrafts[key].trim() !== (competitionTrophies[key] ?? '').trim();
    });
  }, [trophyDrafts, competitionTrophies]);

  const filteredTrophyItems = useMemo(() => {
    if (trophyGroup === 'ALL') return COMPETITION_TROPHY_CATALOG;
    return COMPETITION_TROPHY_CATALOG.filter((item) => item.grupo === trophyGroup);
  }, [trophyGroup]);

  const handleChangeTrophyDraft = (key: string, value: string) => {
    setTrophyDrafts((prev) => ({ ...prev, [key]: value }));
    if (trophyErrors[key]) {
      setTrophyErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleSaveAllTrophies = async () => {
    if (dirtyTrophyKeys.length === 0 || savingTrophies) return;
    setSavingTrophies(true);
    setFeedback(null);

    const resolvedUpdates: Record<string, string> = {};
    const nextErrors: Record<string, string> = {};
    let resolvedLinkCount = 0;

    await Promise.all(
      dirtyTrophyKeys.map(async (key) => {
        const raw = trophyDrafts[key] ?? '';
        const res = await prepareImageUrlForSave(raw);
        if (res.ok) {
          resolvedUpdates[key] = res.url;
          if (res.wasResolved) resolvedLinkCount++;
        } else {
          nextErrors[key] = res.error ?? 'Link inválido.';
        }
      })
    );

    setTrophyErrors(nextErrors);

    const savedKeys = Object.keys(resolvedUpdates);
    if (savedKeys.length > 0) {
      onApplyBulkTrophies(resolvedUpdates, mode === 'pre-game' ? true : alsoSaveGlobal);
      setTrophyDrafts((prev) => {
        const next = { ...prev };
        for (const k of savedKeys) delete next[k];
        return next;
      });
    }

    const failCount = Object.keys(nextErrors).length;
    if (failCount > 0 && savedKeys.length > 0) {
      setFeedback({
        type: 'error',
        text: `${savedKeys.length} troféu(s) salvo(s), mas ${failCount} link(s) falharam. Revise os campos destacados.`,
      });
    } else if (failCount > 0) {
      setFeedback({
        type: 'error',
        text: `${failCount} link(s) de troféu não puderam ser carregados.`,
      });
    } else {
      setFeedback({
        type: 'success',
        text: `${savedKeys.length} troféu(s) de campeonato atualizado(s) com sucesso${
          resolvedLinkCount > 0 ? ` (${resolvedLinkCount} link(s) convertido(s))` : ''
        }.`,
      });
    }

    setSavingTrophies(false);
  };

  // --- Logos helpers ---
  const getEffectiveLogoDraft = (club: Club) =>
    logoDrafts[club.id] !== undefined ? logoDrafts[club.id] : club.logoUrl ?? '';

  const dirtyLogoClubIds = useMemo(() => {
    return Object.keys(logoDrafts).filter((clubId) => {
      const club = clubsById.get(clubId);
      if (!club) return false;
      return logoDrafts[clubId].trim() !== (club.logoUrl ?? '').trim();
    });
  }, [logoDrafts, clubsById]);

  const filteredLogoClubs = useMemo(() => {
    const q = logoSearch.trim().toLowerCase();
    return sortedClubs.filter((c) => {
      if (logoDivision !== 'ALL' && c.divisao !== logoDivision) return false;
      if (logoOnlyMissing && (logoDrafts[c.id] ?? c.logoUrl ?? '').trim()) return false;
      if (q) {
        return (
          c.nome.toLowerCase().includes(q) ||
          c.nomeCompleto.toLowerCase().includes(q) ||
          c.sigla.toLowerCase().includes(q) ||
          c.estado.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sortedClubs, logoDivision, logoOnlyMissing, logoSearch, logoDrafts]);

  const handleChangeLogoDraft = (clubId: string, value: string) => {
    setLogoDrafts((prev) => ({ ...prev, [clubId]: value }));
    if (logoErrors[clubId]) {
      setLogoErrors((prev) => {
        const next = { ...prev };
        delete next[clubId];
        return next;
      });
    }
  };

  const handleSaveAllLogos = async () => {
    if (dirtyLogoClubIds.length === 0 || savingLogos) return;
    setSavingLogos(true);
    setFeedback(null);

    const resolvedUpdates: Record<string, string> = {};
    const nextErrors: Record<string, string> = {};
    let resolvedLinkCount = 0;

    await Promise.all(
      dirtyLogoClubIds.map(async (clubId) => {
        const raw = logoDrafts[clubId] ?? '';
        const res = await prepareImageUrlForSave(raw);
        if (res.ok) {
          resolvedUpdates[clubId] = res.url;
          if (res.wasResolved) resolvedLinkCount++;
        } else {
          nextErrors[clubId] = res.error ?? 'Link inválido.';
        }
      })
    );

    setLogoErrors(nextErrors);

    const savedIds = Object.keys(resolvedUpdates);
    if (savedIds.length > 0) {
      onApplyBulkLogos(resolvedUpdates, mode === 'pre-game' ? true : alsoSaveGlobal);
      setLogoDrafts((prev) => {
        const next = { ...prev };
        for (const id of savedIds) delete next[id];
        return next;
      });
    }

    const failCount = Object.keys(nextErrors).length;
    if (failCount > 0 && savedIds.length > 0) {
      setFeedback({
        type: 'error',
        text: `${savedIds.length} escudo(s) salvo(s), mas ${failCount} link(s) falharam. Revise os campos destacados em vermelho.`,
      });
    } else if (failCount > 0) {
      setFeedback({
        type: 'error',
        text: `${failCount} link(s) não puderam ser carregados. Verifique os campos destacados.`,
      });
    } else {
      setFeedback({
        type: 'success',
        text: `${savedIds.length} escudo(s) atualizado(s) com sucesso${
          resolvedLinkCount > 0 ? ` (${resolvedLinkCount} link(s) de compartilhamento convertido(s))` : ''
        }.`,
      });
    }

    setSavingLogos(false);
  };

  // --- Player photos helpers ---
  const playersById = useMemo(() => {
    const map = new Map<string, Player>();
    for (const p of players) map.set(p.id, p);
    return map;
  }, [players]);

  const dirtyPhotoPlayerIds = useMemo(() => {
    return Object.keys(photoDrafts).filter((playerId) => {
      const player = playersById.get(playerId);
      if (!player) return false;
      return photoDrafts[playerId].trim() !== (player.photoUrl ?? '').trim();
    });
  }, [photoDrafts, playersById]);

  const filteredPhotoPlayers = useMemo(() => {
    const q = photoSearch.trim().toLowerCase();
    return players
      .filter((p) => {
        if (p.clubId === 'FREE_AGENT') return false;
        if (photoClubId !== 'ALL' && p.clubId !== photoClubId) return false;
        if (photoPosition !== 'ALL' && p.posicao !== photoPosition) return false;
        if (q) {
          const club = clubsById.get(p.clubId);
          return (
            p.nome.toLowerCase().includes(q) ||
            (p.posicaoDetalhada ?? '').toLowerCase().includes(q) ||
            (club?.nome.toLowerCase().includes(q) ?? false) ||
            (club?.sigla.toLowerCase().includes(q) ?? false)
          );
        }
        return true;
      })
      .sort((a, b) => b.overall - a.overall);
  }, [players, photoClubId, photoPosition, photoSearch, clubsById]);

  const handleChangePhotoDraft = (playerId: string, value: string) => {
    setPhotoDrafts((prev) => ({ ...prev, [playerId]: value }));
    if (photoErrors[playerId]) {
      setPhotoErrors((prev) => {
        const next = { ...prev };
        delete next[playerId];
        return next;
      });
    }
  };

  const handleSaveAllPhotos = async () => {
    if (dirtyPhotoPlayerIds.length === 0 || savingPhotos) return;
    setSavingPhotos(true);
    setFeedback(null);

    const resolvedList: Array<{
      playerId: string;
      clubId: string;
      playerName: string;
      photoUrl: string;
    }> = [];
    const nextErrors: Record<string, string> = {};
    let resolvedLinkCount = 0;

    await Promise.all(
      dirtyPhotoPlayerIds.map(async (playerId) => {
        const player = playersById.get(playerId);
        if (!player) return;
        const raw = photoDrafts[playerId] ?? '';
        const res = await prepareImageUrlForSave(raw);
        if (res.ok) {
          resolvedList.push({
            playerId: player.id,
            clubId: player.clubId,
            playerName: player.nome,
            photoUrl: res.url,
          });
          if (res.wasResolved) resolvedLinkCount++;
        } else {
          nextErrors[playerId] = res.error ?? 'Link inválido.';
        }
      })
    );

    setPhotoErrors(nextErrors);

    if (resolvedList.length > 0) {
      onApplyBulkPlayerPhotos(resolvedList, mode === 'pre-game' ? true : alsoSaveGlobal);
      setPhotoDrafts((prev) => {
        const next = { ...prev };
        for (const item of resolvedList) delete next[item.playerId];
        return next;
      });
    }

    const failCount = Object.keys(nextErrors).length;
    if (failCount > 0 && resolvedList.length > 0) {
      setFeedback({
        type: 'error',
        text: `${resolvedList.length} foto(s) salva(s), mas ${failCount} link(s) falharam. Revise os campos destacados.`,
      });
    } else if (failCount > 0) {
      setFeedback({
        type: 'error',
        text: `${failCount} link(s) de foto não puderam ser processados.`,
      });
    } else {
      setFeedback({
        type: 'success',
        text: `${resolvedList.length} foto(s) de jogador(es) atualizada(s) com sucesso${
          resolvedLinkCount > 0 ? ` (${resolvedLinkCount} link(s) resolvido(s))` : ''
        }.`,
      });
    }

    setSavingPhotos(false);
  };

  // --- Bulk JSON helpers ---
  const handleAnalyzePastedJson = () => {
    setFeedback(null);
    setUploadedFileCount(0);
    if (!jsonText.trim()) {
      setParseResult({
        entries: [],
        unmatched: [],
        warnings: [],
        errors: ['Cole um JSON de 1 ou vários clubes ou selecione arquivos .json acima.'],
      });
      return;
    }
    const result = parseBulkClubsJson(jsonText, clubs, seasonYear);
    setParseResult(result);
  };

  const handleMultiFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setFeedback(null);

    const filesArray = Array.from(fileList);
    const loadedFiles = await Promise.all(
      filesArray.map(
        (file) =>
          new Promise<{ fileName: string; content: string }>((resolve) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({
                fileName: file.name,
                content: typeof reader.result === 'string' ? reader.result : '',
              });
            reader.onerror = () => resolve({ fileName: file.name, content: '' });
            reader.readAsText(file);
          })
      )
    );

    const result = parseMultipleBulkJsonFiles(loadedFiles, clubs, seasonYear);
    setUploadedFileCount(loadedFiles.length);
    setParseResult(result);
    if (loadedFiles.length === 1 && loadedFiles[0].content.length <= 250000) {
      setJsonText(loadedFiles[0].content);
    }
    e.target.value = '';
  };

  const handleApplyParsedJson = () => {
    if (!parseResult) return;
    const trophyCount = parseResult.trophies ? Object.keys(parseResult.trophies).length : 0;
    if (parseResult.entries.length === 0 && trophyCount === 0) return;

    onApplyBulkJsonEntries(
      parseResult.entries,
      parseResult.trophies,
      mode === 'pre-game' ? true : alsoSaveGlobal
    );
    const squadCount = parseResult.entries.filter((e) => Boolean(e.fullSquadPlayers)).length;
    const logoCount = parseResult.entries.filter((e) => Boolean(e.clubPatch.logoUrl)).length;
    const photoCount = parseResult.entries.reduce(
      (acc, e) => acc + e.playerPhotoPatches.length,
      0
    );

    const parts: string[] = [];
    if (parseResult.entries.length > 0) {
      parts.push(
        `${parseResult.entries.length} clube(s) (${squadCount} elenco(s), ${logoCount} escudo(s), ${photoCount} foto(s))`
      );
    }
    if (trophyCount > 0) {
      parts.push(`${trophyCount} troféu(s) de campeonato`);
    }

    setFeedback({
      type: 'success',
      text: `Base atualizada: ${parts.join(' e ')}.`,
    });
    setParseResult(null);
    setJsonText('');
    setUploadedFileCount(0);
  };

  const handleExportAllClubs = () => {
    const content = exportBulkClubsJson(sortedClubs, players, undefined, competitionTrophies);
    downloadTextFile(`brazuka-manager-40-clubes-${seasonYear}.json`, content);
    setFeedback({
      type: 'success',
      text: 'Arquivo JSON completo com os 40 clubes e troféus baixado com sucesso.',
    });
  };

  const handleExportCustomizedOnly = () => {
    const customizedIds = Array.from(
      new Set([
        ...Object.keys(customDbPack.clubs),
        ...customSquadClubIds,
        ...clubs.filter((c) => Boolean(c.logoUrl)).map((c) => c.id),
      ])
    );
    const hasTrophies = Object.keys(competitionTrophies).length > 0;
    if (customizedIds.length === 0 && !hasTrophies) {
      setFeedback({
        type: 'error',
        text: 'Nenhum clube ou troféu customizado ainda para exportar.',
      });
      return;
    }
    const content = exportBulkClubsJson(
      sortedClubs,
      players,
      customizedIds,
      competitionTrophies
    );
    downloadTextFile(`brazuka-manager-customizados-${customizedIds.length}-clubes.json`, content);
    setFeedback({
      type: 'success',
      text: `Exportado JSON com ${customizedIds.length} clube(s) customizado(s)${
        hasTrophies ? ` e ${Object.keys(competitionTrophies).length} troféu(s)` : ''
      }.`,
    });
  };

  const content = (
    <div className="space-y-5 min-w-0">
      {/* Header Card */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-100 leading-snug">
                Editor Global de Clubes &amp; Dados Oficiais
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Edite escudos, fotos de jogadores e elencos JSON oficiais de todos os 40 clubes de uma só vez.
                {mode === 'pre-game'
                  ? ' Tudo o que você salvar aqui será aplicado automaticamente ao iniciar uma nova carreira.'
                  : ' Aplique imediatamente nesta carreira e opcionalmente salve como padrão global.'}
              </p>
            </div>
          </div>

          {mode === 'pre-game' && onBack && (
            <button
              type="button"
              onClick={onBack}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              Voltar para Novo Jogo
            </button>
          )}
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-800/80">
          <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg px-3 py-2.5">
            <div className="text-[11px] text-slate-400">Escudos por URL</div>
            <div className="font-mono text-base font-bold text-slate-100 tabular-nums mt-0.5">
              {stats.clubsWithLogo}{' '}
              <span className="text-xs font-normal text-slate-500">/ {clubs.length}</span>
            </div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg px-3 py-2.5">
            <div className="text-[11px] text-slate-400">Troféus de Torneios</div>
            <div className="font-mono text-base font-bold text-amber-400 tabular-nums mt-0.5">
              {stats.trophiesConfigured}{' '}
              <span className="text-xs font-normal text-slate-500">
                / {COMPETITION_TROPHY_CATALOG.length}
              </span>
            </div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg px-3 py-2.5">
            <div className="text-[11px] text-slate-400">Fotos de Atletas</div>
            <div className="font-mono text-base font-bold text-sky-400 tabular-nums mt-0.5">
              {stats.playersWithPhoto}
            </div>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg px-3 py-2.5">
            <div className="text-[11px] text-slate-400">Elencos JSON Oficiais</div>
            <div className="font-mono text-base font-bold text-emerald-400 tabular-nums mt-0.5">
              {stats.customSquads}{' '}
              <span className="text-xs font-normal text-slate-500">/ {clubs.length}</span>
            </div>
          </div>
        </div>

        {mode === 'in-career' && (
          <label className="flex items-start sm:items-center gap-2.5 pt-1 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={alsoSaveGlobal}
              onChange={(e) => setAlsoSaveGlobal(e.target.checked)}
              className="mt-0.5 sm:mt-0 w-4 h-4 accent-emerald-500 rounded cursor-pointer shrink-0"
            />
            <span>
              Salvar alterações também na <strong>Base Global</strong> (mantém escudos, troféus, fotos e JSONs oficiais ao criar novas carreiras).
            </span>
          </label>
        )}
      </section>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs sm:text-sm flex items-start justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline shrink-0 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Mode Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-[#121824] border border-slate-800 rounded-xl">
        {(
          [
            {
              id: 'logos',
              label: 'Escudos (40)',
              shortLabel: 'Escudos',
              icon: Shield,
              badge: dirtyLogoClubIds.length,
            },
            {
              id: 'trophies',
              label: `Troféus (${COMPETITION_TROPHY_CATALOG.length})`,
              shortLabel: 'Troféus',
              icon: Trophy,
              badge: dirtyTrophyKeys.length,
            },
            {
              id: 'photos',
              label: 'Fotos de Jogadores',
              shortLabel: 'Fotos',
              icon: Camera,
              badge: dirtyPhotoPlayerIds.length,
            },
            {
              id: 'json',
              label: 'JSON em Massa',
              shortLabel: 'JSON Lote',
              icon: FileJson,
              badge:
                (parseResult?.entries.length ?? 0) +
                (parseResult?.trophies ? Object.keys(parseResult.trophies).length : 0),
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center justify-center gap-1.5 px-2 sm:px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{tab.label}</span>
              <span className="sm:hidden">{tab.shortLabel}</span>
              {tab.badge > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-amber-400 text-slate-950 font-mono text-[10px] font-bold leading-none">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: BULK CLUB LOGOS */}
      {activeTab === 'logos' && (
        <div className="space-y-4">
          {/* Toolbar + Batch Save */}
          <div className="bg-[#121824] border border-slate-800 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
              <div className="grid grid-cols-3 sm:flex items-center gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800 shrink-0">
                {(
                  [
                    { id: 'ALL', label: 'Todos (40)' },
                    { id: 'A', label: 'Série A' },
                    { id: 'B', label: 'Série B' },
                  ] as const
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setLogoDivision(d.id)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      logoDivision === d.id
                        ? 'bg-slate-800 text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={logoSearch}
                  onChange={(e) => setLogoSearch(e.target.value)}
                  placeholder="Filtrar clube por nome, sigla ou estado..."
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 px-2 py-1.5 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={logoOnlyMissing}
                  onChange={(e) => setLogoOnlyMissing(e.target.checked)}
                  className="w-3.5 h-3.5 accent-emerald-500 rounded cursor-pointer"
                />
                <span>Só sem escudo</span>
              </label>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-slate-800/80">
              <div className="text-xs text-slate-400">
                Cole links diretos (<span className="font-mono text-slate-300">.png/.svg/.webp</span>) ou links{' '}
                <span className="font-mono text-slate-300">share.google</span> em vários clubes e salve tudo de uma vez.
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {dirtyLogoClubIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogoDrafts({});
                      setLogoErrors({});
                    }}
                    disabled={savingLogos}
                    className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 transition-colors cursor-pointer"
                  >
                    Descartar
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveAllLogos}
                  disabled={dirtyLogoClubIds.length === 0 || savingLogos}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold text-xs transition-colors cursor-pointer"
                >
                  {savingLogos ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Salvando escudos...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        Salvar Escudos
                        {dirtyLogoClubIds.length > 0 ? ` (${dirtyLogoClubIds.length})` : ''}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* 40 Clubs Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredLogoClubs.map((club) => {
              const draftUrl = getEffectiveLogoDraft(club);
              const isDirty = draftUrl.trim() !== (club.logoUrl ?? '').trim();
              return (
                <ClubLogoEditorCard
                  key={club.id}
                  club={club}
                  draftUrl={draftUrl}
                  isDirty={isDirty}
                  isCustomSquad={customSquadClubIds.includes(club.id)}
                  errorMsg={logoErrors[club.id]}
                  onChangeUrl={handleChangeLogoDraft}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 1B: COMPETITION TROPHIES */}
      {activeTab === 'trophies' && (
        <div className="space-y-4">
          <div className="bg-[#121824] border border-slate-800 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
              <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800">
                {(
                  [
                    { id: 'ALL', label: `Todos (${COMPETITION_TROPHY_CATALOG.length})` },
                    {
                      id: 'Nacionais',
                      label: `Nacionais (${COMPETITION_TROPHY_CATALOG.filter((i) => i.grupo === 'Nacionais').length})`,
                    },
                    {
                      id: 'Internacionais',
                      label: `Internacionais (${COMPETITION_TROPHY_CATALOG.filter((i) => i.grupo === 'Internacionais').length})`,
                    },
                    {
                      id: 'Estaduais & Regionais',
                      label: `Estaduais (${COMPETITION_TROPHY_CATALOG.filter((i) => i.grupo === 'Estaduais & Regionais').length})`,
                    },
                  ] as const
                ).map((grp) => (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => setTrophyGroup(grp.id)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      trophyGroup === grp.id
                        ? 'bg-slate-800 text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {grp.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {dirtyTrophyKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTrophyDrafts({});
                      setTrophyErrors({});
                    }}
                    disabled={savingTrophies}
                    className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 transition-colors cursor-pointer"
                  >
                    Descartar
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveAllTrophies}
                  disabled={dirtyTrophyKeys.length === 0 || savingTrophies}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold text-xs transition-colors cursor-pointer"
                >
                  {savingTrophies ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Salvando troféus...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        Salvar Troféus
                        {dirtyTrophyKeys.length > 0 ? ` (${dirtyTrophyKeys.length})` : ''}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-400 pt-2 border-t border-slate-800/80 leading-relaxed">
              Adicione imagens das taças oficiais (links diretos <span className="font-mono text-slate-300">.png/.webp/.svg</span> ou{' '}
              <span className="font-mono text-slate-300">share.google</span>). Elas aparecerão nos cards de seleção de campeonatos, no calendário, no Dia de Jogo e nas faixas de campeão.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredTrophyItems.map((item) => {
              const draftUrl = getEffectiveTrophyDraft(item.key);
              const isDirty = draftUrl.trim() !== (competitionTrophies[item.key] ?? '').trim();
              return (
                <TrophyEditorCard
                  key={item.key}
                  item={item}
                  draftUrl={draftUrl}
                  isDirty={isDirty}
                  errorMsg={trophyErrors[item.key]}
                  onChangeUrl={handleChangeTrophyDraft}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: BULK PLAYER PHOTOS */}
      {activeTab === 'photos' && (
        <div className="space-y-4">
          <div className="bg-[#121824] border border-slate-800 rounded-xl p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-5">
                <select
                  value={photoClubId}
                  onChange={(e) => {
                    setPhotoClubId(e.target.value);
                    setPhotoVisibleCount(30);
                  }}
                  aria-label="Filtrar jogadores por clube"
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-xs sm:text-sm text-slate-100 focus:outline-none focus:border-emerald-500/70 cursor-pointer"
                >
                  <option value="ALL">Todos os 40 Clubes ({players.filter((p) => p.clubId !== 'FREE_AGENT').length} atletas)</option>
                  <optgroup label="Série A">
                    {sortedClubs
                      .filter((c) => c.divisao === 'A')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome} ({c.sigla})
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Série B">
                    {sortedClubs
                      .filter((c) => c.divisao === 'B')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome} ({c.sigla})
                        </option>
                      ))}
                  </optgroup>
                </select>
              </div>

              <div className="sm:col-span-3">
                <select
                  value={photoPosition}
                  onChange={(e) => {
                    setPhotoPosition(e.target.value as 'ALL' | PlayerPosition);
                    setPhotoVisibleCount(30);
                  }}
                  aria-label="Filtrar por posição"
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-xs sm:text-sm text-slate-100 focus:outline-none focus:border-emerald-500/70 cursor-pointer"
                >
                  <option value="ALL">Todas Posições</option>
                  <option value="GOL">GOL · Goleiros</option>
                  <option value="ZAG">ZAG · Zagueiros</option>
                  <option value="LAT">LAT · Laterais</option>
                  <option value="MEI">MEI · Meio-campistas</option>
                  <option value="ATA">ATA · Atacantes</option>
                </select>
              </div>

              <div className="sm:col-span-4 relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={photoSearch}
                  onChange={(e) => {
                    setPhotoSearch(e.target.value);
                    setPhotoVisibleCount(30);
                  }}
                  placeholder="Buscar jogador..."
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-slate-800/80">
              <div className="text-xs text-slate-400 tabular-nums">
                Exibindo {Math.min(photoVisibleCount, filteredPhotoPlayers.length)} de{' '}
                {filteredPhotoPlayers.length} jogador(es) · Edite vários clubes e salve tudo em lote.
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {dirtyPhotoPlayerIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoDrafts({});
                      setPhotoErrors({});
                    }}
                    disabled={savingPhotos}
                    className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 transition-colors cursor-pointer"
                  >
                    Descartar
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveAllPhotos}
                  disabled={dirtyPhotoPlayerIds.length === 0 || savingPhotos}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold text-xs transition-colors cursor-pointer"
                >
                  {savingPhotos ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Salvando fotos...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        Salvar Fotos
                        {dirtyPhotoPlayerIds.length > 0 ? ` (${dirtyPhotoPlayerIds.length})` : ''}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {filteredPhotoPlayers.length === 0 ? (
            <div className="bg-[#121824] border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-400">
              Nenhum jogador encontrado com os filtros atuais.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredPhotoPlayers.slice(0, photoVisibleCount).map((player) => {
                  const draftUrl =
                    photoDrafts[player.id] !== undefined
                      ? photoDrafts[player.id]
                      : player.photoUrl ?? '';
                  const isDirty = draftUrl.trim() !== (player.photoUrl ?? '').trim();
                  return (
                    <PlayerPhotoEditorRow
                      key={player.id}
                      player={player}
                      club={clubsById.get(player.clubId)}
                      draftUrl={draftUrl}
                      isDirty={isDirty}
                      errorMsg={photoErrors[player.id]}
                      onChangeUrl={handleChangePhotoDraft}
                    />
                  );
                })}
              </div>

              {photoVisibleCount < filteredPhotoPlayers.length && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setPhotoVisibleCount((c) => c + 30)}
                    className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                  >
                    Carregar mais 30 jogadores ({filteredPhotoPlayers.length - photoVisibleCount} restantes)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: BULK JSON IMPORT & EXPORT */}
      {activeTab === 'json' && (
        <div className="space-y-4">
          <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-100">
                Importar Dados Oficiais em Lote (1, Vários ou Todos os 40 Clubes)
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Envie um único JSON contendo vários clubes (<span className="font-mono text-slate-300">{`{ "clubs": [...] }`}</span> ou{' '}
                <span className="font-mono text-slate-300">[...]</span>) ou selecione{' '}
                <strong className="text-slate-200">múltiplos arquivos .json ao mesmo tempo</strong> (um por clube).
                Cada clube pode incluir <span className="font-mono text-slate-300">logoUrl</span>, estádio, reputação,
                elenco oficial completo (<span className="font-mono text-slate-300">players</span>) e{' '}
                <span className="font-mono text-slate-300">photoUrl</span> dos jogadores.
              </p>
            </div>

            {/* Multi-file Upload + Export Utilities */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <input
                ref={multiFileInputRef}
                type="file"
                multiple
                accept=".json,application/json"
                onChange={handleMultiFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => multiFileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-semibold text-xs transition-colors cursor-pointer"
              >
                <FolderUp className="w-4 h-4 shrink-0" />
                <span>Enviar 1 ou + Arquivos .JSON</span>
              </button>

              <button
                type="button"
                onClick={handleExportAllClubs}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0 text-sky-400" />
                <span>Exportar Todos (40 Clubes)</span>
              </button>

              <button
                type="button"
                onClick={handleExportCustomizedOnly}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0 text-amber-400" />
                <span>Exportar Só Editados</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setJsonText(getSampleBulkClubsJson());
                  setParseResult(null);
                }}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>Ver Modelo (2 Clubes)</span>
              </button>
            </div>

            {/* Paste JSON Textarea */}
            <div className="space-y-2">
              <label htmlFor="bulk-json-input" className="block text-xs font-semibold text-slate-300">
                Ou cole o JSON completo aqui:
              </label>
              <textarea
                id="bulk-json-input"
                rows={10}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder={'{\n  "clubs": [\n    { "id": "palmeiras", "logoUrl": "https://...", "players": [ ... ] },\n    { "id": "flamengo", "logoUrl": "https://...", "players": [ ... ] }\n  ]\n}'}
                className="w-full bg-[#0B0F17] border border-slate-700/90 rounded-xl p-3 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500 resize-y"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Dica: os clubes são reconhecidos automaticamente por <code className="text-slate-300">id</code>,{' '}
                  <code className="text-slate-300">shortName</code> ou <code className="text-slate-300">name</code>.
                </span>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  {jsonText.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setJsonText('');
                        setParseResult(null);
                      }}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleAnalyzePastedJson}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
                  >
                    <FileJson className="w-4 h-4 shrink-0" />
                    <span>Analisar JSON</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Parsed Preview & Apply Box */}
          {parseResult && (
            <section className="bg-[#121824] border border-sky-500/40 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-slate-100">
                    Prévia da Importação em Lote
                    {uploadedFileCount > 0 ? ` (${uploadedFileCount} arquivo(s))` : ''}
                  </h4>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {parseResult.entries.length} clube(s) reconhecido(s)
                    {parseResult.trophies
                      ? ` · ${Object.keys(parseResult.trophies).length} troféu(s) de campeonato`
                      : ''}
                    .
                  </p>
                </div>
                {(parseResult.entries.length > 0 ||
                  (parseResult.trophies && Object.keys(parseResult.trophies).length > 0)) && (
                  <button
                    type="button"
                    onClick={handleApplyParsedJson}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Aplicar Alterações Agora</span>
                  </button>
                )}
              </div>

              {parseResult.errors.length > 0 && (
                <div className="bg-rose-950/35 border border-rose-500/40 rounded-lg p-3 space-y-1 text-xs text-rose-200">
                  <div className="font-semibold text-rose-300">Erros encontrados:</div>
                  {parseResult.errors.map((err, i) => (
                    <div key={i}>• {err}</div>
                  ))}
                </div>
              )}

              {parseResult.unmatched.length > 0 && (
                <div className="bg-amber-950/30 border border-amber-500/40 rounded-lg p-3 space-y-1 text-xs text-amber-200">
                  <div className="font-semibold text-amber-300">
                    Clubes não encontrados nas Séries A/B ({parseResult.unmatched.length}):
                  </div>
                  <div className="text-amber-200/90">{parseResult.unmatched.join(', ')}</div>
                </div>
              )}

              {parseResult.warnings.length > 0 && (
                <div className="bg-slate-900/70 border border-slate-700 rounded-lg p-3 space-y-1 text-xs text-slate-300">
                  <div className="font-semibold text-slate-200">Avisos:</div>
                  {parseResult.warnings.slice(0, 6).map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                  {parseResult.warnings.length > 6 && (
                    <div className="text-slate-400">
                      + {parseResult.warnings.length - 6} aviso(s) adicional(is).
                    </div>
                  )}
                </div>
              )}

              {parseResult.entries.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto pr-1">
                  {parseResult.entries.map((entry) => (
                    <div
                      key={entry.club.id}
                      className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3 flex items-start gap-2.5 min-w-0"
                    >
                      <ClubBadge
                        club={{
                          ...entry.club,
                          logoUrl: entry.clubPatch.logoUrl ?? entry.club.logoUrl,
                        }}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-bold text-slate-100 truncate">
                          {entry.club.nome}{' '}
                          <span className="font-mono text-slate-400">({entry.club.sigla})</span>
                        </div>
                        <div className="flex flex-wrap gap-1 text-[10px]">
                          {entry.fullSquadPlayers && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium inline-flex items-center gap-1">
                              <Users className="w-2.5 h-2.5" />
                              {entry.fullSquadPlayers.length} atletas
                            </span>
                          )}
                          {entry.clubPatch.logoUrl && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-medium">
                              Escudo URL
                            </span>
                          )}
                          {entry.playerPhotoPatches.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-medium">
                              +{entry.playerPhotoPatches.length} foto(s)
                            </span>
                          )}
                          {(entry.clubPatch.estadio || entry.clubPatch.reputacao) && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-medium">
                              Dados do clube
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Reset Global Custom DB */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                Restaurar Base Global Padrão
              </div>
              <p className="text-xs text-slate-400">
                Remove todos os escudos, fotos e elencos JSON salvos na Base Global (novas carreiras voltarão ao padrão original).
              </p>
            </div>
            {!confirmResetOpen ? (
              <button
                type="button"
                disabled={stats.globalCustomized === 0}
                onClick={() => setConfirmResetOpen(true)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-950/40 hover:bg-rose-900/50 disabled:opacity-40 disabled:cursor-not-allowed border border-rose-800/60 text-xs font-semibold text-rose-300 transition-colors shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Limpar Base Global</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(false)}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetCustomDatabase();
                    setConfirmResetOpen(false);
                    setFeedback({
                      type: 'success',
                      text: 'Base Global restaurada para o padrão original.',
                    });
                  }}
                  className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white cursor-pointer"
                >
                  Confirmar Limpeza
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );

  if (mode === 'pre-game') {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-100">
        <div className="max-w-[1440px] mx-auto px-3.5 sm:px-6 py-5 sm:py-8">{content}</div>
      </div>
    );
  }

  return content;
}
