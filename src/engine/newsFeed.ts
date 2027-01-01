import type {
  CareerSave,
  Club,
  Competition,
  Fixture,
  NewsItem,
  Player,
  StandingRow,
} from '../types/index.ts';

/**
 * Deriva uma chave canônica de evento para deduplicação, inclusive para notícias
 * antigas salvas antes da existência do campo `eventKey`.
 */
export function inferNewsEventKey(item: NewsItem): string {
  if (item.eventKey && item.eventKey.trim()) {
    return item.eventKey.trim();
  }

  // Ciclo de transferência de saída/entrada do mesmo jogador:
  // "proposta recebida" e "venda concluída" (ou contratação) para o mesmo jogador
  // representam estados do mesmo evento de mercado.
  if (
    item.playerId &&
    (item.tipo === 'PROPOSTA' || item.tipo === 'VENDA' || item.tipo === 'CONTRATACAO')
  ) {
    return `transfer-lifecycle:${item.playerId}`;
  }

  if (item.playerId && (item.tipo === 'INSATISFACAO' || item.tipo === 'RENOVACAO')) {
    return `contract-lifecycle:${item.playerId}`;
  }

  if (item.playerId && item.tipo === 'LESAO') {
    return `injury:${item.playerId}:${item.data}`;
  }

  if (item.playerId && item.tipo === 'SUSPENSAO') {
    return `suspension:${item.playerId}:${item.data}`;
  }

  if (item.tipo === 'FINANCEIRO') {
    return `finance:${item.data.slice(0, 7)}`;
  }

  if (item.tipo === 'PATROCINIO') {
    // Tenta agrupar oferta e assinatura/renovação no mesmo mês/empresa
    const normalizedTitle = item.titulo
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    return `sponsor:${item.data.slice(0, 7)}:${normalizedTitle.slice(0, 40)}`;
  }

  return `raw:${item.tipo}:${item.data}:${item.titulo.toLowerCase().trim()}`;
}

/**
 * Remove duplicatas mantendo a versão mais recente (primeira ocorrência no feed,
 * já que o feed é ordenado do mais recente para o mais antigo).
 */
export function deduplicateNewsFeed(
  items: NewsItem[] | undefined,
  maxItems = 50
): NewsItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const seen = new Set<string>();
  const result: NewsItem[] = [];

  for (const item of items) {
    if (!item || typeof item.titulo !== 'string') continue;
    const key = inferNewsEventKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item.eventKey ? item : { ...item, eventKey: key });
    if (result.length >= maxItems) break;
  }

  return result;
}

/**
 * Insere ou atualiza notícias no topo do feed sem duplicar o mesmo evento.
 * Se já existe uma notícia com o mesmo `eventKey` (por exemplo, "Proposta recebida"
 * para um jogador e depois "Venda concluída" para o mesmo jogador), a entrada antiga
 * é substituída pelo novo estado e promovida ao topo.
 */
export function upsertNewsItems(
  existing: NewsItem[] | undefined,
  incoming: NewsItem | NewsItem[],
  maxItems = 50
): NewsItem[] {
  const incomingList = Array.isArray(incoming) ? incoming : [incoming];
  if (incomingList.length === 0) {
    return deduplicateNewsFeed(existing, maxItems);
  }

  const normalizedIncoming = incomingList.map((item) => ({
    ...item,
    eventKey: inferNewsEventKey(item),
  }));

  const merged = [...normalizedIncoming, ...(existing ?? [])];
  return deduplicateNewsFeed(merged, maxItems);
}

export interface PostMatchNewsInput {
  userClub: Club;
  userFixture: Fixture;
  roundFixtures: Fixture[];
  allUpdatedFixtures: Fixture[];
  updatedClubs: Club[];
  updatedPlayers: Player[];
  updatedStandings: Record<string, StandingRow[]>;
  competitions: Competition[];
  playerMatchStats: Map<
    string,
    {
      clubId: string;
      competitionId: string;
      gols: number;
      assistencias: number;
      rating: number;
      minutes: number;
    }
  >;
  previousSeasonGoalsByPlayer: Map<string, number>;
  previousLeagueLeaderId?: string;
}

/**
 * Gera notícias variadas estritamente baseadas nos fatos reais simulados na rodada:
 * resultados relevantes, destaques da rodada, atuações da base e marcos/recordes.
 */
export function buildPostMatchVariedNews(input: PostMatchNewsInput): NewsItem[] {
  const {
    userClub,
    userFixture,
    roundFixtures,
    allUpdatedFixtures,
    updatedClubs,
    updatedPlayers,
    updatedStandings,
    competitions,
    playerMatchStats,
    previousSeasonGoalsByPlayer,
    previousLeagueLeaderId,
  } = input;

  const clubMap = new Map(updatedClubs.map((c) => [c.id, c]));
  const compMap = new Map(competitions.map((c) => [c.id, c]));
  const playerMap = new Map(updatedPlayers.map((p) => [p.id, p]));
  const matchDate = userFixture.data;
  const generated: NewsItem[] = [];

  // 1. RESULTADO RELEVANTE DO CLUBE DO USUÁRIO (goleada, clássico, vitória fora de peso, zebra ou mata-mata)
  const home = clubMap.get(userFixture.homeClubId);
  const away = clubMap.get(userFixture.awayClubId);
  const comp = compMap.get(userFixture.competitionId);
  const hg = userFixture.homeGols ?? 0;
  const ag = userFixture.awayGols ?? 0;

  if (home && away) {
    const isUserHome = home.id === userClub.id;
    const userGoals = isUserHome ? hg : ag;
    const oppGoals = isUserHome ? ag : hg;
    const oppClub = isUserHome ? away : home;
    const diff = userGoals - oppGoals;
    const compLabel = comp?.nomeCurto ?? 'Temporada';
    const isDerby = home.estado && away.estado && home.estado === away.estado;
    const isKnockout = Boolean(userFixture.isMataMata || (userFixture.fase && userFixture.fase !== 'Fase de Grupos'));
    const isBigAwayWin = !isUserHome && diff >= 1 && oppClub.reputacao >= 78;
    const isUpsetWin = diff >= 1 && oppClub.reputacao - userClub.reputacao >= 8;
    const isUpsetLoss = diff <= -1 && userClub.reputacao - oppClub.reputacao >= 10;

    if (Math.abs(diff) >= 3) {
      const winner = diff > 0 ? userClub : oppClub;
      const loser = diff > 0 ? oppClub : userClub;
      generated.push({
        id: `news-res-${userFixture.id}`,
        eventKey: `match-result:${userFixture.id}`,
        data: matchDate,
        tipo: 'RESULTADO',
        titulo:
          diff > 0
            ? `Goleada do ${userClub.nome}: ${home.nome} ${hg} x ${ag} ${away.nome}`
            : `Revés pesado no ${compLabel}: ${home.nome} ${hg} x ${ag} ${away.nome}`,
        resumo: `${winner.nome} dominou o confronto diante do ${loser.nome} pelo ${compLabel}${
          userFixture.publico ? ` diante de ${userFixture.publico.toLocaleString('pt-BR')} torcedores` : ''
        }.`,
        clubId: userClub.id,
      });
    } else if (isKnockout) {
      const penText =
        userFixture.penaltisHome != null && userFixture.penaltisAway != null
          ? ` (${userFixture.penaltisHome} x ${userFixture.penaltisAway} nos pênaltis)`
          : '';
      generated.push({
        id: `news-res-${userFixture.id}`,
        eventKey: `match-result:${userFixture.id}`,
        data: matchDate,
        tipo: 'RESULTADO',
        titulo: `${compLabel} (${userFixture.fase ?? 'Mata-Mata'}): ${home.nome} ${hg} x ${ag} ${away.nome}${penText}`,
        resumo:
          diff > 0
            ? `${userClub.nome} saiu em vantagem diante do ${oppClub.nome} em duelo decisivo.`
            : diff < 0
              ? `${userClub.nome} foi superado pelo ${oppClub.nome} em compromisso eliminatório.`
              : `Confronto equilibrado terminou empatado em ${hg} x ${ag}${penText}.`,
        clubId: userClub.id,
      });
    } else if (isDerby || isBigAwayWin || isUpsetWin || isUpsetLoss) {
      const headline = isDerby
        ? `Clássico estadual: ${home.nome} ${hg} x ${ag} ${away.nome}`
        : isUpsetWin
          ? `Zebra na rodada: ${userClub.nome} vence o ${oppClub.nome} (${hg} x ${ag})`
          : isBigAwayWin
            ? `Vitória de peso fora: ${userClub.nome} bate ${oppClub.nome} por ${ag} x ${hg}`
            : `Tropeço inesperado: ${home.nome} ${hg} x ${ag} ${away.nome}`;
      generated.push({
        id: `news-res-${userFixture.id}`,
        eventKey: `match-result:${userFixture.id}`,
        data: matchDate,
        tipo: 'RESULTADO',
        titulo: headline,
        resumo: `Partida válida pelo ${compLabel} no ${userFixture.estadio}${
          userFixture.publico ? ` (${userFixture.publico.toLocaleString('pt-BR')} pagantes)` : ''
        }.`,
        clubId: userClub.id,
      });
    }
  }

  // Se não houve destaque do próprio jogo, verifica se houve grande zebra ou goleada na mesma rodada
  if (generated.length === 0) {
    let bestOther: { fixture: Fixture; score: number; reason: string } | null = null;
    for (const fx of roundFixtures) {
      if (fx.id === userFixture.id || fx.status !== 'FINALIZADO') continue;
      const h = clubMap.get(fx.homeClubId);
      const a = clubMap.get(fx.awayClubId);
      if (!h || !a) continue;
      const gH = fx.homeGols ?? 0;
      const gA = fx.awayGols ?? 0;
      const absDiff = Math.abs(gH - gA);
      const upset =
        (gH > gA && a.reputacao - h.reputacao >= 10) ||
        (gA > gH && h.reputacao - a.reputacao >= 10);
      if (absDiff >= 4 || upset) {
        const sc = (upset ? 10 : 0) + absDiff;
        if (!bestOther || sc > bestOther.score) {
          bestOther = {
            fixture: fx,
            score: sc,
            reason: upset ? 'Zebra na rodada' : 'Goleada na rodada',
          };
        }
      }
    }
    if (bestOther) {
      const h = clubMap.get(bestOther.fixture.homeClubId)!;
      const a = clubMap.get(bestOther.fixture.awayClubId)!;
      const fxComp = compMap.get(bestOther.fixture.competitionId);
      generated.push({
        id: `news-round-res-${bestOther.fixture.id}`,
        eventKey: `match-result:${bestOther.fixture.id}`,
        data: matchDate,
        tipo: 'RESULTADO',
        titulo: `${bestOther.reason}: ${h.nome} ${bestOther.fixture.homeGols ?? 0} x ${
          bestOther.fixture.awayGols ?? 0
        } ${a.nome}`,
        resumo: `Placar chamou atenção na rodada do ${fxComp?.nomeCurto ?? 'campeonato'}.`,
        clubId: (bestOther.fixture.homeGols ?? 0) >= (bestOther.fixture.awayGols ?? 0) ? h.id : a.id,
      });
    }
  }

  // 2. DESTAQUE DA RODADA (hat-trick, 2+ gols ou atuação de gala real)
  let topUserPerf: { player: Player; gols: number; assistencias: number; rating: number } | null = null;
  let topRoundPerf: { player: Player; gols: number; assistencias: number; rating: number; club?: Club } | null = null;

  for (const [playerId, st] of playerMatchStats.entries()) {
    const p = playerMap.get(playerId);
    if (!p || st.minutes < 20) continue;
    const perfScore = st.gols * 2.4 + st.assistencias * 1.4 + st.rating;
    if (p.clubId === userClub.id) {
      const prevScore = topUserPerf
        ? topUserPerf.gols * 2.4 + topUserPerf.assistencias * 1.4 + topUserPerf.rating
        : -1;
      if (perfScore > prevScore) {
        topUserPerf = { player: p, gols: st.gols, assistencias: st.assistencias, rating: st.rating };
      }
    }
    const prevRoundScore = topRoundPerf
      ? topRoundPerf.gols * 2.4 + topRoundPerf.assistencias * 1.4 + topRoundPerf.rating
      : -1;
    if (perfScore > prevRoundScore) {
      topRoundPerf = {
        player: p,
        gols: st.gols,
        assistencias: st.assistencias,
        rating: st.rating,
        club: clubMap.get(p.clubId),
      };
    }
  }

  if (topUserPerf && (topUserPerf.gols >= 2 || topUserPerf.rating >= 8.4 || topUserPerf.assistencias >= 2)) {
    const p = topUserPerf.player;
    const featParts: string[] = [];
    if (topUserPerf.gols >= 3) featParts.push(`hat-trick (${topUserPerf.gols} gols)`);
    else if (topUserPerf.gols > 0) featParts.push(`${topUserPerf.gols} gol(s)`);
    if (topUserPerf.assistencias > 0) featParts.push(`${topUserPerf.assistencias} assistência(s)`);
    generated.push({
      id: `news-star-${userFixture.id}-${p.id}`,
      eventKey: `round-highlight:${userFixture.id}`,
      data: matchDate,
      tipo: 'DESTAQUE',
      titulo:
        topUserPerf.gols >= 3
          ? `Hat-trick! ${p.nome} brilha com ${topUserPerf.gols} gols pelo ${userClub.nome}`
          : `Destaque da partida: ${p.nome} comanda o ${userClub.nome} (nota ${topUserPerf.rating.toFixed(1)})`,
      resumo: `Atuação decisiva com ${featParts.join(' e ') || `nota ${topUserPerf.rating.toFixed(1)}`} na partida contra o ${
        (userFixture.homeClubId === userClub.id ? away : home)?.nome ?? 'adversário'
      }.`,
      playerId: p.id,
      clubId: userClub.id,
    });
  } else if (topRoundPerf && topRoundPerf.gols >= 3 && topRoundPerf.club) {
    generated.push({
      id: `news-round-star-${userFixture.data}-${topRoundPerf.player.id}`,
      eventKey: `round-highlight:${userFixture.data}`,
      data: matchDate,
      tipo: 'DESTAQUE',
      titulo: `Destaque da rodada: ${topRoundPerf.player.nome} marca ${topRoundPerf.gols} gols pelo ${topRoundPerf.club.nome}`,
      resumo: `Com nota ${topRoundPerf.rating.toFixed(1)}, o atleta liderou os números individuais da rodada.`,
      playerId: topRoundPerf.player.id,
      clubId: topRoundPerf.club.id,
    });
  }

  // 3. BASE EM DESTAQUE (jovem <= 21 anos ou atleta da base do clube que entrou e contribuiu de fato)
  let bestYouth: { player: Player; gols: number; assistencias: number; rating: number; minutes: number } | null = null;
  for (const [playerId, st] of playerMatchStats.entries()) {
    const p = playerMap.get(playerId);
    if (!p || p.clubId !== userClub.id) continue;
    const isYouth = p.ehBaseOuCoringa || p.idade <= 21;
    if (!isYouth || st.minutes < 15) continue;
    const stoodOut = st.gols >= 1 || st.assistencias >= 1 || st.rating >= 7.4;
    if (!stoodOut) continue;
    if (!bestYouth || st.rating + st.gols > bestYouth.rating + bestYouth.gols) {
      bestYouth = {
        player: p,
        gols: st.gols,
        assistencias: st.assistencias,
        rating: st.rating,
        minutes: st.minutes,
      };
    }
  }

  if (bestYouth && (!topUserPerf || bestYouth.player.id !== topUserPerf.player.id)) {
    const yp = bestYouth.player;
    const contrib: string[] = [];
    if (bestYouth.gols > 0) contrib.push(`${bestYouth.gols} gol(s)`);
    if (bestYouth.assistencias > 0) contrib.push(`${bestYouth.assistencias} assistência(s)`);
    generated.push({
      id: `news-youth-${userFixture.id}-${yp.id}`,
      eventKey: `youth-spotlight:${yp.id}:${matchDate.slice(0, 7)}`,
      data: matchDate,
      tipo: 'BASE',
      titulo: `Base em alta: jovem ${yp.nome} (${yp.idade} anos) se destaca no ${userClub.nome}`,
      resumo: `Em ${bestYouth.minutes} minutos em campo, registrou ${
        contrib.length > 0 ? `${contrib.join(' e ')} e ` : ''
      }nota ${bestYouth.rating.toFixed(1)}, ganhando espaço no elenco principal.`,
      playerId: yp.id,
      clubId: userClub.id,
    });
  }

  // 4. RECORDES E MARCOS REAIS (sequência invicta, marca de gols na temporada ou liderança assumida)
  const userLeagueComp = competitions.find(
    (c) => c.tipo === 'LEAGUE' && c.divisao === userClub.divisao
  );

  // 4a. Marca de gols na temporada (10, 15, 20, 25 gols reais)
  for (const p of updatedPlayers) {
    if (p.clubId !== userClub.id) continue;
    const prevGoals = previousSeasonGoalsByPlayer.get(p.id) ?? p.estatisticas.gols;
    const nowGoals = p.estatisticas.gols;
    const milestones = [10, 15, 20, 25, 30];
    const hit = milestones.find((m) => prevGoals < m && nowGoals >= m);
    if (hit) {
      generated.push({
        id: `news-milestone-goals-${p.id}-${hit}`,
        eventKey: `record:goals:${p.id}:${hit}`,
        data: matchDate,
        tipo: 'RECORDE',
        titulo: `Marca histórica: ${p.nome} chega a ${nowGoals} gols na temporada`,
        resumo: `Artilheiro do ${userClub.nome} alcança a marca de ${hit}+ gols somando ${p.estatisticas.jogos} jogos oficiais no ano.`,
        playerId: p.id,
        clubId: userClub.id,
      });
      break;
    }
  }

  // 4b. Sequência invicta ou de vitórias reais do clube do usuário na liga
  if (userLeagueComp && userFixture.competitionId === userLeagueComp.id) {
    const userFinishedLeague = allUpdatedFixtures
      .filter(
        (f) =>
          f.competitionId === userLeagueComp.id &&
          f.status === 'FINALIZADO' &&
          (f.homeClubId === userClub.id || f.awayClubId === userClub.id)
      )
      .sort((a, b) => b.data.localeCompare(a.data) || b.rodada - a.rodada);

    let unbeaten = 0;
    let winStreak = 0;
    for (const fx of userFinishedLeague) {
      const isH = fx.homeClubId === userClub.id;
      const ug = isH ? fx.homeGols ?? 0 : fx.awayGols ?? 0;
      const og = isH ? fx.awayGols ?? 0 : fx.homeGols ?? 0;
      if (ug >= og) {
        unbeaten++;
      } else {
        break;
      }
    }
    for (const fx of userFinishedLeague) {
      const isH = fx.homeClubId === userClub.id;
      const ug = isH ? fx.homeGols ?? 0 : fx.awayGols ?? 0;
      const og = isH ? fx.awayGols ?? 0 : fx.homeGols ?? 0;
      if (ug > og) {
        winStreak++;
      } else {
        break;
      }
    }

    if (winStreak >= 4 && (winStreak === 4 || winStreak % 2 === 0)) {
      generated.push({
        id: `news-streak-win-${userClub.id}-${winStreak}`,
        eventKey: `record:streak:${userClub.id}:${userLeagueComp.id}`,
        data: matchDate,
        tipo: 'RECORDE',
        titulo: `Embala na tabela: ${userClub.nome} alcança ${winStreak} vitórias seguidas na ${userLeagueComp.nomeCurto}`,
        resumo: `Sequência de 100% de aproveitamento nos últimos ${winStreak} compromissos da liga.`,
        clubId: userClub.id,
      });
    } else if (unbeaten >= 5 && (unbeaten === 5 || unbeaten % 3 === 0)) {
      generated.push({
        id: `news-streak-unb-${userClub.id}-${unbeaten}`,
        eventKey: `record:streak:${userClub.id}:${userLeagueComp.id}`,
        data: matchDate,
        tipo: 'RECORDE',
        titulo: `Invencibilidade: ${userClub.nome} completa ${unbeaten} jogos sem perder na ${userLeagueComp.nomeCurto}`,
        resumo: `Consistência defensiva e regularidade mantêm o clube firme na briga pelas primeiras posições.`,
        clubId: userClub.id,
      });
    }

    // 4c. Liderança assumida na liga após pelo menos 5 rodadas
    const leagueTable = updatedStandings[userLeagueComp.id] ?? [];
    const leader = leagueTable[0];
    const runnerUp = leagueTable[1];
    if (
      leader &&
      leader.clubId === userClub.id &&
      leader.jogos >= 5 &&
      previousLeagueLeaderId &&
      previousLeagueLeaderId !== userClub.id
    ) {
      const gap = runnerUp ? leader.pontos - runnerUp.pontos : 0;
      generated.push({
        id: `news-leader-${userClub.id}-${leader.jogos}`,
        eventKey: `record:leader:${userLeagueComp.id}`,
        data: matchDate,
        tipo: 'RECORDE',
        titulo: `${userClub.nome} assume a liderança da ${userLeagueComp.nomeCurto}!`,
        resumo: `Com ${leader.pontos} pontos em ${leader.jogos} jogos${
          gap > 0 ? ` (${gap} ponto(s) à frente do vice-líder)` : ' (liderança no critério de desempate)'
        }.`,
        clubId: userClub.id,
      });
    }
  }

  // Limita a no máximo 3 notícias variadas por rodada para manter o boletim equilibrado e legível
  return generated.slice(0, 3);
}
