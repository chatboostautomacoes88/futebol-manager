import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Crown,
  Download,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  Club,
  ClubTactics,
  Competition,
  FormationId,
  Mentality,
  PassingStyle,
  Player,
  PlayerPosition,
  PressingStyle,
} from '../../types';
import {
  FORMATION_SLOTS,
  MAX_BENCH_SIZE,
  autoReplaceUnavailableStarters,
  exportClubSquadToJson,
  selectBestBench,
  selectBestStartingXI,
} from '../../engine/squadGenerator';
import {
  getActiveSuspensions,
  isPlayerSuspendedForCompetition,
} from '../../engine/playerCondition';
import { formatDateShortBR } from '../../engine/formatters';
import { prepareImageUrlForSave } from '../../engine/imageResolver';
import { FreeNumericInput } from '../FreeNumericInput';
import { PlayerAvatar } from '../PlayerAvatar';
import { ScrollableTabs } from '../ScrollableTabs';
import { AcronymLegend, GlossaryTerm } from '../GlossaryTerm';
import {
  computeClubSquadSummary,
  downloadJsonFileSafe,
  formatCurrencyBRL,
  getAttributeTextColor,
  getOverallTextColor,
  getPositionFullName,
  getPositionTextColor,
  POSITION_ORDER,
} from './squadViewHelpers';

interface SquadTacticsViewProps {
  club: Club;
  players: Player[];
  competitions?: Competition[];
  nextCompetitionId?: string;
  isCustomSquad: boolean;
  isAdmin?: boolean;
  onUpdateTactics: (tactics: ClubTactics) => void;
  onSaveTactics?: (tactics: ClubTactics) => void;
  onToggleTransferList: (playerId: string) => void;
  onUpdatePlayerPhotoUrl: (playerId: string, photoUrl: string) => void;
  onOpenSquadImport: () => void;
}

type SortKey =
  | 'role'
  | 'posicao'
  | 'overall'
  | 'idade'
  | 'ataque'
  | 'defesa'
  | 'passe'
  | 'fisico'
  | 'goleiro'
  | 'moral'
  | 'energia'
  | 'valorMercado';

type EnergyFilter = 'ALL' | 'FRESH' | 'TIRED' | 'UNAVAILABLE';
type MoraleFilter = 'ALL' | 'HIGH' | 'LOW';

const FORMATIONS: FormationId[] = ['4-4-2', '4-3-3', '3-5-2', '4-2-3-1', '5-3-2'];
const MENTALITIES: Mentality[] = ['Retranca', 'Equilibrado', 'Ofensivo'];
const PASSING_STYLES: PassingStyle[] = ['Curto', 'Misto', 'Longo'];
const PRESSING_STYLES: PressingStyle[] = ['Leve', 'Normal', 'Pressão Alta'];

const NAME_PARTICLES = new Set(['de', 'da', 'do', 'dos', 'das', 'e', 'del', 'la']);

function formatPitchPlayerName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return '';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return trimmed;
  if (trimmed.length <= 12) return trimmed;
  const significant = parts.filter((p) => !NAME_PARTICLES.has(p.toLowerCase()));
  const first = significant[0] ?? parts[0];
  const last = significant[significant.length - 1] ?? parts[parts.length - 1];
  if (first === last) return last;
  const initialPlusLast = `${first[0]}. ${last}`;
  if (initialPlusLast.length <= 13) return initialPlusLast;
  return last;
}

export function SquadTacticsView({
  club,
  players,
  competitions,
  nextCompetitionId,
  isCustomSquad,
  isAdmin = false,
  onUpdateTactics,
  onSaveTactics,
  onToggleTransferList,
  onUpdatePlayerPhotoUrl,
  onOpenSquadImport,
}: SquadTacticsViewProps) {
  const [posFilter, setPosFilter] = useState<'ALL' | PlayerPosition>('ALL');
  const [minOverall, setMinOverall] = useState<number>(0);
  const [maxAge, setMaxAge] = useState<number>(45);
  const [energyFilter, setEnergyFilter] = useState<EnergyFilter>('ALL');
  const [moraleFilter, setMoraleFilter] = useState<MoraleFilter>('ALL');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('role');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(players[0]?.id ?? '');
  const [swapSourceId, setSwapSourceId] = useState<string | null>(null);
  const [expandedSquadPlayerId, setExpandedSquadPlayerId] = useState<string | null>(null);
  const [editingPhoto, setEditingPhoto] = useState(false);
  const [photoDraft, setPhotoDraft] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [tacticsJustSaved, setTacticsJustSaved] = useState(false);

  const titularesIds = club.tatica.titularesIds;
  const reservasIds = club.tatica.reservasIds ?? [];

  const starterSet = useMemo(() => new Set(titularesIds), [titularesIds]);
  const benchSet = useMemo(() => new Set(reservasIds), [reservasIds]);

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const summary = useMemo(() => computeClubSquadSummary(club, players), [club, players]);

  const selectedPlayer = useMemo(() => {
    return players.find((p) => p.id === selectedPlayerId) ?? players[0];
  }, [players, selectedPlayerId]);

  useEffect(() => {
    setEditingPhoto(false);
    setPhotoDraft(selectedPlayer?.photoUrl ?? '');
    setPhotoError(null);
  }, [selectedPlayer?.id]);

  const swapSourcePlayer = swapSourceId ? playerMap.get(swapSourceId) ?? null : null;

  // Alertas de titulares lesionados, suspensos (na próxima competição) ou cansados
  const starterAlerts = useMemo(() => {
    const injured: Player[] = [];
    const suspended: Player[] = [];
    const tired: Player[] = [];
    for (const id of titularesIds) {
      const p = playerMap.get(id);
      if (!p) continue;
      if (p.lesionadoRodadas > 0) injured.push(p);
      else if (isPlayerSuspendedForCompetition(p, nextCompetitionId)) suspended.push(p);
      else if (p.atributos.energia < 65) tired.push(p);
    }
    return { injured, suspended, tired };
  }, [titularesIds, playerMap, nextCompetitionId]);

  // Painel completo de Departamento Médico e Suspensões de todo o elenco
  const squadMedicalAndSuspensions = useMemo(() => {
    const injured = players
      .filter((p) => p.lesionadoRodadas > 0)
      .sort((a, b) => b.lesionadoRodadas - a.lesionadoRodadas);
    const suspended = players
      .filter((p) => getActiveSuspensions(p, competitions).length > 0)
      .sort((a, b) => b.suspensoRodadas - a.suspensoRodadas);
    return { injured, suspended };
  }, [players, competitions]);

  const nextCompShortName = useMemo(() => {
    if (!nextCompetitionId || !competitions) return undefined;
    return competitions.find((c) => c.id === nextCompetitionId)?.nomeCurto;
  }, [nextCompetitionId, competitions]);

  const getPlayerRoleRank = (id: string): number => {
    if (starterSet.has(id)) return 0;
    if (benchSet.has(id)) return 1;
    return 2;
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === 'role' || key === 'posicao' || key === 'idade');
    }
  };

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players
      .filter((p) => {
        if (posFilter !== 'ALL' && p.posicao !== posFilter) return false;
        if (minOverall > 0 && p.overall < minOverall) return false;
        if (maxAge < 45 && p.idade > maxAge) return false;
        if (energyFilter === 'FRESH' && p.atributos.energia < 80) return false;
        if (energyFilter === 'TIRED' && p.atributos.energia >= 65) return false;
        if (
          energyFilter === 'UNAVAILABLE' &&
          p.lesionadoRodadas === 0 &&
          getActiveSuspensions(p, competitions).length === 0
        )
          return false;
        if (moraleFilter === 'HIGH' && p.atributos.moral < 75) return false;
        if (moraleFilter === 'LOW' && p.atributos.moral >= 55) return false;
        if (q && !p.nome.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        switch (sortKey) {
          case 'role':
            diff =
              getPlayerRoleRank(a.id) - getPlayerRoleRank(b.id) ||
              POSITION_ORDER[a.posicao] - POSITION_ORDER[b.posicao] ||
              b.overall - a.overall;
            break;
          case 'posicao':
            diff = POSITION_ORDER[a.posicao] - POSITION_ORDER[b.posicao] || b.overall - a.overall;
            break;
          case 'overall':
            diff = a.overall - b.overall;
            break;
          case 'idade':
            diff = a.idade - b.idade;
            break;
          case 'ataque':
            diff = a.atributos.ataque - b.atributos.ataque;
            break;
          case 'defesa':
            diff = a.atributos.defesa - b.atributos.defesa;
            break;
          case 'passe':
            diff = a.atributos.passe - b.atributos.passe;
            break;
          case 'fisico':
            diff = a.atributos.fisico - b.atributos.fisico;
            break;
          case 'goleiro':
            diff = a.atributos.goleiro - b.atributos.goleiro;
            break;
          case 'moral':
            diff = a.atributos.moral - b.atributos.moral;
            break;
          case 'energia':
            diff = a.atributos.energia - b.atributos.energia;
            break;
          case 'valorMercado':
            diff = a.valorMercado - b.valorMercado;
            break;
        }
        return sortAsc ? diff : -diff;
      });
  }, [
    players,
    posFilter,
    minOverall,
    maxAge,
    energyFilter,
    moraleFilter,
    search,
    sortKey,
    sortAsc,
    starterSet,
    benchSet,
  ]);

  const handleFormationChange = (formacao: FormationId) => {
    const bestXI = selectBestStartingXI(players, formacao);
    const bestBench = selectBestBench(players, bestXI, MAX_BENCH_SIZE);
    onUpdateTactics({
      ...club.tatica,
      formacao,
      titularesIds: bestXI,
      reservasIds: bestBench,
    });
    setSwapSourceId(null);
  };

  const handleAutoPick = () => {
    const bestXI = selectBestStartingXI(players, club.tatica.formacao);
    const bestBench = selectBestBench(players, bestXI, MAX_BENCH_SIZE);
    onUpdateTactics({
      ...club.tatica,
      titularesIds: bestXI,
      reservasIds: bestBench,
    });
    setSwapSourceId(null);
  };

  const handleAutoReplaceUnavailable = () => {
    const { tactics, replacements } = autoReplaceUnavailableStarters(
      club,
      players,
      nextCompetitionId
    );
    if (replacements.length > 0) {
      onUpdateTactics(tactics);
      setSwapSourceId(null);
    }
  };

  const handleSaveTacticsClick = () => {
    if (onSaveTactics) {
      onSaveTactics(club.tatica);
    } else {
      onUpdateTactics(club.tatica);
    }
    setTacticsJustSaved(true);
    window.setTimeout(() => setTacticsJustSaved(false), 2000);
  };

  /**
   * Poupa em 1 clique apenas titulares lesionados, suspensos ou cansados (<70% energia),
   * mantendo intactos os demais titulares descansados.
   */
  const handleRestTiredStarters = () => {
    const nextTitulares = [...titularesIds];
    let nextReservas = [...reservasIds];
    const usedStarters = new Set(nextTitulares);

    for (let i = 0; i < nextTitulares.length; i++) {
      const currentId = nextTitulares[i];
      const current = playerMap.get(currentId);
      if (!current) continue;
      const isCurrentSuspended = isPlayerSuspendedForCompetition(current, nextCompetitionId);
      const needsSwap =
        current.lesionadoRodadas > 0 ||
        isCurrentSuspended ||
        current.atributos.energia < 70;
      if (!needsSwap) continue;

      const candidates = players.filter(
        (p) =>
          !usedStarters.has(p.id) &&
          p.lesionadoRodadas === 0 &&
          !isPlayerSuspendedForCompetition(p, nextCompetitionId) &&
          p.atributos.energia >= 72
      );
      if (candidates.length === 0) continue;

      const scoreCandidate = (p: Player) => {
        const posBonus =
          p.posicao === current.posicao
            ? 45
            : p.posicoesSecundarias.includes(current.posicao)
              ? 28
              : current.posicao === 'GOL' || p.posicao === 'GOL'
                ? -100
                : 0;
        const benchBonus = nextReservas.includes(p.id) ? 6 : 0;
        return posBonus + benchBonus + p.overall * 0.75 + p.atributos.energia * 0.35;
      };

      const best = [...candidates].sort((a, b) => scoreCandidate(b) - scoreCandidate(a))[0];
      if (!best || (current.posicao === 'GOL' && best.posicao !== 'GOL')) continue;

      usedStarters.delete(currentId);
      usedStarters.add(best.id);
      nextTitulares[i] = best.id;

      const benchIdx = nextReservas.indexOf(best.id);
      if (benchIdx !== -1) {
        if (current.lesionadoRodadas === 0 && !isCurrentSuspended) {
          nextReservas[benchIdx] = currentId;
        } else {
          nextReservas.splice(benchIdx, 1);
        }
      } else if (
        current.lesionadoRodadas === 0 &&
        !isCurrentSuspended &&
        nextReservas.length < MAX_BENCH_SIZE
      ) {
        nextReservas.push(currentId);
      }
    }

    // Completa banco até MAX_BENCH_SIZE se algum lesionado saiu
    if (nextReservas.length < MAX_BENCH_SIZE) {
      const autoExtra = selectBestBench(
        players,
        [...nextTitulares, ...nextReservas],
        MAX_BENCH_SIZE - nextReservas.length
      );
      nextReservas = [...nextReservas, ...autoExtra].slice(0, MAX_BENCH_SIZE);
    }

    onUpdateTactics({
      ...club.tatica,
      titularesIds: nextTitulares,
      reservasIds: nextReservas,
    });
    setSwapSourceId(null);
  };

  /**
   * Troca rápida por clique entre quaisquer dois jogadores (Titular <-> Reserva <-> Não relacionado)
   */
  const executeQuickSwap = (idA: string, idB: string) => {
    if (idA === idB) {
      setSwapSourceId(null);
      return;
    }

    const nextTitulares = [...titularesIds];
    const nextReservas = [...reservasIds];

    const idxTitA = nextTitulares.indexOf(idA);
    const idxTitB = nextTitulares.indexOf(idB);
    const idxResA = nextReservas.indexOf(idA);
    const idxResB = nextReservas.indexOf(idB);

    if (idxTitA !== -1 && idxTitB !== -1) {
      // Troca ordem entre dois titulares
      nextTitulares[idxTitA] = idB;
      nextTitulares[idxTitB] = idA;
    } else if (idxTitA !== -1 && idxResB !== -1) {
      // Titular <-> Banco
      nextTitulares[idxTitA] = idB;
      nextReservas[idxResB] = idA;
    } else if (idxTitB !== -1 && idxResA !== -1) {
      // Banco <-> Titular
      nextTitulares[idxTitB] = idA;
      nextReservas[idxResA] = idB;
    } else if (idxTitA !== -1) {
      // Titular <-> Fora do banco
      nextTitulares[idxTitA] = idB;
    } else if (idxTitB !== -1) {
      // Fora do banco <-> Titular
      nextTitulares[idxTitB] = idA;
    } else if (idxResA !== -1 && idxResB !== -1) {
      nextReservas[idxResA] = idB;
      nextReservas[idxResB] = idA;
    } else if (idxResA !== -1) {
      nextReservas[idxResA] = idB;
    } else if (idxResB !== -1) {
      nextReservas[idxResB] = idA;
    } else {
      // Nenhum dos dois estava relacionado: promove o primeiro para o banco se houver vaga
      if (nextReservas.length < MAX_BENCH_SIZE) nextReservas.push(idA);
    }

    onUpdateTactics({
      ...club.tatica,
      titularesIds: nextTitulares,
      reservasIds: nextReservas,
    });
    setSwapSourceId(null);
  };

  const handleQuickSwapClick = (playerId: string) => {
    if (!swapSourceId) {
      setSwapSourceId(playerId);
      setSelectedPlayerId(playerId);
      return;
    }
    if (swapSourceId === playerId) {
      setSwapSourceId(null);
      return;
    }
    executeQuickSwap(swapSourceId, playerId);
  };

  /**
   * Alterna diretamente a vaga do jogador (XI -> Banco -> Fora -> XI)
   */
  const handleCycleRole = (playerId: string) => {
    const nextTit = [...titularesIds];
    const nextRes = [...reservasIds];

    if (nextTit.includes(playerId)) {
      const filteredTit = nextTit.filter((id) => id !== playerId);
      if (nextRes.length < MAX_BENCH_SIZE && !nextRes.includes(playerId)) {
        nextRes.push(playerId);
      }
      onUpdateTactics({ ...club.tatica, titularesIds: filteredTit, reservasIds: nextRes });
      return;
    }

    if (nextRes.includes(playerId)) {
      const filteredRes = nextRes.filter((id) => id !== playerId);
      if (nextTit.length < 11) {
        nextTit.push(playerId);
        onUpdateTactics({ ...club.tatica, titularesIds: nextTit, reservasIds: filteredRes });
      } else {
        // Sai do banco para fora
        onUpdateTactics({ ...club.tatica, titularesIds: nextTit, reservasIds: filteredRes });
      }
      return;
    }

    // Estava fora: entra no XI se tiver vaga, senão entra no banco (até MAX_BENCH_SIZE)
    if (nextTit.length < 11) {
      nextTit.push(playerId);
    } else if (nextRes.length < MAX_BENCH_SIZE) {
      nextRes.push(playerId);
    } else {
      // Substitui o último do banco
      nextRes[nextRes.length - 1] = playerId;
    }
    onUpdateTactics({ ...club.tatica, titularesIds: nextTit, reservasIds: nextRes });
  };

  const handleExportSquad = () => {
    const json = exportClubSquadToJson(club, players);
    downloadJsonFileSafe(`elenco-${club.id}.json`, json);
  };

  // Mapeia os 11 titulares nos slots da formação
  const pitchAssignments = useMemo(() => {
    const slots = FORMATION_SLOTS[club.tatica.formacao] ?? FORMATION_SLOTS['4-3-3'];
    const starters = titularesIds
      .map((id) => playerMap.get(id))
      .filter((p): p is Player => Boolean(p));

    const used = new Set<string>();
    return slots.map((slot) => {
      const natural = starters.find((p) => !used.has(p.id) && p.posicao === slot.pos);
      if (natural) {
        used.add(natural.id);
        return { slot, player: natural };
      }
      const secondary = starters.find(
        (p) => !used.has(p.id) && p.posicoesSecundarias.includes(slot.pos)
      );
      if (secondary) {
        used.add(secondary.id);
        return { slot, player: secondary };
      }
      const anyRemaining = starters.find((p) => !used.has(p.id));
      if (anyRemaining) {
        used.add(anyRemaining.id);
        return { slot, player: anyRemaining };
      }
      return { slot, player: null };
    });
  }, [club.tatica.formacao, titularesIds, playerMap]);

  const benchPlayers = useMemo(() => {
    const list = reservasIds
      .map((id) => playerMap.get(id))
      .filter((p): p is Player => Boolean(p));

    if (!swapSourcePlayer || !starterSet.has(swapSourcePlayer.id)) {
      return list;
    }
    // Quando um titular está selecionado para troca, ordena os reservas ideais para a posição no topo
    const targetPos = swapSourcePlayer.posicao;
    return [...list].sort((a, b) => {
      const fitA =
        a.posicao === targetPos ? 2 : a.posicoesSecundarias.includes(targetPos) ? 1 : 0;
      const fitB =
        b.posicao === targetPos ? 2 : b.posicoesSecundarias.includes(targetPos) ? 1 : 0;
      if (fitB !== fitA) return fitB - fitA;
      const availA =
        a.lesionadoRodadas === 0 && !isPlayerSuspendedForCompetition(a, nextCompetitionId) ? 1 : 0;
      const availB =
        b.lesionadoRodadas === 0 && !isPlayerSuspendedForCompetition(b, nextCompetitionId) ? 1 : 0;
      if (availB !== availA) return availB - availA;
      return b.overall * 0.7 + b.atributos.energia * 0.3 - (a.overall * 0.7 + a.atributos.energia * 0.3);
    });
  }, [reservasIds, playerMap, swapSourcePlayer, starterSet, nextCompetitionId]);

  // Top 4 sugestões instantâneas de substituição em 1 clique quando um jogador está selecionado para troca
  const quickSwapSuggestions = useMemo(() => {
    if (!swapSourcePlayer) return [];
    const sourceIsStarter = starterSet.has(swapSourcePlayer.id);
    const targetPos = swapSourcePlayer.posicao;

    return players
      .filter((p) => {
        if (p.id === swapSourcePlayer.id) return false;
        if (sourceIsStarter && starterSet.has(p.id)) return false;
        if (!sourceIsStarter && !starterSet.has(p.id)) return false;
        return p.lesionadoRodadas === 0 && !isPlayerSuspendedForCompetition(p, nextCompetitionId);
      })
      .sort((a, b) => {
        const fitA =
          a.posicao === targetPos ? 3 : a.posicoesSecundarias.includes(targetPos) ? 2 : 0;
        const fitB =
          b.posicao === targetPos ? 3 : b.posicoesSecundarias.includes(targetPos) ? 2 : 0;
        if (fitB !== fitA) return fitB - fitA;
        const benchA = benchSet.has(a.id) ? 1 : 0;
        const benchB = benchSet.has(b.id) ? 1 : 0;
        if (benchB !== benchA) return benchB - benchA;
        return (
          b.overall * 0.65 + b.atributos.energia * 0.35 -
          (a.overall * 0.65 + a.atributos.energia * 0.35)
        );
      })
      .slice(0, 4);
  }, [swapSourcePlayer, players, starterSet, benchSet, nextCompetitionId]);

  const hasStartersToRest = useMemo(() => {
    return titularesIds.some((id) => {
      const p = playerMap.get(id);
      return Boolean(
        p &&
          (p.lesionadoRodadas > 0 ||
            isPlayerSuspendedForCompetition(p, nextCompetitionId) ||
            p.atributos.energia < 70)
      );
    });
  }, [titularesIds, playerMap, nextCompetitionId]);

  const hasActiveFilters =
    posFilter !== 'ALL' ||
    minOverall > 0 ||
    maxAge < 45 ||
    energyFilter !== 'ALL' ||
    moraleFilter !== 'ALL' ||
    search.trim() !== '';

  return (
    <div className="space-y-5">
      {/* Tactical Controls Panel */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-800/80">
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            {/* Formation Selector */}
            <div className="grid grid-cols-5 sm:inline-grid gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800/80 w-full sm:w-auto">
              {FORMATIONS.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => handleFormationChange(f)}
                  className={`px-1.5 sm:px-2.5 py-1.5 rounded-md font-mono text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap text-center cursor-pointer ${
                    club.tatica.formacao === f
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            <div className="text-xs text-slate-400 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                Titulares:{' '}
                <strong className={titularesIds.length === 11 ? 'text-emerald-400' : 'text-amber-400'}>
                  {titularesIds.length}/11
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Banco:{' '}
                <strong
                  className={
                    reservasIds.length >= MAX_BENCH_SIZE ? 'text-sky-400' : 'text-amber-400'
                  }
                >
                  {reservasIds.length}/{MAX_BENCH_SIZE}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Média XI: <strong className="font-mono text-slate-100">{summary.mediaTitulares.toFixed(1)}</strong>
              </span>
              {isAdmin && isCustomSquad && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400">JSON Custom</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleSaveTacticsClick}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer ${
                tacticsJustSaved
                  ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-300'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
              }`}
            >
              {tacticsJustSaved ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {tacticsJustSaved ? 'Tática Salva!' : 'Salvar Tática'}
            </button>
            {(starterAlerts.injured.length > 0 || starterAlerts.suspended.length > 0) && (
              <button
                type="button"
                onClick={handleAutoReplaceUnavailable}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-semibold text-rose-200 transition-colors whitespace-nowrap cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                Substituir Indisponíveis
              </button>
            )}
            {hasStartersToRest && (
              <button
                type="button"
                onClick={handleRestTiredStarters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-200 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                Poupar Cansados
              </button>
            )}
            <button
              type="button"
              onClick={handleAutoPick}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
              Auto-Escalar (11 + {MAX_BENCH_SIZE})
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={handleExportSquad}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-400" />
                  Exportar JSON
                </button>
                <button
                  type="button"
                  onClick={onOpenSquadImport}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importar JSON
                </button>
              </>
            )}
          </div>
        </div>

        {/* 3 Tactical Pillars: Mentalidade, Estilo de Passe, Marcação */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <div className="text-xs text-slate-400">Mentalidade</div>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800/80">
              {MENTALITIES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onUpdateTactics({ ...club.tatica, mentalidade: m })}
                  className={`py-1.5 px-1.5 sm:px-2 rounded-md text-[11px] sm:text-xs font-medium transition-colors truncate cursor-pointer ${
                    club.tatica.mentalidade === m
                      ? 'bg-slate-800 text-emerald-400 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs text-slate-400">Estilo de Passe</div>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800/80">
              {PASSING_STYLES.map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => onUpdateTactics({ ...club.tatica, estiloPasse: style })}
                  className={`py-1.5 px-1.5 sm:px-2 rounded-md text-[11px] sm:text-xs font-medium transition-colors truncate cursor-pointer ${
                    (club.tatica.estiloPasse ?? 'Misto') === style
                      ? 'bg-slate-800 text-emerald-400 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {style}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs text-slate-400">Marcação</div>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B0F17] rounded-lg border border-slate-800/80">
              {PRESSING_STYLES.map((press) => (
                <button
                  key={press}
                  type="button"
                  onClick={() => onUpdateTactics({ ...club.tatica, marcacao: press })}
                  className={`py-1.5 px-1.5 sm:px-2 rounded-md text-[11px] sm:text-xs font-medium transition-colors truncate cursor-pointer ${
                    (club.tatica.marcacao ?? 'Normal') === press
                      ? 'bg-slate-800 text-emerald-400 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {press}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Starter Fitness / Injury Warning Banner */}
      {(starterAlerts.injured.length > 0 ||
        starterAlerts.suspended.length > 0 ||
        starterAlerts.tired.length > 0) && (
        <div className="bg-amber-950/35 border border-amber-800/60 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs overflow-hidden">
          <div className="flex items-start gap-2.5 text-amber-200 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              Atenção nos titulares{nextCompShortName ? ` (${nextCompShortName})` : ''}:{' '}
              {starterAlerts.injured.length > 0 && (
                <strong>{starterAlerts.injured.length} lesionado(s) </strong>
              )}
              {starterAlerts.suspended.length > 0 && (
                <strong>{starterAlerts.suspended.length} suspenso(s) </strong>
              )}
              {starterAlerts.tired.length > 0 && (
                <strong>{starterAlerts.tired.length} cansado(s) (&lt;65% energia)</strong>
              )}
              . Clique em um titular ou nos botões ao lado para rodar o elenco.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleRestTiredStarters}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              Poupar Cansados
            </button>
            <button
              type="button"
              onClick={handleAutoPick}
              className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[34px] inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold text-xs whitespace-nowrap cursor-pointer"
            >
              Auto-Escalar
            </button>
          </div>
        </div>
      )}

      {/* Departamento Médico & Suspensões do Elenco */}
      {(squadMedicalAndSuspensions.injured.length > 0 ||
        squadMedicalAndSuspensions.suspended.length > 0) && (
        <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-rose-400">
              <span>Departamento Médico ({squadMedicalAndSuspensions.injured.length})</span>
              <span className="text-slate-400 font-normal normal-case">Gravidade e retorno</span>
            </div>
            {squadMedicalAndSuspensions.injured.length === 0 ? (
              <div className="text-slate-400 text-xs py-1">Nenhum atleta no Departamento Médico.</div>
            ) : (
              <div className="space-y-1.5">
                {squadMedicalAndSuspensions.injured.map((p) => {
                  const gravLabel =
                    p.lesaoGravidade === 'GRAVE'
                      ? 'Grave'
                      : p.lesaoGravidade === 'MODERADA'
                        ? 'Moderada'
                        : 'Leve';
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlayerId(p.id)}
                      className="w-full text-left px-3 py-2 rounded-lg bg-rose-950/25 hover:bg-rose-950/40 border border-rose-900/50 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-100 truncate">
                          <span className={`font-mono text-[10px] ${getPositionTextColor(p.posicao)}`}>
                            {p.posicao}
                          </span>
                          <span className="truncate">{p.nome}</span>
                          <span
                            className={`text-[10px] font-mono px-1.5 py-px rounded ${
                              p.lesaoGravidade === 'GRAVE'
                                ? 'bg-rose-500/25 text-rose-300'
                                : p.lesaoGravidade === 'MODERADA'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-slate-700/70 text-slate-300'
                            }`}
                          >
                            {gravLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {p.lesaoDescricao ?? 'Lesão muscular'}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="text-rose-300 font-semibold">{p.lesionadoRodadas} jogo(s)</div>
                        {p.lesaoRetornoData && (
                          <div className="text-[10px] text-slate-400">
                            Prev. {formatDateShortBR(p.lesaoRetornoData)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-amber-400">
              <span>Suspensões Ativas ({squadMedicalAndSuspensions.suspended.length})</span>
              <span className="text-slate-400 font-normal normal-case">Por competição</span>
            </div>
            {squadMedicalAndSuspensions.suspended.length === 0 ? (
              <div className="text-slate-400 text-xs py-1">Nenhum atleta suspenso no momento.</div>
            ) : (
              <div className="space-y-1.5">
                {squadMedicalAndSuspensions.suspended.map((p) => {
                  const susps = getActiveSuspensions(p, competitions);
                  const blocksNext = isPlayerSuspendedForCompetition(p, nextCompetitionId);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlayerId(p.id)}
                      className="w-full text-left px-3 py-2 rounded-lg bg-amber-950/25 hover:bg-amber-950/40 border border-amber-900/50 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-100 truncate">
                          <span className={`font-mono text-[10px] ${getPositionTextColor(p.posicao)}`}>
                            {p.posicao}
                          </span>
                          <span className="truncate">{p.nome}</span>
                          {blocksNext && (
                            <span className="text-[10px] font-mono px-1.5 py-px rounded bg-rose-500/20 text-rose-300">
                              Fora próx. jogo
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-amber-200/80 truncate">
                          {susps.map((s) => `${s.compNomeCurto} (${s.jogos}j)`).join(' · ')}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums text-amber-300 font-semibold shrink-0">
                        {susps.reduce((sum, s) => sum + s.jogos, 0)}j
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Active Quick-Swap Mode Banner */}
      {swapSourcePlayer && (
        <div className="bg-emerald-950/40 border border-emerald-500/50 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2 text-emerald-200 min-w-0 flex-1">
            <ArrowLeftRight className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              Troca rápida ativa para <strong>{swapSourcePlayer.nome}</strong> ({swapSourcePlayer.posicao} · OVR{' '}
              {swapSourcePlayer.overall}). Clique em qualquer titular, reserva ou jogador da tabela para concluir a troca.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSwapSourceId(null)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            Cancelar
          </button>
        </div>
      )}

      {/* Main Workspace: Pitch + Bench + Inspector (Left 5 cols) | Filterable Table (Right 7 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column (5 cols) */}
        <div className="xl:col-span-5 space-y-5">
          {/* Interactive Football Pitch SVG */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <h3 className="text-sm font-semibold text-slate-100 whitespace-nowrap">
                11 Titulares ({club.tatica.formacao})
              </h3>
              <span className="text-[11px] text-slate-400 leading-snug">
                {swapSourcePlayer
                  ? `Trocando ${formatPitchPlayerName(swapSourcePlayer.nome)} — toque no substituto`
                  : 'Toque em um titular para trocar rápido'}
              </span>
            </div>

            <div className="relative w-full aspect-[3/4.35] sm:aspect-[4/4.8] min-h-[430px] rounded-lg overflow-hidden border border-emerald-900/60 bg-[#0C261D]">
              <svg
                viewBox="0 0 100 125"
                className="absolute inset-0 w-full h-full"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                  <rect
                    key={i}
                    x="0"
                    y={i * 15.625}
                    width="100"
                    height="15.625"
                    fill={i % 2 === 0 ? '#0E2D22' : '#0B241B'}
                  />
                ))}
                <rect x="4" y="4" width="92" height="117" fill="none" stroke="#34D399" strokeOpacity="0.28" strokeWidth="0.6" />
                <line x1="4" y1="62.5" x2="96" y2="62.5" stroke="#34D399" strokeOpacity="0.28" strokeWidth="0.6" />
                <circle cx="50" cy="62.5" r="11" fill="none" stroke="#34D399" strokeOpacity="0.28" strokeWidth="0.6" />
                <circle cx="50" cy="62.5" r="0.9" fill="#34D399" fillOpacity="0.4" />
                <rect x="24" y="4" width="52" height="17" fill="none" stroke="#34D399" strokeOpacity="0.28" strokeWidth="0.6" />
                <rect x="37" y="4" width="26" height="6" fill="none" stroke="#34D399" strokeOpacity="0.28" strokeWidth="0.6" />
                <rect x="24" y="104" width="52" height="17" fill="none" stroke="#34D399" strokeOpacity="0.28" strokeWidth="0.6" />
                <rect x="37" y="115" width="26" height="6" fill="none" stroke="#34D399" strokeOpacity="0.28" strokeWidth="0.6" />
              </svg>

              {pitchAssignments.map(({ slot, player }, idx) => {
                const isSwapSource = Boolean(player && player.id === swapSourceId);
                const isSelected = Boolean(player && player.id === selectedPlayer?.id);
                const isInjured = Boolean(player && player.lesionadoRodadas > 0);
                const isSuspended = Boolean(
                  player && isPlayerSuspendedForCompetition(player, nextCompetitionId)
                );
                const isTired = Boolean(player && player.atributos.energia < 68);
                const shortName = player ? formatPitchPlayerName(player.nome) : slot.label;

                return (
                  <button
                    key={`${slot.label}-${idx}`}
                    type="button"
                    title={
                      player
                        ? `${slot.label} · ${player.nome} (${player.posicao}) · OVR ${player.overall} · Energia ${player.atributos.energia}%`
                        : `${slot.label} · Vaga livre`
                    }
                    onClick={() => {
                      if (!player) return;
                      if (swapSourceId && swapSourceId !== player.id) {
                        executeQuickSwap(swapSourceId, player.id);
                      } else if (swapSourceId === player.id) {
                        setSwapSourceId(null);
                      } else {
                        setSelectedPlayerId(player.id);
                        setSwapSourceId(player.id);
                      }
                    }}
                    style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group cursor-pointer focus:outline-none ${
                      isSwapSource || isSelected ? 'z-20' : 'z-10 hover:z-30'
                    }`}
                  >
                    <div className="relative">
                      <div
                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center font-mono text-[11px] sm:text-xs font-bold border-2 shadow-md transition-transform group-hover:scale-110 ${
                          !player
                            ? 'bg-slate-900/70 text-slate-500 border-dashed border-slate-600'
                            : isSwapSource
                              ? 'bg-amber-400 text-slate-950 border-white ring-2 ring-amber-300/60'
                              : isInjured || isSuspended
                                ? 'bg-rose-950 text-rose-200 border-rose-500'
                                : isTired
                                  ? 'bg-amber-950 text-amber-200 border-amber-500'
                                  : isSelected
                                    ? 'bg-emerald-400 text-slate-950 border-white'
                                    : 'bg-[#0B0F17]/95 text-slate-100 border-emerald-400/80'
                        }`}
                      >
                        {player ? player.overall : '—'}
                      </div>
                      {(isInjured || isSuspended) && (
                        <span className="absolute -top-1.5 -right-2 px-1 py-px rounded bg-rose-600 text-[8px] font-mono font-bold text-white leading-none shadow">
                          {isInjured ? 'LES' : 'SUS'}
                        </span>
                      )}
                    </div>
                    <span className="mt-0.5 px-1.5 py-[2px] rounded bg-[#0B0F17]/92 border border-slate-700/60 text-[9.5px] sm:text-[10px] font-semibold text-slate-100 leading-tight whitespace-nowrap max-w-[78px] sm:max-w-[88px] truncate shadow-sm">
                      {shortName}
                    </span>
                    {player && (
                      <div className="w-9 h-1 bg-slate-950/90 rounded-full mt-0.5 overflow-hidden">
                        <div
                          className={`h-full ${
                            isInjured
                              ? 'bg-rose-500'
                              : player.atributos.energia < 52
                                ? 'bg-rose-400'
                                : player.atributos.energia < 68
                                  ? 'bg-amber-400'
                                  : 'bg-emerald-400'
                          }`}
                          style={{ width: `${player.atributos.energia}%` }}
                        />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Instant 1-Click Suggested Replacements Strip */}
            {swapSourcePlayer && quickSwapSuggestions.length > 0 && (
              <div className="pt-2 border-t border-slate-800/80 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-emerald-300 font-semibold inline-flex items-center gap-1.5 leading-snug">
                    <Zap className="w-3.5 h-3.5 shrink-0" />
                    Trocar {formatPitchPlayerName(swapSourcePlayer.nome)} ({swapSourcePlayer.posicao}) em 1 clique:
                  </span>
                  <button
                    type="button"
                    onClick={() => setSwapSourceId(null)}
                    className="text-slate-400 hover:text-slate-200 cursor-pointer shrink-0"
                  >
                    Fechar
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {quickSwapSuggestions.map((cand) => {
                    const isNatural = cand.posicao === swapSourcePlayer.posicao;
                    return (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => executeQuickSwap(swapSourcePlayer.id, cand.id)}
                        className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-1.5 ${
                          isNatural
                            ? 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/40'
                            : 'bg-[#0B0F17] hover:bg-slate-800/80 border-slate-700/80'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-100 truncate">
                            <span className={`font-mono text-[10px] ${getPositionTextColor(cand.posicao)}`}>
                              {cand.posicao}
                            </span>
                            <span className="truncate">{cand.nome.split(' ')[0]}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                            {benchSet.has(cand.id) ? 'Banco' : 'Elenco'} · {cand.atributos.energia}%
                          </div>
                        </div>
                        <span className={`font-mono text-xs font-bold shrink-0 ${getOverallTextColor(cand.overall)}`}>
                          {cand.overall}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Bench of up to 12 Reserves */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100 whitespace-nowrap">
                Banco de Reservas ({benchPlayers.length}/{MAX_BENCH_SIZE})
              </h3>
              <span className="text-[11px] text-slate-400 truncate">
                {swapSourcePlayer ? 'Clique p/ entrar agora' : 'Clique para trocar'}
              </span>
            </div>
            <div className="divide-y divide-slate-800/60 max-h-[340px] overflow-y-auto">
              {benchPlayers.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">
                  Nenhum reserva relacionado. Clique em "Auto-Escalar" ou selecione na tabela.
                </div>
              ) : (
                benchPlayers.map((p) => {
                  const isSource = p.id === swapSourceId;
                  const isIdealFit = Boolean(
                    swapSourcePlayer &&
                      starterSet.has(swapSourcePlayer.id) &&
                      (p.posicao === swapSourcePlayer.posicao ||
                        p.posicoesSecundarias.includes(swapSourcePlayer.posicao))
                  );
                  return (
                    <div
                      key={p.id}
                      onClick={() => handleQuickSwapClick(p.id)}
                      className={`px-4 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                        isSource
                          ? 'bg-amber-500/15'
                          : isIdealFit
                            ? 'bg-emerald-500/10 hover:bg-emerald-500/20'
                            : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`font-mono font-bold w-7 shrink-0 ${getPositionTextColor(p.posicao)}`}>
                          {p.posicao}
                        </span>
                        <PlayerAvatar player={p} club={club} size="xs" />
                        <span className="font-medium text-slate-100 truncate">{p.nome}</span>
                        {p.lesionadoRodadas > 0 && (
                          <span className="text-[10px] text-rose-400 font-semibold shrink-0">Les.</span>
                        )}
                        {p.suspensoRodadas > 0 && (
                          <span className="text-[10px] text-amber-400 font-semibold shrink-0">Sus.</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                        <span className={p.atributos.energia < 68 ? 'text-amber-400' : 'text-sky-400'}>
                          {p.atributos.energia}%
                        </span>
                        <span className={`font-bold w-6 text-right ${getOverallTextColor(p.overall)}`}>
                          {p.overall}
                        </span>
                        {swapSourcePlayer && !isSource && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold ${
                              isIdealFit
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            Entrar
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Selected Player Inspector */}
          {selectedPlayer && (
            <section className="bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  {isAdmin ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoDraft(selectedPlayer.photoUrl ?? '');
                        setPhotoError(null);
                        setEditingPhoto((prev) => !prev);
                      }}
                      title="Editar foto do jogador (URL)"
                      className="relative group shrink-0 cursor-pointer"
                    >
                      <PlayerAvatar player={selectedPlayer} club={club} size="lg" />
                      <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-slate-900 border border-slate-700 flex items-center justify-center text-slate-300 group-hover:border-emerald-400 group-hover:text-emerald-400">
                        <Camera className="w-2.5 h-2.5" />
                      </span>
                    </button>
                  ) : (
                    <div className="shrink-0">
                      <PlayerAvatar player={selectedPlayer} club={club} size="lg" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className={`font-mono font-bold ${getPositionTextColor(selectedPlayer.posicao)}`}>
                        {selectedPlayer.posicao}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-slate-400 truncate">
                        {selectedPlayer.posicaoDetalhada || getPositionFullName(selectedPlayer.posicao)}
                      </span>
                      {selectedPlayer.ehBaseOuCoringa && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="text-emerald-400 inline-flex items-center gap-1 shrink-0">
                            <Sparkles className="w-3 h-3" /> Base
                          </span>
                        </>
                      )}
                    </div>
                    <h4 className="text-base font-bold text-slate-100 mt-0.5 truncate">
                      #{selectedPlayer.numeroCamisa} {selectedPlayer.nome}
                    </h4>
                    <div className="text-xs text-slate-400 mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                      <span>{selectedPlayer.idade} anos</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedPlayer.nacionalidade}</span>
                      <span aria-hidden="true">·</span>
                      <span>Pé {selectedPlayer.pePreferido}</span>
                      <span aria-hidden="true">·</span>
                      <span>Contrato {selectedPlayer.contratoAteAno}</span>
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className={`font-mono text-2xl font-bold tabular-nums leading-none ${getOverallTextColor(selectedPlayer.overall)}`}>
                    {selectedPlayer.overall}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 mt-1 tabular-nums">
                    POT {selectedPlayer.potencial}
                  </div>
                </div>
              </div>

              {editingPhoto && (
                <div className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span>Foto do jogador (URL direta ou share.google)</span>
                    <button
                      type="button"
                      onClick={() => setEditingPhoto(false)}
                      disabled={savingPhoto}
                      className="text-slate-500 hover:text-slate-200 cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="url"
                      value={photoDraft}
                      onChange={(e) => {
                        setPhotoDraft(e.target.value);
                        setPhotoError(null);
                      }}
                      placeholder="https://... ou https://share.google/..."
                      className="flex-1 min-w-0 bg-[#121824] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={savingPhoto}
                      onClick={async () => {
                        setSavingPhoto(true);
                        setPhotoError(null);
                        try {
                          const res = await prepareImageUrlForSave(photoDraft);
                          if (!res.ok) {
                            setPhotoError(res.error ?? 'Link de imagem inválido.');
                            return;
                          }
                          setPhotoDraft(res.url);
                          onUpdatePlayerPhotoUrl(selectedPlayer.id, res.url);
                          setEditingPhoto(false);
                        } finally {
                          setSavingPhoto(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-xs cursor-pointer shrink-0"
                    >
                      {savingPhoto ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      {savingPhoto ? 'Resolvendo...' : 'Salvar'}
                    </button>
                  </div>
                  {photoError && <p className="text-[11px] text-rose-400">{photoError}</p>}
                </div>
              )}

              {(selectedPlayer.lesionadoRodadas > 0 ||
                getActiveSuspensions(selectedPlayer, competitions).length > 0) && (
                <div className="px-3 py-2 rounded-lg bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200 space-y-1">
                  {selectedPlayer.lesionadoRodadas > 0 && (
                    <div>
                      <strong>
                        DM ({selectedPlayer.lesaoGravidade === 'GRAVE'
                          ? 'Grave'
                          : selectedPlayer.lesaoGravidade === 'MODERADA'
                            ? 'Moderada'
                            : 'Leve'}):
                      </strong>{' '}
                      {selectedPlayer.lesaoDescricao ?? 'Lesão muscular'} — fora por{' '}
                      {selectedPlayer.lesionadoRodadas} jogo(s)
                      {selectedPlayer.lesaoRetornoData
                        ? ` (retorno prev. ${formatDateShortBR(selectedPlayer.lesaoRetornoData)})`
                        : '.'}
                    </div>
                  )}
                  {getActiveSuspensions(selectedPlayer, competitions).length > 0 && (
                    <div className="text-amber-200">
                      <strong>Suspenso:</strong>{' '}
                      {getActiveSuspensions(selectedPlayer, competitions)
                        .map((s) => `${s.jogos} jogo(s) na ${s.compNomeCurto}`)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {(() => {
                const accum =
                  selectedPlayer.estatisticas.amarelosAcumulados ??
                  (selectedPlayer.estatisticas.cartoesAmarelos % 3);
                return (
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-[11px] tabular-nums">
                    <span className="text-slate-400">
                      Cartões:{' '}
                      <strong className="text-amber-300 font-mono">
                        {selectedPlayer.estatisticas.cartoesAmarelos}A
                      </strong>{' '}
                      ·{' '}
                      <strong className="text-rose-400 font-mono">
                        {selectedPlayer.estatisticas.cartoesVermelhos}V
                      </strong>
                    </span>
                    <span
                      className={`font-mono font-semibold ${
                        accum === 2 ? 'text-amber-300' : 'text-slate-400'
                      }`}
                    >
                      {accum === 2 ? 'PENDURADO (2/3)' : `Amarelos: ${accum}/3`}
                    </span>
                  </div>
                );
              })()}

              <div className="space-y-2 pt-2 border-t border-slate-800/80">
                {(
                  [
                    { label: 'Ataque', value: selectedPlayer.atributos.ataque, max: 99 },
                    { label: 'Defesa', value: selectedPlayer.atributos.defesa, max: 99 },
                    { label: 'Passe', value: selectedPlayer.atributos.passe, max: 99 },
                    { label: 'Físico', value: selectedPlayer.atributos.fisico, max: 99 },
                    { label: 'Goleiro', value: selectedPlayer.atributos.goleiro, max: 99 },
                    { label: 'Moral', value: selectedPlayer.atributos.moral, max: 100 },
                    { label: 'Energia', value: selectedPlayer.atributos.energia, max: 100 },
                  ] as const
                ).map((attr) => (
                  <div key={attr.label} className="grid grid-cols-12 items-center gap-2 text-xs">
                    <span className="col-span-3 text-slate-400">{attr.label}</span>
                    <div className="col-span-7 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          attr.value >= 80
                            ? 'bg-emerald-500'
                            : attr.value >= 65
                              ? 'bg-sky-500'
                              : attr.value >= 50
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                        }`}
                        style={{ width: `${Math.min(100, (attr.value / attr.max) * 100)}%` }}
                      />
                    </div>
                    <span className={`col-span-2 text-right font-mono font-semibold tabular-nums ${getAttributeTextColor(attr.value)}`}>
                      {attr.value}
                    </span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-800/80 text-xs tabular-nums">
                <div>
                  <div className="text-slate-500">Jogos</div>
                  <div className="font-mono font-semibold text-slate-200">{selectedPlayer.estatisticas.jogos}</div>
                </div>
                <div>
                  <div className="text-slate-500">Gols / Ass.</div>
                  <div className="font-mono font-semibold text-slate-200">
                    {selectedPlayer.estatisticas.gols} / {selectedPlayer.estatisticas.assistencias}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Nota Média</div>
                  <div className="font-mono font-semibold text-emerald-400">
                    {selectedPlayer.estatisticas.jogos > 0
                      ? selectedPlayer.estatisticas.notaMedia.toFixed(1)
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleQuickSwapClick(selectedPlayer.id)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  {swapSourceId === selectedPlayer.id ? 'Cancelar Troca' : 'Trocar Vaga'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateTactics({ ...club.tatica, capitaoId: selectedPlayer.id })}
                  disabled={club.tatica.capitaoId === selectedPlayer.id}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-45 border border-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Crown className="w-3.5 h-3.5 text-amber-400" />
                  Capitão
                </button>
                <button
                  type="button"
                  onClick={() => onToggleTransferList(selectedPlayer.id)}
                  className={`w-full px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    selectedPlayer.listadoTransferencia
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-transparent border-slate-700 text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                  }`}
                >
                  {selectedPlayer.listadoTransferencia
                    ? 'Remover da Lista de Transferências'
                    : 'Colocar na Lista de Transferências'}
                </button>
              </div>
            </section>
          )}
        </div>

        {/* Right Column (7 cols): Full Filterable & Sortable Squad Table */}
        <section className="xl:col-span-7 bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
          {/* Rich Multi-Filter Bar */}
          <div className="p-4 border-b border-slate-800/80 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <ScrollableTabs
                fadeBgClass="from-[#0B0F17]"
                className="bg-[#0B0F17] rounded-lg border border-slate-800/80 min-w-0 sm:max-w-full"
                scrollClassName="flex items-center gap-1 p-1"
              >
                {(['ALL', 'GOL', 'ZAG', 'LAT', 'MEI', 'ATA'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => setPosFilter(pos)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      posFilter === pos
                        ? 'bg-slate-800 text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {pos === 'ALL'
                      ? `Todos (${players.length})`
                      : `${pos} (${summary.contagemPorPosicao[pos]})`}
                  </button>
                ))}
              </ScrollableTabs>

              <div className="relative sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar jogador..."
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {/* Secondary Attribute Filters: Overall, Age, Energy, Morale */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Overall (OVR) Mínimo</label>
                <FreeNumericInput
                  value={minOverall}
                  emptyValue={0}
                  maxDigits={2}
                  placeholder="Qualquer"
                  onChange={setMinOverall}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Idade Máxima</label>
                <FreeNumericInput
                  value={maxAge}
                  emptyValue={45}
                  maxDigits={2}
                  placeholder="Qualquer"
                  onChange={setMaxAge}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Energia / Saúde</label>
                <select
                  value={energyFilter}
                  onChange={(e) => setEnergyFilter(e.target.value as EnergyFilter)}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="ALL">Todas</option>
                  <option value="FRESH">Descansados (≥80%)</option>
                  <option value="TIRED">Cansados (&lt;65%)</option>
                  <option value="UNAVAILABLE">Lesionados / Susp.</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Moral</label>
                <select
                  value={moraleFilter}
                  onChange={(e) => setMoraleFilter(e.target.value as MoraleFilter)}
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="ALL">Todas</option>
                  <option value="HIGH">Alta (≥75%)</option>
                  <option value="LOW">Baixa (&lt;55%)</option>
                </select>
              </div>
              <div className="flex items-center justify-end">
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPosFilter('ALL');
                      setMinOverall(0);
                      setMaxAge(45);
                      setEnergyFilter('ALL');
                      setMoraleFilter('ALL');
                      setSearch('');
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                  >
                    Limpar Filtros
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {filteredPlayers.length} exibidos
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 text-slate-400 select-none whitespace-nowrap">
                  <th className="py-3 pl-2.5 sm:pl-4 pr-1 sm:pr-2 font-medium">
                    <button type="button" onClick={() => handleSort('role')} className="inline-flex items-center gap-1 hover:text-slate-200 cursor-pointer">
                      Vaga <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-1 sm:px-1.5 font-medium">Troca</th>
                  <th className="py-3 px-1 sm:px-2 font-medium">
                    <button type="button" onClick={() => handleSort('posicao')} className="hover:text-slate-200 cursor-pointer">
                      <GlossaryTerm term="Pos" />
                    </button>
                  </th>
                  <th className="py-3 px-1.5 sm:px-2 font-medium">Jogador</th>
                  <th className="hidden sm:table-cell py-3 px-1.5 font-medium text-right">
                    <button type="button" onClick={() => handleSort('idade')} className="hover:text-slate-200 cursor-pointer">
                      <GlossaryTerm term="Id" />
                    </button>
                  </th>
                  <th className="py-3 px-1 sm:px-1.5 font-medium text-right">
                    <button type="button" onClick={() => handleSort('overall')} className="inline-flex items-center gap-1 hover:text-slate-200 cursor-pointer">
                      <GlossaryTerm term="OVR" />
                    </button>
                  </th>
                  <th className="hidden lg:table-cell py-3 px-1.5 font-medium text-right">
                    <button type="button" onClick={() => handleSort('ataque')} className="hover:text-slate-200 cursor-pointer">
                      <GlossaryTerm term="ATA" />
                    </button>
                  </th>
                  <th className="hidden lg:table-cell py-3 px-1.5 font-medium text-right">
                    <button type="button" onClick={() => handleSort('defesa')} className="hover:text-slate-200 cursor-pointer">
                      <GlossaryTerm term="DEF" />
                    </button>
                  </th>
                  <th className="hidden lg:table-cell py-3 px-1.5 font-medium text-right">
                    <button type="button" onClick={() => handleSort('passe')} className="hover:text-slate-200 cursor-pointer">
                      <GlossaryTerm term="PAS" />
                    </button>
                  </th>
                  <th className="hidden lg:table-cell py-3 px-1.5 font-medium text-right">
                    <button type="button" onClick={() => handleSort('fisico')} className="hover:text-slate-200 cursor-pointer">
                      <GlossaryTerm term="FIS" />
                    </button>
                  </th>
                  <th className="hidden md:table-cell py-3 px-1.5 font-medium text-right">
                    <button type="button" onClick={() => handleSort('moral')} className="hover:text-slate-200 cursor-pointer">
                      <GlossaryTerm term="MOR" />
                    </button>
                  </th>
                  <th className="py-3 px-1 sm:px-1.5 font-medium text-right">
                    <button type="button" onClick={() => handleSort('energia')} className="hover:text-slate-200 cursor-pointer">
                      <GlossaryTerm term="ENE" />
                    </button>
                  </th>
                  <th className="hidden md:table-cell py-3 pl-2 pr-4 font-medium text-right">
                    <button type="button" onClick={() => handleSort('valorMercado')} className="hover:text-slate-200 cursor-pointer">Valor</button>
                  </th>
                  <th className="lg:hidden py-3 pl-0.5 pr-2.5 w-8 font-medium" aria-label="Expandir detalhes" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredPlayers.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="py-10 text-center text-slate-400">
                      Nenhum jogador corresponde aos filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  filteredPlayers.map((player) => {
                    const isStarter = starterSet.has(player.id);
                    const isBench = benchSet.has(player.id);
                    const isSelected = selectedPlayer?.id === player.id;
                    const isSwapSource = swapSourceId === player.id;
                    const isExpanded = expandedSquadPlayerId === player.id;
                    const isInjured = player.lesionadoRodadas > 0;
                    const activeSusps = getActiveSuspensions(player, competitions);
                    const isSuspended = activeSusps.length > 0;
                    const isExhausted = player.atributos.energia < 45;
                    const isTired = player.atributos.energia < 65;

                    return (
                      <Fragment key={player.id}>
                        <tr
                          onClick={() => {
                            if (swapSourceId) {
                              executeQuickSwap(swapSourceId, player.id);
                            } else {
                              setSelectedPlayerId(player.id);
                            }
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSwapSource
                              ? 'bg-amber-500/18'
                              : isInjured
                                ? 'bg-rose-950/25 hover:bg-rose-950/35'
                                : isSelected
                                  ? 'bg-emerald-500/12'
                                  : isStarter
                                    ? 'bg-slate-800/20 hover:bg-slate-800/45'
                                    : 'hover:bg-slate-800/35'
                          }`}
                        >
                          <td className="py-2.5 pl-2.5 sm:pl-4 pr-1 sm:pr-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCycleRole(player.id);
                              }}
                              title="Alternar entre Titular (XI), Banco (RES) e Não Relacionado"
                              aria-label={`Alternar vaga de ${player.nome} entre Titular, Reserva e Não Relacionado`}
                              className={`w-8 sm:w-9 h-6 rounded text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                                isStarter
                                  ? 'bg-emerald-500 text-slate-950'
                                  : isBench
                                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                    : 'bg-slate-800 text-slate-500 hover:text-slate-200'
                              }`}
                            >
                              {isStarter ? 'XI' : isBench ? 'RES' : '—'}
                            </button>
                          </td>
                          <td className="py-2.5 px-1 sm:px-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleQuickSwapClick(player.id);
                              }}
                              title="Troca rápida por clique"
                              aria-label={`Iniciar troca rápida com ${player.nome}`}
                              className={`p-1.5 rounded transition-colors cursor-pointer ${
                                isSwapSource
                                  ? 'bg-amber-400 text-slate-950'
                                  : 'text-slate-500 hover:text-emerald-400 hover:bg-slate-800'
                              }`}
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                            </button>
                          </td>
                          <td className={`py-2.5 px-1 sm:px-2 font-mono font-bold ${getPositionTextColor(player.posicao)}`}>
                            {player.posicao}
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2 min-w-0">
                            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                              <span className="hidden sm:inline-block font-mono text-slate-500 w-5 text-right shrink-0">
                                {player.numeroCamisa}
                              </span>
                              <span className="hidden sm:inline-flex shrink-0">
                                <PlayerAvatar player={player} club={club} size="xs" />
                              </span>
                              <div className="min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-1.5">
                                <div className="flex items-center gap-1 min-w-0">
                                  <span className="font-medium text-slate-100 truncate max-w-[115px] sm:max-w-none">
                                    {player.nome}
                                  </span>
                                  {club.tatica.capitaoId === player.id && (
                                    <span className="font-mono text-[10px] text-amber-400 shrink-0">(C)</span>
                                  )}
                                </div>
                                {isInjured && (
                                  <span
                                    className="text-[10px] font-semibold text-rose-400 whitespace-nowrap"
                                    title={
                                      player.lesaoDescricao
                                        ? `${player.lesaoDescricao}${
                                            player.lesaoRetornoData
                                              ? ` · retorno prev. ${formatDateShortBR(player.lesaoRetornoData)}`
                                              : ''
                                          }`
                                        : undefined
                                    }
                                  >
                                    <span className="hidden sm:inline">· </span>DM{' '}
                                    {player.lesaoGravidade === 'GRAVE'
                                      ? 'Grave'
                                      : player.lesaoGravidade === 'MODERADA'
                                        ? 'Mod.'
                                        : 'Leve'}{' '}
                                    ({player.lesionadoRodadas}j)
                                  </span>
                                )}
                                {!isInjured && isSuspended && (
                                  <span className="text-[10px] font-semibold text-amber-400 whitespace-nowrap">
                                    <span className="hidden sm:inline">· </span>Susp.{' '}
                                    {activeSusps
                                      .map((s) => `${s.jogos}j ${s.compNomeCurto}`)
                                      .join(', ')}
                                  </span>
                                )}
                                {!isInjured && !isSuspended && isExhausted && (
                                  <span className="text-[10px] font-semibold text-rose-400 whitespace-nowrap">
                                    <span className="hidden sm:inline">· </span>Exausto
                                  </span>
                                )}
                                {!isInjured && !isSuspended && !isExhausted && isTired && (
                                  <span className="text-[10px] font-semibold text-amber-400 whitespace-nowrap">
                                    <span className="hidden sm:inline">· </span>Cansado
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="hidden sm:table-cell py-2.5 px-1.5 text-right font-mono text-slate-400 tabular-nums">
                            {player.idade}
                          </td>
                          <td className={`py-2.5 px-1 sm:px-1.5 text-right font-mono font-bold text-sm tabular-nums ${getOverallTextColor(player.overall)}`}>
                            {player.overall}
                          </td>
                          <td className={`hidden lg:table-cell py-2.5 px-1.5 text-right font-mono tabular-nums ${getAttributeTextColor(player.atributos.ataque)}`}>
                            {player.atributos.ataque}
                          </td>
                          <td className={`hidden lg:table-cell py-2.5 px-1.5 text-right font-mono tabular-nums ${getAttributeTextColor(player.atributos.defesa)}`}>
                            {player.atributos.defesa}
                          </td>
                          <td className={`hidden lg:table-cell py-2.5 px-1.5 text-right font-mono tabular-nums ${getAttributeTextColor(player.atributos.passe)}`}>
                            {player.atributos.passe}
                          </td>
                          <td className={`hidden lg:table-cell py-2.5 px-1.5 text-right font-mono tabular-nums ${getAttributeTextColor(player.atributos.fisico)}`}>
                            {player.atributos.fisico}
                          </td>
                          <td
                            className={`hidden md:table-cell py-2.5 px-1.5 text-right font-mono tabular-nums ${
                              player.atributos.moral >= 75
                                ? 'text-emerald-400'
                                : player.atributos.moral < 55
                                  ? 'text-rose-400'
                                  : 'text-slate-300'
                            }`}
                          >
                            {player.atributos.moral}
                          </td>
                          <td
                            className={`py-2.5 px-1 sm:px-1.5 text-right font-mono font-semibold tabular-nums ${
                              isExhausted
                                ? 'text-rose-400'
                                : isTired
                                  ? 'text-amber-400'
                                  : 'text-sky-400'
                            }`}
                          >
                            {player.atributos.energia}%
                          </td>
                          <td className="hidden md:table-cell py-2.5 pl-2 pr-4 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                            {formatCurrencyBRL(player.valorMercado, true)}
                          </td>
                          <td className="lg:hidden py-2.5 pl-0.5 pr-2.5 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedSquadPlayerId(isExpanded ? null : player.id);
                              }}
                              aria-label={isExpanded ? 'Recolher detalhes do jogador' : 'Expandir detalhes do jogador'}
                              className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="lg:hidden bg-[#0E1420]/90">
                            <td colSpan={14} className="px-3 py-3 border-t border-slate-800/60">
                              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                                <div className="flex items-center gap-2 min-w-0">
                                  <PlayerAvatar player={player} club={club} size="xs" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-slate-100 truncate">
                                      #{player.numeroCamisa} {player.nome}
                                    </p>
                                    <p className="text-[11px] text-slate-400">
                                      {getPositionFullName(player.posicao)} · {player.idade} anos · Valor{' '}
                                      <span className="font-mono text-slate-200">
                                        {formatCurrencyBRL(player.valorMercado, true)}
                                      </span>
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedPlayerId(player.id);
                                  }}
                                  className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-emerald-300 cursor-pointer shrink-0"
                                >
                                  Ver Ficha
                                </button>
                              </div>

                              <div className="grid grid-cols-5 gap-1.5 text-center">
                                <div className="bg-[#121824] border border-slate-800/80 rounded-md py-1.5 px-1">
                                  <span className="block text-[9px] uppercase text-slate-500">ATA</span>
                                  <span className={`font-mono text-xs font-bold tabular-nums ${getAttributeTextColor(player.atributos.ataque)}`}>
                                    {player.atributos.ataque}
                                  </span>
                                </div>
                                <div className="bg-[#121824] border border-slate-800/80 rounded-md py-1.5 px-1">
                                  <span className="block text-[9px] uppercase text-slate-500">DEF</span>
                                  <span className={`font-mono text-xs font-bold tabular-nums ${getAttributeTextColor(player.atributos.defesa)}`}>
                                    {player.atributos.defesa}
                                  </span>
                                </div>
                                <div className="bg-[#121824] border border-slate-800/80 rounded-md py-1.5 px-1">
                                  <span className="block text-[9px] uppercase text-slate-500">PAS</span>
                                  <span className={`font-mono text-xs font-bold tabular-nums ${getAttributeTextColor(player.atributos.passe)}`}>
                                    {player.atributos.passe}
                                  </span>
                                </div>
                                <div className="bg-[#121824] border border-slate-800/80 rounded-md py-1.5 px-1">
                                  <span className="block text-[9px] uppercase text-slate-500">FIS</span>
                                  <span className={`font-mono text-xs font-bold tabular-nums ${getAttributeTextColor(player.atributos.fisico)}`}>
                                    {player.atributos.fisico}
                                  </span>
                                </div>
                                <div className="bg-[#121824] border border-slate-800/80 rounded-md py-1.5 px-1">
                                  <span className="block text-[9px] uppercase text-slate-500">MOR</span>
                                  <span
                                    className={`font-mono text-xs font-bold tabular-nums ${
                                      player.atributos.moral >= 75
                                        ? 'text-emerald-400'
                                        : player.atributos.moral < 55
                                          ? 'text-rose-400'
                                          : 'text-slate-200'
                                    }`}
                                  >
                                    {player.atributos.moral}
                                  </span>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <AcronymLegend
            items={[
              { term: 'XI / RES', meaning: 'Titular / Reserva' },
              { term: 'OVR', meaning: 'Overall (nota geral)' },
              { term: 'ATA/DEF/PAS/FIS', meaning: 'Ataque / Defesa / Passe / Físico' },
              { term: 'MOR', meaning: 'Moral' },
              { term: 'ENE', meaning: 'Energia' },
            ]}
          />
        </section>
      </div>
    </div>
  );
}
