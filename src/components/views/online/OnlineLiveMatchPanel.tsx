import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Clock,
  Flame,
  Loader2,
  Shield,
  Sliders,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import {
  Club,
  FormationId,
  MatchEvent,
  Mentality,
  PassingStyle,
  Player,
  PressingStyle,
} from '../../../types';
import {
  ONLINE_REACTIONS,
  OnlineClubSnapshot,
  OnlineLiveTeamView,
  OnlineReactionBroadcast,
  OnlineReactionId,
  OnlineRoomView,
} from '../../../types/online';
import { FORMATION_SLOTS } from '../../../engine/squadGenerator';
import { ClubBadge } from '../../ClubBadge';
import { PlayerJersey } from '../../PlayerJersey';

const FORMATIONS: FormationId[] = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2', '4-1-4-1', '5-3-2'];
const MENTALITIES: Mentality[] = ['Retranca', 'Equilibrado', 'Ofensivo'];
const PASSING_STYLES: PassingStyle[] = ['Curto', 'Misto', 'Longo'];
const PRESSING_STYLES: PressingStyle[] = ['Leve', 'Normal', 'Pressão Alta'];

type MatchTab = 'campo' | 'lances' | 'tatica';

interface OnlineLiveMatchPanelProps {
  room: OnlineRoomView;
  serverOffsetMs: number;
  connectionStatus: 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  lastReaction: OnlineReactionBroadcast | null;
  onSendTactics: (
    patch: Partial<{
      formacao: FormationId;
      mentalidade: Mentality;
      estiloPasse: PassingStyle;
      marcacao: PressingStyle;
    }>
  ) => void;
  onSendSub: (outPlayerId: string, inPlayerId: string) => void;
  onHalftimeReady: () => void;
  onSendReaction: (reactionId: OnlineReactionId) => void;
}

function snapToClub(snap: OnlineClubSnapshot): Club {
  return {
    id: snap.id,
    nome: snap.nome,
    nomeCompleto: snap.nomeCompleto ?? snap.nome,
    sigla: snap.sigla,
    cidade: '',
    estado: '',
    divisao: snap.divisao,
    estadio: snap.estadio,
    capacidade: snap.capacidadeEstadio,
    reputacao: snap.reputacao,
    orcamentoInicial: 0,
    orcamentoAtual: 0,
    expectativaDiretoria: '',
    corPrimaria: snap.corPrimaria,
    corSecundaria: snap.corSecundaria,
    corTerciaria: snap.corTerciaria,
    padraoEscudo: snap.padraoEscudo,
    padraoCamisa: snap.padraoCamisa,
    logoUrl: snap.logoUrl,
    tatica: {
      formacao: '4-3-3',
      mentalidade: 'Equilibrado',
      estiloPasse: 'Misto',
      marcacao: 'Normal',
      titularesIds: [],
      reservasIds: [],
    },
  };
}

function shortSurname(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 1) return parts[0] ?? '';
  return parts[parts.length - 1];
}

function formatSeconds(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function positionEnergyColor(energy: number): string {
  if (energy >= 70) return 'bg-emerald-500';
  if (energy >= 45) return 'bg-amber-400';
  return 'bg-rose-500';
}

function eventBadgeStyle(event: MatchEvent): { label: string; tone: string } {
  switch (event.tipo) {
    case 'GOL':
    case 'GOL_PENALTI':
    case 'GOL_CONTRA':
      return { label: 'GOL', tone: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
    case 'CARTAO_AMARELO':
      return { label: 'AMA', tone: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
    case 'CARTAO_VERMELHO':
      return { label: 'VER', tone: 'bg-rose-500/20 text-rose-300 border-rose-500/40' };
    case 'SUBSTITUICAO':
      return { label: 'SUB', tone: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
    case 'LESAO':
      return { label: 'LES', tone: 'bg-orange-500/20 text-orange-300 border-orange-500/40' };
    case 'DEFESA_DIFICIL':
      return { label: 'DEF', tone: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' };
    case 'LANCE':
      return { label: 'PER', tone: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' };
    case 'TATICA':
      return { label: 'TAT', tone: 'bg-violet-500/15 text-violet-300 border-violet-500/30' };
    default:
      return { label: 'INF', tone: 'bg-slate-800 text-slate-300 border-slate-700' };
  }
}

function mapTeamToPitchSlots(
  team: OnlineLiveTeamView,
  playersById: Record<string, Player>,
  isTopHalf: boolean
): Array<{ player: Player; x: number; y: number }> {
  const slots = FORMATION_SLOTS[team.tatica.formacao] ?? FORMATION_SLOTS['4-3-3'];
  const activePlayers = team.onPitchIds
    .map((id) => playersById[id])
    .filter((p): p is Player => Boolean(p));

  return activePlayers.map((player, idx) => {
    const slot = slots[idx] ?? { x: 50, y: 50 };
    // Base FORMATION_SLOTS: y=91 é o goleiro embaixo, y=12 é o ataque em cima.
    // Metade inferior (Mandante): y vai de 92 (GOL) até 55 (ATA).
    // Metade superior (Visitante): espelha verticalmente e horizontalmente, y vai de 8 (GOL) até 45 (ATA).
    const normalizedY = (slot.y - 10) / 82; // 0 (ataque) .. 1 (goleiro)
    const clamped = Math.max(0, Math.min(1, normalizedY));
    const y = isTopHalf ? 8 + (1 - clamped) * 37 : 55 + clamped * 37;
    const x = isTopHalf ? 100 - slot.x : slot.x;
    return { player, x, y };
  });
}

export function OnlineLiveMatchPanel({
  room,
  serverOffsetMs,
  connectionStatus,
  lastReaction,
  onSendTactics,
  onSendSub,
  onHalftimeReady,
  onSendReaction,
}: OnlineLiveMatchPanelProps) {
  const match = room.match;
  const [activeTab, setActiveTab] = useState<MatchTab>('campo');
  const [selectedOutId, setSelectedOutId] = useState<string | null>(null);
  const [selectedInId, setSelectedInId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reactionCooldown, setReactionCooldown] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  const mySide = room.yourSide;
  const oppSide = mySide === 'home' ? 'away' : 'home';
  const myParticipant = mySide === 'home' ? room.host : room.guest;
  const oppParticipant = oppSide === 'home' ? room.host : room.guest;

  const myTeam = match && mySide ? (mySide === 'home' ? match.home : match.away) : null;

  // Limpa seleção de substituição se o jogador já saiu ou entrou
  useEffect(() => {
    if (!myTeam) return;
    if (selectedOutId && !myTeam.onPitchIds.includes(selectedOutId)) {
      setSelectedOutId(null);
    }
    if (selectedInId && !myTeam.benchIds.includes(selectedInId)) {
      setSelectedInId(null);
    }
  }, [myTeam, selectedOutId, selectedInId]);

  const homePitchNodes = useMemo(
    () => (match ? mapTeamToPitchSlots(match.home, match.playersById, false) : []),
    [match]
  );
  const awayPitchNodes = useMemo(
    () => (match ? mapTeamToPitchSlots(match.away, match.playersById, true) : []),
    [match]
  );

  if (!match) return null;

  const serverNow = nowMs + serverOffsetMs;
  const halftimeRemainingMs =
    match.status === 'halftime' && match.halftimeEndsAtMs
      ? Math.max(0, match.halftimeEndsAtMs - serverNow)
      : 0;

  const oppAbandonRemainingMs =
    oppParticipant?.abandonDeadlineAt
      ? Math.max(0, new Date(oppParticipant.abandonDeadlineAt).getTime() - serverNow)
      : null;

  const isHalftime = match.status === 'halftime';
  const subsRemaining = myTeam ? Math.max(0, 5 - myTeam.substitutionsUsed) : 0;
  const windowsRemaining = myTeam ? Math.max(0, 3 - myTeam.subWindowsUsed) : 0;
  const canSubNow = Boolean(
    myTeam &&
      subsRemaining > 0 &&
      (isHalftime ||
        windowsRemaining > 0 ||
        myTeam.lastSubWindowMinute === match.minuto)
  );

  const reversedEvents = [...match.eventos].reverse();
  const latestEvent = reversedEvents[0] ?? null;

  const awayKitStyle = match.away.kitOverride
    ? { ...match.away.club, ...match.away.kitOverride }
    : match.away.club;

  const handleConfirmSub = () => {
    if (!selectedOutId || !selectedInId || !canSubNow) return;
    onSendSub(selectedOutId, selectedInId);
    setSelectedOutId(null);
    setSelectedInId(null);
  };

  const handleReactionClick = (id: OnlineReactionId) => {
    if (reactionCooldown) return;
    onSendReaction(id);
    setReactionCooldown(true);
    setTimeout(() => setReactionCooldown(false), 1400);
  };

  const myOnPitchPlayers = (myTeam?.onPitchIds ?? [])
    .map((id) => match.playersById[id])
    .filter((p): p is Player => Boolean(p));

  const myBenchPlayers = (myTeam?.benchIds ?? [])
    .map((id) => match.playersById[id])
    .filter((p): p is Player => Boolean(p));

  return (
    <div className="space-y-3 pb-8">
      {/* Placar Broadcast */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950 p-3.5 shadow-lg">
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="truncate font-medium text-slate-300">{match.estadio}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-300">
              {isHalftime ? 'Intervalo' : 'Ao Vivo'}
            </span>
            <span className="font-mono text-xs font-extrabold text-white">
              {isHalftime ? "45'" : `${match.minuto}'`}
            </span>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {/* Mandante */}
          <div className="flex min-w-0 flex-col items-center text-center">
            <ClubBadge club={snapToClub(match.home.club)} size="sm" />
            <p className="mt-1 text-xs font-bold leading-tight text-white">
              {match.home.clubNome}
            </p>
            <p className="text-[10px] leading-tight text-slate-400">
              {room.host.managerName}
              {mySide === 'home' ? ' (Você)' : ''}
            </p>
          </div>

          {/* Placar Central */}
          <div className="flex flex-col items-center px-2">
            <div className="flex items-center gap-2 font-mono text-3xl font-black tracking-tight text-white">
              <span>{match.homeGols}</span>
              <span className="text-lg text-slate-500">×</span>
              <span>{match.awayGols}</span>
            </div>
            <div className="mt-1 text-[10px] font-semibold text-slate-400">
              {match.home.tatica.formacao} · {match.away.tatica.formacao}
            </div>
          </div>

          {/* Visitante */}
          <div className="flex min-w-0 flex-col items-center text-center">
            <ClubBadge club={snapToClub(match.away.club)} size="sm" />
            <p className="mt-1 text-xs font-bold leading-tight text-white">
              {match.away.clubNome}
            </p>
            <p className="text-[10px] leading-tight text-slate-400">
              {room.guest?.managerName ?? 'Visitante'}
              {mySide === 'away' ? ' (Você)' : ''}
            </p>
          </div>
        </div>

        {/* Reação flutuante */}
        {lastReaction && (
          <div className="mt-2.5 flex justify-center">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-200 animate-pulse">
              <span>{lastReaction.emoji}</span>
              <span>{lastReaction.managerName}:</span>
              <span className="text-white">{lastReaction.label}</span>
            </div>
          </div>
        )}
      </div>

      {/* Aviso de Reconexão Local */}
      {connectionStatus === 'reconnecting' && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span>Reconectando ao servidor da partida... a IA segura seu time enquanto você volta.</span>
        </div>
      )}

      {/* Aviso de Oponente Desconectado + IA no Controle */}
      {oppParticipant && (!oppParticipant.connected || oppParticipant.aiTakeover) && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2.5 text-xs text-amber-100">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-amber-200">Oponente desconectado</p>
            <p className="mt-0.5 leading-snug text-amber-100/90">
              A IA assumiu {oppParticipant.club?.nome ?? 'o time adversário'} temporariamente.
              {oppAbandonRemainingMs !== null && (
                <>
                  {' '}
                  Se não retornar em{' '}
                  <span className="font-mono font-bold text-white">
                    {formatSeconds(oppAbandonRemainingMs)}
                  </span>
                  , a vitória será sua por abandono.
                </>
              )}
            </p>
          </div>
        </div>
      )}

      {/* Banner de Intervalo com Contador do Servidor */}
      {isHalftime && (
        <div className="rounded-2xl border border-sky-500/40 bg-sky-500/10 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-white">Intervalo — Ajuste Tático Livre</p>
              <p className="text-xs text-sky-200/90">
                Substituições no intervalo não gastam janela. Retorno em{' '}
                <span className="font-mono font-bold text-white">
                  {formatSeconds(halftimeRemainingMs)}
                </span>
                .
              </p>
            </div>
            <button
              type="button"
              onClick={onHalftimeReady}
              disabled={Boolean(myParticipant?.halftimeReady)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400"
            >
              <Check className="h-3.5 w-3.5" />
              {myParticipant?.halftimeReady ? 'Pronto · Aguardando' : 'Pronto p/ 2º Tempo'}
            </button>
          </div>
        </div>
      )}

      {/* Barra de Reações Rápidas (sem chat livre) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 p-2">
        {ONLINE_REACTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={reactionCooldown}
            onClick={() => handleReactionClick(item.id)}
            className="flex-1 min-w-[62px] rounded-lg border border-slate-700/80 bg-slate-950/70 px-2 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-500/50 hover:text-white active:scale-95 disabled:opacity-50"
          >
            <span className="mr-1">{item.emoji}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {/* Abas da Partida (3 botões de largura igual, sem corte em 360px) */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-800 bg-slate-900/80 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('campo')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
            activeTab === 'campo'
              ? 'bg-emerald-500 text-slate-950'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Shield className="h-3.5 w-3.5 shrink-0" />
          <span>Campo</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('lances')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
            activeTab === 'lances'
              ? 'bg-emerald-500 text-slate-950'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Flame className="h-3.5 w-3.5 shrink-0" />
          <span>Lances</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('tatica')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
            activeTab === 'tatica'
              ? 'bg-emerald-500 text-slate-950'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Sliders className="h-3.5 w-3.5 shrink-0" />
          <span>Tática</span>
        </button>
      </div>

      {/* ABA 1: CAMPO 2D */}
      {activeTab === 'campo' && (
        <div className="space-y-2.5">
          {match.away.kitOverride && (
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-[11px] text-slate-300">
              <span>Uniforme alternativo aplicado para {match.away.clubNome}</span>
              <span
                className="inline-block h-3.5 w-3.5 rounded-full border border-white/40"
                style={{ backgroundColor: match.away.kitOverride.corPrimaria }}
              />
            </div>
          )}

          {/* Gramado Vertical */}
          <div className="relative mx-auto aspect-[3/4] max-h-[520px] w-full overflow-hidden rounded-2xl border border-emerald-900/80 bg-gradient-to-b from-emerald-950 via-emerald-900 to-emerald-950 shadow-inner">
            {/* Faixas do gramado */}
            <div
              className="pointer-events-none absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(180deg, rgba(255,255,255,0.14) 0px, rgba(255,255,255,0.14) 28px, transparent 28px, transparent 56px)',
              }}
            />

            {/* Marcações do campo */}
            <div className="pointer-events-none absolute inset-3 rounded-lg border border-white/25" />
            <div className="pointer-events-none absolute left-3 right-3 top-1/2 border-t border-white/25" />
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25" />
            <div className="pointer-events-none absolute left-1/2 top-3 h-12 w-32 -translate-x-1/2 border-b border-l border-r border-white/25" />
            <div className="pointer-events-none absolute bottom-3 left-1/2 h-12 w-32 -translate-x-1/2 border-l border-r border-t border-white/25" />

            {/* Rótulos discretos */}
            <div className="pointer-events-none absolute left-4 top-4 rounded bg-slate-950/65 px-2 py-0.5 text-[10px] font-bold text-slate-200">
              {match.away.clubSigla} ({match.away.tatica.formacao})
            </div>
            <div className="pointer-events-none absolute bottom-4 right-4 rounded bg-slate-950/65 px-2 py-0.5 text-[10px] font-bold text-slate-200">
              {match.home.clubSigla} ({match.home.tatica.formacao})
            </div>

            {/* Jogadores Visitante (metade superior) */}
            {awayPitchNodes.map(({ player, x, y }) => {
              const hasYellow = (match.away.yellowCards[player.id] ?? 0) > 0;
              const injured = Boolean(match.away.injuredIds[player.id]);
              return (
                <div
                  key={player.id}
                  style={{ left: `${x}%`, top: `${y}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
                >
                  <div className="relative">
                    <PlayerJersey player={player} club={awayKitStyle} size="xs" />
                    {hasYellow && (
                      <span className="absolute -right-1 -top-1 h-2.5 w-2 rounded-[2px] bg-amber-400 ring-1 ring-slate-950" />
                    )}
                    {injured && (
                      <span className="absolute -left-1 -top-1 flex h-3 w-3 items-center justify-center rounded-full bg-rose-500 text-[8px] font-black text-white">
                        +
                      </span>
                    )}
                  </div>
                  <span className="mt-0.5 max-w-[64px] truncate rounded bg-slate-950/80 px-1 text-[9px] font-semibold leading-tight text-slate-100">
                    {shortSurname(player.nome)}
                  </span>
                </div>
              );
            })}

            {/* Jogadores Mandante (metade inferior) */}
            {homePitchNodes.map(({ player, x, y }) => {
              const hasYellow = (match.home.yellowCards[player.id] ?? 0) > 0;
              const injured = Boolean(match.home.injuredIds[player.id]);
              return (
                <div
                  key={player.id}
                  style={{ left: `${x}%`, top: `${y}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
                >
                  <div className="relative">
                    <PlayerJersey player={player} club={match.home.club} size="xs" />
                    {hasYellow && (
                      <span className="absolute -right-1 -top-1 h-2.5 w-2 rounded-[2px] bg-amber-400 ring-1 ring-slate-950" />
                    )}
                    {injured && (
                      <span className="absolute -left-1 -top-1 flex h-3 w-3 items-center justify-center rounded-full bg-rose-500 text-[8px] font-black text-white">
                        +
                      </span>
                    )}
                  </div>
                  <span className="mt-0.5 max-w-[64px] truncate rounded bg-slate-950/80 px-1 text-[9px] font-semibold leading-tight text-slate-100">
                    {shortSurname(player.nome)}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Último Lance em Destaque */}
          {latestEvent && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-emerald-400">
                  {latestEvent.minuto}'
                </span>
                <span
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                    eventBadgeStyle(latestEvent).tone
                  }`}
                >
                  {eventBadgeStyle(latestEvent).label}
                </span>
                <p className="text-xs leading-snug text-slate-100">{latestEvent.descricao}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ABA 2: LANCES E ESTATÍSTICAS */}
      {activeTab === 'lances' && (
        <div className="space-y-3">
          {/* Estatísticas Compactas */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
              Estatísticas ao vivo
            </p>
            {[
              {
                label: 'Posse de bola',
                home: `${Math.round(match.stats.posseHome)}%`,
                away: `${Math.round(match.stats.posseAway)}%`,
                ratio: match.stats.posseHome,
              },
              {
                label: 'Finalizações',
                home: String(match.stats.finalizacoesHome),
                away: String(match.stats.finalizacoesAway),
                ratio:
                  match.stats.finalizacoesHome + match.stats.finalizacoesAway > 0
                    ? (match.stats.finalizacoesHome /
                        (match.stats.finalizacoesHome + match.stats.finalizacoesAway)) *
                      100
                    : 50,
              },
              {
                label: 'No gol',
                home: String(match.stats.chutesNoAlvoHome),
                away: String(match.stats.chutesNoAlvoAway),
                ratio:
                  match.stats.chutesNoAlvoHome + match.stats.chutesNoAlvoAway > 0
                    ? (match.stats.chutesNoAlvoHome /
                        (match.stats.chutesNoAlvoHome + match.stats.chutesNoAlvoAway)) *
                      100
                    : 50,
              },
              {
                label: 'Escanteios',
                home: String(match.stats.escanteiosHome),
                away: String(match.stats.escanteiosAway),
                ratio:
                  match.stats.escanteiosHome + match.stats.escanteiosAway > 0
                    ? (match.stats.escanteiosHome /
                        (match.stats.escanteiosHome + match.stats.escanteiosAway)) *
                      100
                    : 50,
              },
              {
                label: 'Faltas',
                home: String(match.stats.faltasHome),
                away: String(match.stats.faltasAway),
                ratio:
                  match.stats.faltasHome + match.stats.faltasAway > 0
                    ? (match.stats.faltasHome /
                        (match.stats.faltasHome + match.stats.faltasAway)) *
                      100
                    : 50,
              },
            ].map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold text-white">{row.home}</span>
                  <span className="text-[11px] text-slate-400">{row.label}</span>
                  <span className="font-mono font-bold text-white">{row.away}</span>
                </div>
                <div className="flex h-1.5 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="bg-emerald-500 transition-all"
                    style={{ width: `${Math.max(5, Math.min(95, row.ratio))}%` }}
                  />
                  <div className="flex-1 bg-sky-500/80" />
                </div>
              </div>
            ))}
          </div>

          {/* Lista de Eventos */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5">
            <p className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-400">
              Minuto a minuto ({reversedEvents.length})
            </p>
            <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
              {reversedEvents.map((ev, index) => {
                const style = eventBadgeStyle(ev);
                return (
                  <div
                    key={`${ev.minuto}-${ev.tipo}-${index}`}
                    className="flex items-start gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 px-2.5 py-2"
                  >
                    <span className="w-8 shrink-0 font-mono text-xs font-bold text-emerald-400">
                      {ev.minuto}'
                    </span>
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${style.tone}`}
                    >
                      {style.label}
                    </span>
                    <p className="min-w-0 flex-1 text-xs leading-snug text-slate-200">
                      {ev.descricao}
                    </p>
                  </div>
                );
              })}
              {reversedEvents.length === 0 && (
                <p className="py-4 text-center text-xs text-slate-400">
                  A partida acabou de começar...
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ABA 3: TÁTICA & SUBSTITUIÇÕES AO VIVO */}
      {activeTab === 'tatica' && myTeam && (
        <div className="space-y-3">
          {/* Ajustes Táticos */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-emerald-300">
                Tática em Tempo Real
              </p>
              <span className="flex items-center gap-1 text-[11px] text-slate-400">
                <Clock className="h-3 w-3" />
                Vale no próximo minuto
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-400">Formação</label>
              <div className="grid grid-cols-3 gap-1.5">
                {FORMATIONS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onSendTactics({ formacao: f })}
                    className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                      myTeam.tatica.formacao === f
                        ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-slate-950/70 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-400">Mentalidade</label>
              <div className="grid grid-cols-3 gap-1.5">
                {MENTALITIES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onSendTactics({ mentalidade: m })}
                    className={`rounded-lg border py-1.5 text-xs font-semibold transition ${
                      myTeam.tatica.mentalidade === m
                        ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-slate-950/70 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-400">Estilo de Passe</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {PASSING_STYLES.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onSendTactics({ estiloPasse: p })}
                      className={`rounded-lg border py-1.5 text-xs font-semibold transition ${
                        myTeam.tatica.estiloPasse === p
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-700 bg-slate-950/70 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-400">Marcação</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {PRESSING_STYLES.map((pr) => (
                    <button
                      key={pr}
                      type="button"
                      onClick={() => onSendTactics({ marcacao: pr })}
                      className={`rounded-lg border px-1 py-1.5 text-[11px] font-semibold transition ${
                        myTeam.tatica.marcacao === pr
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-700 bg-slate-950/70 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {pr === 'Pressão Alta' ? 'Alta' : pr}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Substituições Ao Vivo */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ArrowLeftRight className="h-4 w-4 text-emerald-400" />
                <p className="text-xs font-bold uppercase tracking-wide text-white">
                  Substituições
                </p>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-300">
                <span>
                  Trocas: <strong className="text-white">{myTeam.substitutionsUsed}/5</strong>
                </span>
                <span>·</span>
                <span>
                  Janelas: <strong className="text-white">{myTeam.subWindowsUsed}/3</strong>
                </span>
              </div>
            </div>

            {!canSubNow && (
              <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-slate-400">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  {subsRemaining === 0
                    ? 'Você já utilizou todas as 5 substituições.'
                    : 'Você já utilizou as 3 janelas com bola rolando.'}
                </span>
              </div>
            )}

            {/* Barra de Confirmação da Troca */}
            {canSubNow && (selectedOutId || selectedInId) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs">
                <div className="space-y-0.5">
                  <p className="text-slate-200">
                    <span className="font-bold text-rose-300">Sai:</span>{' '}
                    {selectedOutId ? match.playersById[selectedOutId]?.nome : 'Escolha em campo'}
                  </p>
                  <p className="text-slate-200">
                    <span className="font-bold text-emerald-300">Entra:</span>{' '}
                    {selectedInId ? match.playersById[selectedInId]?.nome : 'Escolha no banco'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!selectedOutId || !selectedInId}
                  onClick={handleConfirmSub}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Confirmar
                </button>
              </div>
            )}

            {/* Em Campo */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Em campo ({myOnPitchPlayers.length}) — toque quem sai
              </p>
              <div className="space-y-1">
                {myOnPitchPlayers.map((p) => {
                  const energy = Math.round(match.liveEnergy[p.id] ?? p.atributos.energia);
                  const isSelected = selectedOutId === p.id;
                  const injured = myTeam.injuredIds[p.id];
                  const yellows = myTeam.yellowCards[p.id] ?? 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!canSubNow}
                      onClick={() => setSelectedOutId(isSelected ? null : p.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition ${
                        isSelected
                          ? 'border-rose-400 bg-rose-500/15'
                          : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                      } disabled:opacity-60`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="w-8 shrink-0 rounded bg-slate-800 px-1 py-0.5 text-center text-[10px] font-bold text-slate-200">
                          {p.posicao}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-white">{p.nome}</p>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-800">
                              <div
                                className={`h-full ${positionEnergyColor(energy)}`}
                                style={{ width: `${Math.max(5, Math.min(100, energy))}%` }}
                              />
                            </div>
                            <span className="font-mono text-[10px] text-slate-400">{energy}%</span>
                            {yellows > 0 && (
                              <span className="inline-block h-2.5 w-2 rounded-[2px] bg-amber-400" />
                            )}
                            {injured && (
                              <span className="rounded bg-rose-500/20 px-1 text-[9px] font-bold text-rose-300">
                                LESÃO
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-extrabold text-emerald-300">
                        {p.overall}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Banco de Reservas */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Banco ({myBenchPlayers.length}) — toque quem entra
              </p>
              <div className="space-y-1">
                {myBenchPlayers.map((p) => {
                  const energy = Math.round(match.liveEnergy[p.id] ?? p.atributos.energia);
                  const isSelected = selectedInId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!canSubNow}
                      onClick={() => setSelectedInId(isSelected ? null : p.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition ${
                        isSelected
                          ? 'border-emerald-400 bg-emerald-500/15'
                          : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                      } disabled:opacity-60`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="w-8 shrink-0 rounded bg-slate-800 px-1 py-0.5 text-center text-[10px] font-bold text-slate-200">
                          {p.posicao}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-white">{p.nome}</p>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-800">
                              <div
                                className={`h-full ${positionEnergyColor(energy)}`}
                                style={{ width: `${Math.max(5, Math.min(100, energy))}%` }}
                              />
                            </div>
                            <span className="font-mono text-[10px] text-slate-400">{energy}%</span>
                          </div>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-extrabold text-sky-300">
                        {p.overall}
                      </span>
                    </button>
                  );
                })}
                {myBenchPlayers.length === 0 && (
                  <p className="py-2 text-center text-xs text-slate-400">
                    Sem reservas disponíveis.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
