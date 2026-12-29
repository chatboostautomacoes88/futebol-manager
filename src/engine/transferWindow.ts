import {
  CareerSave,
  Club,
  FinancialTransaction,
  IncomingTransferOffer,
  MarketTransferRecord,
  NewsItem,
  Player,
  PlayerPosition,
  TransferObligation,
} from '../types';
import { formatCurrencyBRL } from './formatters';
import { computeClubMonthlyPayroll, processMonthlyFinancesTick } from './financeEngine';
import { processSponsorshipTick } from './sponsorshipEngine';
import {
  FREE_AGENT_CLUB_ID,
  MAX_BENCH_SIZE,
  selectBestBench,
  selectBestStartingXI,
} from './squadGenerator';
import { upsertNewsItems } from './newsFeed';
import { getPlayerReleaseClauseBRL } from './transferNegotiation';
import {
  calculateBaseMonthlySalary,
  estimateClubMonthlyRevenue,
} from './salaryEngine';

export interface TransferWindowStatus {
  isMarketOpen: boolean;
  isInternationalOpen: boolean;
  isDomesticBrazilOpen: boolean;
  isLeapYear: boolean;
  daysUntilClose: number | null;
  daysUntilNextOpen: number | null;
  activeWindowLabel: string;
  periodLabel: string;
  nextWindowLabel: string;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function addDaysISO(dateISO: string, days: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function diffDaysUTC(fromISO: string, toISO: string): number {
  const [y1, m1, d1] = fromISO.split('-').map(Number);
  const [y2, m2, d2] = toISO.split('-').map(Number);
  const t1 = Date.UTC(y1 || 2026, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2 || 2026, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / 86_400_000);
}

export function isBrazilianClub(club: Club | undefined): boolean {
  if (!club) return true;
  if (!club.pais) return true;
  const p = club.pais.trim().toLowerCase();
  return p === 'brasil' || p === 'brazil' || p === 'bra';
}

interface WindowPeriodDef {
  id: 'JANELA_1' | 'DOMESTICA' | 'JANELA_2';
  startISO: string;
  endISO: string;
  label: string;
  shortRange: string;
  isInternational: boolean;
}

function getWindowsForYear(year: number): WindowPeriodDef[] {
  return [
    {
      id: 'JANELA_1',
      startISO: `${year}-01-01`,
      endISO: `${year}-03-07`,
      label: '1ª Janela de Transferências Aberta',
      shortRange: `01/01/${year} a 07/03/${year}`,
      isInternational: true,
    },
    {
      id: 'DOMESTICA',
      startISO: `${year}-04-01`,
      endISO: `${year}-04-19`,
      label: 'Janela Doméstica Aberta (Pós-Estaduais)',
      shortRange: `01/04/${year} a 19/04/${year}`,
      isInternational: false,
    },
    {
      id: 'JANELA_2',
      startISO: `${year}-07-10`,
      endISO: `${year}-09-02`,
      label: '2ª Janela de Transferências Aberta (Meio de Ano)',
      shortRange: `10/07/${year} a 02/09/${year}`,
      isInternational: true,
    },
  ];
}

/**
 * Regras realistas de janelas de transferências no futebol brasileiro (calendário CBF):
 * - 1ª Janela: 01/01 a 07/03 (internacional + doméstica)
 * - Janela Doméstica (pós-estaduais): 01/04 a 19/04 (transferências entre clubes brasileiros)
 * - 2ª Janela (meio de ano): 10/07 a 02/09 (internacional + doméstica)
 * Fora desses períodos: transferências entre clubes ficam FECHADAS; apenas atletas livres e renovações seguem disponíveis.
 */
export function getTransferWindowStatus(dateISO: string): TransferWindowStatus {
  const cleanDate = (dateISO || '2026-01-14').split('T')[0];
  const [yearStr] = cleanDate.split('-');
  const year = Number(yearStr) || 2026;
  const leap = isLeapYear(year);

  const windows = [...getWindowsForYear(year), ...getWindowsForYear(year + 1)];
  const active = windows.find((w) => cleanDate >= w.startISO && cleanDate <= w.endISO);

  if (active) {
    const activeIdx = windows.findIndex((w) => w.startISO === active.startISO);
    const nextW = windows[activeIdx + 1];
    const daysUntilClose = Math.max(0, diffDaysUTC(cleanDate, active.endISO));
    return {
      isMarketOpen: true,
      isInternationalOpen: active.isInternational,
      isDomesticBrazilOpen: true,
      isLeapYear: leap,
      daysUntilClose,
      daysUntilNextOpen: null,
      activeWindowLabel: active.label,
      periodLabel: `${active.shortRange} · ${daysUntilClose === 0 ? 'Encerra hoje' : `Fecha em ${daysUntilClose} dia${daysUntilClose === 1 ? '' : 's'}`}`,
      nextWindowLabel: nextW ? `Próxima janela: ${nextW.shortRange}` : `Próxima janela: 01/01/${year + 1}`,
    };
  }

  const nextWindow = windows.find((w) => w.startISO > cleanDate) ?? getWindowsForYear(year + 1)[0];
  const daysUntilNextOpen = Math.max(1, diffDaysUTC(cleanDate, nextWindow.startISO));

  return {
    isMarketOpen: false,
    isInternationalOpen: false,
    isDomesticBrazilOpen: false,
    isLeapYear: leap,
    daysUntilClose: null,
    daysUntilNextOpen,
    activeWindowLabel: 'Janela de Transferências Fechada',
    periodLabel: `Transferências entre clubes fechadas · Livres e renovações seguem abertos`,
    nextWindowLabel: `Reabre em ${daysUntilNextOpen} dia${daysUntilNextOpen === 1 ? '' : 's'} (${nextWindow.shortRange})`,
  };
}

function roundOfferValue(value: number): number {
  if (value >= 10_000_000) return Math.max(250_000, Math.round(value / 250_000) * 250_000);
  if (value >= 2_000_000) return Math.max(100_000, Math.round(value / 100_000) * 100_000);
  if (value >= 500_000) return Math.max(50_000, Math.round(value / 50_000) * 50_000);
  return Math.max(50_000, Math.round(value / 25_000) * 25_000);
}

function pickInterestedBuyerClubs(
  career: CareerSave,
  player: Player,
  excludeClubIds: Set<string>,
  maxCount: number,
  forLoan = false
): Club[] {
  const userClubId = career.clubIdUsuario;
  const minBudget = forLoan
    ? Math.max(150_000, player.salarioMensal * 6)
    : Math.max(250_000, player.valorMercado * 0.58);

  const candidates = career.clubes.filter((c) => {
    if (c.id === userClubId || excludeClubIds.has(c.id)) return false;
    if (!isBrazilianClub(c)) return false;
    if (c.ehClubeAuxiliar) return false;
    return c.orcamentoAtual >= minBudget;
  });

  const scored = candidates
    .map((club) => {
      const clubPlayers = career.jogadores.filter((p) => p.clubId === club.id);
      const samePosBest = clubPlayers
        .filter((p) => p.posicao === player.posicao)
        .sort((a, b) => b.overall - a.overall)[0];
      const needsPosition = !samePosBest || player.overall >= samePosBest.overall - 2;
      const repFit = 10 - Math.min(10, Math.abs(club.reputacao - (player.overall + 4)) / 4);
      const divisionFit = forLoan
        ? player.overall <= 72
          ? club.divisao === 'B'
            ? 5
            : 2
          : club.divisao === 'A'
            ? 4
            : 1
        : player.overall >= 74
          ? club.divisao === 'A'
            ? 5
            : -2
          : club.divisao === 'B'
            ? 3
            : 1;
      const score = (needsPosition ? 6 : 1) + repFit + divisionFit + Math.random() * 4;
      return { club, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, maxCount).map((item) => item.club);
}

export function createIncomingOffersForListedPlayer(
  career: CareerSave,
  player: Player,
  maxOffers = 2,
  options?: { allowLoan?: boolean }
): { offers: IncomingTransferOffer[]; news: NewsItem[] } {
  const existingPending = (career.propostasRecebidas ?? []).filter(
    (o) => o.status === 'PENDENTE' && o.playerId === player.id
  );
  const excludeIds = new Set(existingPending.map((o) => o.buyerClubId));
  const remainingSlots = Math.max(0, maxOffers - existingPending.length);
  if (remainingSlots <= 0) return { offers: [], news: [] };

  const shouldOfferLoan = Boolean(options?.allowLoan && player.idade <= 23 && !player.emprestimo);
  const buyers = pickInterestedBuyerClubs(career, player, excludeIds, remainingSlots, shouldOfferLoan);
  if (buyers.length === 0) return { offers: [], news: [] };

  const difficulty = career.dificuldade ?? 'FACIL';
  const offers: IncomingTransferOffer[] = [];
  const news: NewsItem[] = [];

  for (let i = 0; i < buyers.length; i++) {
    const buyer = buyers[i];
    const id = `offer-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}-${player.id.slice(-4)}`;

    if (shouldOfferLoan) {
      const loanFee = roundOfferValue(
        Math.min(buyer.orcamentoAtual * 0.25, Math.max(100_000, player.valorMercado * (0.05 + Math.random() * 0.06)))
      );
      const wageSplit = buyer.divisao === 'A' ? 80 : 60;
      const buyOption = roundOfferValue(player.valorMercado * (1.08 + Math.random() * 0.16));

      offers.push({
        id,
        playerId: player.id,
        buyerClubId: buyer.id,
        valorBRL: loanFee,
        data: career.temporada.dataAtual,
        expiraEm: addDaysISO(career.temporada.dataAtual, 12),
        status: 'PENDENTE',
        tipo: 'EMPRESTIMO',
        salarioPercentualClubeDestino: wageSplit,
        opcaoCompraBRL: buyOption,
        contrapropostaCount: 0,
        mensagem: `${buyer.nome} enviou proposta de empréstimo por ${player.nome} (${player.posicao}, OVR ${player.overall}): taxa de ${formatCurrencyBRL(
          loanFee,
          true
        )}, assumindo ${wageSplit}% do salário e opção de compra de ${formatCurrencyBRL(buyOption, true)}.`,
      });

      news.push({
        id: `news-offer-${id}`,
        eventKey: `transfer-lifecycle:${player.id}`,
        data: career.temporada.dataAtual,
        titulo: `${buyer.nome} propõe empréstimo por ${player.nome}`,
        resumo: `Taxa de ${formatCurrencyBRL(loanFee, true)}, divisão salarial de ${wageSplit}% e opção de compra de ${formatCurrencyBRL(
          buyOption,
          true
        )}. Responda na aba Propostas do Mercado.`,
        tipo: 'PROPOSTA',
        playerId: player.id,
        clubId: buyer.id,
        fromClubId: career.clubIdUsuario,
        valor: loanFee,
      });
    } else {
      const baseFactor = difficulty === 'FACIL' ? 0.96 + Math.random() * 0.18 : 0.82 + Math.random() * 0.16;
      const rawOffer = Math.min(buyer.orcamentoAtual * 0.9, Math.max(150_000, player.valorMercado * baseFactor));
      const valorBRL = roundOfferValue(rawOffer);

      offers.push({
        id,
        playerId: player.id,
        buyerClubId: buyer.id,
        valorBRL,
        data: career.temporada.dataAtual,
        expiraEm: addDaysISO(career.temporada.dataAtual, 14),
        status: 'PENDENTE',
        tipo: 'COMPRA',
        contrapropostaCount: 0,
        mensagem: `${buyer.nome} demonstrou interesse oficial em ${player.nome} (${player.posicao}, OVR ${player.overall}) e enviou proposta de compra por ${formatCurrencyBRL(
          valorBRL,
          true
        )}.`,
      });

      news.push({
        id: `news-offer-${id}`,
        eventKey: `transfer-lifecycle:${player.id}`,
        data: career.temporada.dataAtual,
        titulo: `${buyer.nome} faz proposta por ${player.nome}`,
        resumo: `Proposta de compra recebida de ${formatCurrencyBRL(valorBRL, true)}. Acesse o Mercado para aceitar, recusar ou enviar contraproposta.`,
        tipo: 'PROPOSTA',
        playerId: player.id,
        clubId: buyer.id,
        fromClubId: career.clubIdUsuario,
        valor: valorBRL,
      });
    }
  }

  return { offers, news };
}

/**
 * Avalia se algum atleta insatisfeito do clube do usuário decide pedir oficialmente
 * para ser colocado na lista de transferências.
 */
function processUnhappyPlayersTick(career: CareerSave, currentDate: string): CareerSave {
  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) return career;

  const userPlayers = career.jogadores.filter((p) => p.clubId === userClub.id && !p.emprestimo);
  const existingRequests = career.pedidosTransferencia ?? [];
  const pendingReqPlayerIds = new Set(
    existingRequests.filter((r) => r.status === 'PENDENTE').map((r) => r.playerId)
  );

  if (pendingReqPlayerIds.size >= 3) return career;

  const starterIds = new Set(userClub.tatica.titularesIds);
  const starterPlayers = userPlayers.filter((p) => starterIds.has(p.id));
  const avgStarterOvr =
    starterPlayers.length > 0
      ? starterPlayers.reduce((sum, p) => sum + p.overall, 0) / starterPlayers.length
      : 72;

  const candidates: Array<{ player: Player; motivo: string; chance: number }> = [];

  for (const player of userPlayers) {
    if (player.listadoTransferencia || player.pediuTransferencia || pendingReqPlayerIds.has(player.id)) {
      continue;
    }

    const moral = player.atributos.moral;
    const isImportantOutOfXI =
      !starterIds.has(player.id) &&
      (player.overall >= avgStarterOvr - 2 ||
        player.papelElenco === 'ESTRELA' ||
        player.papelElenco === 'TITULAR');
    const isContractExpiring = player.contratoAteAno <= career.temporada.ano;

    if (moral <= 54) {
      candidates.push({
        player,
        motivo: `Insatisfeito com o momento no clube (moral em ${moral}%) e deseja novos ares.`,
        chance: 0.45,
      });
    } else if (isImportantOutOfXI && moral <= 65) {
      candidates.push({
        player,
        motivo: 'Insatisfeito por perder espaço no time titular e pede para ser negociado.',
        chance: 0.28,
      });
    } else if (isContractExpiring && moral <= 66) {
      candidates.push({
        player,
        motivo: `Contrato termina em ${player.contratoAteAno} sem renovação; atleta pede liberação no mercado.`,
        chance: 0.25,
      });
    }
  }

  if (candidates.length === 0) return career;

  candidates.sort((a, b) => a.player.atributos.moral - b.player.atributos.moral);
  const picked = candidates[0];
  if (Math.random() > picked.chance) return career;

  const reqId = `treq-${Date.now()}-${picked.player.id.slice(-6)}`;
  const newRequest = {
    id: reqId,
    playerId: picked.player.id,
    data: currentDate,
    motivo: picked.motivo,
    status: 'PENDENTE' as const,
  };

  const newsItem: NewsItem = {
    id: `news-treq-${reqId}`,
    eventKey: `contract-lifecycle:${picked.player.id}`,
    data: currentDate,
    titulo: `${picked.player.nome} pede para ser colocado na lista de transferências`,
    resumo: `${picked.motivo} Acesse o Mercado para atender o pedido, recusar ou tentar uma renovação de contrato.`,
    tipo: 'INSATISFACAO',
    playerId: picked.player.id,
    clubId: userClub.id,
  };

  return {
    ...career,
    jogadores: career.jogadores.map((p) =>
      p.id === picked.player.id
        ? {
            ...p,
            pediuTransferencia: true,
            motivoInsatisfacao: picked.motivo,
          }
        : p
    ),
    pedidosTransferencia: [newRequest, ...existingRequests].slice(0, 30),
    noticias: upsertNewsItems(career.noticias, newsItem, 50),
  };
}

/**
 * Liquida bônus por metas esportivas acordados em transferências anteriores
 * assim que o atleta atinge o número de jogos ou participações em gol previstos.
 */
export function processTransferGoalBonusesTick(career: CareerSave, currentDate: string): CareerSave {
  const obligations = career.obrigacoesTransferencia ?? [];
  const bonusObligations = obligations.filter((ob) => ob.tipo === 'BONUS_META' && ob.valorRestanteBRL > 0);
  if (bonusObligations.length === 0) return career;

  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  if (!userClub) return career;

  const playerMap = new Map(career.jogadores.map((p) => [p.id, p]));
  const triggeredIds = new Set<string>();
  const clubCredits = new Map<string, number>();
  let totalUserDebit = 0;
  const newTxs: FinancialTransaction[] = [];
  const newNews: NewsItem[] = [];

  for (const ob of bonusObligations) {
    const player = playerMap.get(ob.playerId);
    if (!player || player.clubId !== userClub.id) continue;

    const gamesTarget = ob.metaJogosAlvo ?? 20;
    const gaTarget = ob.metaParticipacoesAlvo ?? 10;
    const ga = player.estatisticas.gols + player.estatisticas.assistencias;
    const hitGames = player.estatisticas.jogos >= gamesTarget;
    const hitGA = ga >= gaTarget;

    if (!hitGames && !hitGA) continue;

    triggeredIds.add(ob.id);
    totalUserDebit += ob.valorRestanteBRL;
    clubCredits.set(ob.otherClubId, (clubCredits.get(ob.otherClubId) ?? 0) + ob.valorRestanteBRL);

    const reason = hitGA
      ? `${ga} participações em gol (meta ${gaTarget})`
      : `${player.estatisticas.jogos} jogos disputados (meta ${gamesTarget})`;

    newTxs.push({
      id: `tx-bonus-${ob.id}-${Date.now()}`,
      data: currentDate,
      descricao: `Bônus por meta atingida — ${ob.playerNome} (${ob.otherClubNome}: ${reason})`,
      categoria: 'TRANSFERENCIA',
      valor: -ob.valorRestanteBRL,
    });

    newNews.push({
      id: `news-bonus-${ob.id}`,
      eventKey: `transfer-bonus:${ob.id}`,
      data: currentDate,
      tipo: 'FINANCEIRO',
      titulo: `Meta batida: ${userClub.nome} paga bônus por ${ob.playerNome}`,
      resumo: `${ob.playerNome} alcançou ${reason}, acionando o bônus contratual de ${formatCurrencyBRL(
        ob.valorRestanteBRL,
        true
      )} devido ao ${ob.otherClubNome}.`,
      playerId: ob.playerId,
      clubId: userClub.id,
      valor: ob.valorRestanteBRL,
    });
  }

  if (triggeredIds.size === 0) return career;

  const remainingObligations: TransferObligation[] = obligations.filter((ob) => !triggeredIds.has(ob.id));
  const updatedClubs = career.clubes.map((c) => {
    if (c.id === userClub.id) {
      return { ...c, orcamentoAtual: c.orcamentoAtual - totalUserDebit };
    }
    const credit = clubCredits.get(c.id);
    if (credit) {
      return { ...c, orcamentoAtual: c.orcamentoAtual + credit };
    }
    return c;
  });

  return {
    ...career,
    clubes: updatedClubs,
    obrigacoesTransferencia: remainingObligations,
    financasHistorico: [...career.financasHistorico, ...newTxs],
    noticias: upsertNewsItems(career.noticias, newNews, 60),
  };
}

/**
 * Simula movimentações autônomas entre clubes da IA durante a janela de transferências:
 * - Compras definitivas baseadas em caixa e carência posicional
 * - Empréstimos de jovens com divisão salarial e opção de compra
 * - Contratações de jogadores livres para clubes com elenco enxuto
 */
export function processAiClubTransfersTick(
  career: CareerSave,
  currentDate: string,
  options?: { forceRun?: boolean }
): CareerSave {
  const windowStatus = getTransferWindowStatus(currentDate);
  const existingFeed = career.movimentacoesMercado ?? [];

  // Evita repetir lote de negócios IA na mesma data
  const aiMovesToday = existingFeed.filter((r) => r.data === currentDate && !r.envolveUsuario).length;
  if (!options?.forceRun && aiMovesToday >= 2) return career;

  const yearPrefix = currentDate.slice(0, 4);
  const aiMovesThisYear = existingFeed.filter(
    (r) => r.data.startsWith(yearPrefix) && !r.envolveUsuario
  ).length;
  if (!options?.forceRun && aiMovesThisYear >= 34) return career;

  const aiClubs = career.clubes.filter(
    (c) => !c.ehClubeAuxiliar && c.id !== career.clubIdUsuario && isBrazilianClub(c)
  );
  if (aiClubs.length < 4) return career;

  let workingClubs = [...career.clubes];
  let workingPlayers = [...career.jogadores];
  const newRecords: MarketTransferRecord[] = [];
  const newNews: NewsItem[] = [];
  const touchedClubIds = new Set<string>();

  const clubMap = new Map(workingClubs.map((c) => [c.id, c]));
  const getSquad = (clubId: string) => workingPlayers.filter((p) => p.clubId === clubId);

  const positionsOrder: PlayerPosition[] = ['GOL', 'ZAG', 'LAT', 'MEI', 'ATA'];

  const findWeakestPosition = (club: Club): PlayerPosition => {
    const squad = getSquad(club.id);
    let weakest: PlayerPosition = 'ATA';
    let lowestScore = Infinity;
    for (const pos of positionsOrder) {
      const group = squad.filter((p) => p.posicao === pos).sort((a, b) => b.overall - a.overall);
      const minExpected = pos === 'GOL' ? 2 : 4;
      const topOvr = group[0]?.overall ?? 60;
      const depthPenalty = group.length < minExpected ? -12 : 0;
      const posScore = topOvr + depthPenalty;
      if (posScore < lowestScore) {
        lowestScore = posScore;
        weakest = pos;
      }
    }
    return weakest;
  };

  // Se janela estiver aberta, tenta 1 a 3 movimentações IA (compra / empréstimo / livre)
  const targetDeals = windowStatus.isMarketOpen
    ? options?.forceRun
      ? 2
      : Math.random() < 0.72
        ? 2
        : 1
    : Math.random() < 0.14
      ? 1
      : 0; // Fora da janela: apenas raras assinaturas de jogadores livres

  if (targetDeals === 0) return career;

  // Embaralha clubes compradores potenciais com caixa positivo
  const shuffledBuyers = [...aiClubs]
    .filter((c) => c.orcamentoAtual >= 2_500_000)
    .sort(() => Math.random() - 0.5);

  let completedDeals = 0;

  for (const buyerRef of shuffledBuyers) {
    if (completedDeals >= targetDeals) break;
    const buyer = clubMap.get(buyerRef.id);
    if (!buyer || buyer.orcamentoAtual < 2_500_000) continue;

    const neededPos = findWeakestPosition(buyer);
    const buyerSquad = getSquad(buyer.id);
    const buyerRevenue = estimateClubMonthlyRevenue(buyer);
    const buyerPayroll = computeClubMonthlyPayroll(buyer, buyerSquad, workingPlayers).folhaTotalMensal;
    const maxAiPayroll = buyerRevenue.receitaMensalTotal * 0.68;
    const computeAiSignedSalary = (p: Player) =>
      calculateBaseMonthlySalary(p.posicao, p.overall, p.idade, buyer.reputacao, {
        potencial: p.potencial,
        divisao: buyer.divisao,
        clubMonthlyRevenueBRL: buyerRevenue.receitaMensalTotal,
        isYouthContract: p.ehBaseOuCoringa && p.idade <= 19,
      });
    const canSustainNewWage = (addedMonthlyWage: number) =>
      buyerPayroll + Math.round(addedMonthlyWage * 1.12) <= maxAiPayroll;

    const buyerBestAtPos = buyerSquad
      .filter((p) => p.posicao === neededPos)
      .sort((a, b) => b.overall - a.overall)[0]?.overall ?? 65;

    // Fora da janela ou 20% das vezes na janela: tenta assinar jogador livre
    const tryFreeAgent = !windowStatus.isMarketOpen || Math.random() < 0.2;
    if (tryFreeAgent) {
      const freeCandidates = workingPlayers.filter((p) => {
        if (
          p.clubId !== FREE_AGENT_CLUB_ID ||
          p.posicao !== neededPos ||
          p.overall < Math.max(63, buyerBestAtPos - 4) ||
          p.overall > buyer.reputacao + 5
        ) {
          return false;
        }
        const newWage = computeAiSignedSalary(p);
        return newWage * 6 <= buyer.orcamentoAtual * 0.4 && canSustainNewWage(newWage);
      });
      if (freeCandidates.length > 0) {
        freeCandidates.sort((a, b) => b.overall - a.overall);
        const target = freeCandidates[Math.floor(Math.random() * Math.min(3, freeCandidates.length))];
        const signedSalary = computeAiSignedSalary(target);
        const luvas = roundOfferValue(Math.max(80_000, signedSalary * 3.5));
        const nextBudget = Math.max(0, buyer.orcamentoAtual - luvas);

        clubMap.set(buyer.id, { ...buyer, orcamentoAtual: nextBudget });
        workingPlayers = workingPlayers.map((p) =>
          p.id === target.id
            ? {
                ...p,
                clubId: buyer.id,
                salarioMensal: signedSalary,
                listadoTransferencia: false,
                emprestimo: null,
                contratoAteAno: career.temporada.ano + (p.idade >= 32 ? 1 : 3),
                clausulaRescisaoBRL: getPlayerReleaseClauseBRL(
                  { ...p, salarioMensal: signedSalary },
                  buyer.reputacao
                ),
              }
            : p
        );
        touchedClubIds.add(buyer.id);
        completedDeals++;

        newRecords.push({
          id: `mkt-ai-free-${Date.now()}-${completedDeals}-${target.id.slice(-4)}`,
          data: currentDate,
          tipo: 'LIVRE',
          playerId: target.id,
          playerNome: target.nome,
          posicao: target.posicao,
          overall: target.overall,
          idade: target.idade,
          fromClubId: null,
          fromClubNome: 'Sem clube',
          toClubId: buyer.id,
          toClubNome: buyer.nome,
          valorBRL: 0,
          detalhe: `Luvas ${formatCurrencyBRL(luvas, true)}`,
          envolveUsuario: false,
        });

        if (target.overall >= 74) {
          newNews.push({
            id: `news-ai-free-${target.id}-${currentDate}`,
            eventKey: `ai-transfer:${target.id}:${currentDate.slice(0, 7)}`,
            data: currentDate,
            tipo: 'CONTRATACAO',
            titulo: `Mercado: ${buyer.nome} acerta com ${target.nome} sem custos`,
            resumo: `${target.nome} (${target.posicao}, Overall ${target.overall}) estava livre no mercado e assina com o ${buyer.nome}.`,
            playerId: target.id,
            clubId: buyer.id,
          });
        }
        continue;
      }
      if (!windowStatus.isMarketOpen) continue;
    }

    // 25% de chance na janela de fazer um empréstimo de jovem entre clubes da IA
    const tryAiLoan = Math.random() < 0.28;
    if (tryAiLoan) {
      const loanCandidates = workingPlayers.filter((p) => {
        if (
          p.clubId === FREE_AGENT_CLUB_ID ||
          p.clubId === career.clubIdUsuario ||
          p.clubId === buyer.id ||
          p.emprestimo ||
          p.idade > 23 ||
          p.posicao !== neededPos
        ) {
          return false;
        }
        const owner = clubMap.get(p.clubId);
        if (!owner || owner.ehClubeAuxiliar) return false;
        if (owner.tatica.titularesIds.includes(p.id)) return false;
        const ownerSquad = getSquad(owner.id);
        if (ownerSquad.length <= 22) return false;
        const wageShare = Math.round(p.salarioMensal * (buyer.divisao === 'A' ? 0.8 : 0.6));
        if (!canSustainNewWage(wageShare)) return false;
        return p.overall >= Math.max(62, buyerBestAtPos - 5) && p.overall <= buyer.reputacao + 2;
      });

      if (loanCandidates.length > 0) {
        const target = loanCandidates[Math.floor(Math.random() * Math.min(5, loanCandidates.length))];
        const owner = clubMap.get(target.clubId)!;
        const loanFee = roundOfferValue(
          Math.min(buyer.orcamentoAtual * 0.2, Math.max(100_000, target.valorMercado * 0.07))
        );
        const wageSplit = buyer.divisao === 'A' ? 80 : 60;
        const buyOption = roundOfferValue(target.valorMercado * 1.15);

        clubMap.set(buyer.id, { ...buyer, orcamentoAtual: Math.max(0, buyer.orcamentoAtual - loanFee) });
        clubMap.set(owner.id, { ...owner, orcamentoAtual: owner.orcamentoAtual + loanFee });
        workingPlayers = workingPlayers.map((p) =>
          p.id === target.id
            ? {
                ...p,
                clubId: buyer.id,
                listadoTransferencia: false,
                emprestimo: {
                  clubeOrigemId: owner.id,
                  clubeDestinoId: buyer.id,
                  ateTemporada: career.temporada.ano,
                  salarioPercentualClubeDestino: wageSplit,
                  iniciadoEm: currentDate,
                  taxaEmprestimoBRL: loanFee,
                  opcaoCompraBRL: buyOption,
                },
              }
            : p
        );
        touchedClubIds.add(buyer.id);
        touchedClubIds.add(owner.id);
        completedDeals++;

        newRecords.push({
          id: `mkt-ai-loan-${Date.now()}-${completedDeals}-${target.id.slice(-4)}`,
          data: currentDate,
          tipo: 'EMPRESTIMO',
          playerId: target.id,
          playerNome: target.nome,
          posicao: target.posicao,
          overall: target.overall,
          idade: target.idade,
          fromClubId: owner.id,
          fromClubNome: owner.nome,
          toClubId: buyer.id,
          toClubNome: buyer.nome,
          valorBRL: loanFee,
          detalhe: `${wageSplit}% salário · Opção ${formatCurrencyBRL(buyOption, true)}`,
          envolveUsuario: false,
        });
        continue;
      }
    }

    // Compra definitiva entre clubes da IA
    const maxAffordable = buyer.orcamentoAtual * 0.72;
    const buyCandidates = workingPlayers.filter((p) => {
      if (
        p.clubId === FREE_AGENT_CLUB_ID ||
        p.clubId === career.clubIdUsuario ||
        p.clubId === buyer.id ||
        p.emprestimo ||
        p.posicao !== neededPos
      ) {
        return false;
      }
      const seller = clubMap.get(p.clubId);
      if (!seller || seller.ehClubeAuxiliar || !isBrazilianClub(seller)) return false;
      if (p.valorMercado > maxAffordable || p.valorMercado < 400_000) return false;
      if (p.overall < Math.max(66, buyerBestAtPos - 2)) return false;
      if (p.overall > buyer.reputacao + 5) return false;
      const sellerSquad = getSquad(seller.id);
      if (sellerSquad.length <= 21) return false;
      const sellerSamePos = sellerSquad.filter((x) => x.posicao === p.posicao).length;
      if (sellerSamePos <= (p.posicao === 'GOL' ? 2 : 3)) return false;
      // Protege os 2 melhores craques de clubes com caixa alto
      const topSellerIds = [...sellerSquad]
        .sort((a, b) => b.overall - a.overall)
        .slice(0, 2)
        .map((x) => x.id);
      if (topSellerIds.includes(p.id) && seller.orcamentoAtual >= 18_000_000 && !p.listadoTransferencia) {
        return false;
      }
      const projectedWage = computeAiSignedSalary(p);
      if (!canSustainNewWage(projectedWage)) return false;
      return true;
    });

    if (buyCandidates.length === 0) continue;

    buyCandidates.sort((a, b) => b.overall - a.overall);
    const target = buyCandidates[Math.floor(Math.random() * Math.min(4, buyCandidates.length))];
    const seller = clubMap.get(target.clubId)!;
    const fee = roundOfferValue(
      Math.min(maxAffordable, Math.max(400_000, target.valorMercado * (0.94 + Math.random() * 0.22)))
    );

    clubMap.set(buyer.id, { ...buyer, orcamentoAtual: Math.max(0, buyer.orcamentoAtual - fee) });
    clubMap.set(seller.id, { ...seller, orcamentoAtual: seller.orcamentoAtual + fee });

    const newContractYears = target.idade >= 32 ? 2 : target.idade <= 23 ? 4 : 3;
    const signedSalary = computeAiSignedSalary(target);
    workingPlayers = workingPlayers.map((p) =>
      p.id === target.id
        ? {
            ...p,
            clubId: buyer.id,
            salarioMensal: signedSalary,
            listadoTransferencia: false,
            emprestimo: null,
            contratoAteAno: career.temporada.ano + newContractYears,
            clausulaRescisaoBRL: getPlayerReleaseClauseBRL(
              { ...p, salarioMensal: signedSalary },
              buyer.reputacao
            ),
          }
        : p
    );
    touchedClubIds.add(buyer.id);
    touchedClubIds.add(seller.id);
    completedDeals++;

    newRecords.push({
      id: `mkt-ai-buy-${Date.now()}-${completedDeals}-${target.id.slice(-4)}`,
      data: currentDate,
      tipo: 'COMPRA',
      playerId: target.id,
      playerNome: target.nome,
      posicao: target.posicao,
      overall: target.overall,
      idade: target.idade,
      fromClubId: seller.id,
      fromClubNome: seller.nome,
      toClubId: buyer.id,
      toClubNome: buyer.nome,
      valorBRL: fee,
      detalhe: `Contrato até ${career.temporada.ano + newContractYears}`,
      envolveUsuario: false,
    });

    if (target.overall >= 74 || fee >= 10_000_000) {
      newNews.push({
        id: `news-ai-buy-${target.id}-${currentDate}`,
        eventKey: `ai-transfer:${target.id}:${currentDate.slice(0, 7)}`,
        data: currentDate,
        tipo: 'CONTRATACAO',
        titulo: `Mercado agitado: ${buyer.nome} contrata ${target.nome} do ${seller.nome}`,
        resumo: `Negócio fechado por ${formatCurrencyBRL(fee, true)}. ${target.nome} (${target.posicao}, Overall ${target.overall}) assina até ${
          career.temporada.ano + newContractYears
        }.`,
        playerId: target.id,
        clubId: buyer.id,
        fromClubId: seller.id,
        valor: fee,
      });
    }
  }

  if (newRecords.length === 0) return career;

  // Reequilibra XI e banco dos clubes da IA afetados
  workingClubs = workingClubs.map((c) => {
    const updated = clubMap.get(c.id) ?? c;
    if (!touchedClubIds.has(c.id)) return updated;
    const squad = workingPlayers.filter((p) => p.clubId === c.id);
    const nextXI = selectBestStartingXI(squad, updated.tatica.formacao);
    const nextBench = selectBestBench(squad, nextXI, MAX_BENCH_SIZE);
    return {
      ...updated,
      tatica: {
        ...updated.tatica,
        titularesIds: nextXI,
        reservasIds: nextBench,
        capitaoId: nextXI.includes(updated.tatica.capitaoId ?? '')
          ? updated.tatica.capitaoId
          : nextXI[0],
      },
    };
  });

  return {
    ...career,
    clubes: workingClubs,
    jogadores: workingPlayers,
    movimentacoesMercado: [...newRecords, ...existingFeed].slice(0, 120),
    noticias: newNews.length > 0 ? upsertNewsItems(career.noticias, newNews, 60) : career.noticias,
  };
}

/**
 * Atualiza expiração de propostas, gera interesses de clubes brasileiros
 * (para listados E proativamente para destaques/jovens do usuário),
 * executa transferências entre clubes da IA na janela, liquida bônus de metas,
 * detecta insatisfação e processa patrocínio + finanças mensais.
 */
export function processMarketInterestTick(career: CareerSave, currentDate: string): CareerSave {
  const windowStatus = getTransferWindowStatus(currentDate);
  const existing = career.propostasRecebidas ?? [];
  const userPlayerIds = new Set(
    career.jogadores.filter((p) => p.clubId === career.clubIdUsuario).map((p) => p.id)
  );

  // Mantém propostas válidas (pendentes não expiradas + histórico recente das já respondidas)
  const validExisting = existing.filter((o) => {
    if (o.status === 'PENDENTE') {
      if (!userPlayerIds.has(o.playerId)) return false;
      if (!windowStatus.isMarketOpen) return false; // Propostas entre clubes expiram ao fechar a janela
      return o.expiraEm >= currentDate;
    }
    return true;
  });

  const newOffers: IncomingTransferOffer[] = [];
  const newNews: NewsItem[] = [];

  if (windowStatus.isMarketOpen) {
    const listedPlayers = career.jogadores.filter(
      (p) =>
        p.clubId === career.clubIdUsuario &&
        p.listadoTransferencia &&
        !p.emprestimo &&
        p.clubId !== FREE_AGENT_CLUB_ID
    );

    for (const player of listedPlayers) {
      const pendingCount = [...validExisting, ...newOffers].filter(
        (o) => o.status === 'PENDENTE' && o.playerId === player.id
      ).length;
      if (pendingCount >= 2) continue;

      const chance = pendingCount === 0 ? 0.65 : 0.3;
      if (Math.random() > chance) continue;

      const generated = createIncomingOffersForListedPlayer(
        {
          ...career,
          temporada: { ...career.temporada, dataAtual: currentDate },
          propostasRecebidas: [...validExisting, ...newOffers],
        },
        player,
        2
      );
      newOffers.push(...generated.offers);
      newNews.push(...generated.news);
    }

    // Sondagens proativas da IA por atletas NÃO listados do usuário (destaques ou jovens para empréstimo)
    const totalPendingNow = [...validExisting, ...newOffers].filter((o) => o.status === 'PENDENTE').length;
    if (totalPendingNow < 3 && Math.random() < 0.36) {
      const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
      const starterIds = new Set(userClub?.tatica.titularesIds ?? []);
      const scoutableUserPlayers = career.jogadores.filter(
        (p) =>
          p.clubId === career.clubIdUsuario &&
          !p.listadoTransferencia &&
          !p.emprestimo &&
          p.overall >= 65 &&
          ![...validExisting, ...newOffers].some((o) => o.status === 'PENDENTE' && o.playerId === p.id)
      );

      // 45% empréstimo de jovem fora do XI; 55% proposta de compra por destaque/jovem valorizado
      const youthLoanTargets = scoutableUserPlayers.filter((p) => p.idade <= 23 && !starterIds.has(p.id));
      const buyTargets = scoutableUserPlayers.filter(
        (p) =>
          p.overall >= 72 ||
          (p.idade <= 23 && p.potencial - p.overall >= 5) ||
          p.contratoAteAno <= career.temporada.ano
      );

      const wantLoanOffer = youthLoanTargets.length > 0 && (buyTargets.length === 0 || Math.random() < 0.45);
      const pool = wantLoanOffer ? youthLoanTargets : buyTargets;
      if (pool.length > 0) {
        const picked = pool[Math.floor(Math.random() * pool.length)];
        const generated = createIncomingOffersForListedPlayer(
          {
            ...career,
            temporada: { ...career.temporada, dataAtual: currentDate },
            propostasRecebidas: [...validExisting, ...newOffers],
          },
          picked,
          1,
          { allowLoan: wantLoanOffer }
        );
        newOffers.push(...generated.offers);
        newNews.push(...generated.news);
      }
    }
  }

  let nextCareer: CareerSave =
    newOffers.length === 0 &&
    validExisting.length === existing.length &&
    career.temporada.janelaTransferenciasAberta === windowStatus.isMarketOpen
      ? career
      : {
          ...career,
          temporada: {
            ...career.temporada,
            janelaTransferenciasAberta: windowStatus.isMarketOpen,
          },
          propostasRecebidas: [...newOffers, ...validExisting].slice(0, 40),
          noticias: upsertNewsItems(career.noticias, newNews, 60),
        };

  nextCareer = processTransferGoalBonusesTick(nextCareer, currentDate);
  nextCareer = processAiClubTransfersTick(nextCareer, currentDate);
  nextCareer = processUnhappyPlayersTick(nextCareer, currentDate);
  nextCareer = processSponsorshipTick(nextCareer, currentDate);
  nextCareer = processMonthlyFinancesTick(nextCareer, currentDate);
  return nextCareer;
}
