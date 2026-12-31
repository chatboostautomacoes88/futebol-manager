import { Fragment, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  AlertTriangle,
  Bell,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileSignature,
  Handshake,
  Repeat2,
  Search,
  Tag,
  UserCheck,
  X,
} from 'lucide-react';
import {
  CareerSave,
  Club,
  Division,
  IncomingTransferOffer,
  Player,
  PlayerPosition,
  PlayerTransferRequest,
} from '../../types';
import { usePersistedState } from '../../utils/uiPersistence';
import { evaluatePayrollHealthImpact, syncCareerFinancialHealth } from '../../engine/financeEngine';
import {
  formatCurrencyBRL,
  formatCurrencyEUR,
  getAttributeTextColor,
  getOverallTextColor,
  getPositionFullName,
  getPositionTextColor,
} from '../../engine/formatters';
import {
  CompletedLoanInPayload,
  CompletedRenewalPayload,
  CompletedTransferPayload,
  getPlayerMarketValueEUR,
  getPlayerReleaseClauseBRL,
  isFreeAgentPlayer,
} from '../../engine/transferNegotiation';
import {
  DirectSaleMode,
  MIN_USER_SQUAD_SIZE,
  evaluateDirectSaleOptions,
  getTransferWindowStatus,
} from '../../engine/transferWindow';
import { getLoanRecallBreakFeeBRL } from '../../engine/developmentEngine';
import { AcronymLegend, GlossaryTerm } from '../GlossaryTerm';
import { ClubBadge } from '../ClubBadge';
import { EmptyStateCard } from '../EmptyStateCard';
import { FreeNumericInput } from '../FreeNumericInput';
import { PlayerAvatar } from '../PlayerAvatar';
import { ScrollableTabs } from '../ScrollableTabs';
import { TransferNegotiationModal } from './TransferNegotiationModal';
import { ContractRenewalModal } from './ContractRenewalModal';
import { LoanOutModal } from './LoanOutModal';

interface MarketViewProps {
  career: CareerSave;
  userClub: Club;
  isAdmin?: boolean;
  onCompleteTransfer: (payload: CompletedTransferPayload) => boolean | void;
  onCompleteLoanIn?: (payload: CompletedLoanInPayload) => boolean | void;
  onExerciseLoanBuyOption?: (playerId: string) => void;
  onRecallLoanedPlayer?: (playerId: string) => void;
  onCompleteContractRenewal?: (payload: CompletedRenewalPayload) => boolean | void;
  onRenewalFailedTransferRequest?: (playerId: string, reason: string) => void;
  onRespondTransferRequest?: (requestId: string, action: 'LIST' | 'REJECT') => void;
  onSellPlayer: (playerId: string, mode?: DirectSaleMode) => boolean | void;
  onAcceptOffer?: (offerId: string) => void;
  onRejectOffer?: (offerId: string) => void;
  onCounterOffer?: (offerId: string, requestedValueBRL: number) => void;
  onToggleTransferList: (playerId: string) => void;
  onToggleLoanList?: (playerId: string) => void;
  onLoanOutPlayer?: (
    playerId: string,
    destinationClubId: string,
    wageCoveragePct: number,
    opcaoCompraBRL: number | null,
    taxaEmprestimoBRL: number
  ) => boolean | void;
  onNavigateToFinances?: () => void;
}

const PAGE_SIZE = 25;

export function MarketView({
  career,
  userClub,
  isAdmin: _isAdmin = false,
  onCompleteTransfer,
  onCompleteLoanIn,
  onExerciseLoanBuyOption,
  onRecallLoanedPlayer,
  onCompleteContractRenewal,
  onRenewalFailedTransferRequest,
  onRespondTransferRequest,
  onSellPlayer,
  onAcceptOffer,
  onRejectOffer,
  onCounterOffer,
  onToggleTransferList,
  onToggleLoanList,
  onLoanOutPlayer,
  onNavigateToFinances,
}: MarketViewProps) {
  const [tab, setTab] = usePersistedState<'scout' | 'free' | 'own' | 'offers' | 'loans' | 'feed'>(
    'market_tab',
    'scout',
    ['scout', 'free', 'own', 'offers', 'loans', 'feed']
  );
  const [feedFilter, setFeedFilter] = useState<'ALL' | 'AI' | 'USER' | 'LOAN'>('ALL');
  const [counterOfferDrafts, setCounterOfferDrafts] = useState<Record<string, number>>({});
  const [activeCounterOfferId, setActiveCounterOfferId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [posFilter, setPosFilter] = useState<'ALL' | PlayerPosition>('ALL');
  const [divFilter, setDivFilter] = useState<'ALL' | Division>('ALL');
  const [maxAge, setMaxAge] = useState<number>(40);
  const [minOvr, setMinOvr] = useState<number>(50);
  const [affordableOnly, setAffordableOnly] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const [negotiatingPlayer, setNegotiatingPlayer] = useState<Player | null>(null);
  const [renewingPlayer, setRenewingPlayer] = useState<Player | null>(null);
  const [loaningOutPlayer, setLoaningOutPlayer] = useState<Player | null>(null);
  const [confirmRecallPlayerId, setConfirmRecallPlayerId] = useState<string | null>(null);
  const [confirmSellPlayer, setConfirmSellPlayer] = useState<Player | null>(null);
  const [inspectedPlayerId, setInspectedPlayerId] = useState<string | null>(null);

  const clubMap = useMemo(
    () => new Map(career.clubes.map((c) => [c.id, c])),
    [career.clubes]
  );

  const freeAgentsCount = useMemo(
    () => career.jogadores.filter((p) => isFreeAgentPlayer(p)).length,
    [career.jogadores]
  );

  const userSquadPlayers = useMemo(
    () => career.jogadores.filter((p) => p.clubId === userClub.id),
    [career.jogadores, userClub.id]
  );
  const userSquadCount = userSquadPlayers.length;

  const payrollHealth = useMemo(
    () =>
      evaluatePayrollHealthImpact(userClub, userSquadPlayers, 0, {
        activeSponsor: career.patrocinioAtivo,
        allPlayers: career.jogadores,
      }),
    [userClub, userSquadPlayers, career.patrocinioAtivo, career.jogadores]
  );

  const windowStatus = useMemo(
    () => getTransferWindowStatus(career.temporada.dataAtual),
    [career.temporada.dataAtual]
  );

  const pendingOffers: IncomingTransferOffer[] = useMemo(
    () => (career.propostasRecebidas ?? []).filter((o) => o.status === 'PENDENTE'),
    [career.propostasRecebidas]
  );

  const pendingTransferRequests: PlayerTransferRequest[] = useMemo(
    () =>
      (career.pedidosTransferencia ?? []).filter(
        (r) =>
          r.status === 'PENDENTE' &&
          career.jogadores.some((p) => p.id === r.playerId && p.clubId === userClub.id)
      ),
    [career.pedidosTransferencia, career.jogadores, userClub.id]
  );

  const playerMap = useMemo(
    () => new Map(career.jogadores.map((p) => [p.id, p])),
    [career.jogadores]
  );

  const loanedInPlayers = useMemo(
    () => career.jogadores.filter((p) => p.clubId === userClub.id && p.emprestimo?.clubeDestinoId === userClub.id),
    [career.jogadores, userClub.id]
  );

  const loanedOutPlayers = useMemo(
    () => career.jogadores.filter((p) => p.emprestimo?.clubeOrigemId === userClub.id && p.clubId !== userClub.id),
    [career.jogadores, userClub.id]
  );

  const totalLoansCount = loanedInPlayers.length + loanedOutPlayers.length;

  const marketFeed = useMemo(() => {
    const raw = career.movimentacoesMercado ?? [];
    return raw.filter((rec) => {
      if (feedFilter === 'AI') return !rec.envolveUsuario;
      if (feedFilter === 'USER') return Boolean(rec.envolveUsuario);
      if (feedFilter === 'LOAN') return rec.tipo === 'EMPRESTIMO' || rec.tipo === 'OPCAO_COMPRA';
      return true;
    });
  }, [career.movimentacoesMercado, feedFilter]);

  const activeObligations = useMemo(
    () => career.obrigacoesTransferencia ?? [],
    [career.obrigacoesTransferencia]
  );
  const financialHealth = useMemo(() => syncCareerFinancialHealth(career), [career]);
  const transferBan = financialHealth.transferBan;
  const isBanActive = Boolean(transferBan?.ativo);

  const otherClubsPlayersCount = career.jogadores.length - userSquadCount - freeAgentsCount;

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return career.jogadores
      .filter((p) => {
        const isFree = isFreeAgentPlayer(p);
        if (tab === 'scout' && (p.clubId === userClub.id || isFree)) return false;
        if (tab === 'free' && !isFree) return false;
        if (tab === 'own' && p.clubId !== userClub.id) return false;
        if (posFilter !== 'ALL' && p.posicao !== posFilter) return false;
        if (p.idade > maxAge) return false;
        if (p.overall < minOvr) return false;
        if (affordableOnly && tab === 'scout' && p.valorMercado * 0.5 > userClub.orcamentoAtual) {
          return false;
        }
        const club = clubMap.get(p.clubId);
        if (tab === 'scout' && divFilter !== 'ALL' && club?.divisao !== divFilter) return false;
        if (q) {
          return (
            p.nome.toLowerCase().includes(q) ||
            (club?.nome.toLowerCase().includes(q) ?? false) ||
            (club?.sigla.toLowerCase().includes(q) ?? false)
          );
        }
        return true;
      })
      .sort((a, b) => b.overall - a.overall || a.idade - b.idade);
  }, [
    career.jogadores,
    tab,
    userClub.id,
    userClub.orcamentoAtual,
    posFilter,
    maxAge,
    minOvr,
    affordableOnly,
    divFilter,
    clubMap,
    search,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredPlayers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredPlayers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const inspectedPlayer = useMemo(
    () => (inspectedPlayerId ? career.jogadores.find((p) => p.id === inspectedPlayerId) ?? null : null),
    [career.jogadores, inspectedPlayerId]
  );

  const directSaleEval = useMemo(
    () => (confirmSellPlayer ? evaluateDirectSaleOptions(career, confirmSellPlayer) : null),
    [career, confirmSellPlayer]
  );

  const openPlayerInspector = (player: Player) => {
    setInspectedPlayerId(player.id);
  };

  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <section className="bg-[#121824] border border-slate-800/90 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <ScrollableTabs
          fadeBgClass="from-[#0B0F17]"
          className="bg-[#0B0F17] rounded-xl border border-slate-800/80 p-1 w-full sm:w-auto"
          ariaLabel="Abas do mercado"
        >
          <div role="tablist" aria-label="Abas do mercado" className="flex items-center gap-1 min-w-max">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'scout'}
              onClick={() => {
                setTab('scout');
                setPage(1);
                setExpandedPlayerId(null);
              }}
              className={`min-h-[44px] sm:min-h-[38px] px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'scout' ? 'bg-slate-800 text-slate-100' : 'text-slate-300 hover:text-white'
              }`}
            >
              Clubes ({otherClubsPlayersCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'free'}
              onClick={() => {
                setTab('free');
                setPage(1);
                setExpandedPlayerId(null);
              }}
              className={`min-h-[44px] sm:min-h-[38px] px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'free'
                  ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Livres ({freeAgentsCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'own'}
              onClick={() => {
                setTab('own');
                setPage(1);
                setExpandedPlayerId(null);
              }}
              className={`min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'own' ? 'bg-slate-800 text-slate-100' : 'text-slate-300 hover:text-white'
              }`}
            >
              Elenco &amp; Contratos ({userSquadCount})
              {pendingTransferRequests.length > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white font-mono text-[10px] font-bold leading-none">
                  {pendingTransferRequests.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'offers'}
              onClick={() => {
                setTab('offers');
                setPage(1);
                setExpandedPlayerId(null);
              }}
              className={`min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'offers'
                  ? 'bg-amber-500/20 text-amber-300 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Propostas
              {pendingOffers.length > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-mono text-[10px] font-bold leading-none">
                  {pendingOffers.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'loans'}
              onClick={() => {
                setTab('loans');
                setPage(1);
                setExpandedPlayerId(null);
              }}
              className={`min-h-[44px] sm:min-h-[38px] px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'loans'
                  ? 'bg-sky-500/20 text-sky-300 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Empréstimos{totalLoansCount > 0 ? ` (${totalLoansCount})` : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'feed'}
              onClick={() => {
                setTab('feed');
                setPage(1);
                setExpandedPlayerId(null);
              }}
              className={`min-h-[44px] sm:min-h-[38px] px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'feed'
                  ? 'bg-slate-800 text-slate-100 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Movimentações ({(career.movimentacoesMercado ?? []).length})
            </button>
          </div>
        </ScrollableTabs>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-x-4 gap-y-1 text-xs tabular-nums shrink-0">
          <div>
            <span className="text-slate-400">Folha/Receita: </span>
            <span
              className={`font-mono font-bold whitespace-nowrap ${
                payrollHealth.excedeCritico85
                  ? 'text-rose-400'
                  : payrollHealth.excedeLimite70
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }`}
              title={`Folha mensal ${formatCurrencyBRL(payrollHealth.folhaAtualMensal, true)} vs Receita mensal média ${formatCurrencyBRL(payrollHealth.receitaMensalMedia, true)}`}
            >
              {payrollHealth.percentualAtual}%
            </span>
          </div>
          <div>
            <span className="text-slate-400">Caixa: </span>
            <span
              className={`font-mono font-bold whitespace-nowrap ${
                userClub.orcamentoAtual < 0 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {formatCurrencyBRL(userClub.orcamentoAtual, true)}
            </span>
          </div>
        </div>
      </section>

      {isBanActive && transferBan && (
        <section className="bg-rose-950/30 border border-rose-500/40 rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-rose-200">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="font-semibold text-rose-100">
                Transfer Ban Ativo
                {transferBan.dividaPendenteBRL > 0
                  ? ` · Pendência ${formatCurrencyBRL(transferBan.dividaPendenteBRL, true)}`
                  : ''}
                :
              </span>{' '}
              <span className="text-rose-200/85">
                compras, empréstimos de entrada e livres bloqueados; renovações, base e vendas seguem liberadas.
              </span>
            </div>
          </div>
          {onNavigateToFinances && (
            <button
              type="button"
              onClick={onNavigateToFinances}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-100 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer self-start sm:self-center"
            >
              Regularizar em Finanças
            </button>
          )}
        </section>
      )}

      {payrollHealth.excedeLimite70 && (
        <section
          className={`rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs border ${
            payrollHealth.excedeCritico85
              ? 'bg-rose-950/25 border-rose-500/40 text-rose-200'
              : 'bg-amber-950/20 border-amber-500/40 text-amber-200'
          }`}
        >
          <AlertTriangle
            className={`w-3.5 h-3.5 shrink-0 ${
              payrollHealth.excedeCritico85 ? 'text-rose-400' : 'text-amber-400'
            }`}
          />
          <span>
            <strong className="text-white">Folha em {payrollHealth.percentualAtual}% da receita</strong>{' '}
            ({formatCurrencyBRL(payrollHealth.folhaAtualMensal, true)}/mês · teto recomendado 70%). Enxugue a folha antes de contratações caras.
          </span>
        </section>
      )}

      {/* Transfer Window Status Strip */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
          <span
            className={`font-semibold ${
              windowStatus.isMarketOpen ? 'text-emerald-400' : 'text-amber-300'
            }`}
          >
            {windowStatus.activeWindowLabel}
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-slate-300">{windowStatus.periodLabel}</span>
          {activeObligations.length > 0 && (
            <>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-400">
                {activeObligations.length} compromisso(s) em parcelas
              </span>
            </>
          )}
        </div>
        <span
          className={`text-[11px] font-semibold whitespace-nowrap ${
            windowStatus.isMarketOpen ? 'text-emerald-300' : 'text-amber-300'
          }`}
        >
          {windowStatus.isMarketOpen
            ? windowStatus.daysUntilClose === 0
              ? 'Último dia da janela'
              : `Fecha em ${windowStatus.daysUntilClose}d`
            : `Reabre em ${windowStatus.daysUntilNextOpen}d`}
        </span>
      </section>

      {tab === 'offers' ? (
        <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">
              Propostas de Clubes Interessados ({pendingOffers.length})
            </h3>
            <span className="text-xs text-slate-400">
              Clubes da IA sondam destaques, jovens e atletas listados durante a janela
            </span>
          </div>
          {pendingOffers.length === 0 ? (
            <EmptyStateCard
              icon={Bell}
              title="Nenhuma proposta recebida no momento"
              description={
                windowStatus.isMarketOpen
                  ? `A janela está aberta (${windowStatus.periodLabel}). Clubes das Séries A e B enviam propostas por atletas listados e destaques do ${userClub.nome}.`
                  : `A janela de transferências está fechada agora (${windowStatus.nextWindowLabel}). Assim que reabrir, clubes voltarão a enviar propostas.`
              }
              hints={[
                'Acesse "Elenco & Contratos" e clique em "Listar" nos jogadores que você aceita negociar para atrair ofertas imediatamente.',
                'Avance datas ou dispute rodadas com a janela aberta — clubes da IA também sondam jovens promissores e titulares em boa fase.',
                'Quando uma proposta chegar, você poderá aceitar, recusar ou enviar uma contraproposta pelo valor desejado.',
              ]}
              actions={[
                {
                  label: 'Listar Jogadores em Elenco & Contratos',
                  onClick: () => {
                    setTab('own');
                    setPage(1);
                    setExpandedPlayerId(null);
                  },
                  variant: 'primary',
                },
                {
                  label: 'Ver Movimentações da Janela',
                  onClick: () => {
                    setTab('feed');
                    setPage(1);
                    setExpandedPlayerId(null);
                  },
                },
              ]}
            />
          ) : (
            <div className="divide-y divide-slate-800/70">
              {pendingOffers.map((offer) => {
                const player = playerMap.get(offer.playerId);
                const buyer = clubMap.get(offer.buyerClubId);
                if (!player || !buyer) return null;
                const isLoanOffer = offer.tipo === 'EMPRESTIMO';
                const isCounterOpen = activeCounterOfferId === offer.id;
                const draftVal =
                  counterOfferDrafts[offer.id] ??
                  Math.round((offer.valorBRL * 1.15) / 50_000) * 50_000;
                return (
                  <div
                    key={offer.id}
                    className="p-4 flex flex-col gap-3 hover:bg-slate-800/20"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-start gap-3 min-w-0">
                        <ClubBadge club={buyer} size="md" />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-slate-100">{buyer.nome}</span>
                            <span className="text-slate-500">·</span>
                            <span className="text-slate-400">Série {buyer.divisao}</span>
                            <span className="text-slate-500">·</span>
                            <span
                              className={`font-semibold ${
                                isLoanOffer ? 'text-sky-300' : 'text-emerald-300'
                              }`}
                            >
                              {isLoanOffer ? 'Empréstimo' : 'Compra Definitiva'}
                            </span>
                            <span className="text-slate-500">·</span>
                            <span className="font-mono text-amber-300 font-semibold tabular-nums">
                              {isLoanOffer ? 'Taxa ' : ''}
                              {formatCurrencyBRL(offer.valorBRL, true)}
                            </span>
                            {isLoanOffer && offer.salarioPercentualClubeDestino && (
                              <span className="text-[11px] font-mono text-sky-300">
                                ({offer.salarioPercentualClubeDestino}% salário
                                {offer.opcaoCompraBRL
                                  ? ` · Opção ${formatCurrencyBRL(offer.opcaoCompraBRL, true)}`
                                  : ''}
                                )
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                            <PlayerAvatar player={player} club={userClub} size="xs" />
                            <span className="font-medium">{player.nome}</span>
                            <span className={`font-mono font-bold ${getPositionTextColor(player.posicao)}`}>
                              {player.posicao}
                            </span>
                            <span className="font-mono text-slate-400">OVR {player.overall}</span>
                            <span className="text-slate-500">
                              (Mercado: {formatCurrencyBRL(player.valorMercado, true)})
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 leading-relaxed">{offer.mensagem}</p>
                          <div className="text-[10px] text-slate-500 font-mono">
                            Recebida em {offer.data.split('-').reverse().join('/')} · Válida até{' '}
                            {offer.expiraEm.split('-').reverse().join('/')}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onRejectOffer?.(offer.id)}
                          className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                        >
                          Recusar
                        </button>
                        {onCounterOffer && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveCounterOfferId(isCounterOpen ? null : offer.id);
                              setCounterOfferDrafts((prev) => ({
                                ...prev,
                                [offer.id]:
                                  prev[offer.id] ??
                                  Math.max(100_000, Math.round((offer.valorBRL * 1.15) / 50_000) * 50_000),
                              }));
                            }}
                            className="px-3 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-200 transition-colors cursor-pointer"
                          >
                            Contrapropor
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onAcceptOffer?.(offer.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {isLoanOffer ? 'Aceitar Empréstimo' : 'Aceitar Venda'}
                        </button>
                      </div>
                    </div>

                    {isCounterOpen && onCounterOffer && (
                      <div className="bg-[#0B0F17] border border-amber-500/30 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-slate-300 font-medium">
                            {isLoanOffer ? 'Pedir taxa de empréstimo (R$):' : 'Pedir valor de venda (R$):'}
                          </span>
                          <FreeNumericInput
                            value={draftVal}
                            onChange={(val) =>
                              setCounterOfferDrafts((prev) => ({
                                ...prev,
                                [offer.id]: val,
                              }))
                            }
                            placeholder="Digite o valor em R$"
                            ariaLabel={
                              isLoanOffer
                                ? 'Valor da contraproposta de taxa de empréstimo em reais'
                                : 'Valor da contraproposta de venda em reais'
                            }
                            className="w-40 bg-[#121824] border border-slate-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 tabular-nums focus:outline-none focus:border-amber-400"
                          />
                          <span className="font-mono text-amber-300">
                            {draftVal > 0 ? formatCurrencyBRL(draftVal, true) : 'Informe um valor'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveCounterOfferId(null)}
                            className="px-2.5 py-1.5 rounded-md bg-slate-800 text-slate-300 text-xs cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={draftVal <= 0}
                            onClick={() => {
                              if (draftVal <= 0) return;
                              onCounterOffer(offer.id, draftVal);
                              setActiveCounterOfferId(null);
                            }}
                            className="px-3 py-1.5 rounded-md bg-amber-400 hover:bg-amber-300 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-xs cursor-pointer"
                          >
                            Enviar Contraproposta
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : tab === 'loans' ? (
        <div className="space-y-6">
          {/* Emprestados ao meu clube (Entrada) */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Emprestados ao {userClub.nome} ({loanedInPlayers.length})
              </h3>
              <span className="text-xs text-slate-400">
                Negocie empréstimos com opção de compra na aba &quot;Clubes&quot;
              </span>
            </div>
            {loanedInPlayers.length === 0 ? (
              <EmptyStateCard
                compact
                icon={Repeat2}
                title="Nenhum reforço por empréstimo no elenco"
                description="Você pode trazer atletas de outros clubes pagando apenas parte do salário e definindo uma opção de compra futura."
                actions={[
                  {
                    label: 'Buscar Empréstimo em Clubes',
                    onClick: () => {
                      setTab('scout');
                      setPage(1);
                      setExpandedPlayerId(null);
                    },
                    variant: 'primary',
                  },
                ]}
              />
            ) : (
              <div className="divide-y divide-slate-800/70">
                {loanedInPlayers.map((p) => {
                  const loan = p.emprestimo!;
                  const originClub = clubMap.get(loan.clubeOrigemId);
                  const userMonthlyShare = Math.round(
                    (p.salarioMensal * loan.salarioPercentualClubeDestino) / 100
                  );
                  const canExerciseOption =
                    Boolean(loan.opcaoCompraBRL && loan.opcaoCompraBRL > 0) &&
                    !isBanActive &&
                    userClub.orcamentoAtual >= (loan.opcaoCompraBRL ?? 0);
                  return (
                    <div
                      key={p.id}
                      className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <PlayerAvatar player={p} club={userClub} size="sm" />
                        <div className="min-w-0 space-y-0.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-100">{p.nome}</span>
                            <span className={`font-mono font-bold ${getPositionTextColor(p.posicao)}`}>
                              {p.posicao}
                            </span>
                            <span className="font-mono text-slate-300">OVR {p.overall}</span>
                            <span className="text-slate-500">·</span>
                            <span className="text-slate-400">
                              Origem: {originClub?.nome ?? 'Clube brasileiro'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                            Até fim de {loan.ateTemporada} · Você paga {loan.salarioPercentualClubeDestino}% do salário (
                            {formatCurrencyBRL(userMonthlyShare, true)}/mês)
                            {loan.opcaoCompraBRL
                              ? ` · Opção de compra: ${formatCurrencyBRL(loan.opcaoCompraBRL, true)}`
                              : ' · Sem opção de compra'}
                          </div>
                        </div>
                      </div>
                      {loan.opcaoCompraBRL && loan.opcaoCompraBRL > 0 && onExerciseLoanBuyOption && (
                        <button
                          type="button"
                          disabled={!canExerciseOption}
                          onClick={() => onExerciseLoanBuyOption(p.id)}
                          className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-xs cursor-pointer shrink-0"
                        >
                          Exercer Opção ({formatCurrencyBRL(loan.opcaoCompraBRL, true)})
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Emprestados para fora (Saída) */}
          <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Cedidos por Empréstimo ({loanedOutPlayers.length})
              </h3>
              <span className="text-xs text-slate-400">
                Retornam automaticamente ao fim da temporada (salvo opção de compra exercida)
              </span>
            </div>
            {loanedOutPlayers.length === 0 ? (
              <EmptyStateCard
                compact
                icon={Handshake}
                title={`Nenhum atleta do ${userClub.nome} cedido por empréstimo`}
                description="Use o botão Emprestar na aba Elenco & Contratos para negociar empréstimo imediato com clubes interessados, ou liste atletas para empréstimo e receba propostas na aba Propostas."
                actions={[
                  {
                    label: 'Ver Elenco & Contratos',
                    onClick: () => {
                      setTab('own');
                      setPage(1);
                      setExpandedPlayerId(null);
                    },
                  },
                ]}
              />
            ) : (
              <div className="divide-y divide-slate-800/70">
                {loanedOutPlayers.map((p) => {
                  const loan = p.emprestimo!;
                  const destClub = clubMap.get(loan.clubeDestinoId);
                  const breakFeeBRL = getLoanRecallBreakFeeBRL(p);
                  const canAffordBreakFee = userClub.orcamentoAtual >= breakFeeBRL;
                  const isConfirmingRecall = confirmRecallPlayerId === p.id;
                  return (
                    <div key={p.id} className="p-4 space-y-3">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <PlayerAvatar player={p} club={destClub} size="sm" />
                          <div className="min-w-0 space-y-0.5 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-100">{p.nome}</span>
                              <span className={`font-mono font-bold ${getPositionTextColor(p.posicao)}`}>
                                {p.posicao}
                              </span>
                              <span className="font-mono text-slate-300 tabular-nums">OVR {p.overall}</span>
                              <span className="text-slate-500">·</span>
                              <span className="text-sky-300">No {destClub?.nome ?? 'Clube parceiro'}</span>
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                              {p.estatisticas.jogos} jogos · {p.estatisticas.minutos} min · Destino paga{' '}
                              {loan.salarioPercentualClubeDestino}% do salário
                              {loan.taxaEmprestimoBRL && loan.taxaEmprestimoBRL > 0
                                ? ` · Taxa: ${formatCurrencyBRL(loan.taxaEmprestimoBRL, true)}`
                                : ''}
                              {loan.opcaoCompraBRL
                                ? ` · Opção: ${formatCurrencyBRL(loan.opcaoCompraBRL, true)}`
                                : ''}
                            </div>
                          </div>
                        </div>
                        {onRecallLoanedPlayer && (
                          <button
                            type="button"
                            disabled={!windowStatus.isMarketOpen}
                            title={
                              !windowStatus.isMarketOpen
                                ? `Retorno antecipado só é permitido com a janela aberta (${windowStatus.nextWindowLabel}).`
                                : `Chamar de volta mediante taxa de quebra de ${formatCurrencyBRL(breakFeeBRL, true)}`
                            }
                            onClick={() =>
                              setConfirmRecallPlayerId(isConfirmingRecall ? null : p.id)
                            }
                            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
                          >
                            {!windowStatus.isMarketOpen
                              ? 'Janela Fechada'
                              : `Chamar de Volta (${formatCurrencyBRL(breakFeeBRL, true)})`}
                          </button>
                        )}
                      </div>

                      {isConfirmingRecall && onRecallLoanedPlayer && (
                        <div className="rounded-lg bg-[#0B0F17] border border-amber-500/40 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                          <div className="space-y-0.5">
                            <div className="text-amber-200 font-semibold">
                              Confirmar retorno antecipado de {p.nome}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                              Taxa de quebra contratual:{' '}
                              <strong className="text-amber-300">
                                {formatCurrencyBRL(breakFeeBRL, true)}
                              </strong>{' '}
                              (creditada ao {destClub?.nome ?? 'clube destino'}).
                              {!canAffordBreakFee && (
                                <span className="text-rose-400 ml-1">
                                  Caixa insuficiente ({formatCurrencyBRL(userClub.orcamentoAtual, true)}).
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmRecallPlayerId(null)}
                              className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 whitespace-nowrap cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={!canAffordBreakFee}
                              onClick={() => {
                                onRecallLoanedPlayer(p.id);
                                setConfirmRecallPlayerId(null);
                              }}
                              className="px-3.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            >
                              Pagar Taxa e Recolher
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : tab === 'feed' ? (
        <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Movimentações do Mercado ({marketFeed.length})
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Transferências concluídas entre clubes da IA, empréstimos, livres e fins de contrato
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'ALL', label: 'Todas' },
                  { id: 'AI', label: 'Clubes da IA' },
                  { id: 'USER', label: 'Meu Clube' },
                  { id: 'LOAN', label: 'Empréstimos' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFeedFilter(f.id)}
                  className={`px-2.5 py-1.5 rounded-md font-medium cursor-pointer ${
                    feedFilter === f.id
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-[#0B0F17] text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {marketFeed.length === 0 ? (
            <EmptyStateCard
              compact
              icon={ArrowLeftRight}
              title={
                feedFilter === 'ALL'
                  ? 'Nenhuma movimentação registrada ainda'
                  : 'Nenhuma movimentação neste filtro'
              }
              description={
                feedFilter === 'ALL'
                  ? 'Avance datas durante a janela de transferências para acompanhar contratações, vendas e empréstimos dos 40 clubes em tempo real.'
                  : 'Tente visualizar todas as movimentações ou avance rodadas com a janela aberta.'
              }
              actions={
                feedFilter !== 'ALL'
                  ? [
                      {
                        label: 'Mostrar Todas as Movimentações',
                        onClick: () => setFeedFilter('ALL'),
                        variant: 'primary',
                      },
                    ]
                  : [
                      {
                        label: 'Explorar Jogadores de Clubes',
                        onClick: () => {
                          setTab('scout');
                          setPage(1);
                        },
                        variant: 'primary',
                      },
                    ]
              }
            />
          ) : (
            <div className="divide-y divide-slate-800/70">
              {marketFeed.map((rec) => {
                const typeLabel =
                  rec.tipo === 'COMPRA'
                    ? 'Compra'
                    : rec.tipo === 'TROCA'
                      ? 'Troca'
                      : rec.tipo === 'EMPRESTIMO'
                        ? 'Empréstimo'
                        : rec.tipo === 'OPCAO_COMPRA'
                          ? 'Opção Exercida'
                          : rec.tipo === 'FIM_CONTRATO'
                            ? 'Fim de Contrato'
                            : 'Livre';
                const typeColor =
                  rec.tipo === 'EMPRESTIMO'
                    ? 'text-sky-300'
                    : rec.tipo === 'TROCA'
                      ? 'text-violet-300'
                      : rec.tipo === 'FIM_CONTRATO'
                        ? 'text-amber-300'
                        : rec.tipo === 'LIVRE'
                          ? 'text-emerald-300'
                          : 'text-slate-200';
                return (
                  <div
                    key={rec.id}
                    className={`px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                      rec.envolveUsuario ? 'bg-emerald-950/15' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {rec.data.split('-').reverse().join('/')}
                        </span>
                        <span className={`font-semibold ${typeColor}`}>{typeLabel}</span>
                        <span className="font-bold text-slate-100">{rec.playerNome}</span>
                        <span className={`font-mono font-bold ${getPositionTextColor(rec.posicao)}`}>
                          {rec.posicao}
                        </span>
                        <span className="font-mono text-slate-400">OVR {rec.overall}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {rec.fromClubNome} → <strong className="text-slate-200">{rec.toClubNome}</strong>
                        {rec.detalhe ? ` · ${rec.detalhe}` : ''}
                      </div>
                    </div>
                    <div className="font-mono font-semibold text-emerald-400 tabular-nums shrink-0">
                      {rec.valorBRL > 0 ? formatCurrencyBRL(rec.valorBRL, true) : 'Sem taxa'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <>
      {/* Dissatisfied Players Requesting Transfer List */}
      {tab === 'own' && pendingTransferRequests.length > 0 && (
        <section className="bg-[#121824] border border-rose-500/35 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-rose-500/20 bg-rose-950/20 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                Pedidos de Transferência por Insatisfação ({pendingTransferRequests.length})
              </span>
            </div>
            <span className="text-[11px] text-rose-300/80">
              Atenda o pedido, negocie uma renovação para acalmar o atleta ou recuse
            </span>
          </div>
          <div className="divide-y divide-slate-800/70">
            {pendingTransferRequests.map((req) => {
              const p = playerMap.get(req.playerId);
              if (!p) return null;
              return (
                <div
                  key={req.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-800/20"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <PlayerAvatar player={p} club={userClub} size="sm" />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-slate-100">{p.nome}</span>
                        <span className={`font-mono font-bold ${getPositionTextColor(p.posicao)}`}>
                          {p.posicao}
                        </span>
                        <span className="font-mono text-slate-400">OVR {p.overall}</span>
                        <span className="text-slate-600">·</span>
                        <span className="font-mono text-rose-400">Moral {p.atributos.moral}%</span>
                        <span className="text-slate-600">·</span>
                        <span className="font-mono text-slate-400">Contrato {p.contratoAteAno}</span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">{req.motivo}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRespondTransferRequest?.(req.id, 'LIST')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold text-xs cursor-pointer"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      Colocar na Lista
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenewingPlayer(p)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 font-semibold text-xs cursor-pointer"
                    >
                      <FileSignature className="w-3.5 h-3.5" />
                      Tentar Renovar
                    </button>
                    <button
                      type="button"
                      onClick={() => onRespondTransferRequest?.(req.id, 'REJECT')}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-300 cursor-pointer"
                    >
                      Recusar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Filter Bar */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div className="sm:col-span-2">
          <label htmlFor="market-search" className="block text-xs text-slate-300 mb-1.5">
            Buscar jogador ou clube
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              id="market-search"
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Nome, clube ou sigla..."
              className="min-h-[44px] sm:min-h-[38px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div>
          <label htmlFor="market-pos" className="block text-xs text-slate-300 mb-1.5">
            Posição
          </label>
          <select
            id="market-pos"
            value={posFilter}
            onChange={(e) => {
              setPosFilter(e.target.value as 'ALL' | PlayerPosition);
              setPage(1);
            }}
            className="min-h-[44px] sm:min-h-[38px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-2 text-xs sm:text-sm text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
          >
            <option value="ALL">Todas</option>
            <option value="GOL">GOL</option>
            <option value="ZAG">ZAG</option>
            <option value="LAT">LAT</option>
            <option value="MEI">MEI</option>
            <option value="ATA">ATA</option>
          </select>
        </div>

        <div>
          <label htmlFor="market-div" className="block text-xs text-slate-300 mb-1.5">
            Divisão
          </label>
          <select
            id="market-div"
            value={divFilter}
            onChange={(e) => {
              setDivFilter(e.target.value as 'ALL' | Division);
              setPage(1);
            }}
            disabled={tab !== 'scout'}
            className="min-h-[44px] sm:min-h-[38px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-2 text-xs sm:text-sm text-slate-100 disabled:opacity-40 focus:outline-none focus:border-emerald-500 cursor-pointer"
          >
            <option value="ALL">Séries A e B</option>
            <option value="A">Série A</option>
            <option value="B">Série B</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="market-ovr" className="block text-xs text-slate-300 mb-1.5">
              OVR Mín.
            </label>
            <FreeNumericInput
              id="market-ovr"
              value={minOvr}
              emptyValue={0}
              maxDigits={2}
              placeholder="0"
              onChange={(val) => {
                setMinOvr(val);
                setPage(1);
              }}
              className="min-h-[44px] sm:min-h-[38px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-2 text-xs sm:text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label htmlFor="market-age" className="block text-xs text-slate-300 mb-1.5">
              Idade Máx.
            </label>
            <FreeNumericInput
              id="market-age"
              value={maxAge}
              emptyValue={99}
              maxDigits={2}
              placeholder="Qualquer"
              onChange={(val) => {
                setMaxAge(val);
                setPage(1);
              }}
              className="min-h-[44px] sm:min-h-[38px] w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-2 text-xs sm:text-sm font-mono text-slate-100 tabular-nums focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end min-h-[44px] sm:min-h-[38px]">
          {tab === 'scout' && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer select-none py-2">
              <input
                type="checkbox"
                checked={affordableOnly}
                onChange={(e) => {
                  setAffordableOnly(e.target.checked);
                  setPage(1);
                }}
                className="w-4 h-4 rounded border-slate-700 bg-[#0B0F17] accent-emerald-500"
              />
              Viável no caixa
            </label>
          )}
        </div>
      </section>

      {/* Results Table */}
      <section className="bg-[#121824] border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
          <span className="tabular-nums">
            {filteredPlayers.length} jogadores{' '}
            <span className="hidden sm:inline text-slate-400">· Clique no nome para ver ficha</span>
            <span className="sm:hidden text-slate-400">· Toque na linha para detalhes e ações</span>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Página anterior"
              className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="font-mono tabular-nums px-1 text-slate-200">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Próxima página"
              className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800/80 text-slate-400">
                <th className="py-3 pl-3 sm:pl-5 pr-1.5 sm:pr-2 font-medium">
                  <GlossaryTerm term="Pos" />
                </th>
                <th className="py-3 px-1.5 sm:px-2 font-medium">Jogador</th>
                <th className="py-3 px-2 font-medium hidden md:table-cell">Clube</th>
                <th className="py-3 px-2 font-medium text-right hidden lg:table-cell">Idade</th>
                <th className="py-3 px-1.5 sm:px-2 font-medium text-right">
                  <GlossaryTerm term="OVR" />
                </th>
                <th className="py-3 px-2 font-medium text-right hidden lg:table-cell">
                  <GlossaryTerm term="POT" />
                </th>
                <th className="py-3 px-2 font-medium text-right hidden xl:table-cell">Salário/mês</th>
                <th className="py-3 px-1.5 sm:px-2 font-medium text-right">Valor</th>
                <th className="py-3 pl-2 pr-5 font-medium text-right hidden md:table-cell">Ação</th>
                <th className="py-3 pl-1 pr-3 font-medium text-right md:hidden w-8">
                  <span className="sr-only">Expandir</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={10}>
                    <EmptyStateCard
                      compact
                      icon={Search}
                      title="Nenhum jogador encontrado com esses filtros"
                      description="Reduza o Overall mínimo, aumente a idade máxima ou desmarque 'Viável no caixa' para ampliar os resultados."
                      actions={[
                        {
                          label: 'Limpar Filtros',
                          onClick: () => {
                            setSearch('');
                            setPosFilter('ALL');
                            setDivFilter('ALL');
                            setMinOvr(55);
                            setMaxAge(40);
                            setAffordableOnly(false);
                            setPage(1);
                          },
                          variant: 'primary',
                        },
                      ]}
                    />
                  </td>
                </tr>
              ) : (
                pageItems.map((player) => {
                  const isFree = isFreeAgentPlayer(player);
                  const club = isFree ? undefined : clubMap.get(player.clubId);
                  const valEur = getPlayerMarketValueEUR(player);
                  const isExpanded = expandedPlayerId === player.id;
                  return (
                    <Fragment key={player.id}>
                      <tr
                        onClick={() => {
                          if (window.innerWidth < 768) {
                            setExpandedPlayerId(isExpanded ? null : player.id);
                          }
                        }}
                        className="hover:bg-slate-800/30 transition-colors md:cursor-default cursor-pointer"
                      >
                        <td className={`py-2.5 pl-3 sm:pl-5 pr-1.5 sm:pr-2 font-mono font-bold ${getPositionTextColor(player.posicao)}`}>
                          {player.posicao}
                        </td>
                        <td className="py-2.5 px-1.5 sm:px-2 max-w-[160px] sm:max-w-none">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openPlayerInspector(player);
                            }}
                            className="flex items-center gap-2 sm:gap-2.5 text-left group cursor-pointer min-w-0 max-w-full"
                          >
                            <PlayerAvatar player={player} club={club} size="sm" />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-100 group-hover:text-emerald-300 transition-colors truncate">
                                {player.nome}
                                {player.ehBaseOuCoringa && (
                                  <span className="ml-1 text-[10px] text-emerald-400 hidden sm:inline">· Base</span>
                                )}
                                {player.listadoTransferencia && (
                                  <span className="ml-1 text-[10px] text-amber-400">· List. Venda</span>
                                )}
                                {player.listadoEmprestimo && (
                                  <span className="ml-1 text-[10px] text-sky-400">· List. Emp.</span>
                                )}
                                {player.pediuTransferencia && (
                                  <span className="ml-1 text-[10px] text-rose-400 font-semibold">
                                    · Saída
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                <span className="md:hidden text-slate-400">
                                  {isFree ? 'Livre' : club?.sigla ?? '—'} · {player.idade}a
                                </span>
                                <span className="hidden md:inline">
                                  {player.posicaoDetalhada ?? getPositionFullName(player.posicao)}
                                  {!isFree && (
                                    <span
                                      className={
                                        tab === 'own' && player.contratoAteAno <= career.temporada.ano
                                          ? ' text-rose-400 font-semibold'
                                          : tab === 'own' && player.contratoAteAno <= career.temporada.ano + 1
                                            ? ' text-amber-400 font-medium'
                                            : ''
                                      }
                                    >
                                      {tab === 'own' && player.contratoAteAno <= career.temporada.ano && !player.emprestimo
                                        ? ` · Expira ${player.contratoAteAno} (sai livre)`
                                        : ` · Contrato ${player.contratoAteAno}`}
                                    </span>
                                  )}
                                  {!isFree && (
                                    <span className="text-slate-500">
                                      {` · Multa ${formatCurrencyBRL(
                                        getPlayerReleaseClauseBRL(player, club?.reputacao ?? 75),
                                        true
                                      )}`}
                                    </span>
                                  )}
                                  {tab === 'own' && player.emprestimo && (
                                    <span className="text-sky-400 font-medium"> · Emprestado</span>
                                  )}
                                  {tab === 'own' && (
                                    <span
                                      className={
                                        player.atributos.moral <= 55 ? ' text-rose-400' : ' text-slate-500'
                                      }
                                    >
                                      {` · Moral ${player.atributos.moral}%`}
                                    </span>
                                  )}
                                </span>
                              </div>
                            </div>
                          </button>
                        </td>
                        <td className="py-2.5 px-2 hidden md:table-cell">
                          {isFree ? (
                            <span className="text-emerald-400 font-medium whitespace-nowrap">
                              Livre no Mercado
                            </span>
                          ) : (
                            club && (
                              <div className="flex items-center gap-2 whitespace-nowrap">
                                <ClubBadge club={club} size="xs" />
                                <span className="text-slate-300">{club.nome}</span>
                                <span className="text-slate-600 text-[10px]">Série {club.divisao}</span>
                              </div>
                            )
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-400 tabular-nums hidden lg:table-cell">
                          {player.idade}
                        </td>
                        <td className={`py-2.5 px-1.5 sm:px-2 text-right font-mono font-bold text-sm tabular-nums ${getOverallTextColor(player.overall)}`}>
                          {player.overall}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-400 tabular-nums hidden lg:table-cell">
                          {player.potencial}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-400 tabular-nums whitespace-nowrap hidden xl:table-cell">
                          {formatCurrencyBRL(player.salarioMensal, true)}
                        </td>
                        <td className="py-2.5 px-1.5 sm:px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {isFree ? (
                            <span className="text-emerald-400 font-semibold text-[11px] sm:text-xs">Livre</span>
                          ) : (
                            <div>
                              <div className="text-slate-200 font-medium text-[11px] sm:text-xs">
                                {formatCurrencyEUR(valEur, true)}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {formatCurrencyBRL(player.valorMercado, true)}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 pr-5 text-right whitespace-nowrap hidden md:table-cell">
                          {tab === 'scout' ? (
                            <button
                              type="button"
                              disabled={isBanActive || !windowStatus.isMarketOpen}
                              onClick={() => setNegotiatingPlayer(player)}
                              title={
                                isBanActive
                                  ? 'Transfer Ban ativo: regularize as pendências em Finanças'
                                  : !windowStatus.isMarketOpen
                                    ? `Janela fechada (${windowStatus.nextWindowLabel}). Use a aba Livres ou aguarde a reabertura.`
                                    : undefined
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 disabled:cursor-not-allowed text-emerald-300 border border-emerald-500/35 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Handshake className="w-3.5 h-3.5" />
                              {isBanActive
                                ? 'Transfer Ban'
                                : !windowStatus.isMarketOpen
                                  ? 'Janela Fechada'
                                  : 'Negociar'}
                            </button>
                          ) : tab === 'free' ? (
                            <button
                              type="button"
                              disabled={isBanActive}
                              onClick={() => setNegotiatingPlayer(player)}
                              title={
                                isBanActive
                                  ? 'Transfer Ban ativo: contratação de agentes livres bloqueada'
                                  : undefined
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              {isBanActive ? 'Transfer Ban' : 'Negociar Contrato'}
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setRenewingPlayer(player)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 whitespace-nowrap transition-colors cursor-pointer"
                              >
                                <FileSignature className="w-3 h-3" />
                                Renovar
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(player.emprestimo)}
                                onClick={() => onToggleTransferList(player.id)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap disabled:opacity-35 transition-colors cursor-pointer ${
                                  player.listadoTransferencia
                                    ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                                }`}
                              >
                                <Tag className="w-3 h-3" />
                                {player.listadoTransferencia ? 'Ret. Venda' : 'Listar'}
                              </button>
                              {onToggleLoanList && (
                                <button
                                  type="button"
                                  disabled={Boolean(player.emprestimo)}
                                  onClick={() => onToggleLoanList(player.id)}
                                  title="Disponibilizar atleta na lista de empréstimos para receber propostas"
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap disabled:opacity-35 transition-colors cursor-pointer ${
                                    player.listadoEmprestimo
                                      ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                                  }`}
                                >
                                  <Repeat2 className="w-3 h-3" />
                                  {player.listadoEmprestimo ? 'Ret. Emp.' : 'List. Emp.'}
                                </button>
                              )}
                              {onLoanOutPlayer && (
                                <button
                                  type="button"
                                  disabled={
                                    !windowStatus.isMarketOpen ||
                                    userSquadCount <= MIN_USER_SQUAD_SIZE ||
                                    Boolean(player.emprestimo)
                                  }
                                  title={
                                    player.emprestimo
                                      ? 'Jogador já possui contrato de empréstimo ativo.'
                                      : !windowStatus.isMarketOpen
                                        ? `Janela fechada (${windowStatus.nextWindowLabel}). Use List. Emp. para receber propostas na reabertura.`
                                        : userSquadCount <= MIN_USER_SQUAD_SIZE
                                          ? `Elenco mínimo de ${MIN_USER_SQUAD_SIZE} jogadores atingido.`
                                          : 'Emprestar atleta imediatamente para um clube interessado'
                                  }
                                  onClick={() => setLoaningOutPlayer(player)}
                                  className="px-2.5 py-1.5 rounded-md text-xs font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                >
                                  Emprestar
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={userSquadCount <= MIN_USER_SQUAD_SIZE || Boolean(player.emprestimo)}
                                onClick={() => setConfirmSellPlayer(player)}
                                className="px-2.5 py-1.5 rounded-md text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 whitespace-nowrap disabled:opacity-35 transition-colors cursor-pointer"
                              >
                                Vender
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pl-1 pr-3 text-right md:hidden text-slate-500">
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 inline" />
                          ) : (
                            <ChevronDown className="w-4 h-4 inline" />
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="md:hidden bg-[#0E1420]">
                          <td colSpan={5} className="px-3.5 py-3 space-y-3">
                            <div className="grid grid-cols-2 gap-2 text-[11px]">
                              <div className="bg-[#121824] rounded-lg px-2.5 py-1.5 border border-slate-800/80">
                                <span className="text-slate-500 block text-[10px]">Clube</span>
                                <span className="text-slate-200 font-medium inline-flex items-center gap-1.5 mt-0.5">
                                  {isFree ? (
                                    <span className="text-emerald-400">Livre no Mercado</span>
                                  ) : (
                                    <>
                                      {club && <ClubBadge club={club} size="xs" />}
                                      <span className="truncate">{club?.nome ?? '—'}</span>
                                    </>
                                  )}
                                </span>
                              </div>
                              <div className="bg-[#121824] rounded-lg px-2.5 py-1.5 border border-slate-800/80 font-mono tabular-nums">
                                <span className="text-slate-500 block text-[10px] font-sans">Salário/mês</span>
                                <span className="text-slate-200 font-semibold">
                                  {formatCurrencyBRL(player.salarioMensal, true)}
                                </span>
                              </div>
                              <div className="bg-[#121824] rounded-lg px-2.5 py-1.5 border border-slate-800/80 font-mono tabular-nums">
                                <span className="text-slate-500 block text-[10px] font-sans">Idade / Potencial</span>
                                <span className="text-slate-200 font-semibold">
                                  {player.idade} anos · POT {player.potencial}
                                </span>
                              </div>
                              <div className="bg-[#121824] rounded-lg px-2.5 py-1.5 border border-slate-800/80 font-mono tabular-nums">
                                <span className="text-slate-500 block text-[10px] font-sans">
                                  {tab === 'own' ? 'Contrato / Moral' : 'Contrato'}
                                </span>
                                <span className="text-slate-200 font-semibold">
                                  {isFree ? 'Livre' : `Até ${player.contratoAteAno}`}
                                  {tab === 'own' ? ` · ${player.atributos.moral}%` : ''}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {tab === 'scout' ? (
                                <button
                                  type="button"
                                  disabled={isBanActive || !windowStatus.isMarketOpen}
                                  onClick={() => setNegotiatingPlayer(player)}
                                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 text-emerald-300 border border-emerald-500/35 cursor-pointer whitespace-nowrap"
                                >
                                  <Handshake className="w-3.5 h-3.5" />
                                  {isBanActive
                                    ? 'Transfer Ban'
                                    : !windowStatus.isMarketOpen
                                      ? 'Janela Fechada'
                                      : 'Negociar'}
                                </button>
                              ) : tab === 'free' ? (
                                <button
                                  type="button"
                                  disabled={isBanActive}
                                  onClick={() => setNegotiatingPlayer(player)}
                                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 cursor-pointer whitespace-nowrap"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  {isBanActive ? 'Transfer Ban' : 'Negociar Contrato'}
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setRenewingPlayer(player)}
                                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 whitespace-nowrap cursor-pointer"
                                  >
                                    <FileSignature className="w-3.5 h-3.5" />
                                    Renovar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={Boolean(player.emprestimo)}
                                    onClick={() => onToggleTransferList(player.id)}
                                    className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap disabled:opacity-35 cursor-pointer"
                                  >
                                    <Tag className="w-3.5 h-3.5" />
                                    {player.listadoTransferencia ? 'Ret. Venda' : 'Listar'}
                                  </button>
                                  {onToggleLoanList && (
                                    <button
                                      type="button"
                                      disabled={Boolean(player.emprestimo)}
                                      onClick={() => onToggleLoanList(player.id)}
                                      className={`inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap disabled:opacity-35 cursor-pointer ${
                                        player.listadoEmprestimo
                                          ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                                      }`}
                                    >
                                      <Repeat2 className="w-3.5 h-3.5" />
                                      {player.listadoEmprestimo ? 'Ret. Emp.' : 'List. Emp.'}
                                    </button>
                                  )}
                                  {onLoanOutPlayer && (
                                    <button
                                      type="button"
                                      disabled={
                                        !windowStatus.isMarketOpen ||
                                        userSquadCount <= MIN_USER_SQUAD_SIZE ||
                                        Boolean(player.emprestimo)
                                      }
                                      onClick={() => setLoaningOutPlayer(player)}
                                      className="px-2.5 py-2 rounded-lg text-xs font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 whitespace-nowrap disabled:opacity-35 cursor-pointer"
                                    >
                                      Emprestar
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={userSquadCount <= MIN_USER_SQUAD_SIZE || Boolean(player.emprestimo)}
                                    onClick={() => setConfirmSellPlayer(player)}
                                    className="px-2.5 py-2 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 whitespace-nowrap disabled:opacity-35 cursor-pointer"
                                  >
                                    Vender
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => openPlayerInspector(player)}
                                className="px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                              >
                                Ver Ficha
                              </button>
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
            { term: 'Pos', meaning: 'Posição' },
            { term: 'OVR', meaning: 'Overall (nota geral)' },
            { term: 'POT', meaning: 'Potencial máximo' },
          ]}
        />
      </section>
        </>
      )}

      {/* Two-Phase Transfer Negotiation Modal */}
      {negotiatingPlayer && (
        <TransferNegotiationModal
          career={career}
          userClub={userClub}
          player={negotiatingPlayer}
          onClose={() => setNegotiatingPlayer(null)}
          onCompleteTransfer={(payload) => {
            const ok = onCompleteTransfer(payload);
            if (ok !== false) {
              setNegotiatingPlayer(null);
            }
            return ok;
          }}
          onCompleteLoanIn={
            onCompleteLoanIn
              ? (payload) => {
                  const ok = onCompleteLoanIn(payload);
                  if (ok !== false) {
                    setNegotiatingPlayer(null);
                  }
                  return ok;
                }
              : undefined
          }
        />
      )}

      {/* Own Squad Contract Renewal Modal */}
      {renewingPlayer && (
        <ContractRenewalModal
          career={career}
          userClub={userClub}
          player={renewingPlayer}
          onClose={() => setRenewingPlayer(null)}
          onCompleteRenewal={(payload) => {
            const ok = onCompleteContractRenewal?.(payload);
            if (ok !== false) {
              setRenewingPlayer(null);
            }
            return ok;
          }}
          onRenewalFailedTransferRequest={onRenewalFailedTransferRequest}
        />
      )}

      {/* Outgoing Loan Direct Negotiation Modal */}
      {loaningOutPlayer && onLoanOutPlayer && (
        <LoanOutModal
          career={career}
          userClub={userClub}
          player={loaningOutPlayer}
          onClose={() => setLoaningOutPlayer(null)}
          onConfirmLoanOut={onLoanOutPlayer}
          onToggleLoanList={onToggleLoanList}
        />
      )}

      {/* Player Details & Photo URL Modal */}
      {inspectedPlayer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="p-5 border-b border-slate-800 bg-[#151D2C] flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <PlayerAvatar
                  player={inspectedPlayer}
                  club={clubMap.get(inspectedPlayer.clubId)}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className={`font-mono font-bold ${getPositionTextColor(inspectedPlayer.posicao)}`}>
                      {inspectedPlayer.posicao}
                    </span>
                    <span className="text-slate-400">
                      {inspectedPlayer.posicaoDetalhada ?? getPositionFullName(inspectedPlayer.posicao)}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-slate-100 truncate">{inspectedPlayer.nome}</h3>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {inspectedPlayer.idade} anos · {inspectedPlayer.nacionalidade} · Pé{' '}
                    {inspectedPlayer.pePreferido}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedPlayerId(null)}
                aria-label="Fechar detalhes"
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-5 gap-2 text-center">
                {(
                  [
                    { label: 'OVR', val: inspectedPlayer.overall, isOvr: true },
                    { label: 'ATA', val: inspectedPlayer.atributos.ataque },
                    { label: 'DEF', val: inspectedPlayer.atributos.defesa },
                    { label: 'PAS', val: inspectedPlayer.atributos.passe },
                    { label: 'FIS', val: inspectedPlayer.atributos.fisico },
                  ] as const
                ).map((item) => (
                  <div key={item.label} className="bg-[#0B0F17] border border-slate-800 rounded-lg py-2">
                    <div className="text-[10px] text-slate-500 font-mono">
                      <GlossaryTerm term={item.label} />
                    </div>
                    <div
                      className={`font-mono text-sm font-bold ${
                        'isOvr' in item
                          ? getOverallTextColor(item.val)
                          : getAttributeTextColor(item.val)
                      }`}
                    >
                      {item.val}
                    </div>
                  </div>
                ))}
              </div>

              {inspectedPlayer.clubId !== userClub.id ? (
                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    disabled={
                      isBanActive ||
                      (!isFreeAgentPlayer(inspectedPlayer) && !windowStatus.isMarketOpen)
                    }
                    onClick={() => {
                      const target = inspectedPlayer;
                      setInspectedPlayerId(null);
                      setNegotiatingPlayer(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-xs cursor-pointer whitespace-nowrap"
                  >
                    <Handshake className="w-3.5 h-3.5" />
                    {isBanActive
                      ? 'Bloqueado (Transfer Ban)'
                      : !isFreeAgentPlayer(inspectedPlayer) && !windowStatus.isMarketOpen
                        ? 'Janela Fechada'
                        : isFreeAgentPlayer(inspectedPlayer)
                          ? 'Negociar Contrato'
                          : 'Negociar'}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  {onLoanOutPlayer && !inspectedPlayer.emprestimo && (
                    <button
                      type="button"
                      disabled={!windowStatus.isMarketOpen || userSquadCount <= MIN_USER_SQUAD_SIZE}
                      onClick={() => {
                        const target = inspectedPlayer;
                        setInspectedPlayerId(null);
                        setLoaningOutPlayer(target);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 disabled:opacity-40 disabled:cursor-not-allowed text-sky-300 font-semibold text-xs whitespace-nowrap cursor-pointer"
                    >
                      <Repeat2 className="w-3.5 h-3.5" />
                      Emprestar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const target = inspectedPlayer;
                      setInspectedPlayerId(null);
                      setRenewingPlayer(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap cursor-pointer"
                  >
                    <FileSignature className="w-3.5 h-3.5" />
                    Renovar Contrato
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Direct Sale Modal (Real Market Buyers + Alternatives) */}
      {confirmSellPlayer && directSaleEval && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-lg p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-100">
                  Venda Direta — {confirmSellPlayer.nome}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 font-mono">
                  {confirmSellPlayer.posicao} · OVR {confirmSellPlayer.overall} · {confirmSellPlayer.idade} anos · Valor de mercado {formatCurrencyBRL(confirmSellPlayer.valorMercado, true)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmSellPlayer(null)}
                aria-label="Fechar venda direta"
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!directSaleEval.isWindowOpen ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-amber-500/40 bg-amber-950/25 p-3.5 text-xs text-amber-200 space-y-1.5">
                  <div className="font-semibold text-amber-100">
                    Venda direta indisponível fora da janela de transferências
                  </div>
                  <p className="leading-relaxed">
                    {directSaleEval.noDomesticStandardReason}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setConfirmSellPlayer(null)}
                    className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Fechar
                  </button>
                  {!confirmSellPlayer.listadoTransferencia && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleTransferList(confirmSellPlayer.id);
                        setConfirmSellPlayer(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950 cursor-pointer"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      Listar para Transferência
                    </button>
                  )}
                </div>
              </div>
            ) : !directSaleEval.canSellMinimumSquad ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-xs text-rose-200">
                  Seu elenco atingiu o mínimo de {MIN_USER_SQUAD_SIZE} jogadores. Contrate um substituto antes de vender.
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setConfirmSellPlayer(null)}
                    className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            ) : directSaleEval.eligibleBuyersAtStandard.length > 0 ? (
              <div className="space-y-4">
                <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Saída rápida (85% do valor)</span>
                    <span className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                      {formatCurrencyBRL(directSaleEval.standardPriceBRL)}
                    </span>
                  </div>
                  <div className="text-slate-300 leading-relaxed">
                    <strong className="text-emerald-300">
                      {directSaleEval.eligibleBuyersAtStandard.length} clube(s) brasileiro(s) interessado(s)
                    </strong>{' '}
                    com caixa, vaga no elenco e espaço na folha salarial:{' '}
                    <span className="text-slate-400">
                      {directSaleEval.eligibleBuyersAtStandard
                        .slice(0, 4)
                        .map((b) => b.club.nome)
                        .join(', ')}
                      {directSaleEval.eligibleBuyersAtStandard.length > 4 ? ' e outros' : ''}.
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
                    Dica: aguardar ofertas na aba <strong className="text-slate-200">Propostas</strong> pode render entre 95% e 115% do valor de mercado.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmSellPlayer(null)}
                    className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  {!confirmSellPlayer.listadoTransferencia && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleTransferList(confirmSellPlayer.id);
                        setConfirmSellPlayer(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      Listar p/ Propostas
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const ok = onSellPlayer(confirmSellPlayer.id, { kind: 'DOMESTIC_STANDARD' });
                      if (ok !== false) setConfirmSellPlayer(null);
                    }}
                    className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 cursor-pointer"
                  >
                    Vender Agora (85%)
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div className="rounded-lg border border-amber-500/40 bg-amber-950/25 p-3.5 text-xs text-amber-200 space-y-1">
                  <div className="font-semibold text-amber-100">
                    Sem comprador brasileiro a 85% ({formatCurrencyBRL(directSaleEval.standardPriceBRL, true)})
                  </div>
                  <p className="leading-relaxed opacity-90">
                    {directSaleEval.noDomesticStandardReason} Escolha uma alternativa real abaixo:
                  </p>
                </div>

                <div className="space-y-2.5 text-xs">
                  {directSaleEval.reducedDomesticOption && (
                    <div className="bg-[#0B0F17] border border-emerald-500/35 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-100">
                          1. Reduzir preço para mercado nacional (-{directSaleEval.reducedDomesticOption.discountPct}%)
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {directSaleEval.reducedDomesticOption.eligibleBuyersCount} interessado(s):{' '}
                          {directSaleEval.reducedDomesticOption.sampleClubNames.join(', ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const ok = onSellPlayer(confirmSellPlayer.id, {
                            kind: 'DOMESTIC_REDUCED',
                            priceBRL: directSaleEval.reducedDomesticOption!.priceBRL,
                          });
                          if (ok !== false) setConfirmSellPlayer(null);
                        }}
                        className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs whitespace-nowrap cursor-pointer shrink-0"
                      >
                        Vender por {formatCurrencyBRL(directSaleEval.reducedDomesticOption.priceBRL, true)}
                      </button>
                    </div>
                  )}

                  <div className="bg-[#0B0F17] border border-sky-500/35 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-100">
                        {directSaleEval.reducedDomesticOption ? '2.' : '1.'} Vender para o exterior (-{directSaleEval.foreignOption.discountPct}%)
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Destino: {directSaleEval.foreignOption.sampleDestinationLabel}. O jogador sai do futebol brasileiro.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const ok = onSellPlayer(confirmSellPlayer.id, { kind: 'FOREIGN' });
                        if (ok !== false) setConfirmSellPlayer(null);
                      }}
                      className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs whitespace-nowrap cursor-pointer shrink-0"
                    >
                      Exterior ({formatCurrencyBRL(directSaleEval.foreignOption.priceBRL, true)})
                    </button>
                  </div>

                  <div className="bg-[#0B0F17] border border-slate-800 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-100">
                        {directSaleEval.reducedDomesticOption ? '3.' : '2.'} Listar e aguardar propostas
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Mantenha o atleta no elenco enquanto outros clubes reúnem caixa e enviam propostas na aba Propostas.
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(confirmSellPlayer.listadoTransferencia)}
                      onClick={() => {
                        if (!confirmSellPlayer.listadoTransferencia) {
                          onToggleTransferList(confirmSellPlayer.id);
                        }
                        setConfirmSellPlayer(null);
                      }}
                      className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-semibold text-xs whitespace-nowrap cursor-pointer shrink-0"
                    >
                      {confirmSellPlayer.listadoTransferencia ? 'Já Listado' : 'Listar Atleta'}
                    </button>
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => setConfirmSellPlayer(null)}
                    className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
