import { ArrowLeft, Loader2, RotateCcw, ShieldCheck, Trophy } from 'lucide-react';
import { Club } from '../../../types';
import { OnlineClubSnapshot, OnlineRoomView } from '../../../types/online';
import { ClubBadge } from '../../ClubBadge';

interface OnlineMatchResultPanelProps {
  room: OnlineRoomView;
  actionBusy: boolean;
  onRequestRematch: () => void;
  onReturnToHub: () => void;
}

function toClub(snap: OnlineClubSnapshot): Club {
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

export function OnlineMatchResultPanel({
  room,
  actionBusy,
  onRequestRematch,
  onReturnToHub,
}: OnlineMatchResultPanelProps) {
  const match = room.match;
  if (!match) return null;

  const isWin = room.yourSide !== null && match.winnerSide === room.yourSide;
  const isDraw = match.winnerSide === 'draw';
  const isAbandonment = match.outcomeType === 'abandonment';

  const oppSide = room.yourSide === 'home' ? 'away' : 'home';
  const oppRequestedRematch = room.rematchRequestedBy.includes(oppSide);

  const goalEvents = match.eventos.filter(
    (e) => e.tipo === 'GOL' || e.tipo === 'GOL_PENALTI' || e.tipo === 'GOL_CONTRA'
  );
  const homeGoalsList = goalEvents.filter((e) => e.clubId === match.home.clubId);
  const awayGoalsList = goalEvents.filter((e) => e.clubId === match.away.clubId);

  const statRows: Array<{ label: string; home: string | number; away: string | number }> = [
    { label: 'Posse de bola', home: `${match.stats.posseHome}%`, away: `${match.stats.posseAway}%` },
    {
      label: 'Finalizações',
      home: match.stats.finalizacoesHome,
      away: match.stats.finalizacoesAway,
    },
    {
      label: 'Chutes no alvo',
      home: match.stats.chutesNoAlvoHome,
      away: match.stats.chutesNoAlvoAway,
    },
    {
      label: 'xG esperado',
      home: (match.stats.xgHome ?? 0).toFixed(2),
      away: (match.stats.xgAway ?? 0).toFixed(2),
    },
    { label: 'Escanteios', home: match.stats.escanteiosHome, away: match.stats.escanteiosAway },
    { label: 'Faltas', home: match.stats.faltasHome, away: match.stats.faltasAway },
  ];

  return (
    <div className="space-y-4">
      <section className="bg-[#121824] border border-slate-800 rounded-2xl p-5 space-y-5">
        {/* Selo de Resultado */}
        <div className="text-center space-y-1">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold uppercase tracking-wide bg-slate-900/90 border-slate-700 text-emerald-300">
            <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {isAbandonment
                ? isWin
                  ? 'Vitória por Abandono'
                  : 'Derrota por Abandono'
                : isWin
                  ? 'Vitória no Amistoso!'
                  : isDraw
                    ? 'Empate no Amistoso'
                    : 'Fim de Jogo'}
            </span>
          </div>
          <p className="text-xs text-slate-400">{match.estadio}</p>
        </div>

        {/* Placar Final */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4">
          <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
            <ClubBadge club={toClub(match.home.club)} size="lg" />
            <div className="text-xs sm:text-sm font-bold text-slate-100 leading-snug break-words">
              {match.home.clubNome}
            </div>
            <div className="text-[11px] text-slate-400 break-words">
              {room.host.managerName}
            </div>
          </div>

          <div className="text-center px-2">
            <div className="font-mono text-3xl sm:text-4xl font-extrabold text-white tabular-nums tracking-tight whitespace-nowrap">
              {match.homeGols} — {match.awayGols}
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1">
              {isAbandonment ? `Encerrado aos ${match.minuto}'` : "Final · 90'"}
            </div>
          </div>

          <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
            <ClubBadge club={toClub(match.away.club)} size="lg" />
            <div className="text-xs sm:text-sm font-bold text-slate-100 leading-snug break-words">
              {match.away.clubNome}
            </div>
            <div className="text-[11px] text-slate-400 break-words">
              {room.guest?.managerName ?? 'Visitante'}
            </div>
          </div>
        </div>

        {/* Marcadores dos Gols */}
        {goalEvents.length > 0 && (
          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-800/80 text-xs">
            <div className="space-y-1">
              {homeGoalsList.map((g) => (
                <div key={g.id} className="text-slate-200 leading-snug">
                  <span className="font-mono text-emerald-400 mr-1">{g.minuto}&apos;</span>
                  <span>
                    {g.playerNome}
                    {g.tipo === 'GOL_PENALTI' ? ' (P)' : g.tipo === 'GOL_CONTRA' ? ' (GC)' : ''}
                  </span>
                </div>
              ))}
            </div>
            <div className="space-y-1 text-right">
              {awayGoalsList.map((g) => (
                <div key={g.id} className="text-slate-200 leading-snug">
                  <span>
                    {g.playerNome}
                    {g.tipo === 'GOL_PENALTI' ? ' (P)' : g.tipo === 'GOL_CONTRA' ? ' (GC)' : ''}
                  </span>
                  <span className="font-mono text-emerald-400 ml-1">{g.minuto}&apos;</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Estatísticas */}
        <div className="space-y-2 pt-3 border-t border-slate-800/80">
          {statRows.map((row) => (
            <div
              key={row.label}
              className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs"
            >
              <span className="font-mono font-semibold text-slate-100 tabular-nums">
                {row.home}
              </span>
              <span className="text-slate-400 text-center">{row.label}</span>
              <span className="font-mono font-semibold text-slate-100 tabular-nums text-right">
                {row.away}
              </span>
            </div>
          ))}
        </div>

        {/* Garantia de Isolamento da Carreira */}
        <div className="rounded-lg bg-emerald-500/8 border border-emerald-500/25 px-3 py-2 flex items-center gap-2 text-xs text-emerald-200">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>Sua carreira permanece 100% intacta. Placar salvo apenas no histórico online.</span>
        </div>

        {oppRequestedRematch && (
          <div className="rounded-lg bg-amber-500/12 border border-amber-500/35 px-3 py-2 text-xs text-amber-200 text-center font-medium">
            Seu adversário pediu revanche! Toque em Revanche para entrar na nova sala.
          </div>
        )}

        {/* Ações: Revanche e Voltar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={actionBusy}
            onClick={onRequestRematch}
            className="min-h-[46px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            {actionBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RotateCcw className="w-4 h-4" />
            )}
            <span>{oppRequestedRematch ? 'Aceitar Revanche' : 'Revanche'}</span>
          </button>
          <button
            type="button"
            onClick={onReturnToHub}
            className="min-h-[46px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao Online</span>
          </button>
        </div>
      </section>
    </div>
  );
}
