import { CareerSave, Club, IncomingTransferOffer, NewsItem, Player } from '../types';
import { formatCurrencyBRL } from './formatters';
import { processMonthlyFinancesTick } from './financeEngine';
import { processSponsorshipTick } from './sponsorshipEngine';
import { FREE_AGENT_CLUB_ID } from './squadGenerator';

export interface TransferWindowStatus {
  isInternationalOpen: boolean;
  isDomesticBrazilOpen: boolean;
  isLeapYear: boolean;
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

export function isBrazilianClub(club: Club | undefined): boolean {
  if (!club) return true;
  if (!club.pais) return true;
  const p = club.pais.trim().toLowerCase();
  return p === 'brasil' || p === 'brazil' || p === 'bra';
}

/**
 * Regras de janelas de transferências:
 * - Janela Internacional 1: 1º de janeiro a 28 de fevereiro (29 de fevereiro em anos bissextos)
 * - Janela Internacional 2: 1º de junho a 31 de agosto
 * - Mercado Brasileiro (entre clubes do Brasil): aberto sem limite durante os campeonatos.
 */
export function getTransferWindowStatus(dateISO: string): TransferWindowStatus {
  const [yearStr, monthStr, dayStr] = dateISO.split('-');
  const year = Number(yearStr) || 2026;
  const month = Number(monthStr) || 1;
  const day = Number(dayStr) || 1;
  const leap = isLeapYear(year);
  const febLastDay = leap ? 29 : 28;

  const isWinterOpen = month === 1 || (month === 2 && day <= febLastDay);
  const isMidYearOpen = month >= 6 && month <= 8;
  const isInternationalOpen = isWinterOpen || isMidYearOpen;

  if (isWinterOpen) {
    return {
      isInternationalOpen: true,
      isDomesticBrazilOpen: true,
      isLeapYear: leap,
      activeWindowLabel: 'Janela Internacional Aberta (1º Semestre)',
      periodLabel: `01/01/${year} a ${febLastDay}/02/${year}${leap ? ' (ano bissexto)' : ''}`,
      nextWindowLabel: `Próxima: 01/06/${year} a 31/08/${year}`,
    };
  }

  if (isMidYearOpen) {
    return {
      isInternationalOpen: true,
      isDomesticBrazilOpen: true,
      isLeapYear: leap,
      activeWindowLabel: 'Janela Internacional Aberta (Meio de Ano)',
      periodLabel: `01/06/${year} a 31/08/${year}`,
      nextWindowLabel: `Próxima: 01/01/${year + 1} a ${isLeapYear(year + 1) ? 29 : 28}/02/${year + 1}`,
    };
  }

  const nextStart =
    month < 6
      ? `01/06/${year} a 31/08/${year}`
      : `01/01/${year + 1} a ${isLeapYear(year + 1) ? 29 : 28}/02/${year + 1}`;

  return {
    isInternationalOpen: false,
    isDomesticBrazilOpen: true,
    isLeapYear: leap,
    activeWindowLabel: 'Janela Internacional Fechada',
    periodLabel: `Mercado brasileiro segue aberto sem limite`,
    nextWindowLabel: `Reabertura internacional: ${nextStart}`,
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
  maxCount: number
): Club[] {
  const userClubId = career.clubIdUsuario;
  const candidates = career.clubes.filter((c) => {
    if (c.id === userClubId || excludeClubIds.has(c.id)) return false;
    if (!isBrazilianClub(c)) return false;
    if (c.ehClubeAuxiliar) return false;
    // Prioriza clubes com caixa plausível ou boa reputação
    return c.orcamentoAtual >= Math.max(250_000, player.valorMercado * 0.55);
  });

  const scored = candidates
    .map((club) => {
      const clubPlayers = career.jogadores.filter((p) => p.clubId === club.id);
      const samePosBest = clubPlayers
        .filter((p) => p.posicao === player.posicao)
        .sort((a, b) => b.overall - a.overall)[0];
      const needsPosition = !samePosBest || player.overall >= samePosBest.overall - 2;
      const repFit = 10 - Math.min(10, Math.abs(club.reputacao - (player.overall + 4)) / 4);
      const divisionFit =
        player.overall >= 74 ? (club.divisao === 'A' ? 5 : -2) : club.divisao === 'B' ? 3 : 1;
      const score = (needsPosition ? 6 : 1) + repFit + divisionFit + Math.random() * 4;
      return { club, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, maxCount).map((item) => item.club);
}

export function createIncomingOffersForListedPlayer(
  career: CareerSave,
  player: Player,
  maxOffers = 2
): { offers: IncomingTransferOffer[]; news: NewsItem[] } {
  const existingPending = (career.propostasRecebidas ?? []).filter(
    (o) => o.status === 'PENDENTE' && o.playerId === player.id
  );
  const excludeIds = new Set(existingPending.map((o) => o.buyerClubId));
  const remainingSlots = Math.max(0, maxOffers - existingPending.length);
  if (remainingSlots <= 0) return { offers: [], news: [] };

  const buyers = pickInterestedBuyerClubs(career, player, excludeIds, remainingSlots);
  if (buyers.length === 0) return { offers: [], news: [] };

  const userClub = career.clubes.find((c) => c.id === career.clubIdUsuario);
  const difficulty = career.dificuldade ?? 'FACIL';
  const offers: IncomingTransferOffer[] = [];
  const news: NewsItem[] = [];

  for (let i = 0; i < buyers.length; i++) {
    const buyer = buyers[i];
    const baseFactor = difficulty === 'FACIL' ? 0.96 + Math.random() * 0.16 : 0.8 + Math.random() * 0.16;
    const rawOffer = Math.min(buyer.orcamentoAtual * 0.92, Math.max(150_000, player.valorMercado * baseFactor));
    const valorBRL = roundOfferValue(rawOffer);
    const id = `offer-${Date.now()}-${i}-${player.id.slice(-6)}`;

    offers.push({
      id,
      playerId: player.id,
      buyerClubId: buyer.id,
      valorBRL,
      data: career.temporada.dataAtual,
      expiraEm: addDaysISO(career.temporada.dataAtual, 14),
      status: 'PENDENTE',
      mensagem: `${buyer.nome} demonstrou interesse oficial em ${player.nome} (${player.posicao}, OVR ${player.overall}) e enviou proposta de ${formatCurrencyBRL(valorBRL, true)}.`,
    });

    news.push({
      id: `news-offer-${id}`,
      data: career.temporada.dataAtual,
      titulo: `${buyer.nome} faz proposta por ${player.nome}`,
      resumo: `Proposta recebida de ${formatCurrencyBRL(valorBRL, true)} para reforçar o ${buyer.nome}. Acesse o Mercado para aceitar ou recusar.${userClub ? '' : ''}`,
      tipo: 'PROPOSTA',
      playerId: player.id,
      clubId: buyer.id,
      fromClubId: career.clubIdUsuario,
      valor: valorBRL,
    });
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

  const userPlayers = career.jogadores.filter((p) => p.clubId === userClub.id);
  const existingRequests = career.pedidosTransferencia ?? [];
  const pendingReqPlayerIds = new Set(
    existingRequests.filter((r) => r.status === 'PENDENTE').map((r) => r.playerId)
  );

  // Evita acumular mais de 3 pedidos pendentes ao mesmo tempo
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

  // Escolhe no máximo 1 atleta por avanço de data/rodada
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
    noticias: [newsItem, ...(career.noticias ?? [])].slice(0, 40),
  };
}

/**
 * Atualiza expiração de propostas, gera novos interesses de clubes brasileiros
 * para atletas do usuário listados, detecta insatisfação/pedidos de transferência
 * e processa o ciclo mensal/ofertas do patrocinador master.
 */
export function processMarketInterestTick(career: CareerSave, currentDate: string): CareerSave {
  const existing = career.propostasRecebidas ?? [];
  const userPlayerIds = new Set(
    career.jogadores.filter((p) => p.clubId === career.clubIdUsuario).map((p) => p.id)
  );

  // Mantém propostas válidas (pendentes não expiradas + histórico recente das já respondidas)
  const validExisting = existing.filter((o) => {
    if (o.status === 'PENDENTE') {
      if (!userPlayerIds.has(o.playerId)) return false;
      return o.expiraEm >= currentDate;
    }
    return true;
  });

  const listedPlayers = career.jogadores.filter(
    (p) =>
      p.clubId === career.clubIdUsuario &&
      p.listadoTransferencia &&
      p.clubId !== FREE_AGENT_CLUB_ID
  );

  const newOffers: IncomingTransferOffer[] = [];
  const newNews: NewsItem[] = [];

  for (const player of listedPlayers) {
    const pendingCount = [...validExisting, ...newOffers].filter(
      (o) => o.status === 'PENDENTE' && o.playerId === player.id
    ).length;
    if (pendingCount >= 2) continue;

    // Chance realista de novo interesse ao avançar rodadas/datas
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

  const nextWindowOpen = getTransferWindowStatus(currentDate).isInternationalOpen;

  let nextCareer: CareerSave =
    newOffers.length === 0 &&
    validExisting.length === existing.length &&
    career.temporada.janelaTransferenciasAberta === nextWindowOpen
      ? career
      : {
          ...career,
          temporada: {
            ...career.temporada,
            janelaTransferenciasAberta: nextWindowOpen,
          },
          propostasRecebidas: [...newOffers, ...validExisting].slice(0, 40),
          noticias: [...newNews, ...(career.noticias ?? [])].slice(0, 40),
        };

  nextCareer = processUnhappyPlayersTick(nextCareer, currentDate);
  nextCareer = processSponsorshipTick(nextCareer, currentDate);
  nextCareer = processMonthlyFinancesTick(nextCareer, currentDate);
  return nextCareer;
}
