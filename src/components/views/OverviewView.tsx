import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Building2,
  Calendar,
  CalendarClock,
  Camera,
  Check,
  FastForward,
  Loader2,
  MapPin,
  Newspaper,
  Shield,
  TrendingUp,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { CareerSave, Club, NavSection, Player } from '../../types';
import {
  computeClubSquadSummary,
  formatCurrencyBRL,
  formatDateBR,
  formatDateShortBR,
  formatNumberBR,
  getOverallTextColor,
  getPositionTextColor,
} from '../../engine/formatters';
import { prepareImageUrlForSave, useDebouncedImagePreview } from '../../engine/imageResolver';
import { buildAllClubsMap } from '../../engine/clubResolver';
import { ClubBadge } from '../ClubBadge';
import { CompetitionBadge } from '../CompetitionBadge';
import { PlayerAvatar } from '../PlayerAvatar';

interface OverviewViewProps {
  career: CareerSave;
  userClub: Club;
  userPlayers: Player[];
  seasonComplete: boolean;
  isAdmin?: boolean;
  onNavigate: (section: NavSection) => void;
  onAdvanceDate: () => void;
  onSimulateRound: () => void;
  onOpenSeasonSummary: () => void;
  onUpdateClubLogoUrl: (clubId: string, logoUrl: string) => void;
  onUpdatePlayerPhotoUrl: (playerId: string, photoUrl: string) => void;
}

export function OverviewView({
  career,
  userClub,
  userPlayers,
  seasonComplete,
  isAdmin = false,
  onNavigate,
  onAdvanceDate,
  onSimulateRound,
  onOpenSeasonSummary,
  onUpdateClubLogoUrl,
  onUpdatePlayerPhotoUrl,
}: OverviewViewProps) {
  const [logoModalOpen, setLogoModalOpen] = useState(false);
  const [logoDraft, setLogoDraft] = useState(userClub.logoUrl ?? '');
  const [logoError, setLogoError] = useState<string | null>(null);
  const [savingLogo, setSavingLogo] = useState(false);
  const [photoModalPlayer, setPhotoModalPlayer] = useState<Player | null>(null);
  const [photoDraft, setPhotoDraft] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);

  const previewLogoUrl = useDebouncedImagePreview(logoDraft);
  const previewPhotoUrl = useDebouncedImagePreview(photoDraft);

  const clubMap = useMemo(() => buildAllClubsMap(career.clubes), [career.clubes]);
  const playerMap = useMemo(
    () => new Map(career.jogadores.map((p) => [p.id, p])),
    [career.jogadores]
  );
  const recentNews = useMemo(() => (career.noticias ?? []).slice(0, 5), [career.noticias]);

  const activeSponsor = career.patrocinioAtivo ?? null;
  const sponsorExpired = !activeSponsor || career.temporada.ano > activeSponsor.anoFim;
  const pendingTransferRequestsCount = useMemo(
    () =>
      (career.pedidosTransferencia ?? []).filter(
        (r) =>
          r.status === 'PENDENTE' &&
          career.jogadores.some((p) => p.id === r.playerId && p.clubId === userClub.id)
      ).length,
    [career.pedidosTransferencia, career.jogadores, userClub.id]
  );
  const betterSponsorOffer = useMemo(() => {
    const offers = career.ofertasPatrocinio ?? [];
    if (offers.length === 0) return null;
    const best = [...offers].sort((a, b) => b.valorAnualBRL - a.valorAnualBRL)[0];
    if (!best) return null;
    if (!activeSponsor || sponsorExpired) return best;
    return best.valorAnualBRL > activeSponsor.valorAnualBRL ? best : null;
  }, [career.ofertasPatrocinio, activeSponsor, sponsorExpired]);

  const summary = useMemo(
    () => computeClubSquadSummary(userClub, userPlayers),
    [userClub, userPlayers]
  );

  const leagueComp = useMemo(
    () =>
      career.temporada.competicoes.find(
        (c) => c.tipo === 'LEAGUE' && c.divisao === userClub.divisao
      ),
    [career.temporada.competicoes, userClub.divisao]
  );

  const standings = useMemo(() => {
    if (!leagueComp) return [];
    return career.temporada.classificacoes[leagueComp.id] ?? [];
  }, [career.temporada.classificacoes, leagueComp]);

  const userStanding = useMemo(
    () => standings.find((s) => s.clubId === userClub.id),
    [standings, userClub.id]
  );

  const nextFixture = useMemo(() => {
    return career.temporada.partidas
      .filter(
        (f) =>
          f.status === 'AGENDADO' &&
          (f.homeClubId === userClub.id || f.awayClubId === userClub.id)
      )
      .sort((a, b) => a.data.localeCompare(b.data))[0];
  }, [career.temporada.partidas, userClub.id]);

  const topPlayers = useMemo(() => {
    return [...userPlayers].sort((a, b) => b.overall - a.overall).slice(0, 6);
  }, [userPlayers]);

  const nextHomeClub = nextFixture ? clubMap.get(nextFixture.homeClubId) : undefined;
  const nextAwayClub = nextFixture ? clubMap.get(nextFixture.awayClubId) : undefined;
  const nextComp = nextFixture
    ? career.temporada.competicoes.find((c) => c.id === nextFixture.competitionId)
    : undefined;

  const isCustomSquad = career.elencosCustomizadosIds.includes(userClub.id);

  // Mini-tabela centrada na posição do usuário (8 linhas)
  const miniTable = useMemo(() => {
    if (standings.length === 0) return [];
    const idx = standings.findIndex((s) => s.clubId === userClub.id);
    const start = Math.max(0, Math.min(standings.length - 8, idx - 3));
    return standings.slice(start, start + 8);
  }, [standings, userClub.id]);

  return (
    <div className="space-y-6">
      {/* Club Identity Header Strip */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          {isAdmin ? (
            <button
              type="button"
              onClick={() => {
                setLogoDraft(userClub.logoUrl ?? '');
                setLogoError(null);
                setLogoModalOpen(true);
              }}
              title="Clique para editar URL do escudo do clube"
              className="relative group shrink-0 cursor-pointer"
            >
              <ClubBadge club={userClub} size="lg" />
              <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-slate-900 border border-slate-700 flex items-center justify-center text-slate-300 group-hover:border-emerald-400 group-hover:text-emerald-400 transition-colors">
                <Camera className="w-2.5 h-2.5" />
              </span>
            </button>
          ) : (
            <div className="shrink-0">
              <ClubBadge club={userClub} size="lg" />
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span>{leagueComp?.nome ?? `Série ${userClub.divisao}`}</span>
              <span aria-hidden="true">·</span>
              <span>
                {userClub.cidade}/{userClub.estado}
              </span>
              <span aria-hidden="true">·</span>
              <span>Reputação {userClub.reputacao}/100</span>
              {isAdmin && isCustomSquad && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400">Elenco Customizado (JSON)</span>
                </>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-100 mt-0.5">
              {userClub.nomeCompleto}
            </h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 mt-1.5">
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-slate-500" />
                {userClub.estadio} ({formatNumberBR(userClub.capacidade)})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-slate-500" />
                Meta: {userClub.expectativaDiretoria}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('finances')}
                className="inline-flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
              >
                <Briefcase className="w-3.5 h-3.5 shrink-0" />
                {activeSponsor && !sponsorExpired
                  ? `Patrocínio: ${activeSponsor.empresa} (${formatCurrencyBRL(
                      activeSponsor.valorAnualBRL,
                      true
                    )}/ano)`
                  : 'Assinar Patrocínio Master'}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => onNavigate('squad')}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-emerald-400" />
            Gerenciar Elenco
          </button>
          <button
            type="button"
            onClick={() => onNavigate('market')}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <TrendingUp className="w-3.5 h-3.5" />
            Explorar Mercado
          </button>
        </div>
      </section>

      {/* 4-Column KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Classificação ({leagueComp?.nomeCurto})</div>
          <div className="font-mono text-2xl font-bold text-slate-100 mt-1 tabular-nums">
            {userStanding ? `${userStanding.posicao}º` : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {userStanding
              ? `${userStanding.pontos} pts · ${userStanding.jogos} jogos`
              : 'Temporada prestes a iniciar'}
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Força do XI Titular</div>
          <div className={`font-mono text-2xl font-bold mt-1 tabular-nums ${getOverallTextColor(summary.mediaTitulares)}`}>
            {summary.mediaTitulares.toFixed(1)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Elenco: {summary.mediaOverall.toFixed(1)} · Esquem. {userClub.tatica.formacao}
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Caixa Disponível</div>
          <div className="font-mono text-2xl font-bold text-emerald-400 mt-1 tabular-nums">
            {formatCurrencyBRL(userClub.orcamentoAtual, true)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Folha mensal: {formatCurrencyBRL(summary.folhaMensal, true)}
          </div>
        </div>

        <div className="bg-[#121824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Moral / Energia Média</div>
          <div className="font-mono text-2xl font-bold text-slate-100 mt-1 tabular-nums">
            {summary.mediaMoral}% <span className="text-slate-600 text-lg">/</span>{' '}
            <span className="text-sky-400">{summary.mediaEnergia}%</span>
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {summary.totalJogadores} atletas · Média {summary.mediaIdade} anos
          </div>
        </div>
      </section>

      {/* Actionable Alerts (Transfer Requests & Better Sponsor Offers) */}
      {(pendingTransferRequestsCount > 0 || betterSponsorOffer) && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {pendingTransferRequestsCount > 0 && (
            <div className="bg-[#121824] border border-rose-500/35 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-rose-200 truncate">
                    {pendingTransferRequestsCount === 1
                      ? '1 jogador insatisfeito pediu transferência'
                      : `${pendingTransferRequestsCount} jogadores insatisfeitos pediram transferência`}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    Avalie colocar na lista ou tentar uma renovação de contrato.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('market')}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ver Mercado
              </button>
            </div>
          )}

          {betterSponsorOffer && (
            <div className="bg-[#121824] border border-emerald-500/35 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Briefcase className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-200 truncate">
                    Proposta melhor: {betterSponsorOffer.empresa} (
                    {formatCurrencyBRL(betterSponsorOffer.valorAnualBRL, true)}/ano)
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {betterSponsorOffer.setorLabel} · Avalie troca ou renovação em Finanças.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('finances')}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ver Finanças
              </button>
            </div>
          )}
        </section>
      )}

      {/* Main 12-Col Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (7 cols): Next Match + Key Players */}
        <div className="lg:col-span-7 space-y-6">
          {/* Next Match Card */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Próximo Compromisso</h3>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
              >
                Ver Calendário
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {seasonComplete ? (
              <div className="p-6 text-center space-y-3.5">
                <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
                  <Trophy className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-slate-100">
                    Temporada {career.temporada.ano} Encerrada!
                  </h4>
                  <p className="text-xs text-slate-400 max-w-md mx-auto mt-1">
                    Todas as 38 rodadas das Séries A e B foram concluídas. Confira os campeões, artilheiros, rebaixados, promovidos e avance para {career.temporada.ano + 1}.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onOpenSeasonSummary}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    Abrir Resumo &amp; Virada de Temporada
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('competitions')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Ver Classificação Final
                  </button>
                </div>
              </div>
            ) : nextFixture && nextHomeClub && nextAwayClub ? (
              <div className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 mb-5">
                  <span className="inline-flex items-center gap-2">
                    <CompetitionBadge competition={nextComp} size="xs" />
                    <span className="text-slate-200 font-medium">
                      {nextComp?.nome} ·{' '}
                      {nextFixture.fase
                        ? `${nextFixture.fase}${
                            nextFixture.perna === 1
                              ? ' (Ida)'
                              : nextFixture.perna === 2
                                ? ' (Volta)'
                                : ''
                          }`
                        : `Rodada ${nextFixture.rodada}`}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    {formatDateBR(nextFixture.data)} às {nextFixture.horario}
                  </span>
                </div>

                <div className="grid grid-cols-3 items-center gap-4 py-2">
                  <div className="flex flex-col items-center text-center gap-2">
                    <ClubBadge club={nextHomeClub} size="lg" />
                    <div>
                      <div className="font-semibold text-sm text-slate-100">{nextHomeClub.nome}</div>
                      <div className="text-xs text-slate-500">Mandante</div>
                    </div>
                  </div>

                  <div className="text-center">
                    <div className="font-mono text-2xl font-bold text-slate-500 tracking-widest">
                      VS
                    </div>
                    <div className="text-xs text-slate-400 mt-2 inline-flex items-center gap-1 justify-center">
                      <MapPin className="w-3 h-3 text-slate-500 shrink-0" />
                      <span className="truncate max-w-[160px]">{nextFixture.estadio}</span>
                    </div>
                  </div>

                  <div className="flex flex-col items-center text-center gap-2">
                    <ClubBadge club={nextAwayClub} size="lg" />
                    <div>
                      <div className="font-semibold text-sm text-slate-100">{nextAwayClub.nome}</div>
                      <div className="text-xs text-slate-500">Visitante</div>
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-800/80 space-y-3">
                  <div className="text-xs text-slate-400">
                    Tática ativa: <strong className="font-mono text-slate-200">{userClub.tatica.formacao}</strong> ·{' '}
                    <span>{userClub.tatica.mentalidade}</span> ·{' '}
                    <span>{userClub.tatica.estiloPasse ?? 'Misto'}</span> ·{' '}
                    <span>{userClub.tatica.marcacao ?? 'Normal'}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={onAdvanceDate}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <CalendarClock className="w-3.5 h-3.5 text-emerald-400" />
                      {career.temporada.dataAtual < nextFixture.data
                        ? 'Avançar Data até Jogo'
                        : 'Avançar Data'}
                    </button>
                    <button
                      type="button"
                      onClick={onSimulateRound}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FastForward className="w-3.5 h-3.5 text-amber-400" />
                      Simular Rodada
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('matchday')}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Ir para Dia de Jogo
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-sm text-slate-400">
                Nenhuma partida agendada no calendário atual.
              </div>
            )}
          </section>

          {/* Key Players Table */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Principais Jogadores do Elenco</h3>
              <button
                type="button"
                onClick={() => onNavigate('squad')}
                className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
              >
                Elenco Completo ({userPlayers.length})
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                    <th className="py-2.5 pl-5 pr-2 font-medium">#</th>
                    <th className="py-2.5 px-2 font-medium">Jogador</th>
                    <th className="py-2.5 px-2 font-medium">Pos</th>
                    <th className="py-2.5 px-2 font-medium text-right">Idade</th>
                    <th className="py-2.5 px-2 font-medium text-right">OVR</th>
                    <th className="py-2.5 pl-2 pr-5 font-medium text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {topPlayers.map((player) => (
                    <tr key={player.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-2.5 pl-5 pr-2 font-mono text-xs text-slate-500 tabular-nums">
                        {player.numeroCamisa}
                      </td>
                      <td className="py-2.5 px-2 font-medium text-slate-100 whitespace-nowrap">
                        {isAdmin ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoModalPlayer(player);
                              setPhotoDraft(player.photoUrl ?? '');
                              setPhotoError(null);
                            }}
                            title="Clique para editar URL da foto do atleta"
                            className="inline-flex items-center gap-2.5 group cursor-pointer text-left"
                          >
                            <PlayerAvatar player={player} club={userClub} size="sm" />
                            <span className="group-hover:text-emerald-300 transition-colors">
                              {player.nome}
                              {userClub.tatica.capitaoId === player.id && (
                                <span className="ml-2 text-xs text-amber-400 font-mono">(C)</span>
                              )}
                            </span>
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-2.5 text-left">
                            <PlayerAvatar player={player} club={userClub} size="sm" />
                            <span>
                              {player.nome}
                              {userClub.tatica.capitaoId === player.id && (
                                <span className="ml-2 text-xs text-amber-400 font-mono">(C)</span>
                              )}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className={`py-2.5 px-2 font-mono text-xs font-semibold ${getPositionTextColor(player.posicao)}`}>
                        {player.posicao}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-400 tabular-nums">
                        {player.idade}
                      </td>
                      <td className={`py-2.5 px-2 text-right font-mono text-sm font-bold tabular-nums ${getOverallTextColor(player.overall)}`}>
                        {player.overall}
                      </td>
                      <td className="py-2.5 pl-2 pr-5 text-right font-mono text-xs text-slate-300 tabular-nums">
                        {formatCurrencyBRL(player.valorMercado, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Right Column (5 cols): Mini Standings + Squad Composition */}
        <div className="lg:col-span-5 space-y-6">
          {/* Mini League Table */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">
                Tabela — {leagueComp?.nomeCurto ?? `Série ${userClub.divisao}`}
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('competitions')}
                className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
              >
                Tabela Completa
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800/80 text-slate-400">
                    <th className="py-2.5 pl-4 pr-2 font-medium w-8">#</th>
                    <th className="py-2.5 px-2 font-medium">Clube</th>
                    <th className="py-2.5 px-2 font-medium text-right">J</th>
                    <th className="py-2.5 px-2 font-medium text-right">SG</th>
                    <th className="py-2.5 pl-2 pr-4 font-medium text-right">PTS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {miniTable.map((row) => {
                    const club = clubMap.get(row.clubId);
                    if (!club) return null;
                    const isUser = club.id === userClub.id;
                    return (
                      <tr
                        key={row.clubId}
                        className={isUser ? 'bg-emerald-500/10' : 'hover:bg-slate-800/30'}
                      >
                        <td className="py-2 pl-4 pr-2 font-mono text-slate-400 tabular-nums">
                          {row.posicao}
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <ClubBadge club={club} size="xs" />
                            <span
                              className={`truncate ${
                                isUser ? 'font-semibold text-emerald-300' : 'text-slate-200'
                              }`}
                            >
                              {club.nome}
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-slate-400 tabular-nums">
                          {row.jogos}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-slate-400 tabular-nums">
                          {row.saldoGols > 0 ? `+${row.saldoGols}` : row.saldoGols}
                        </td>
                        <td className="py-2 pl-2 pr-4 text-right font-mono font-bold text-slate-100 tabular-nums">
                          {row.pontos}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Squad Distribution & Financials Summary */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Distribuição do Elenco</h3>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {summary.totalJogadores} jogadores
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2 text-center pt-1">
              {(['GOL', 'ZAG', 'LAT', 'MEI', 'ATA'] as const).map((pos) => (
                <div key={pos} className="bg-[#0B0F17] border border-slate-800/80 rounded-lg py-2.5 px-1">
                  <div className={`font-mono text-xs font-semibold ${getPositionTextColor(pos)}`}>{pos}</div>
                  <div className="font-mono text-lg font-bold text-slate-100 mt-0.5 tabular-nums">
                    {summary.contagemPorPosicao[pos]}
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-800/80 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Valor total de mercado</span>
                <span className="font-mono font-semibold text-slate-200 tabular-nums">
                  {formatCurrencyBRL(summary.valorElenco, true)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Folha salarial mensal</span>
                <span className="font-mono font-semibold text-slate-200 tabular-nums">
                  {formatCurrencyBRL(summary.folhaMensal, true)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Atletas da base / coringas</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {userPlayers.filter((p) => p.ehBaseOuCoringa).length}
                </span>
              </div>
            </div>
          </section>

          {/* Boletim de Notícias & Contratações */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-2">
                <Newspaper className="w-4 h-4 text-emerald-400" />
                Notícias &amp; Mercado
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('market')}
                className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
              >
                Mercado
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {recentNews.length === 0 ? (
              <div className="p-5 text-xs text-slate-400 leading-relaxed">
                Nenhuma contratação oficializada ainda. Acesse o Mercado para negociar reforços ou jogadores livres e acompanhar o boletim oficial aqui.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/60">
                {recentNews.map((item) => {
                  const newsPlayer = item.playerId ? playerMap.get(item.playerId) : undefined;
                  const newsClub = item.clubId ? clubMap.get(item.clubId) : userClub;
                  return (
                    <div key={item.id} className="p-4 flex items-start gap-3">
                      {newsPlayer ? (
                        <PlayerAvatar player={newsPlayer} club={newsClub} size="sm" />
                      ) : (
                        <ClubBadge club={userClub} size="sm" />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span
                            className={`font-mono font-bold uppercase ${
                              item.tipo === 'CONTRATACAO' || item.tipo === 'PATROCINIO'
                                ? 'text-emerald-400'
                                : item.tipo === 'PROPOSTA' || item.tipo === 'VENDA'
                                  ? 'text-amber-400'
                                  : item.tipo === 'INSATISFACAO'
                                    ? 'text-rose-400'
                                    : 'text-sky-400'
                            }`}
                          >
                            {item.tipo === 'CONTRATACAO'
                              ? 'Contratação Oficial'
                              : item.tipo === 'PROPOSTA'
                                ? 'Proposta Recebida'
                                : item.tipo === 'VENDA'
                                  ? 'Venda Concluída'
                                  : item.tipo === 'PATROCINIO'
                                    ? 'Patrocínio Master'
                                    : item.tipo === 'RENOVACAO'
                                      ? 'Renovação Oficial'
                                      : item.tipo === 'INSATISFACAO'
                                        ? 'Alerta no Elenco'
                                        : 'Clube'}
                          </span>
                          <span className="font-mono text-slate-500">
                            {formatDateShortBR(item.data)}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-100 leading-snug">
                          {item.titulo}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">{item.resumo}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Quick Club Logo URL Modal */}
      {logoModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">
                Editar Escudo — {userClub.nome}
              </h3>
              <button
                type="button"
                onClick={() => setLogoModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-4">
              <ClubBadge
                club={{ ...userClub, logoUrl: previewLogoUrl || undefined }}
                size="lg"
              />
              <div className="flex-1 space-y-1.5">
                <label className="block text-xs text-slate-400">
                  Link da Imagem (PNG, JPG, WebP, SVG ou share.google)
                </label>
                <input
                  type="url"
                  value={logoDraft}
                  onChange={(e) => {
                    setLogoDraft(e.target.value);
                    setLogoError(null);
                  }}
                  placeholder="https://... ou https://share.google/..."
                  className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
            {logoError && <p className="text-xs text-rose-400">{logoError}</p>}
            <p className="text-[11px] text-slate-500">
              Suporta links diretos de imagem e links compartilhados do Google (share.google / Drive). Deixe em branco para restaurar o escudo vetorial.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setLogoModalOpen(false)}
                disabled={savingLogo}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingLogo}
                onClick={async () => {
                  setSavingLogo(true);
                  setLogoError(null);
                  try {
                    const res = await prepareImageUrlForSave(logoDraft);
                    if (!res.ok) {
                      setLogoError(res.error ?? 'Link de imagem inválido.');
                      return;
                    }
                    onUpdateClubLogoUrl(userClub.id, res.url);
                    setLogoModalOpen(false);
                  } finally {
                    setSavingLogo(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                {savingLogo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {savingLogo ? 'Resolvendo...' : 'Salvar Escudo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Player Photo URL Modal */}
      {photoModalPlayer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">
                Editar Foto — {photoModalPlayer.nome}
              </h3>
              <button
                type="button"
                onClick={() => setPhotoModalPlayer(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-4">
              <PlayerAvatar
                player={{ ...photoModalPlayer, photoUrl: previewPhotoUrl || undefined }}
                club={userClub}
                size="lg"
              />
              <div className="flex-1 space-y-1.5">
                <label className="block text-xs text-slate-400">
                  URL da Foto (JPG, PNG, WebP ou share.google)
                </label>
                <input
                  type="url"
                  value={photoDraft}
                  onChange={(e) => {
                    setPhotoDraft(e.target.value);
                    setPhotoError(null);
                  }}
                  placeholder="https://... ou https://share.google/..."
                  className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
            {photoError && <p className="text-xs text-rose-400">{photoError}</p>}
            <p className="text-[11px] text-slate-500">
              Links do Google Imagens (share.google) e Google Drive são convertidos automaticamente para a imagem real.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPhotoModalPlayer(null)}
                disabled={savingPhoto}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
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
                    onUpdatePlayerPhotoUrl(photoModalPlayer.id, res.url);
                    setPhotoModalPlayer(null);
                  } finally {
                    setSavingPhoto(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                {savingPhoto ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {savingPhoto ? 'Resolvendo...' : 'Salvar Foto'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
