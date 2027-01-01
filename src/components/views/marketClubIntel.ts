import { CareerSave, Club, IncomingTransferOffer, Player } from '../../types';
import {
  MIN_USER_SQUAD_SIZE,
  evaluateInterestedBuyerClubs,
} from '../../engine/transferWindow';

export type ScoutingInterestLevel =
  | 'Sondando'
  | 'Interessado'
  | 'Preparando proposta';

export interface ListedPlayerSummary {
  player: Player;
  daysListed: number;
  daysLabel: string;
  askingPriceBRL: number;
}

export interface ClubScoutingRumor {
  id: string;
  player: Player;
  interestedClub: Club;
  interestLevel: ScoutingInterestLevel;
  reason: string;
}

export interface ListingSuggestionItem {
  player: Player;
  reason: string;
  estimatedValueBRL: number;
}

export function diffDaysISO(fromISO: string, toISO: string): number {
  const [y1, m1, d1] = (fromISO || '').split('T')[0].split('-').map(Number);
  const [y2, m2, d2] = (toISO || '').split('T')[0].split('-').map(Number);
  if (!y1 || !y2) return 0;
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / 86_400_000);
}

export function formatShortDateDM(iso: string): string {
  const parts = (iso || '').split('T')[0].split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

export function formatListedDaysLabel(
  listadoEmData: string | undefined,
  currentDateISO: string
): { days: number; label: string } {
  const days = listadoEmData ? Math.max(0, diffDaysISO(listadoEmData, currentDateISO)) : 0;
  if (days === 0) return { days: 0, label: 'Listado hoje' };
  if (days === 1) return { days: 1, label: 'há 1 dia' };
  return { days, label: `há ${days} dias` };
}

export function formatOfferDeadline(
  expiraEmISO: string,
  currentDateISO: string
): { daysLeft: number; text: string } {
  const daysLeft = Math.max(0, diffDaysISO(currentDateISO, expiraEmISO));
  const dm = formatShortDateDM(expiraEmISO);
  if (daysLeft === 0) return { daysLeft: 0, text: `Expira hoje (${dm})` };
  if (daysLeft === 1) return { daysLeft: 1, text: `1 dia restante (${dm})` };
  return { daysLeft, text: `${daysLeft} dias (${dm})` };
}

export function computeListedPlayers(
  userPlayers: Player[],
  currentDateISO: string
): ListedPlayerSummary[] {
  return userPlayers
    .filter((p) => p.listadoTransferencia && !p.emprestimo)
    .map((player) => {
      const { days, label } = formatListedDaysLabel(player.listadoEmData, currentDateISO);
      const askingPriceBRL =
        player.valorPedidoBRL && player.valorPedidoBRL > 0
          ? player.valorPedidoBRL
          : player.valorMercado;
      return {
        player,
        daysListed: days,
        daysLabel: label,
        askingPriceBRL,
      };
    })
    .sort((a, b) => b.daysListed - a.daysListed || b.player.overall - a.player.overall);
}

/**
 * Calcula sondagens reais de clubes da IA sobre destaques, jovens e atletas listados
 * do clube do usuário usando a mesma avaliação de caixa/elenco/folha do motor de mercado.
 */
export function computeScoutingRumors(
  career: CareerSave,
  userClub: Club,
  userPlayers: Player[],
  pendingOffers: IncomingTransferOffer[],
  isMarketOpen: boolean
): ClubScoutingRumor[] {
  if (!isMarketOpen) return [];

  const starterSet = new Set(userClub.tatica.titularesIds);
  const pendingPairSet = new Set(
    pendingOffers.map((o) => `${o.playerId}::${o.buyerClubId}`)
  );
  const pendingPlayerCount = new Map<string, number>();
  for (const o of pendingOffers) {
    pendingPlayerCount.set(o.playerId, (pendingPlayerCount.get(o.playerId) ?? 0) + 1);
  }

  // Seleciona os alvos mais plausíveis do elenco para sondagem real (evita iterar todo o elenco)
  const candidates = userPlayers
    .filter(
      (p) =>
        !p.emprestimo &&
        p.lesionadoRodadas === 0 &&
        p.overall >= 65 &&
        (pendingPlayerCount.get(p.id) ?? 0) < 2 &&
        (p.listadoTransferencia ||
          p.overall >= 74 ||
          (p.idade <= 22 && p.potencial - p.overall >= 5) ||
          (p.estatisticas.jogos >= 3 && p.estatisticas.notaMedia >= 7.1) ||
          p.contratoAteAno <= career.temporada.ano)
    )
    .sort((a, b) => {
      const score = (p: Player) =>
        (p.listadoTransferencia ? 35 : 0) +
        (p.idade <= 22 && p.potencial >= 78 ? 22 : 0) +
        (p.estatisticas.notaMedia >= 7.2 ? 15 : 0) +
        p.overall;
      return score(b) - score(a);
    })
    .slice(0, 12);

  const rumors: ClubScoutingRumor[] = [];
  const usedClubIds = new Set<string>();

  for (const player of candidates) {
    if (rumors.length >= 4) break;

    const excludeClubIds = new Set<string>();
    for (const c of career.clubes) {
      if (pendingPairSet.has(`${player.id}::${c.id}`)) {
        excludeClubIds.add(c.id);
      }
    }

    const buyers = evaluateInterestedBuyerClubs(career, player, {
      excludeClubIds,
      requiredPriceBRL: Math.round(player.valorMercado * 0.72),
    });

    const topBuyer = buyers.find((b) => !usedClubIds.has(b.club.id)) ?? buyers[0];
    if (!topBuyer) continue;

    usedClubIds.add(topBuyer.club.id);

    const interestLevel: ScoutingInterestLevel =
      (player.listadoTransferencia && topBuyer.score >= 55) || topBuyer.score >= 76
        ? 'Preparando proposta'
        : topBuyer.score >= 56 || topBuyer.needsPosition
          ? 'Interessado'
          : 'Sondando';

    let reason = 'Destaque do elenco';
    if (player.listadoTransferencia) {
      reason = 'Na lista de transferências';
    } else if (player.idade <= 22 && player.potencial - player.overall >= 5) {
      reason = `Jovem promissor (${player.idade}a · POT ${player.potencial})`;
    } else if (player.contratoAteAno <= career.temporada.ano) {
      reason = `Contrato vence em ${player.contratoAteAno}`;
    } else if (player.estatisticas.jogos >= 3 && player.estatisticas.notaMedia >= 7.1) {
      reason = `Boa fase (nota ${player.estatisticas.notaMedia.toFixed(1)})`;
    } else if (starterSet.has(player.id)) {
      reason = 'Titular valorizado no mercado';
    }

    rumors.push({
      id: `rumor-${player.id}-${topBuyer.club.id}`,
      player,
      interestedClub: topBuyer.club,
      interestLevel,
      reason,
    });
  }

  return rumors;
}

/**
 * Sugere atletas do elenco que fazem sentido listar (reserva sem minutos, contrato perto do fim,
 * pedido de transferência, excesso na posição) — apenas sugestão, nunca ação automática.
 */
export function computeListingSuggestions(
  userClub: Club,
  userPlayers: Player[],
  seasonYear: number
): ListingSuggestionItem[] {
  if (userPlayers.length <= MIN_USER_SQUAD_SIZE) return [];

  const starterSet = new Set(userClub.tatica.titularesIds);
  const reserveSet = new Set(userClub.tatica.reservasIds ?? []);
  const totalSquadGames = userPlayers.reduce((max, p) => Math.max(max, p.estatisticas.jogos), 0);
  const avgSalary =
    userPlayers.reduce((sum, p) => sum + p.salarioMensal, 0) / Math.max(1, userPlayers.length);

  const countByPos = new Map<string, number>();
  for (const p of userPlayers) {
    countByPos.set(p.posicao, (countByPos.get(p.posicao) ?? 0) + 1);
  }

  const scored: { item: ListingSuggestionItem; priority: number }[] = [];

  for (const p of userPlayers) {
    if (p.listadoTransferencia || p.listadoEmprestimo || p.emprestimo) continue;
    if (p.lesionadoRodadas > 0) continue;

    const isStarter = starterSet.has(p.id);
    const isReserve = reserveSet.has(p.id);
    const posCount = countByPos.get(p.posicao) ?? 0;
    const posLimit = p.posicao === 'GOL' ? 4 : p.posicao === 'MEI' ? 8 : 6;

    let reason: string | null = null;
    let priority = 0;

    if (p.pediuTransferencia) {
      reason = 'Pediu transferência';
      priority = 100;
    } else if (!isStarter && p.contratoAteAno <= seasonYear) {
      reason = `Contrato acaba em ${p.contratoAteAno}`;
      priority = 88;
    } else if (!isStarter && !isReserve && totalSquadGames >= 3 && p.estatisticas.jogos <= 1) {
      reason =
        p.estatisticas.jogos === 0
          ? 'Fora da lista · sem minutos'
          : `Fora da lista · ${p.estatisticas.minutos} min`;
      priority = 76;
    } else if (!isStarter && !isReserve) {
      reason = 'Fora da lista de relacionados';
      priority = 66;
    } else if (!isStarter && totalSquadGames >= 5 && p.estatisticas.jogos <= 1) {
      reason = 'Reserva sem minutos';
      priority = 60;
    } else if (!isStarter && p.idade >= 30 && p.salarioMensal >= avgSalary * 0.9) {
      reason = `Veterano reserva (${p.idade}a)`;
      priority = 54;
    } else if (!isStarter && posCount >= posLimit) {
      reason = `Excesso na posição (${posCount} ${p.posicao})`;
      priority = 48;
    } else if (isStarter && p.contratoAteAno <= seasonYear && p.idade >= 29) {
      reason = `Último ano de contrato (${p.contratoAteAno})`;
      priority = 44;
    }

    if (reason) {
      scored.push({
        item: {
          player: p,
          reason,
          estimatedValueBRL: p.valorMercado,
        },
        priority: priority + Math.min(12, Math.round(p.valorMercado / 5_000_000)),
      });
    }
  }

  return scored
    .sort((a, b) => b.priority - a.priority || b.item.estimatedValueBRL - a.item.estimatedValueBRL)
    .slice(0, 4)
    .map((s) => s.item);
}
