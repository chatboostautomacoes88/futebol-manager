import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Globe,
  Link2,
  Loader2,
  Lock,
  ShieldCheck,
  Swords,
  Users,
  X,
} from 'lucide-react';
import {
  Club,
  FormationId,
  Mentality,
  PassingStyle,
  PressingStyle,
} from '../../../types';
import {
  ONLINE_SPEED_CONFIG,
  OnlineParticipantView,
  OnlineRoomView,
  OnlineTeamSnapshot,
} from '../../../types/online';
import { CloudCareerSummary } from '../../../services/cloudSync';
import { buildChallengeShareUrl } from '../../../services/onlineClient';
import { ClubBadge } from '../../ClubBadge';

const FORMATIONS: FormationId[] = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2', '4-1-4-1', '5-3-2'];
const MENTALITIES: Mentality[] = ['Retranca', 'Equilibrado', 'Ofensivo'];
const PASSING_STYLES: PassingStyle[] = ['Curto', 'Misto', 'Longo'];
const PRESSING_STYLES: PressingStyle[] = ['Leve', 'Normal', 'Pressão Alta'];

interface OnlineLobbyPanelProps {
  room: OnlineRoomView;
  serverOffsetMs: number;
  connectionStatus?: 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  selectedSnapshot: OnlineTeamSnapshot | null;
  availableCareers: CloudCareerSummary[];
  selectedCareerId: string;
  loadingCareer: boolean;
  actionBusy: boolean;
  onSelectCareer: (careerId: string) => void;
  onChangeDraftTactics: (
    patch: Partial<{
      formacao: FormationId;
      mentalidade: Mentality;
      estiloPasse: PassingStyle;
      marcacao: PressingStyle;
    }>
  ) => void;
  onToggleReady: (ready: boolean) => void;
  onCancelOrLeave: () => void;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function participantToBadgeClub(p: OnlineParticipantView | null): Club | null {
  if (!p?.club) return null;
  return {
    id: p.club.id,
    nome: p.club.nome,
    nomeCompleto: p.club.nomeCompleto ?? p.club.nome,
    sigla: p.club.sigla,
    cidade: '',
    estado: '',
    divisao: p.club.divisao,
    estadio: p.club.estadio,
    capacidade: p.club.capacidadeEstadio,
    reputacao: p.club.reputacao,
    orcamentoInicial: 0,
    orcamentoAtual: 0,
    expectativaDiretoria: '',
    corPrimaria: p.club.corPrimaria,
    corSecundaria: p.club.corSecundaria,
    corTerciaria: p.club.corTerciaria,
    padraoEscudo: p.club.padraoEscudo,
    padraoCamisa: p.club.padraoCamisa,
    logoUrl: p.club.logoUrl,
    tatica: {
      formacao: p.formation ?? '4-3-3',
      mentalidade: 'Equilibrado',
      estiloPasse: 'Misto',
      marcacao: 'Normal',
      titularesIds: [],
      reservasIds: [],
    },
  };
}

function getStatusBadge(p: OnlineParticipantView | null): { label: string; cls: string } {
  if (!p) {
    return {
      label: 'Aguardando oponente',
      cls: 'bg-slate-800/90 text-slate-300 border-slate-700',
    };
  }
  if (p.ready) {
    return {
      label: 'Pronto ✓',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    };
  }
  if (p.club) {
    return {
      label: 'Escolhendo tática',
      cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    };
  }
  return {
    label: 'Escolhendo time',
    cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  };
}

export function OnlineLobbyPanel({
  room,
  serverOffsetMs,
  connectionStatus,
  selectedSnapshot,
  availableCareers,
  selectedCareerId,
  loadingCareer,
  actionBusy,
  onSelectCareer,
  onChangeDraftTactics,
  onToggleReady,
  onCancelOrLeave,
}: OnlineLobbyPanelProps) {
  const [copiedMode, setCopiedMode] = useState<'code' | 'link' | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const serverNow = nowMs + serverOffsetMs;
  const remainingMs = Math.max(0, new Date(room.expiresAt).getTime() - serverNow);

  const me = room.yourSide === 'home' ? room.host : room.guest;
  const isReady = Boolean(me?.ready);
  const shareUrl = buildChallengeShareUrl(room.code);
  const speedMeta = ONLINE_SPEED_CONFIG[room.speedPreset];
  const isPublic = room.visibility === 'public';

  const handleCopy = async (mode: 'code' | 'link') => {
    const text = mode === 'code' ? room.code : shareUrl;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      // Fallback silencioso
    }
  };

  const hostBadgeClub = participantToBadgeClub(room.host);
  const guestBadgeClub = participantToBadgeClub(room.guest);
  const hostStatus = getStatusBadge(room.host);
  const guestStatus = getStatusBadge(room.guest);

  const starters = selectedSnapshot
    ? selectedSnapshot.tatica.titularesIds
        .map((id) => selectedSnapshot.players.find((p) => p.id === id))
        .filter(Boolean)
    : [];

  return (
    <div className="space-y-4 pb-16 sm:pb-8">
      {/* Topo da Sala: Visibilidade, Código (plano B discreto) e Expiração */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                Sala de Amistoso
              </span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                  isPublic
                    ? 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                {isPublic ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                {isPublic ? 'Pública' : 'Privada'}
              </span>
              <span className="text-[11px] text-slate-400">
                · {speedMeta.label} ({speedMeta.durationLabel})
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap mt-2">
              <span className="font-mono text-xl sm:text-2xl font-extrabold tracking-widest text-white">
                {room.code}
              </span>
              <button
                type="button"
                onClick={() => handleCopy('code')}
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedMode === 'code' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedMode === 'code' ? 'Código copiado' : 'Copiar código'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopy('link')}
                title="Copiar link direto (plano B)"
                className="min-h-[34px] px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] font-medium text-slate-400 hover:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedMode === 'link' ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Link2 className="w-3 h-3" />
                )}
                <span>{copiedMode === 'link' ? 'Link copiado' : 'Link'}</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancelOrLeave}
            disabled={actionBusy}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-500/40 text-xs font-medium text-slate-300 hover:text-rose-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>{room.yourSide === 'home' ? 'Cancelar' : 'Sair'}</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs text-slate-400 flex-wrap">
          <div className="flex items-center gap-1.5 font-mono tabular-nums">
            <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Expira em {formatCountdown(remainingMs)}</span>
          </div>
          {connectionStatus === 'reconnecting' ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-300">
              <Loader2 className="w-3 h-3 animate-spin" />
              Reconectando... (sala preservada)
            </span>
          ) : !room.guest ? (
            <span className="text-[11px] text-slate-400 text-right">
              {isPublic ? 'Visível em Salas abertas' : 'Acesso por convite ou código'}
            </span>
          ) : (!room.host.connected || !room.guest.connected) ? (
            <span className="text-[11px] text-amber-300/90 text-right">
              {!room.host.connected && room.yourSide === 'away'
                ? 'Mandante reconectando... sala ativa'
                : !room.guest.connected && room.yourSide === 'home'
                ? 'Visitante reconectando... sala ativa'
                : 'Sincronizando conexão...'}
            </span>
          ) : null}
        </div>
      </section>

      {/* Confronto: Mandante vs Visitante */}
      <section className="grid grid-cols-2 gap-2.5 sm:gap-4">
        {/* Mandante */}
        <div
          className={`bg-[#121824] border rounded-xl p-3.5 flex flex-col items-center text-center gap-2 ${
            room.host.ready ? 'border-emerald-500/50' : 'border-slate-800'
          }`}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Mandante {room.yourSide === 'home' ? '(Você)' : ''}
          </div>
          {hostBadgeClub ? (
            <ClubBadge club={hostBadgeClub} size="md" />
          ) : (
            <div className="w-11 h-11 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-400">
              <Users className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0 w-full space-y-0.5">
            <div className="text-xs sm:text-sm font-bold text-slate-100 leading-snug break-words">
              {room.host.club?.nome ?? 'Escolhendo clube'}
            </div>
            <div className="text-[11px] text-slate-400 break-words">
              Téc. {room.host.managerName}
            </div>
            {room.host.formation && room.host.overallXI && (
              <div className="text-[11px] font-mono text-slate-300 tabular-nums">
                {room.host.formation} · OVR {room.host.overallXI.toFixed(1)}
              </div>
            )}
          </div>
          <span
            className={`mt-auto inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${hostStatus.cls}`}
          >
            {hostStatus.label}
          </span>
        </div>

        {/* Visitante — sem texto duplicado quando vazio */}
        <div
          className={`bg-[#121824] border rounded-xl p-3.5 flex flex-col items-center text-center gap-2 ${
            room.guest?.ready ? 'border-emerald-500/50' : 'border-slate-800'
          }`}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Visitante {room.yourSide === 'away' ? '(Você)' : ''}
          </div>
          {guestBadgeClub ? (
            <ClubBadge club={guestBadgeClub} size="md" />
          ) : (
            <div className="w-11 h-11 rounded-full bg-slate-800/70 border border-dashed border-slate-600 flex items-center justify-center text-slate-500">
              <Swords className="w-5 h-5" />
            </div>
          )}
          {room.guest ? (
            <>
              <div className="min-w-0 w-full space-y-0.5">
                <div className="text-xs sm:text-sm font-bold text-slate-100 leading-snug break-words">
                  {room.guest.club?.nome ?? 'Escolhendo clube'}
                </div>
                <div className="text-[11px] text-slate-400 break-words">
                  Téc. {room.guest.managerName}
                </div>
                {room.guest.formation && room.guest.overallXI && (
                  <div className="text-[11px] font-mono text-slate-300 tabular-nums">
                    {room.guest.formation} · OVR {room.guest.overallXI.toFixed(1)}
                  </div>
                )}
              </div>
              <span
                className={`mt-auto inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${guestStatus.cls}`}
              >
                {guestStatus.label}
              </span>
            </>
          ) : (
            <div className="min-w-0 w-full flex-1 flex flex-col items-center justify-center gap-1.5">
              <span
                className={`inline-flex items-center px-2.5 py-1 rounded-md border text-[11px] font-semibold ${guestStatus.cls}`}
              >
                {guestStatus.label}
              </span>
              <p className="text-[11px] text-slate-400 leading-snug">
                {isPublic ? 'Sala aberta para entrar' : 'Use o código ou convite'}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Seleção de Time da Carreira e Tática para o Amistoso */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-100">Seu time para este amistoso</h3>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              Ao marcar Pronto, o servidor congela uma foto do elenco. O amistoso não altera
              energia, lesões, moral nem tabela da sua carreira.
            </p>
          </div>
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
        </div>

        {/* Escolher entre múltiplas carreiras salvas na nuvem */}
        {availableCareers.length > 1 && (
          <div className="space-y-1.5">
            <label
              htmlFor="online-career-select"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
            >
              Escolher carreira / clube
            </label>
            <select
              id="online-career-select"
              value={selectedCareerId}
              disabled={isReady || loadingCareer || actionBusy}
              onChange={(e) => onSelectCareer(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-[#0B101A] border border-slate-700 text-xs font-medium text-slate-100 disabled:opacity-60"
            >
              {availableCareers.map((c) => (
                <option key={c.careerId} value={c.careerId}>
                  {c.clubName} (Série {c.division} · {c.seasonYear}) — Téc. {c.managerName}
                </option>
              ))}
            </select>
          </div>
        )}

        {loadingCareer ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
            <span>Carregando elenco da carreira...</span>
          </div>
        ) : selectedSnapshot ? (
          <div className="space-y-3">
            {/* Controles táticos rápidos (2x2 em 360px, sem corte) */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-400">Formação</label>
                <select
                  value={selectedSnapshot.tatica.formacao}
                  disabled={isReady || actionBusy}
                  onChange={(e) =>
                    onChangeDraftTactics({ formacao: e.target.value as FormationId })
                  }
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-[#0B101A] border border-slate-700 text-xs text-slate-100 disabled:opacity-60"
                >
                  {FORMATIONS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-400">Mentalidade</label>
                <select
                  value={selectedSnapshot.tatica.mentalidade}
                  disabled={isReady || actionBusy}
                  onChange={(e) =>
                    onChangeDraftTactics({ mentalidade: e.target.value as Mentality })
                  }
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-[#0B101A] border border-slate-700 text-xs text-slate-100 disabled:opacity-60"
                >
                  {MENTALITIES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-400">Passe</label>
                <select
                  value={selectedSnapshot.tatica.estiloPasse ?? 'Misto'}
                  disabled={isReady || actionBusy}
                  onChange={(e) =>
                    onChangeDraftTactics({ estiloPasse: e.target.value as PassingStyle })
                  }
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-[#0B101A] border border-slate-700 text-xs text-slate-100 disabled:opacity-60"
                >
                  {PASSING_STYLES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-400">Marcação</label>
                <select
                  value={selectedSnapshot.tatica.marcacao ?? 'Normal'}
                  disabled={isReady || actionBusy}
                  onChange={(e) =>
                    onChangeDraftTactics({ marcacao: e.target.value as PressingStyle })
                  }
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg bg-[#0B101A] border border-slate-700 text-xs text-slate-100 disabled:opacity-60"
                >
                  {PRESSING_STYLES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Resumo compacto dos 11 titulares */}
            <details className="rounded-lg bg-[#0B101A] border border-slate-800 px-3 py-2.5">
              <summary className="text-xs font-semibold text-slate-200 cursor-pointer select-none flex items-center justify-between">
                <span>
                  11 Titulares congelados ({selectedSnapshot.club.sigla}) ·{' '}
                  {selectedSnapshot.tatica.reservasIds.length} no banco
                </span>
              </summary>
              <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {starters.map((player) =>
                  player ? (
                    <div
                      key={player.id}
                      className="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded bg-[#121824] border border-slate-800/80"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[10px] font-bold text-emerald-400 w-7 shrink-0">
                          {player.posicao}
                        </span>
                        <span className="text-slate-200 truncate">{player.nome}</span>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-slate-300 tabular-nums shrink-0">
                        {player.overall} · {Math.round(player.atributos.energia)}%
                      </span>
                    </div>
                  ) : null
                )}
              </div>
            </details>

            {/* Botão Principal: Pronto */}
            <button
              type="button"
              disabled={actionBusy || loadingCareer}
              onClick={() => onToggleReady(!isReady)}
              className={`min-h-[48px] w-full rounded-xl font-bold text-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
                isReady
                  ? 'bg-slate-800 hover:bg-slate-700 border border-emerald-500/40 text-emerald-300'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-950/40'
              }`}
            >
              {actionBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>
                {isReady
                  ? 'Pronto! (Toque para alterar time)'
                  : 'Confirmar Time e Marcar Pronto'}
              </span>
            </button>

            {isReady && !room.guest && (
              <p className="text-center text-xs text-slate-400">
                {isPublic
                  ? 'Elenco congelado! Sua sala está listada em Salas abertas aguardando um técnico.'
                  : 'Elenco congelado! Aguardando seu convidado entrar na sala.'}
              </p>
            )}
            {isReady && room.guest && !(room.host.ready && room.guest.ready) && (
              <p className="text-center text-xs text-emerald-300">
                Aguardando o adversário marcar Pronto para o apito inicial...
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200">
            Crie ou abra uma carreira com pelo menos 11 jogadores para entrar em um amistoso online.
          </div>
        )}
      </section>
    </div>
  );
}
