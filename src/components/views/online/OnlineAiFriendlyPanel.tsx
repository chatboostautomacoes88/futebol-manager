import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Bot, Pause, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import { CareerSave, Club, Mentality, Player } from '../../../types';
import { OnlineTeamSnapshot } from '../../../types/online';
import {
  createOnlineFriendlyLiveMatchState,
  simulateNextMinute,
  LiveMatchState,
} from '../../../engine/matchEngine';
import { MAX_BENCH_SIZE, selectBestBench, selectBestStartingXI } from '../../../engine/squadGenerator';
import { buildTeamSnapshotFromCareer } from '../../../services/onlineClient';
import { ClubBadge } from '../../ClubBadge';

interface OnlineAiFriendlyPanelProps {
  career: CareerSave;
  userSnapshot: OnlineTeamSnapshot | null;
  onExit: () => void;
}

const MENTALITIES: Mentality[] = ['Retranca', 'Equilibrado', 'Ofensivo'];

function buildClubSnapshotForAi(career: CareerSave, club: Club): OnlineTeamSnapshot | null {
  const clubPlayers = career.jogadores.filter(
    (p) => p.clubId === club.id && (!p.emprestimo || p.emprestimo.clubeDestinoId === club.id)
  );
  if (clubPlayers.length < 11) return null;

  const formacao = club.tatica.formacao;
  const titularesIds = selectBestStartingXI(clubPlayers, formacao);
  const reservasIds = selectBestBench(clubPlayers, titularesIds, MAX_BENCH_SIZE);
  const includedIds = new Set([...titularesIds, ...reservasIds]);
  const frozenPlayers: Player[] = clubPlayers
    .filter((p) => includedIds.has(p.id))
    .map((p) => ({
      ...p,
      posicoesSecundarias: [...(p.posicoesSecundarias ?? [])],
      atributos: {
        ...p.atributos,
        energia: 95,
        moral: 75,
      },
      lesionadoRodadas: 0,
      suspensoRodadas: 0,
      suspensoPorCompeticao: {},
      estatisticas: {
        jogos: 0,
        gols: 0,
        assistencias: 0,
        cartoesAmarelos: 0,
        cartoesVermelhos: 0,
        notaMedia: 6.3,
      },
    }));

  return {
    careerId: `ai-friendly::${club.id}`,
    careerSeasonYear: career.temporada.ano,
    managerName: `IA · ${club.nome}`,
    club: {
      id: club.id,
      nome: club.nome,
      nomeCompleto: club.nomeCompleto,
      sigla: club.sigla,
      divisao: club.divisao,
      reputacao: club.reputacao,
      estadio: club.estadio,
      capacidadeEstadio: club.capacidade,
      corPrimaria: club.corPrimaria,
      corSecundaria: club.corSecundaria,
      corTerciaria: club.corTerciaria,
      padraoEscudo: club.padraoEscudo,
      padraoCamisa: club.padraoCamisa,
      logoUrl: club.logoUrl,
    },
    tatica: {
      formacao,
      mentalidade: club.tatica.mentalidade,
      estiloPasse: club.tatica.estiloPasse ?? 'Misto',
      marcacao: club.tatica.marcacao ?? 'Normal',
      titularesIds,
      reservasIds,
    },
    players: frozenPlayers,
    frozenAt: new Date().toISOString(),
  };
}

/**
 * Amistoso isolado explicitamente identificado como CONTRA A IA.
 * Nunca se passa por usuário real e nunca altera nenhum dado da carreira salva.
 */
export function OnlineAiFriendlyPanel({
  career,
  userSnapshot,
  onExit,
}: OnlineAiFriendlyPanelProps) {
  const myClub = useMemo(
    () => career.clubes.find((c) => c.id === career.clubIdUsuario) ?? career.clubes[0],
    [career]
  );

  const aiCandidates = useMemo(() => {
    const myRep = myClub?.reputacao ?? 70;
    return career.clubes
      .filter((c) => c.id !== myClub?.id)
      .sort((a, b) => Math.abs(a.reputacao - myRep) - Math.abs(b.reputacao - myRep))
      .slice(0, 12);
  }, [career.clubes, myClub]);

  const [selectedAiClubId, setSelectedAiClubId] = useState<string>(
    () => aiCandidates[0]?.id ?? ''
  );
  const [matchState, setMatchState] = useState<LiveMatchState | null>(null);
  const [playing, setPlaying] = useState(false);

  const aiClub = useMemo(
    () => aiCandidates.find((c) => c.id === selectedAiClubId) ?? aiCandidates[0] ?? null,
    [aiCandidates, selectedAiClubId]
  );

  const startMatch = () => {
    const homeSnap = userSnapshot ?? buildTeamSnapshotFromCareer(career);
    if (!homeSnap || !aiClub) return;
    const awaySnap = buildClubSnapshotForAi(career, aiClub);
    if (!awaySnap) return;
    const live = createOnlineFriendlyLiveMatchState(`ai-friendly-${Date.now()}`, homeSnap, awaySnap);
    setMatchState(live);
    setPlaying(true);
  };

  useEffect(() => {
    if (!playing || !matchState || matchState.finalizado || !myClub || !aiClub) return;
    const timer = setInterval(() => {
      setMatchState((prev) => {
        if (!prev || prev.finalizado) return prev;
        return simulateNextMinute(prev, myClub.reputacao, aiClub.reputacao, undefined, {
          isOnlineFriendly: true,
          aiControlledSides: { home: false, away: true },
        });
      });
    }, 360);
    return () => clearInterval(timer);
  }, [playing, matchState?.finalizado, myClub, aiClub]);

  const handleChangeMentality = (mentality: Mentality) => {
    setMatchState((prev) => {
      if (!prev || prev.finalizado) return prev;
      return {
        ...prev,
        home: {
          ...prev.home,
          tatica: { ...prev.home.tatica, mentalidade: mentality },
        },
      };
    });
  };

  const recentEvents = matchState ? [...matchState.eventos].reverse().slice(0, 12) : [];

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-16 sm:pb-8">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-[#121824] px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <Bot className="h-4 w-4 text-sky-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-white">Amistoso contra a IA</p>
            <p className="text-[11px] text-slate-400">
              Adversário controlado pela IA · Não altera sua carreira
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onExit}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Voltar</span>
        </button>
      </div>

      {!matchState ? (
        <div className="rounded-xl border border-slate-800 bg-[#121824] p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">Escolha o clube controlado pela IA</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Clubes com força próxima ao seu elenco aparecem primeiro.
              </p>
            </div>
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {aiCandidates.map((club) => {
              const selected = club.id === aiClub?.id;
              return (
                <button
                  key={club.id}
                  type="button"
                  onClick={() => setSelectedAiClubId(club.id)}
                  className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                    selected
                      ? 'border-sky-400 bg-sky-500/15'
                      : 'border-slate-800 bg-[#0B101A] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ClubBadge club={club} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{club.nome}</p>
                      <p className="text-[11px] text-slate-400">
                        Série {club.divisao} · Rep. {club.reputacao}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                    IA
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={startMatch}
            disabled={!aiClub}
            className="w-full min-h-[46px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            Iniciar Amistoso contra {aiClub?.nome ?? 'IA'}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Placar */}
          <div className="rounded-xl border border-slate-800 bg-[#121824] p-4">
            <div className="flex items-center justify-between text-[11px] text-slate-400 mb-3">
              <span className="font-mono font-bold text-emerald-400">
                {matchState.finalizado ? 'FIM DE JOGO' : `${matchState.minuto}'`}
              </span>
              <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                Partida contra IA (isolada)
              </span>
            </div>

            <div className="grid grid-cols-3 items-center gap-2 text-center">
              <div className="flex flex-col items-center gap-1.5 min-w-0">
                {myClub && <ClubBadge club={myClub} size="md" />}
                <p className="text-xs font-bold text-white leading-tight break-words">
                  {myClub?.nome}
                </p>
                <span className="text-[10px] text-emerald-400 font-semibold">Você</span>
              </div>

              <div className="font-mono text-3xl font-black text-white tabular-nums">
                {matchState.homeGols} × {matchState.awayGols}
              </div>

              <div className="flex flex-col items-center gap-1.5 min-w-0">
                {aiClub && <ClubBadge club={aiClub} size="md" />}
                <p className="text-xs font-bold text-white leading-tight break-words">
                  {aiClub?.nome}
                </p>
                <span className="text-[10px] text-sky-300 font-semibold">IA</span>
              </div>
            </div>

            {/* Controles rápidos */}
            <div className="mt-4 pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {MENTALITIES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={matchState.finalizado}
                    onClick={() => handleChangeMentality(m)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-50 ${
                      matchState.home.tatica.mentalidade === m
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-700 bg-slate-900 text-slate-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              {!matchState.finalizado ? (
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? 'Pausar' : 'Continuar'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startMatch}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Jogar novamente
                </button>
              )}
            </div>
          </div>

          {/* Lances */}
          <div className="rounded-xl border border-slate-800 bg-[#121824] p-4 space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Lances da partida
            </h4>
            {recentEvents.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">Bola rolando...</p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {recentEvents.map((ev, idx) => (
                  <div
                    key={`${ev.minuto}-${idx}`}
                    className="flex items-start gap-2 rounded-lg bg-[#0B101A] border border-slate-800/80 px-2.5 py-1.5 text-xs"
                  >
                    <span className="font-mono text-[11px] font-bold text-emerald-400 shrink-0 w-7">
                      {ev.minuto}&apos;
                    </span>
                    <span className="text-slate-200 leading-snug">{ev.descricao}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
