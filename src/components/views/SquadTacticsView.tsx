import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronRight,
  HeartPulse,
  SlidersHorizontal,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import {
  Club,
  ClubTactics,
  Competition,
  Player,
  SavedTacticSlot,
} from '../../types';
import {
  FORMATION_SLOTS,
  MAX_BENCH_SIZE,
  exportClubSquadToJson,
  selectBestBench,
  selectBestStartingXI,
} from '../../engine/squadGenerator';
import {
  getActiveSuspensions,
  getSuspensionRoundsForCompetition,
  isPlayerSuspendedForCompetition,
} from '../../engine/playerCondition';
import { PlayerJersey } from '../PlayerJersey';
import {
  MedicalOnlySheet,
  PlayerDetailsSheet,
  PlayerSwapSheet,
  StarterIssueItem,
  SuspensionCardIcon,
  SuspensionsOnlySheet,
  TacticsDrawerSheet,
} from './SquadSheetsAndMenus';
import { findBestReplacementForStarter } from './tacticsImpact';
import {
  computeClubSquadSummary,
  downloadJsonFileSafe,
  getOverallTextColor,
  getPositionTextColor,
} from './squadViewHelpers';

interface SquadTacticsViewProps {
  club: Club;
  players: Player[];
  competitions?: Competition[];
  nextCompetitionId?: string;
  mobileDockVisible?: boolean;
  isCustomSquad: boolean;
  isAdmin?: boolean;
  onUpdateTactics: (tactics: ClubTactics) => void;
  onToggleTransferList: (playerId: string) => void;
  onOpenSquadImport: () => void;
}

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

function isVolante(player: Player): boolean {
  if (player.posicao !== 'MEI') return false;
  const det = (player.posicaoDetalhada ?? '').toLowerCase();
  return det.includes('vol') || det.includes('cdm');
}

function getFixedPositionRank(player: Player): number {
  switch (player.posicao) {
    case 'GOL':
      return 0;
    case 'ZAG':
      return 1;
    case 'LAT':
      return 2;
    case 'MEI':
      return isVolante(player) ? 3 : 4;
    case 'ATA':
      return 5;
  }
}

function getDisplayPositionTag(player: Player): string {
  return isVolante(player) ? 'VOL' : player.posicao;
}

function compareSquadPlayersFixed(a: Player, b: Player): number {
  const posDiff = getFixedPositionRank(a) - getFixedPositionRank(b);
  if (posDiff !== 0) return posDiff;
  if (b.overall !== a.overall) return b.overall - a.overall;
  return a.nome.localeCompare(b.nome, 'pt-BR');
}

export function SquadTacticsView({
  club,
  players,
  competitions,
  nextCompetitionId,
  mobileDockVisible = true,
  isCustomSquad,
  isAdmin = false,
  onUpdateTactics,
  onToggleTransferList,
  onOpenSquadImport,
}: SquadTacticsViewProps) {
  const [tacticsOpen, setTacticsOpen] = useState(false);
  const [medicalOpen, setMedicalOpen] = useState(false);
  const [suspensionsOpen, setSuspensionsOpen] = useState(false);
  const [swapTargetPlayerId, setSwapTargetPlayerId] = useState<string | null>(null);
  const [detailsPlayerId, setDetailsPlayerId] = useState<string | null>(null);

  const [undoSnapshot, setUndoSnapshot] = useState<{ label: string; tactics: ClubTactics } | null>(
    null
  );
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const titularesIds = club.tatica.titularesIds;
  const reservasIds = club.tatica.reservasIds ?? [];

  const starterSet = useMemo(() => new Set(titularesIds), [titularesIds]);
  const benchSet = useMemo(() => new Set(reservasIds), [reservasIds]);

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const summary = useMemo(() => computeClubSquadSummary(club, players), [club, players]);

  const swapTargetPlayer = swapTargetPlayerId ? playerMap.get(swapTargetPlayerId) ?? null : null;
  const detailsPlayer = detailsPlayerId ? playerMap.get(detailsPlayerId) ?? null : null;

  const nextCompShortName = useMemo(() => {
    if (!nextCompetitionId || !competitions) return undefined;
    return competitions.find((c) => c.id === nextCompetitionId)?.nomeCurto;
  }, [nextCompetitionId, competitions]);

  // Lesionados e suspensos separados (cada botão acima do campinho abre sua própria folha)
  const squadMedicalAndSuspensions = useMemo(() => {
    const injured = players
      .filter((p) => p.lesionadoRodadas > 0)
      .sort((a, b) => b.lesionadoRodadas - a.lesionadoRodadas);
    const suspended = players
      .filter((p) => getActiveSuspensions(p, competitions).length > 0)
      .sort((a, b) => b.suspensoRodadas - a.suspensoRodadas);
    return { injured, suspended };
  }, [players, competitions]);

  // Titulares com problema real no PRÓXIMO jogo (lesionado ou suspenso na próxima competição)
  const urgentStarterIssues = useMemo<StarterIssueItem[]>(() => {
    const issues: StarterIssueItem[] = [];
    for (const id of titularesIds) {
      const p = playerMap.get(id);
      if (!p) continue;
      if (p.lesionadoRodadas > 0) {
        const replacement = findBestReplacementForStarter(
          p,
          players,
          titularesIds,
          reservasIds,
          nextCompetitionId
        );
        const jogosTxt = p.lesionadoRodadas === 1 ? '1 jogo' : `${p.lesionadoRodadas} jogos`;
        issues.push({
          player: p,
          kind: 'injured',
          reason: `${p.nome} está lesionado — retorno em ${jogosTxt}`,
          replacement,
        });
      } else if (isPlayerSuspendedForCompetition(p, nextCompetitionId)) {
        const replacement = findBestReplacementForStarter(
          p,
          players,
          titularesIds,
          reservasIds,
          nextCompetitionId
        );
        const suspRounds = getSuspensionRoundsForCompetition(p, nextCompetitionId);
        const compTxt = nextCompShortName ? ` na ${nextCompShortName}` : '';
        issues.push({
          player: p,
          kind: 'suspended',
          reason: `${p.nome} está suspenso${compTxt} (${suspRounds}j)`,
          replacement,
        });
      }
    }
    return issues;
  }, [titularesIds, reservasIds, playerMap, players, nextCompetitionId, nextCompShortName]);

  const injuredStarterIssues = useMemo(
    () => urgentStarterIssues.filter((i) => i.kind === 'injured'),
    [urgentStarterIssues]
  );

  const suspendedStarterIssues = useMemo(
    () => urgentStarterIssues.filter((i) => i.kind === 'suspended'),
    [urgentStarterIssues]
  );

  // Aviso curto condicional SOMENTE quando falta completar titulares ou reservas
  const missingSlotsText = useMemo(() => {
    const missingStarters = Math.max(0, Math.min(11, players.length) - titularesIds.length);
    const maxPossibleReserves = Math.min(
      MAX_BENCH_SIZE,
      Math.max(0, players.length - titularesIds.length)
    );
    const missingReserves = Math.max(0, maxPossibleReserves - reservasIds.length);
    const parts: string[] = [];
    if (missingStarters > 0) {
      parts.push(
        missingStarters === 1 ? 'Falta 1 titular' : `Faltam ${missingStarters} titulares`
      );
    }
    if (missingReserves > 0) {
      parts.push(
        missingReserves === 1 ? 'Falta 1 reserva' : `Faltam ${missingReserves} reservas`
      );
    }
    return parts.join(' · ');
  }, [players.length, titularesIds.length, reservasIds.length]);

  const pushUndo = (label: string, previousTactics: ClubTactics) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoSnapshot({ label, tactics: previousTactics });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoSnapshot(null);
    }, 9000);
  };

  const handleUndo = () => {
    if (!undoSnapshot) return;
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    onUpdateTactics(undoSnapshot.tactics);
    setUndoSnapshot(null);
  };

  const cloneCurrentTactics = (): ClubTactics => ({
    ...club.tatica,
    titularesIds: [...club.tatica.titularesIds],
    reservasIds: [...(club.tatica.reservasIds ?? [])],
  });

  const handleAutoPick = () => {
    const prev = cloneCurrentTactics();
    const bestStarters = selectBestStartingXI(players, club.tatica.formacao);
    const bestReserves = selectBestBench(players, bestStarters, MAX_BENCH_SIZE);
    pushUndo(`Auto-Escalar aplicado (${club.tatica.formacao})`, prev);
    onUpdateTactics({
      ...club.tatica,
      titularesIds: bestStarters,
      reservasIds: bestReserves,
    });
  };

  const handleReplaceSingleStarter = (starter: Player, replacement: Player) => {
    const prev = cloneCurrentTactics();
    const nextTitulares = titularesIds.map((id) => (id === starter.id ? replacement.id : id));
    const nextReservas = reservasIds.filter((id) => id !== replacement.id);
    if (
      starter.lesionadoRodadas === 0 &&
      !isPlayerSuspendedForCompetition(starter, nextCompetitionId) &&
      nextReservas.length < MAX_BENCH_SIZE &&
      !nextReservas.includes(starter.id)
    ) {
      nextReservas.push(starter.id);
    }
    const finalReserves =
      nextReservas.length < MAX_BENCH_SIZE
        ? [
            ...nextReservas,
            ...selectBestBench(
              players,
              [...nextTitulares, ...nextReservas],
              MAX_BENCH_SIZE - nextReservas.length
            ),
          ].slice(0, MAX_BENCH_SIZE)
        : nextReservas;

    pushUndo(`${starter.nome.split(' ')[0]} → ${replacement.nome.split(' ')[0]}`, prev);
    onUpdateTactics({
      ...club.tatica,
      titularesIds: nextTitulares,
      reservasIds: finalReserves,
    });
  };

  const handleReplaceStarterIssuesByKind = (kind: 'injured' | 'suspended') => {
    const prev = cloneCurrentTactics();
    const nextTitulares = [...titularesIds];
    let nextReservas = [...reservasIds];
    let changed = 0;

    for (let i = 0; i < nextTitulares.length; i++) {
      const p = playerMap.get(nextTitulares[i]);
      if (!p) continue;
      const matches =
        kind === 'injured'
          ? p.lesionadoRodadas > 0
          : isPlayerSuspendedForCompetition(p, nextCompetitionId);
      if (!matches) continue;

      const rep = findBestReplacementForStarter(
        p,
        players,
        nextTitulares,
        nextReservas,
        nextCompetitionId
      );
      if (!rep) continue;

      nextTitulares[i] = rep.id;
      nextReservas = nextReservas.filter((id) => id !== rep.id);
      changed++;
    }

    if (changed === 0) return;

    if (nextReservas.length < MAX_BENCH_SIZE) {
      const fill = selectBestBench(
        players,
        [...nextTitulares, ...nextReservas],
        MAX_BENCH_SIZE - nextReservas.length
      );
      nextReservas = [...nextReservas, ...fill].slice(0, MAX_BENCH_SIZE);
    }

    pushUndo(
      kind === 'injured'
        ? 'Titulares lesionados substituídos'
        : 'Titulares suspensos substituídos',
      prev
    );
    onUpdateTactics({
      ...club.tatica,
      titularesIds: nextTitulares,
      reservasIds: nextReservas,
    });
  };

  const handleRestTiredStarters = () => {
    const prev = cloneCurrentTactics();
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
        const reserveBonus = nextReservas.includes(p.id) ? 6 : 0;
        return posBonus + reserveBonus + p.overall * 0.75 + p.atributos.energia * 0.35;
      };

      const best = [...candidates].sort((a, b) => scoreCandidate(b) - scoreCandidate(a))[0];
      if (!best || (current.posicao === 'GOL' && best.posicao !== 'GOL')) continue;

      usedStarters.delete(currentId);
      usedStarters.add(best.id);
      nextTitulares[i] = best.id;

      const reserveIdx = nextReservas.indexOf(best.id);
      if (reserveIdx !== -1) {
        if (current.lesionadoRodadas === 0 && !isCurrentSuspended) {
          nextReservas[reserveIdx] = currentId;
        } else {
          nextReservas.splice(reserveIdx, 1);
        }
      } else if (
        current.lesionadoRodadas === 0 &&
        !isCurrentSuspended &&
        nextReservas.length < MAX_BENCH_SIZE
      ) {
        nextReservas.push(currentId);
      }
    }

    if (nextReservas.length < MAX_BENCH_SIZE) {
      const autoExtra = selectBestBench(
        players,
        [...nextTitulares, ...nextReservas],
        MAX_BENCH_SIZE - nextReservas.length
      );
      nextReservas = [...nextReservas, ...autoExtra].slice(0, MAX_BENCH_SIZE);
    }

    pushUndo('Titulares cansados poupados', prev);
    onUpdateTactics({
      ...club.tatica,
      titularesIds: nextTitulares,
      reservasIds: nextReservas,
    });
  };

  /**
   * Executa a troca entre quaisquer dois jogadores (Titular <-> Reserva, Titular <-> Fora, Reserva <-> Fora)
   * com Undo automático e salvamento automático imediato.
   */
  const handleConfirmSwap = (idA: string, idB: string) => {
    if (idA === idB) return;

    const prev = cloneCurrentTactics();
    const playerA = playerMap.get(idA);
    const playerB = playerMap.get(idB);

    const nextTitulares = [...titularesIds];
    const nextReservas = [...reservasIds];

    const idxTitA = nextTitulares.indexOf(idA);
    const idxTitB = nextTitulares.indexOf(idB);
    const idxResA = nextReservas.indexOf(idA);
    const idxResB = nextReservas.indexOf(idB);

    if (idxTitA !== -1 && idxTitB !== -1) {
      nextTitulares[idxTitA] = idB;
      nextTitulares[idxTitB] = idA;
    } else if (idxTitA !== -1 && idxResB !== -1) {
      nextTitulares[idxTitA] = idB;
      nextReservas[idxResB] = idA;
    } else if (idxTitB !== -1 && idxResA !== -1) {
      nextTitulares[idxTitB] = idA;
      nextReservas[idxResA] = idB;
    } else if (idxTitA !== -1) {
      nextTitulares[idxTitA] = idB;
    } else if (idxTitB !== -1) {
      nextTitulares[idxTitB] = idA;
    } else if (idxResA !== -1 && idxResB !== -1) {
      nextReservas[idxResA] = idB;
      nextReservas[idxResB] = idA;
    } else if (idxResA !== -1) {
      nextReservas[idxResA] = idB;
    } else if (idxResB !== -1) {
      nextReservas[idxResB] = idA;
    } else if (nextReservas.length < MAX_BENCH_SIZE) {
      nextReservas.push(idA);
    }

    const labelA = playerA ? playerA.nome.split(' ')[0] : 'Jogador';
    const labelB = playerB ? playerB.nome.split(' ')[0] : 'Jogador';
    pushUndo(`Troca: ${labelA} ↔ ${labelB}`, prev);

    onUpdateTactics({
      ...club.tatica,
      titularesIds: nextTitulares,
      reservasIds: nextReservas,
    });
  };

  // Saved Tactic Slots handlers
  const handleSaveToSlot = (slotId: string, name: string) => {
    const existing = club.tatica.taticasSalvas ?? [];
    const newEntry: SavedTacticSlot = {
      id: slotId,
      nome: name.trim() || 'Tática',
      formacao: club.tatica.formacao,
      mentalidade: club.tatica.mentalidade,
      estiloPasse: club.tatica.estiloPasse ?? 'Misto',
      marcacao: club.tatica.marcacao ?? 'Normal',
      titularesIds: [...titularesIds],
      reservasIds: [...reservasIds],
      salvoEm: new Date().toISOString(),
    };
    onUpdateTactics({
      ...club.tatica,
      taticasSalvas: [...existing.filter((s) => s.id !== slotId), newEntry],
    });
  };

  const handleRenameSlot = (slotId: string, newName: string) => {
    const existing = club.tatica.taticasSalvas ?? [];
    const found = existing.find((s) => s.id === slotId);
    if (found) {
      onUpdateTactics({
        ...club.tatica,
        taticasSalvas: existing.map((s) => (s.id === slotId ? { ...s, nome: newName } : s)),
      });
    } else {
      handleSaveToSlot(slotId, newName);
    }
  };

  const handleApplySlot = (slot: SavedTacticSlot) => {
    const prev = cloneCurrentTactics();
    const clubPlayerIds = new Set(players.map((p) => p.id));
    let nextStarters = slot.titularesIds.filter((id) => clubPlayerIds.has(id));
    if (nextStarters.length < 11) {
      const autoStarters = selectBestStartingXI(players, slot.formacao);
      for (const id of autoStarters) {
        if (nextStarters.length >= 11) break;
        if (!nextStarters.includes(id)) nextStarters.push(id);
      }
    }
    nextStarters = nextStarters.slice(0, 11);
    const starterSetLocal = new Set(nextStarters);
    let nextReserves = slot.reservasIds.filter(
      (id) => clubPlayerIds.has(id) && !starterSetLocal.has(id)
    );
    if (nextReserves.length < MAX_BENCH_SIZE) {
      const fill = selectBestBench(
        players,
        [...nextStarters, ...nextReserves],
        MAX_BENCH_SIZE - nextReserves.length
      );
      nextReserves = [...nextReserves, ...fill];
    }
    nextReserves = nextReserves.slice(0, MAX_BENCH_SIZE);

    pushUndo(`Tática "${slot.nome}" aplicada`, prev);
    onUpdateTactics({
      ...club.tatica,
      formacao: slot.formacao,
      mentalidade: slot.mentalidade,
      estiloPasse: slot.estiloPasse,
      marcacao: slot.marcacao,
      titularesIds: nextStarters,
      reservasIds: nextReserves,
    });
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

  // Lista completa agrupada em 3 seções fixas: Titulares, Reservas e Fora da lista
  // Ordenação fixa dentro de cada seção: GOL, ZAG, LAT, VOL, MEI, ATA -> maior OVR primeiro
  const squadSections = useMemo(() => {
    const titulares: Player[] = [];
    const reservas: Player[] = [];
    const fora: Player[] = [];

    for (const p of players) {
      if (starterSet.has(p.id)) titulares.push(p);
      else if (benchSet.has(p.id)) reservas.push(p);
      else fora.push(p);
    }

    titulares.sort(compareSquadPlayersFixed);
    reservas.sort(compareSquadPlayersFixed);
    fora.sort(compareSquadPlayersFixed);

    return [
      { id: 'titulares' as const, title: 'Titulares', badgeLabel: 'Titular', items: titulares },
      { id: 'reservas' as const, title: 'Reservas', badgeLabel: 'Reserva', items: reservas },
      { id: 'fora' as const, title: 'Fora da lista', badgeLabel: 'Fora', items: fora },
    ];
  }, [players, starterSet, benchSet]);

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

  const firstUrgentIssue = urgentStarterIssues[0] ?? null;
  const injuredCount = squadMedicalAndSuspensions.injured.length;
  const suspendedCount = squadMedicalAndSuspensions.suspended.length;

  const scrollToPositionQuickJump = (posTag: string) => {
    const target = document.querySelector<HTMLElement>(`[data-squad-pos="${posTag}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Fileira única de 3 botões de largura igual acima do campinho (ícone à ESQUERDA na mesma linha) */}
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setMedicalOpen(true)}
          aria-label={
            injuredCount > 0
              ? `Departamento Médico: ${injuredCount} ${injuredCount === 1 ? 'jogador lesionado' : 'jogadores lesionados'}`
              : 'Departamento Médico: nenhum lesionado'
          }
          className={`relative min-h-[46px] px-1.5 sm:px-3 py-2 rounded-xl border flex flex-row items-center justify-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold leading-none transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
            injuredCount > 0
              ? 'bg-rose-950/35 hover:bg-rose-950/50 border-rose-500/45 text-rose-100'
              : 'bg-[#121824] hover:bg-slate-800/80 border-slate-800 text-slate-300'
          }`}
        >
          <HeartPulse
            className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
              injuredCount > 0 ? 'text-rose-400' : 'text-slate-400'
            }`}
            aria-hidden="true"
          />
          <span className="whitespace-nowrap">Médico</span>
          {injuredCount > 0 && (
            <span className="absolute -top-1.5 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white font-mono text-[10px] font-bold flex items-center justify-center shadow ring-2 ring-[#0B0F17]">
              {injuredCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSuspensionsOpen(true)}
          aria-label={
            suspendedCount > 0
              ? `Suspensões: ${suspendedCount} ${suspendedCount === 1 ? 'jogador suspenso' : 'jogadores suspensos'}`
              : 'Suspensões: nenhum suspenso'
          }
          className={`relative min-h-[46px] px-1.5 sm:px-3 py-2 rounded-xl border flex flex-row items-center justify-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold leading-none transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
            suspendedCount > 0
              ? 'bg-amber-950/30 hover:bg-amber-950/45 border-amber-500/45 text-amber-100'
              : 'bg-[#121824] hover:bg-slate-800/80 border-slate-800 text-slate-300'
          }`}
        >
          <SuspensionCardIcon
            className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
              suspendedCount > 0 ? 'text-amber-400' : 'text-slate-400'
            }`}
          />
          <span className="whitespace-nowrap">Suspensão</span>
          {suspendedCount > 0 && (
            <span className="absolute -top-1.5 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-slate-950 font-mono text-[10px] font-bold flex items-center justify-center shadow ring-2 ring-[#0B0F17]">
              {suspendedCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={handleAutoPick}
          aria-label="Auto-Escalar titulares e reservas"
          className="min-h-[46px] px-1.5 sm:px-3 py-2 rounded-xl border border-slate-700/90 bg-[#121824] hover:bg-slate-800/80 text-slate-100 flex flex-row items-center justify-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold leading-none transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
        >
          <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">Auto-Escalar</span>
        </button>
      </div>

      {/* Faixa vermelha condicional SOMENTE quando há titular lesionado ou suspenso no próximo jogo */}
      {firstUrgentIssue && (
        <div className="rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs bg-rose-950/45 border-rose-500/55 text-rose-100">
          <button
            type="button"
            onClick={() => {
              if (firstUrgentIssue.kind === 'injured') setMedicalOpen(true);
              else setSuspensionsOpen(true);
            }}
            className="flex items-center gap-2 min-w-0 flex-1 text-left min-h-[34px] cursor-pointer"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" aria-hidden="true" />
            <span className="truncate font-semibold">
              {firstUrgentIssue.reason}
              {urgentStarterIssues.length > 1 ? ` (+${urgentStarterIssues.length - 1})` : ''}
            </span>
          </button>

          {firstUrgentIssue.replacement ? (
            <button
              type="button"
              onClick={() =>
                handleReplaceSingleStarter(
                  firstUrgentIssue.player,
                  firstUrgentIssue.replacement!
                )
              }
              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Trocar p/ {firstUrgentIssue.replacement.nome.split(' ')[0]}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (firstUrgentIssue.kind === 'injured') setMedicalOpen(true);
                else setSuspensionsOpen(true);
              }}
              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-rose-200 hover:text-white shrink-0 cursor-pointer"
            >
              <span>{firstUrgentIssue.kind === 'injured' ? 'Ver DM' : 'Ver lista'}</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Aviso condicional SOMENTE quando falta completar titulares ou reservas */}
      {missingSlotsText && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="truncate font-medium">{missingSlotsText}</span>
          </div>
          <button
            type="button"
            onClick={handleAutoPick}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-amber-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Completar
          </button>
        </div>
      )}

      {/* Conteúdo principal: Campinho com selo de formação clicável + Lista agrupada */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <section className="xl:col-span-6 xl:sticky xl:top-20 bg-[#121824] border border-slate-800 rounded-2xl p-2 sm:p-3">
          <div className="relative w-full aspect-[3/3.9] sm:aspect-[4/4.4] min-h-[365px] rounded-xl overflow-hidden border border-emerald-900/60 bg-[#0C261D]">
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
              <rect
                x="4"
                y="4"
                width="92"
                height="117"
                fill="none"
                stroke="#34D399"
                strokeOpacity="0.28"
                strokeWidth="0.6"
              />
              <line
                x1="4"
                y1="62.5"
                x2="96"
                y2="62.5"
                stroke="#34D399"
                strokeOpacity="0.28"
                strokeWidth="0.6"
              />
              <circle
                cx="50"
                cy="62.5"
                r="11"
                fill="none"
                stroke="#34D399"
                strokeOpacity="0.28"
                strokeWidth="0.6"
              />
              <circle cx="50" cy="62.5" r="0.9" fill="#34D399" fillOpacity="0.4" />
              <rect
                x="24"
                y="4"
                width="52"
                height="17"
                fill="none"
                stroke="#34D399"
                strokeOpacity="0.28"
                strokeWidth="0.6"
              />
              <rect
                x="37"
                y="4"
                width="26"
                height="6"
                fill="none"
                stroke="#34D399"
                strokeOpacity="0.28"
                strokeWidth="0.6"
              />
              <rect
                x="24"
                y="104"
                width="52"
                height="17"
                fill="none"
                stroke="#34D399"
                strokeOpacity="0.28"
                strokeWidth="0.6"
              />
              <rect
                x="37"
                y="115"
                width="26"
                height="6"
                fill="none"
                stroke="#34D399"
                strokeOpacity="0.28"
                strokeWidth="0.6"
              />
            </svg>

            {/* Selos dentro do gramado: Formação (abre modal de tática) e Força */}
            <div className="absolute inset-x-2.5 top-2 z-20 flex items-center justify-between gap-2 pointer-events-none">
              <button
                type="button"
                onClick={() => setTacticsOpen(true)}
                aria-label={`Formação ${club.tatica.formacao}. Toque para abrir tática`}
                className="pointer-events-auto min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#08131A]/85 hover:bg-[#0D1E28] backdrop-blur-sm border border-emerald-400/40 text-emerald-300 font-mono text-xs font-bold shadow-md transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-300"
              >
                <span>{club.tatica.formacao}</span>
                <SlidersHorizontal className="w-3 h-3 text-emerald-400/80" aria-hidden="true" />
              </button>

              <div
                aria-label={`Força dos titulares: ${summary.mediaTitulares.toFixed(1)}`}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#08131A]/85 backdrop-blur-sm border border-slate-700/80 text-xs tabular-nums shadow-md"
              >
                <span className="text-slate-300 font-medium">Força</span>
                <strong className="font-mono font-bold text-white">
                  {summary.mediaTitulares.toFixed(1)}
                </strong>
              </div>
            </div>

            {/* Camisetas dos 11 titulares */}
            <div className="absolute inset-x-0 top-10 bottom-1">
              {pitchAssignments.map(({ slot, player }, idx) => {
                const isInjured = Boolean(player && player.lesionadoRodadas > 0);
                const isSuspendedNext = Boolean(
                  player && isPlayerSuspendedForCompetition(player, nextCompetitionId)
                );
                const isTired = Boolean(player && player.atributos.energia < 68);
                const isCaptain = Boolean(player && club.tatica.capitaoId === player.id);
                const shortName = player ? formatPitchPlayerName(player.nome) : slot.label;

                return (
                  <button
                    key={`${slot.label}-${idx}`}
                    type="button"
                    title={
                      player
                        ? `Trocar ${player.nome} (${getDisplayPositionTag(player)}) · OVR ${player.overall} · Energia ${player.atributos.energia}%`
                        : `${slot.label} · Vaga livre`
                    }
                    aria-label={
                      player
                        ? `Trocar titular ${player.nome}, ${getDisplayPositionTag(player)}, OVR ${player.overall}`
                        : `Vaga livre ${slot.label}`
                    }
                    onClick={() => {
                      if (player) setSwapTargetPlayerId(player.id);
                    }}
                    style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 rounded-lg z-10 hover:z-30"
                  >
                    <div className="relative flex items-center justify-center">
                      {player ? (
                        <div
                          className={`rounded-lg p-0.5 transition-transform group-hover:scale-110 ${
                            isInjured || isSuspendedNext
                              ? 'ring-2 ring-rose-500/85 bg-rose-950/50'
                              : isTired
                                ? 'ring-1 ring-amber-400/70'
                                : ''
                          }`}
                        >
                          <PlayerJersey player={player} club={club} size="sm" />
                        </div>
                      ) : (
                        <div className="w-8 h-8 rounded-full flex items-center justify-center font-mono text-xs font-bold border-2 border-dashed border-slate-600 bg-slate-900/70 text-slate-500">
                          —
                        </div>
                      )}
                      {player && (
                        <span className="absolute -bottom-1 -right-1.5 px-1 py-px rounded bg-[#0B0F17]/95 border border-slate-700/90 text-[8.5px] font-mono font-bold tabular-nums text-emerald-300 leading-none shadow">
                          {player.overall}
                        </span>
                      )}
                      {(isInjured || isSuspendedNext) && (
                        <span className="absolute -top-1.5 -right-2 px-1 py-px rounded bg-rose-600 text-[8px] font-mono font-bold text-white leading-none shadow">
                          {isInjured ? 'LES' : 'SUS'}
                        </span>
                      )}
                    </div>
                    <span className="mt-1 px-1.5 py-[2px] rounded bg-[#0B0F17]/92 border border-slate-700/60 text-[9.5px] sm:text-[10px] font-semibold text-slate-100 leading-tight whitespace-nowrap max-w-[88px] sm:max-w-[98px] truncate shadow-sm">
                      {shortName}
                      {isCaptain ? ' (C)' : ''}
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
          </div>
        </section>

        {/* Lista completa agrupada: Titulares / Reservas / Fora da lista */}
        <section className="xl:col-span-6 bg-[#121824] border border-slate-800 rounded-2xl overflow-hidden">
          {players.length > 40 && (
            <div className="px-3 py-2 border-b border-slate-800/80 bg-[#0E131E] flex items-center justify-between gap-1 text-[10px] font-mono">
              <span className="text-slate-500 uppercase tracking-wider">Ir para:</span>
              <div className="flex items-center gap-1">
                {(['GOL', 'ZAG', 'LAT', 'VOL', 'MEI', 'ATA'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => scrollToPositionQuickJump(pos)}
                    className="px-1.5 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 font-bold cursor-pointer"
                  >
                    {pos}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="divide-y divide-slate-800/70">
            {squadSections.map((section) => {
              if (section.items.length === 0) return null;
              return (
                <div key={section.id}>
                  <div className="px-3.5 py-2 bg-[#0E131E]/90 border-b border-slate-800/70 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <span>{section.title}</span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {section.items.length}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-800/50">
                    {section.items.map((player) => {
                      const isStarter = section.id === 'titulares';
                      const isReserve = section.id === 'reservas';
                      const isCaptain = club.tatica.capitaoId === player.id;
                      const isInjured = player.lesionadoRodadas > 0;
                      const activeSusps = getActiveSuspensions(player, competitions);
                      const isSuspendedNext = isPlayerSuspendedForCompetition(
                        player,
                        nextCompetitionId
                      );
                      const hasOtherCompSusp = !isSuspendedNext && activeSusps.length > 0;
                      const isExhausted = player.atributos.energia < 45;
                      const isTired = player.atributos.energia < 65;
                      const posTag = getDisplayPositionTag(player);

                      const badgeClass = isStarter
                        ? 'bg-emerald-500 text-slate-950'
                        : isReserve
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          : 'bg-slate-800 text-slate-400 border border-slate-700/70';

                      return (
                        <button
                          key={player.id}
                          type="button"
                          data-squad-pos={posTag}
                          onClick={() => setSwapTargetPlayerId(player.id)}
                          className={`w-full min-h-[50px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                            isInjured || (isStarter && isSuspendedNext)
                              ? 'bg-rose-950/20 hover:bg-rose-950/35'
                              : 'hover:bg-slate-800/45'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span
                              className={`w-[54px] text-center py-0.5 rounded text-[10px] font-mono font-bold shrink-0 leading-tight ${badgeClass}`}
                            >
                              {section.badgeLabel}
                            </span>
                            <span
                              className={`w-8 font-mono text-[11px] font-bold shrink-0 ${getPositionTextColor(
                                player.posicao
                              )}`}
                            >
                              {posTag}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="text-xs font-semibold text-slate-100 truncate">
                                  {player.nome}
                                </span>
                                {isCaptain && (
                                  <span className="font-mono text-[10.5px] font-bold text-amber-400 shrink-0">
                                    (C)
                                  </span>
                                )}
                              </div>

                              {isInjured && (
                                <div className="text-[10.5px] font-medium text-rose-400 truncate mt-0.5">
                                  DM{' '}
                                  {player.lesaoGravidade === 'GRAVE'
                                    ? 'Grave'
                                    : player.lesaoGravidade === 'MODERADA'
                                      ? 'Mod.'
                                      : 'Leve'}{' '}
                                  ({player.lesionadoRodadas}j)
                                </div>
                              )}
                              {!isInjured && isSuspendedNext && (
                                <div className="text-[10.5px] font-medium text-rose-400 truncate mt-0.5">
                                  Susp.{' '}
                                  {getSuspensionRoundsForCompetition(player, nextCompetitionId)}j
                                  {nextCompShortName ? ` ${nextCompShortName}` : ''} · fora próx.
                                  jogo
                                </div>
                              )}
                              {!isInjured && hasOtherCompSusp && (
                                <div className="text-[10.5px] font-medium text-amber-400 truncate mt-0.5">
                                  Susp.{' '}
                                  {activeSusps
                                    .map((s) => `${s.jogos}j ${s.compNomeCurto}`)
                                    .join(', ')}{' '}
                                  · liberado
                                </div>
                              )}
                              {!isInjured && !isSuspendedNext && !hasOtherCompSusp && isExhausted && (
                                <div className="text-[10.5px] font-medium text-rose-400 truncate mt-0.5">
                                  Exausto
                                </div>
                              )}
                              {!isInjured &&
                                !isSuspendedNext &&
                                !hasOtherCompSusp &&
                                !isExhausted &&
                                isTired && (
                                  <div className="text-[10.5px] font-medium text-amber-400 truncate mt-0.5">
                                    Cansado
                                  </div>
                                )}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                            <span
                              className={`text-xs sm:text-sm font-bold w-6 text-right ${getOverallTextColor(
                                player.overall
                              )}`}
                            >
                              {player.overall}
                            </span>
                            <span
                              className={`text-xs font-semibold w-9 text-right ${
                                isExhausted
                                  ? 'text-rose-400'
                                  : isTired
                                    ? 'text-amber-400'
                                    : 'text-sky-400'
                              }`}
                            >
                              {player.atributos.energia}%
                            </span>
                            <ArrowLeftRight
                              className="w-3.5 h-3.5 text-slate-600 shrink-0"
                              aria-hidden="true"
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Barra temporária de Desfazer (aparece apenas após Auto-Escalar, troca ou aplicação de tática salva) */}
      {undoSnapshot && (
        <div
          className={`fixed inset-x-3 z-30 transition-all duration-300 ease-out md:inset-x-auto md:right-6 md:w-96 ${
            mobileDockVisible
              ? 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:bottom-5'
              : 'bottom-[calc(0.75rem+env(safe-area-inset-bottom))] md:bottom-5'
          }`}
        >
          <div
            role="status"
            aria-live="polite"
            className="max-w-md mx-auto rounded-xl bg-[#162033]/96 backdrop-blur-md border border-emerald-500/45 px-3 py-2 flex items-center justify-between gap-2 text-xs shadow-xl"
          >
            <span className="text-slate-100 truncate">{undoSnapshot.label}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleUndo}
                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-emerald-300 font-semibold text-xs cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                Desfazer
              </button>
              <button
                type="button"
                onClick={() => setUndoSnapshot(null)}
                aria-label="Fechar desfazer"
                className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Folhas deslizantes e modais */}
      <TacticsDrawerSheet
        open={tacticsOpen}
        club={club}
        players={players}
        nextCompetitionId={nextCompetitionId}
        hasStartersToRest={hasStartersToRest}
        isAdmin={isAdmin}
        isCustomSquad={isCustomSquad}
        onUpdateTactics={onUpdateTactics}
        onSaveToSlot={handleSaveToSlot}
        onRenameSlot={handleRenameSlot}
        onApplySlot={handleApplySlot}
        onRestTiredStarters={handleRestTiredStarters}
        onExportSquad={handleExportSquad}
        onOpenSquadImport={onOpenSquadImport}
        onClose={() => setTacticsOpen(false)}
      />

      <MedicalOnlySheet
        open={medicalOpen}
        injured={squadMedicalAndSuspensions.injured}
        injuredStarterIssues={injuredStarterIssues}
        onSelectPlayer={(playerId) => setDetailsPlayerId(playerId)}
        onReplaceStarter={handleReplaceSingleStarter}
        onReplaceAllInjured={() => handleReplaceStarterIssuesByKind('injured')}
        onClose={() => setMedicalOpen(false)}
      />

      <SuspensionsOnlySheet
        open={suspensionsOpen}
        suspended={squadMedicalAndSuspensions.suspended}
        suspendedStarterIssues={suspendedStarterIssues}
        competitions={competitions}
        nextCompetitionId={nextCompetitionId}
        onSelectPlayer={(playerId) => setDetailsPlayerId(playerId)}
        onReplaceStarter={handleReplaceSingleStarter}
        onReplaceAllSuspended={() => handleReplaceStarterIssuesByKind('suspended')}
        onClose={() => setSuspensionsOpen(false)}
      />

      <PlayerSwapSheet
        open={Boolean(swapTargetPlayer)}
        targetPlayer={swapTargetPlayer}
        club={club}
        players={players}
        titularesIds={titularesIds}
        reservasIds={reservasIds}
        competitions={competitions}
        nextCompetitionId={nextCompetitionId}
        nextCompShortName={nextCompShortName}
        onConfirmSwap={handleConfirmSwap}
        onOpenPlayerDetails={(player) => setDetailsPlayerId(player.id)}
        onClose={() => setSwapTargetPlayerId(null)}
      />

      <PlayerDetailsSheet
        player={detailsPlayer}
        club={club}
        competitions={competitions}
        onOpenSwap={(player) => setSwapTargetPlayerId(player.id)}
        onSetCaptain={(playerId) => onUpdateTactics({ ...club.tatica, capitaoId: playerId })}
        onToggleTransferList={onToggleTransferList}
        onClose={() => setDetailsPlayerId(null)}
      />
    </div>
  );
}
