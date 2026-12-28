import {
  ActiveSponsorContract,
  CareerSave,
  Club,
  FinancialTransaction,
  GameDifficulty,
  NewsItem,
  SeasonState,
  SponsorOffer,
} from '../types';
import { createInitialClubs } from '../data/clubs';
import { generateAllSquads, generateFreeAgents } from './squadGenerator';
import {
  buildSeasonState,
  createInitialStandings,
  generateRoundRobinFixtures,
} from './fixtureGenerator';
import { formatCurrencyBRL } from './formatters';
import { activateSponsorOffer, generateInitialSponsorOffers } from './sponsorshipEngine';
import { createInitialFinancialState } from './financeEngine';
import { getTransferWindowStatus } from './transferWindow';
import { ensureCareerDevelopmentState } from './developmentEngine';
import { ensureCareerBoardState } from './boardEngine';

export { createInitialStandings, generateRoundRobinFixtures as generateDoubleRoundRobinFixtures };

export function createInitialSeasonState(clubs: Club[], seasonYear = 2026): SeasonState {
  return buildSeasonState(clubs, seasonYear);
}

export function createNewCareer(
  nomeTecnico: string,
  clubIdUsuario: string,
  seasonYear = 2026,
  dificuldade: GameDifficulty = 'FACIL',
  selectedSponsor?: SponsorOffer
): CareerSave {
  const baseClubs = createInitialClubs();
  const { clubs: generatedClubs, players } = generateAllSquads(baseClubs, seasonYear);
  const budgetMult = dificuldade === 'DIFICIL' ? 0.85 : 1.2;

  const baseUserClub = generatedClubs.find((c) => c.id === clubIdUsuario) ?? generatedClubs[0];
  const initialSponsorOffer =
    selectedSponsor ?? generateInitialSponsorOffers(baseUserClub, dificuldade)[0];

  const freeAgents = generateFreeAgents(seasonYear);
  const rawSeason = buildSeasonState(generatedClubs, seasonYear);
  const temporada: SeasonState = {
    ...rawSeason,
    janelaTransferenciasAberta: getTransferWindowStatus(rawSeason.dataAtual).isMarketOpen,
  };

  const activeSponsor: ActiveSponsorContract | null = initialSponsorOffer
    ? activateSponsorOffer(initialSponsorOffer, seasonYear, temporada.dataAtual)
    : null;

  const sponsorInitialCash = activeSponsor
    ? activeSponsor.luvasAssinaturaBRL + activeSponsor.valorMensalBRL
    : 0;

  const clubs = generatedClubs.map((c) =>
    c.id === clubIdUsuario
      ? {
          ...c,
          orcamentoInicial: Math.round(c.orcamentoInicial * budgetMult),
          orcamentoAtual: Math.round(c.orcamentoInicial * budgetMult) + sponsorInitialCash,
        }
      : c
  );
  const userClub = clubs.find((c) => c.id === clubIdUsuario) ?? clubs[0];

  const now = new Date().toISOString();
  const initialLedger: FinancialTransaction[] = [
    {
      id: `tx-init-${Date.now()}-1`,
      data: temporada.dataAtual,
      descricao: `Orçamento inicial aprovado pela diretoria (${userClub.nome} · Nível ${
        dificuldade === 'DIFICIL' ? 'Difícil' : 'Fácil'
      })`,
      categoria: 'ORCAMENTO_INICIAL',
      valor: userClub.orcamentoInicial,
    },
  ];

  const initialNews: NewsItem[] = [];
  if (activeSponsor) {
    if (activeSponsor.luvasAssinaturaBRL > 0) {
      initialLedger.push({
        id: `tx-init-spon-luvas-${Date.now()}`,
        data: temporada.dataAtual,
        descricao: `Bônus de assinatura Patrocínio Master — ${activeSponsor.empresa}`,
        categoria: 'PATROCINIO',
        valor: activeSponsor.luvasAssinaturaBRL,
      });
    }
    initialLedger.push({
      id: `tx-init-spon-m1-${Date.now()}`,
      data: temporada.dataAtual,
      descricao: `1ª parcela mensal Patrocínio Master — ${activeSponsor.empresa}`,
      categoria: 'PATROCINIO',
      valor: activeSponsor.valorMensalBRL,
    });
    initialNews.push({
      id: `news-init-spon-${Date.now()}`,
      data: temporada.dataAtual,
      titulo: `${userClub.nome} fecha patrocínio master com ${activeSponsor.empresa}`,
      resumo: `Contrato de ${formatCurrencyBRL(activeSponsor.valorAnualBRL, true)}/ano por ${activeSponsor.duracaoAnos} temporada(s) (${activeSponsor.setorLabel}).`,
      tipo: 'PATROCINIO',
      clubId: userClub.id,
      valor: activeSponsor.valorAnualBRL,
    });
  }

  return ensureCareerBoardState(
    ensureCareerDevelopmentState({
      schemaVersion: 3,
      id: `career-${Date.now()}`,
      criadoEm: now,
      atualizadoEm: now,
      nomeTecnico: nomeTecnico.trim() || 'Treinador',
      clubIdUsuario: userClub.id,
      clubes: clubs,
      jogadores: [...players, ...freeAgents],
      temporada,
      financasHistorico: initialLedger,
      elencosCustomizadosIds: [],
      historicoTemporadas: [],
      noticias: initialNews,
      dificuldade,
      propostasRecebidas: [],
      patrocinioAtivo: activeSponsor,
      ofertasPatrocinio: [],
      pedidosTransferencia: [],
      financasEstado: createInitialFinancialState(temporada.dataAtual),
    })
  );
}
