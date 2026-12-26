import { useCallback, useEffect, useMemo, useState } from 'react';
import { CareerSave, Club, ClubTactics, FinancialTransaction, NavSection, NewsItem } from './types';
import { createNewCareer } from './engine/scheduleGenerator';
import {
  MAX_BENCH_SIZE,
  detectClubFromSquadJson,
  generateSquadForClub,
  parseExternalSquadJson,
  selectBestBench,
  selectBestStartingXI,
} from './engine/squadGenerator';
import { LiveMatchState, commitMatchdayToCareer } from './engine/matchEngine';
import {
  advanceDateOrRound,
  buildSeasonSummary,
  executeSeasonRollover,
  isSeasonComplete,
} from './engine/seasonEngine';
import {
  CompletedTransferPayload,
  SQUAD_ROLE_LABELS,
  getUpfrontTransferCost,
} from './engine/transferNegotiation';
import { formatCurrencyBRL, formatDateBR, sanitizeImageUrl } from './engine/formatters';
import {
  loadCareerFromStorage,
  parseCareerJson,
  saveCareerToStorage,
} from './engine/storage';
import {
  CustomDatabasePack,
  ParsedBulkClubEntry,
  applyBulkEntriesToCareer,
  applyCustomDatabaseToData,
  applyTrophiesToCompetitions,
  buildPreviewDatabaseData,
  clearCustomDatabase,
  countCustomizedClubs,
  countCustomizedTrophies,
  extractTrophyMapFromCompetitions,
  getCustomClubLogosMap,
  loadCustomDatabase,
  mergeBulkEntriesIntoPack,
  saveCustomDatabase,
  updatePackLogos,
  updatePackPlayerPhotos,
  updatePackTrophies,
} from './engine/customDatabase';
import { NewGameScreen } from './components/NewGameScreen';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OverviewView } from './components/views/OverviewView';
import { MatchdayView } from './components/views/MatchdayView';
import { SquadTacticsView } from './components/views/SquadTacticsView';
import { CalendarView } from './components/views/CalendarView';
import { CompetitionsView } from './components/views/CompetitionsView';
import { MarketView } from './components/views/MarketView';
import { FinancesView } from './components/views/FinancesView';
import { SaveLoadView } from './components/views/SaveLoadView';
import { DatabaseEditorView } from './components/views/DatabaseEditorView';
import { SeasonSummaryModal } from './components/views/SeasonSummaryModal';
import { AuthModal } from './components/AuthModal';
import { useCloudAccount } from './hooks/useCloudAccount';

export default function App() {
  const [savedCareer, setSavedCareer] = useState<CareerSave | null>(() =>
    loadCareerFromStorage()
  );
  const [customDb, setCustomDb] = useState<CustomDatabasePack>(() => loadCustomDatabase());
  const [preGameEditorOpen, setPreGameEditorOpen] = useState(false);
  const [career, setCareer] = useState<CareerSave | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newGameConfirmOpen, setNewGameConfirmOpen] = useState(false);
  const [seasonSummaryOpen, setSeasonSummaryOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [importSquadClubId, setImportSquadClubId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const cloud = useCloudAccount();

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Carrega automaticamente a Base Oficial do jogo publicada pelo Admin no Supabase
  useEffect(() => {
    let active = true;
    void cloud.loadGlobalDbFromCloud().then((res) => {
      if (!active || !res.ok || !res.pack) return;
      saveCustomDatabase(res.pack);
      setCustomDb(loadCustomDatabase());
    });
    return () => {
      active = false;
    };
  }, [cloud.loadGlobalDbFromCloud]);

  // Se o usuário perder permissão de admin (ex.: logout), fecha telas exclusivas de edição
  useEffect(() => {
    if (!cloud.isAdmin) {
      setPreGameEditorOpen(false);
      if (activeSection === 'editor') {
        setActiveSection('overview');
      }
    }
  }, [cloud.isAdmin, activeSection]);

  // Auto-persistência em localStorage sempre que o estado da carreira mudar
  useEffect(() => {
    if (!career) return;
    const res = saveCareerToStorage(career);
    if (res.ok) {
      setSavedCareer(career);
    }
  }, [career]);

  const userClub: Club | null = useMemo(() => {
    if (!career) return null;
    return career.clubes.find((c) => c.id === career.clubIdUsuario) ?? career.clubes[0];
  }, [career]);

  const userPlayers = useMemo(() => {
    if (!career || !userClub) return [];
    return career.jogadores.filter((p) => p.clubId === userClub.id);
  }, [career, userClub]);

  const seasonComplete = useMemo(
    () => (career ? isSeasonComplete(career) : false),
    [career]
  );

  const seasonSummary = useMemo(
    () => (career && seasonComplete ? buildSeasonSummary(career) : null),
    [career, seasonComplete]
  );

  const customDbCount = useMemo(
    () => countCustomizedClubs(customDb) + countCustomizedTrophies(customDb),
    [customDb]
  );
  const customClubLogos = useMemo(() => getCustomClubLogosMap(customDb), [customDb]);
  const preGamePreviewData = useMemo(
    () => (preGameEditorOpen && !career ? buildPreviewDatabaseData(customDb, 2026) : null),
    [preGameEditorOpen, career, customDb]
  );
  const careerCompetitionTrophies = useMemo(
    () => (career ? extractTrophyMapFromCompetitions(career.temporada.competicoes) : {}),
    [career]
  );

  const handleStartNewCareer = (managerName: string, clubId: string) => {
    let freshCareer = createNewCareer(managerName, clubId, 2026);
    const customizedClubs = countCustomizedClubs(customDb);
    const customizedTrophies = countCustomizedTrophies(customDb);

    if (customizedClubs > 0) {
      const applied = applyCustomDatabaseToData(
        freshCareer.clubes,
        freshCareer.jogadores,
        customDb,
        freshCareer.temporada.ano
      );
      freshCareer = {
        ...freshCareer,
        clubes: applied.clubs,
        jogadores: applied.players,
        elencosCustomizadosIds: applied.customSquadClubIds,
      };
    }

    if (customizedTrophies > 0) {
      freshCareer = {
        ...freshCareer,
        temporada: {
          ...freshCareer.temporada,
          competicoes: applyTrophiesToCompetitions(
            freshCareer.temporada.competicoes,
            customDb.competitionTrophies
          ),
        },
      };
    }

    saveCareerToStorage(freshCareer);
    setSavedCareer(freshCareer);
    setCareer(freshCareer);
    setPreGameEditorOpen(false);
    setActiveSection('overview');
    showToast(
      customizedClubs > 0 || customizedTrophies > 0
        ? `Nova carreira iniciada com personalizações da Base Global aplicadas (${customizedClubs} clubes, ${customizedTrophies} troféus).`
        : 'Nova carreira iniciada e salva automaticamente.'
    );
  };

  const handleContinueCareer = () => {
    if (!savedCareer) return;
    setCareer(savedCareer);
    setActiveSection('overview');
  };

  const handleManualSave = () => {
    if (!career) return;
    const updated: CareerSave = { ...career, atualizadoEm: new Date().toISOString() };
    const res = saveCareerToStorage(updated);
    if (res.ok) {
      setCareer(updated);
      setSavedCareer(updated);
      if (cloud.user) {
        void cloud.saveCareerToCloud(updated).then((cloudRes) => {
          showToast(
            cloudRes.ok
              ? 'Carreira salva no navegador e na nuvem.'
              : `Salvo localmente. Nuvem: ${cloudRes.error ?? 'erro ao sincronizar.'}`
          );
        });
      } else {
        showToast('Carreira salva no navegador.');
      }
    } else {
      showToast(res.error ?? 'Erro ao salvar carreira.');
    }
  };

  const handleCloudSignIn = async (email: string, password: string) => {
    const res = await cloud.signIn(email, password);
    if (res.ok) {
      const pulled = await cloud.loadGlobalDbFromCloud();
      if (pulled.ok && pulled.pack) {
        saveCustomDatabase(pulled.pack);
        setCustomDb(loadCustomDatabase());
      }
      showToast('Conta conectada ao Supabase.');
    }
    return res;
  };

  const handleCloudSignUp = async (email: string, password: string, displayName: string) => {
    const res = await cloud.signUp(email, password, displayName);
    if (res.ok && !res.requiresEmailConfirmation) {
      showToast('Conta criada e conectada ao Supabase.');
    }
    return res;
  };

  const handleCloudSignOut = () => {
    cloud.signOut();
    setPreGameEditorOpen(false);
    if (activeSection === 'editor') {
      setActiveSection('overview');
    }
    showToast('Você saiu da sua conta na nuvem.');
  };

  const handleSaveCareerCloud = async () => {
    if (!career) return;
    const updated: CareerSave = { ...career, atualizadoEm: new Date().toISOString() };
    saveCareerToStorage(updated);
    setCareer(updated);
    setSavedCareer(updated);
    const res = await cloud.saveCareerToCloud(updated);
    showToast(
      res.ok
        ? 'Evolução da carreira salva na nuvem com sucesso.'
        : (res.error ?? 'Não foi possível salvar na nuvem.')
    );
  };

  const handleLoadCloudCareer = async (careerId: string) => {
    const res = await cloud.loadCareerFromCloud(careerId);
    if (!res.ok || !res.career) {
      showToast(res.error ?? 'Não foi possível carregar a carreira da nuvem.');
      return;
    }
    saveCareerToStorage(res.career);
    setSavedCareer(res.career);
    setCareer(res.career);
    setPreGameEditorOpen(false);
    setActiveSection('overview');
    showToast('Carreira carregada da nuvem com sucesso.');
  };

  const handleDeleteCloudCareer = async (careerId: string) => {
    const res = await cloud.deleteCareerFromCloud(careerId);
    showToast(
      res.ok ? 'Carreira removida da nuvem.' : (res.error ?? 'Erro ao remover carreira na nuvem.')
    );
  };

  const handlePublishGlobalDb = async () => {
    if (!cloud.isAdmin) {
      showToast('Apenas o administrador pode publicar a Base Oficial do jogo.');
      return;
    }
    const res = await cloud.publishGlobalDbToCloud(customDb);
    showToast(
      res.ok
        ? `Base Oficial publicada no Supabase para todos os jogadores (${res.clubsCount ?? 0} clubes, ${res.trophiesCount ?? 0} troféus).`
        : (res.error ?? 'Erro ao publicar Base Oficial no Supabase.')
    );
  };

  const handleReloadGlobalDb = async () => {
    const res = await cloud.loadGlobalDbFromCloud();
    if (!res.ok) {
      showToast(res.error ?? 'Erro ao carregar Base Oficial do Supabase.');
      return;
    }
    if (!res.pack) {
      showToast('Nenhuma Base Oficial publicada ainda no Supabase.');
      return;
    }
    saveCustomDatabase(res.pack);
    const normalized = loadCustomDatabase();
    setCustomDb(normalized);
    if (career && normalized.competitionTrophies) {
      setCareer({
        ...career,
        atualizadoEm: new Date().toISOString(),
        temporada: {
          ...career.temporada,
          competicoes: applyTrophiesToCompetitions(
            career.temporada.competicoes,
            normalized.competitionTrophies
          ),
        },
      });
    }
    showToast('Base Oficial atualizada do Supabase.');
  };

  const handleImportCareerJson = (rawJson: string): { ok: boolean; message: string } => {
    try {
      const imported = parseCareerJson(rawJson);
      saveCareerToStorage(imported);
      setSavedCareer(imported);
      setCareer(imported);
      setActiveSection('overview');
      showToast('Save importado com sucesso.');
      return { ok: true, message: 'Save importado e carregado com sucesso.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Erro ao importar JSON.',
      };
    }
  };

  const handleUpdateTactics = (tactics: ClubTactics) => {
    if (!career || !userClub) return;
    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: career.clubes.map((c) => (c.id === userClub.id ? { ...c, tatica: tactics } : c)),
    });
  };

  const handleToggleTransferList = (playerId: string) => {
    if (!career) return;
    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      jogadores: career.jogadores.map((p) =>
        p.id === playerId ? { ...p, listadoTransferencia: !p.listadoTransferencia } : p
      ),
    });
  };

  const handleCommitMatchResult = (result: LiveMatchState) => {
    if (!career) return;
    let updated = commitMatchdayToCareer(career, result);

    // Se o usuário já encerrou todos os seus jogos da temporada, finaliza jogos remanescentes da outra divisão
    const userHasPendingMatches = updated.temporada.partidas.some(
      (f) =>
        f.status === 'AGENDADO' &&
        (f.homeClubId === updated.clubIdUsuario || f.awayClubId === updated.clubIdUsuario)
    );
    if (!userHasPendingMatches && !isSeasonComplete(updated)) {
      updated = advanceDateOrRound(updated, 'to-matchday').career;
    }

    setCareer(updated);
    setActiveSection('overview');

    if (isSeasonComplete(updated)) {
      setSeasonSummaryOpen(true);
      showToast(
        `38ª rodada encerrada! ${result.home.clubSigla} ${result.homeGols} x ${result.awayGols} ${result.away.clubSigla}. Confira o resumo da temporada!`
      );
    } else {
      showToast(
        `Rodada concluída: ${result.home.clubSigla} ${result.homeGols} x ${result.awayGols} ${result.away.clubSigla}. Demais jogos das Séries A e B simulados!`
      );
    }
  };

  const handleAdvanceDate = () => {
    if (!career) return;
    if (isSeasonComplete(career)) {
      setSeasonSummaryOpen(true);
      return;
    }

    const res = advanceDateOrRound(career, 'to-matchday');
    setCareer(res.career);

    if (res.seasonCompleted) {
      setSeasonSummaryOpen(true);
      showToast('Todas as 38 rodadas foram encerradas! Confira o resumo da temporada.');
      return;
    }

    if (res.simulatedBackgroundMatches > 0) {
      showToast(
        `Data avançada para ${formatDateBR(res.career.temporada.dataAtual)} · ${res.simulatedBackgroundMatches} jogo(s) das Séries A e B simulados em segundo plano.`
      );
    } else if (res.reachedUserMatchday) {
      setActiveSection('matchday');
      showToast('Dia de Jogo! Sua partida já está pronta para começar.');
    }
  };

  const handleSimulateRound = () => {
    if (!career) return;
    if (isSeasonComplete(career)) {
      setSeasonSummaryOpen(true);
      return;
    }

    const res = advanceDateOrRound(career, 'sim-round');
    setCareer(res.career);

    if (res.seasonCompleted) {
      setSeasonSummaryOpen(true);
      showToast(
        `${res.userMatchScoreText ? `${res.userMatchScoreText} · ` : ''}Temporada ${res.career.temporada.ano} encerrada! Confira o resumo final.`
      );
    } else {
      showToast(
        `Rodada simulada: ${res.userMatchScoreText ?? 'Concluída'} (+${res.simulatedBackgroundMatches} jogos das Séries A e B).`
      );
    }
  };

  const handleExecuteSeasonRollover = () => {
    if (!career) return;
    const { career: nextCareer, report } = executeSeasonRollover(career);
    setCareer(nextCareer);
    setSeasonSummaryOpen(false);
    setActiveSection('overview');
    showToast(
      `Temporada ${report.nextYear} iniciada! ${report.evolvedCount} jovens evoluíram, ${report.retiredCount} aposentadorias e ${report.academyPromotedCount} promovidos da base.`
    );
  };

  const handleCompleteTransfer = (payload: CompletedTransferPayload) => {
    if (!career || !userClub) return;
    const player = career.jogadores.find((p) => p.id === payload.playerId);
    if (!player || player.clubId === userClub.id) return;

    const upfrontCost = getUpfrontTransferCost(payload.clubAgreement, payload.playerContract);
    if (userClub.orcamentoAtual < upfrontCost) {
      showToast('Saldo insuficiente no caixa para concluir a contratação.');
      return;
    }

    const sellerClub = payload.sellerClubId
      ? career.clubes.find((c) => c.id === payload.sellerClubId)
      : undefined;

    const usedShirts = new Set(userPlayers.map((p) => p.numeroCamisa));
    let newShirt = player.numeroCamisa;
    while (usedShirts.has(newShirt)) newShirt++;

    const updatedPlayers = career.jogadores.map((p) =>
      p.id === player.id
        ? {
            ...p,
            clubId: userClub.id,
            numeroCamisa: newShirt,
            listadoTransferencia: false,
            salarioMensal: payload.playerContract.salarioMensal,
            contratoAteAno: career.temporada.ano + payload.playerContract.anosContrato,
            papelElenco: payload.playerContract.papelElenco,
            atributos: {
              ...p.atributos,
              moral: Math.min(100, p.atributos.moral + 8),
            },
          }
        : p
    );

    const clubUpfront = payload.clubAgreement?.valorEntradaBRL ?? 0;
    const updatedClubs = career.clubes.map((c) => {
      if (c.id === userClub.id) {
        return { ...c, orcamentoAtual: c.orcamentoAtual - upfrontCost };
      }
      if (sellerClub && c.id === sellerClub.id) {
        const remainingSellerPlayers = updatedPlayers.filter((p) => p.clubId === sellerClub.id);
        const bestXI = selectBestStartingXI(remainingSellerPlayers, c.tatica.formacao);
        return {
          ...c,
          orcamentoAtual: c.orcamentoAtual + clubUpfront,
          tatica: {
            ...c.tatica,
            titularesIds: bestXI,
            reservasIds: selectBestBench(remainingSellerPlayers, bestXI, MAX_BENCH_SIZE),
          },
        };
      }
      return c;
    });

    const newTransactions: FinancialTransaction[] = [];
    const ts = Date.now();
    if (payload.clubAgreement && clubUpfront > 0) {
      const modeTag =
        payload.clubAgreement.formaPagamento === 'PARCELADO'
          ? `parcelado, entrada ${formatCurrencyBRL(clubUpfront, true)}`
          : 'à vista';
      const sellOnTag =
        payload.clubAgreement.percentualVendaFutura > 0
          ? ` + ${payload.clubAgreement.percentualVendaFutura}% revenda`
          : '';
      newTransactions.push({
        id: `tx-buy-fee-${ts}`,
        data: career.temporada.dataAtual,
        descricao: `Contratação de ${player.nome} (${sellerClub?.sigla ?? 'Clube'} · ${modeTag}${sellOnTag})`,
        categoria: 'TRANSFERENCIA',
        valor: -clubUpfront,
      });
    }
    if (payload.playerContract.luvasBRL > 0) {
      newTransactions.push({
        id: `tx-buy-luvas-${ts}`,
        data: career.temporada.dataAtual,
        descricao: `Luvas de assinatura — ${player.nome}${payload.isFreeAgent ? ' (Passe Livre)' : ''}`,
        categoria: 'TRANSFERENCIA',
        valor: -payload.playerContract.luvasBRL,
      });
    }

    const signingHeadline = payload.isFreeAgent
      ? `${userClub.nome} anuncia a contratação de ${player.nome} sem custos de transferência`
      : `OFICIAL: ${userClub.nome} fecha a contratação de ${player.nome} junto ao ${sellerClub?.nome ?? 'mercado'}`;

    const signingSummary = payload.isFreeAgent
      ? `${player.posicao} de ${player.idade} anos (OVR ${player.overall}) assina por ${payload.playerContract.anosContrato} ano(s) como ${SQUAD_ROLE_LABELS[payload.playerContract.papelElenco]}, com salário de ${formatCurrencyBRL(payload.playerContract.salarioMensal, true)}/mês${payload.playerContract.luvasBRL > 0 ? ` e ${formatCurrencyBRL(payload.playerContract.luvasBRL, true)} de luvas` : ''}.`
      : `Negociação concluída em ${formatCurrencyBRL(payload.clubAgreement?.valorBaseBRL ?? 0, true)}${payload.clubAgreement?.bonusMetasBRL ? ` + ${formatCurrencyBRL(payload.clubAgreement.bonusMetasBRL, true)} em metas` : ''}. Vínculo até ${career.temporada.ano + payload.playerContract.anosContrato} (${formatCurrencyBRL(payload.playerContract.salarioMensal, true)}/mês).`;

    const signingNews: NewsItem = {
      id: `news-sign-${ts}`,
      data: career.temporada.dataAtual,
      titulo: signingHeadline,
      resumo: signingSummary,
      tipo: 'CONTRATACAO',
      playerId: player.id,
      clubId: userClub.id,
      fromClubId: sellerClub?.id,
      valor: upfrontCost,
    };

    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      financasHistorico: [...career.financasHistorico, ...newTransactions],
      noticias: [signingNews, ...(career.noticias ?? [])].slice(0, 30),
    });
    showToast(`${player.nome} anunciado oficialmente pelo ${userClub.nome}!`);
  };

  const handleUpdateClubLogoUrl = (clubId: string, rawUrl: string) => {
    if (!career || !cloud.isAdmin) return;
    const trimmed = rawUrl.trim();
    const cleaned = trimmed ? sanitizeImageUrl(trimmed) : undefined;
    if (trimmed && !cleaned) {
      showToast('URL inválida. Informe um link http:// ou https:// (sem base64).');
      return;
    }
    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: career.clubes.map((c) => (c.id === clubId ? { ...c, logoUrl: cleaned } : c)),
    });
    persistCustomDbPack(updatePackLogos(customDb, { [clubId]: cleaned ?? '' }));
    showToast(cleaned ? 'Escudo do clube atualizado e salvo na Base Oficial.' : 'Escudo restaurado para o padrão.');
  };

  const handleUpdatePlayerPhotoUrl = (playerId: string, rawUrl: string) => {
    if (!career || !cloud.isAdmin) return;
    const trimmed = rawUrl.trim();
    const cleaned = trimmed ? sanitizeImageUrl(trimmed) : undefined;
    if (trimmed && !cleaned) {
      showToast('URL inválida. Informe um link http:// ou https:// (sem base64).');
      return;
    }
    const targetPlayer = career.jogadores.find((p) => p.id === playerId);
    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      jogadores: career.jogadores.map((p) => (p.id === playerId ? { ...p, photoUrl: cleaned } : p)),
    });
    if (targetPlayer) {
      persistCustomDbPack(
        updatePackPlayerPhotos(customDb, [
          { clubId: targetPlayer.clubId, playerName: targetPlayer.nome, photoUrl: cleaned ?? '' },
        ])
      );
    }
    showToast(cleaned ? 'Foto do jogador atualizada e salva na Base Oficial.' : 'Foto restaurada para o avatar padrão.');
  };

  const handleSellPlayer = (playerId: string) => {
    if (!career || !userClub) return;
    const player = career.jogadores.find((p) => p.id === playerId && p.clubId === userClub.id);
    if (!player) return;

    const saleValue = Math.round(player.valorMercado * 0.85);
    const buyer =
      career.clubes.find((c) => c.id !== userClub.id && c.orcamentoAtual >= saleValue) ??
      career.clubes.find((c) => c.id !== userClub.id)!;

    const updatedPlayers = career.jogadores.map((p) =>
      p.id === player.id
        ? { ...p, clubId: buyer.id, listadoTransferencia: false }
        : p
    );

    const remainingUserPlayers = updatedPlayers.filter((p) => p.clubId === userClub.id);
    const updatedUserStarters = userClub.tatica.titularesIds.filter((id) => id !== player.id);
    const nextXI =
      updatedUserStarters.length === 11
        ? updatedUserStarters
        : selectBestStartingXI(remainingUserPlayers, userClub.tatica.formacao);
    const updatedBench = (userClub.tatica.reservasIds ?? []).filter(
      (id) => id !== player.id && !nextXI.includes(id)
    );

    const updatedClubs = career.clubes.map((c) => {
      if (c.id === userClub.id) {
        return {
          ...c,
          orcamentoAtual: c.orcamentoAtual + saleValue,
          tatica: {
            ...c.tatica,
            titularesIds: nextXI,
            reservasIds:
              updatedBench.length >= MAX_BENCH_SIZE
                ? updatedBench.slice(0, MAX_BENCH_SIZE)
                : selectBestBench(remainingUserPlayers, nextXI, MAX_BENCH_SIZE),
          },
        };
      }
      return c;
    });

    const saleNews: NewsItem = {
      id: `news-sell-${Date.now()}`,
      data: career.temporada.dataAtual,
      titulo: `${userClub.nome} conclui venda de ${player.nome} para o ${buyer.nome}`,
      resumo: `Negócio fechado por ${formatCurrencyBRL(saleValue, true)}, reforçando o caixa do clube para novas investidas.`,
      tipo: 'VENDA',
      playerId: player.id,
      clubId: buyer.id,
      fromClubId: userClub.id,
      valor: saleValue,
    };

    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      financasHistorico: [
        ...career.financasHistorico,
        {
          id: `tx-sell-${Date.now()}`,
          data: career.temporada.dataAtual,
          descricao: `Venda de ${player.nome} para ${buyer.nome}`,
          categoria: 'TRANSFERENCIA',
          valor: saleValue,
        },
      ],
      noticias: [saleNews, ...(career.noticias ?? [])].slice(0, 30),
    });
    showToast(`${player.nome} vendido para o ${buyer.nome}.`);
  };

  const handleImportClubSquadJson = (
    clubId: string,
    rawJson: string
  ): { ok: boolean; message: string; warnings?: string[] } => {
    if (!cloud.isAdmin) {
      return { ok: false, message: 'Apenas o administrador pode importar ou alterar elencos oficiais.' };
    }
    if (!career) return { ok: false, message: 'Nenhuma carreira ativa.' };
    const detectedClub = detectClubFromSquadJson(rawJson, career.clubes);
    const targetClub = detectedClub ?? career.clubes.find((c) => c.id === clubId);
    if (!targetClub) return { ok: false, message: 'Clube não encontrado.' };

    try {
      const { players: importedSquad, warnings, clubPatch } = parseExternalSquadJson(
        rawJson,
        targetClub,
        career.temporada.ano
      );
      const otherPlayers = career.jogadores.filter((p) => p.clubId !== targetClub.id);
      const bestXI = selectBestStartingXI(importedSquad, targetClub.tatica.formacao);
      const bestBench = selectBestBench(importedSquad, bestXI, MAX_BENCH_SIZE);
      const captain = importedSquad.find((p) => p.id === bestXI[0]) ?? importedSquad[0];

      const customIds = Array.from(new Set([...career.elencosCustomizadosIds, targetClub.id]));

      setCareer({
        ...career,
        atualizadoEm: new Date().toISOString(),
        jogadores: [...otherPlayers, ...importedSquad],
        clubes: career.clubes.map((c) =>
          c.id === targetClub.id
            ? {
                ...c,
                ...(clubPatch ?? {}),
                tatica: {
                  ...c.tatica,
                  titularesIds: bestXI,
                  reservasIds: bestBench,
                  capitaoId: captain?.id,
                },
              }
            : c
        ),
        elencosCustomizadosIds: customIds,
      });

      showToast(`Elenco de ${targetClub.nome} atualizado via JSON (${importedSquad.length} atletas).`);
      return {
        ok: true,
        message: `Elenco de ${targetClub.nome} substituído com sucesso (${importedSquad.length} jogadores${
          clubPatch?.estadio ? ` · Estádio: ${clubPatch.estadio}` : ''
        }).`,
        warnings,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Erro ao processar JSON de elenco.',
      };
    }
  };

  const handleRegenerateClubSquad = (clubId: string) => {
    if (!cloud.isAdmin) return;
    if (!career) return;
    const targetClub = career.clubes.find((c) => c.id === clubId);
    if (!targetClub) return;

    const regenerated = generateSquadForClub(targetClub, career.temporada.ano, Date.now() % 10000);
    const otherPlayers = career.jogadores.filter((p) => p.clubId !== targetClub.id);
    const bestXI = selectBestStartingXI(regenerated, targetClub.tatica.formacao);
    const bestBench = selectBestBench(regenerated, bestXI, MAX_BENCH_SIZE);

    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      jogadores: [...otherPlayers, ...regenerated],
      clubes: career.clubes.map((c) =>
        c.id === targetClub.id
          ? {
              ...c,
              tatica: {
                ...c.tatica,
                titularesIds: bestXI,
                reservasIds: bestBench,
                capitaoId: bestXI[0],
              },
            }
          : c
      ),
      elencosCustomizadosIds: career.elencosCustomizadosIds.filter((id) => id !== targetClub.id),
    });
    showToast(`Elenco padrão de ${targetClub.nome} regenerado.`);
  };

  const persistCustomDbPack = useCallback(
    (nextPack: CustomDatabasePack) => {
      if (!cloud.isAdmin) {
        showToast('Apenas o administrador pode alterar a Base Oficial do jogo.');
        return;
      }
      const res = saveCustomDatabase(nextPack);
      setCustomDb(nextPack);
      if (!res.ok && res.error) {
        showToast(res.error);
      }
      void cloud.publishGlobalDbToCloud(nextPack).then((pubRes) => {
        if (!pubRes.ok && pubRes.error) {
          showToast(`Salvo localmente. Supabase: ${pubRes.error}`);
        }
      });
    },
    [showToast, cloud]
  );

  const handleApplyBulkLogos = (
    logoUpdates: Record<string, string>,
    alsoSaveGlobal: boolean
  ) => {
    const count = Object.keys(logoUpdates).length;
    if (count === 0) return;

    if (career) {
      setCareer({
        ...career,
        atualizadoEm: new Date().toISOString(),
        clubes: career.clubes.map((c) => {
          if (logoUpdates[c.id] === undefined) return c;
          const clean = sanitizeImageUrl(logoUpdates[c.id]);
          return { ...c, logoUrl: clean };
        }),
      });
    }

    if (alsoSaveGlobal || !career) {
      persistCustomDbPack(updatePackLogos(customDb, logoUpdates));
    }

    showToast(`${count} escudo(s) atualizado(s) em lote.`);
  };

  const handleApplyBulkPlayerPhotos = (
    updates: Array<{ playerId: string; clubId: string; playerName: string; photoUrl: string }>,
    alsoSaveGlobal: boolean
  ) => {
    if (updates.length === 0) return;

    if (career) {
      const byId = new Map(updates.map((u) => [u.playerId, sanitizeImageUrl(u.photoUrl)]));
      setCareer({
        ...career,
        atualizadoEm: new Date().toISOString(),
        jogadores: career.jogadores.map((p) =>
          byId.has(p.id) ? { ...p, photoUrl: byId.get(p.id) } : p
        ),
      });
    }

    if (alsoSaveGlobal || !career) {
      persistCustomDbPack(
        updatePackPlayerPhotos(
          customDb,
          updates.map((u) => ({
            clubId: u.clubId,
            playerName: u.playerName,
            photoUrl: u.photoUrl,
          }))
        )
      );
    }

    showToast(`${updates.length} foto(s) de jogadores atualizada(s) em lote.`);
  };

  const handleApplyBulkTrophies = (
    trophyUpdates: Record<string, string>,
    alsoSaveGlobal: boolean
  ) => {
    const count = Object.keys(trophyUpdates).length;
    if (count === 0) return;

    if (career) {
      setCareer({
        ...career,
        atualizadoEm: new Date().toISOString(),
        temporada: {
          ...career.temporada,
          competicoes: applyTrophiesToCompetitions(
            career.temporada.competicoes,
            trophyUpdates
          ),
        },
      });
    }

    if (alsoSaveGlobal || !career) {
      persistCustomDbPack(updatePackTrophies(customDb, trophyUpdates));
    }

    showToast(`${count} troféu(s) de campeonato atualizado(s).`);
  };

  const handleApplyBulkJsonEntries = (
    entries: ParsedBulkClubEntry[],
    trophies: Record<string, string> | undefined,
    alsoSaveGlobal: boolean
  ) => {
    const trophyCount = trophies ? Object.keys(trophies).length : 0;
    if (entries.length === 0 && trophyCount === 0) return;

    if (career) {
      let nextCareer = entries.length > 0 ? applyBulkEntriesToCareer(career, entries) : career;
      if (trophies && trophyCount > 0) {
        nextCareer = {
          ...nextCareer,
          atualizadoEm: new Date().toISOString(),
          temporada: {
            ...nextCareer.temporada,
            competicoes: applyTrophiesToCompetitions(
              nextCareer.temporada.competicoes,
              trophies
            ),
          },
        };
      }
      setCareer(nextCareer);
    }

    if (alsoSaveGlobal || !career) {
      let nextPack = entries.length > 0 ? mergeBulkEntriesIntoPack(customDb, entries) : customDb;
      if (trophies && trophyCount > 0) {
        nextPack = updatePackTrophies(nextPack, trophies);
      }
      persistCustomDbPack(nextPack);
    }

    showToast(
      `Base atualizada em lote${entries.length > 0 ? ` (${entries.length} clube(s))` : ''}${
        trophyCount > 0 ? ` (${trophyCount} troféu(s))` : ''
      }.`
    );
  };

  const handleResetCustomDatabase = () => {
    if (!cloud.isAdmin) {
      showToast('Apenas o administrador pode restaurar a Base Oficial do jogo.');
      return;
    }
    const emptyPack = clearCustomDatabase();
    setCustomDb(emptyPack);
    void cloud.clearGlobalDbInCloud();
    showToast('Base Oficial restaurada para o padrão original.');
  };

  // Tela Inicial (Novo Jogo / Continuar Carreira / Editor Global Pré-Jogo somente Admin)
  if (!career || !userClub) {
    if (cloud.isAdmin && preGameEditorOpen && preGamePreviewData) {
      return (
        <>
          <DatabaseEditorView
            mode="pre-game"
            clubs={preGamePreviewData.clubs}
            players={preGamePreviewData.players}
            customSquadClubIds={preGamePreviewData.customSquadClubIds}
            competitionTrophies={customDb.competitionTrophies ?? {}}
            customDbPack={customDb}
            seasonYear={2026}
            onApplyBulkLogos={handleApplyBulkLogos}
            onApplyBulkTrophies={handleApplyBulkTrophies}
            onApplyBulkPlayerPhotos={handleApplyBulkPlayerPhotos}
            onApplyBulkJsonEntries={handleApplyBulkJsonEntries}
            onResetCustomDatabase={handleResetCustomDatabase}
            onBack={() => setPreGameEditorOpen(false)}
          />
          {toast && (
            <div
              role="status"
              className="fixed bottom-5 right-5 z-50 bg-[#182234] border border-emerald-500/40 text-slate-100 px-4 py-2.5 rounded-lg text-xs font-medium shadow-xl max-w-md"
            >
              {toast}
            </div>
          )}
        </>
      );
    }

    return (
      <>
        <NewGameScreen
          existingSave={savedCareer}
          customDbCount={customDbCount}
          customClubLogos={customClubLogos}
          cloudUser={cloud.user}
          cloudCareers={cloud.cloudCareers}
          cloudBusy={cloud.busy}
          onOpenAuth={() => setAuthModalOpen(true)}
          onSignOut={handleCloudSignOut}
          onLoadCloudCareer={handleLoadCloudCareer}
          onDeleteCloudCareer={handleDeleteCloudCareer}
          onOpenDatabaseEditor={() => setPreGameEditorOpen(true)}
          onContinueCareer={handleContinueCareer}
          onStartNewCareer={handleStartNewCareer}
          onImportCareerJson={handleImportCareerJson}
        />
        <AuthModal
          open={authModalOpen}
          busy={cloud.busy}
          onClose={() => setAuthModalOpen(false)}
          onSignIn={handleCloudSignIn}
          onSignUp={handleCloudSignUp}
        />
        {toast && (
          <div
            role="status"
            className="fixed bottom-5 right-5 z-50 bg-[#182234] border border-emerald-500/40 text-slate-100 px-4 py-2.5 rounded-lg text-xs font-medium shadow-xl max-w-md"
          >
            {toast}
          </div>
        )}
      </>
    );
  }

  const currentRound =
    userClub.divisao === 'A'
      ? career.temporada.rodadaAtualSerieA
      : career.temporada.rodadaAtualSerieB;

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex overflow-x-hidden">
      <Sidebar
        club={userClub}
        managerName={career.nomeTecnico}
        seasonYear={career.temporada.ano}
        activeSection={activeSection}
        cloudUser={cloud.user}
        onSelectSection={setActiveSection}
        onQuickSave={handleManualSave}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={handleCloudSignOut}
        onRequestNewGame={() => setNewGameConfirmOpen(true)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        <TopBar
          club={userClub}
          activeSection={activeSection}
          currentDate={career.temporada.dataAtual}
          currentRound={currentRound}
          seasonComplete={seasonComplete}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onQuickSave={handleManualSave}
          onOpenMatchday={() => setActiveSection('matchday')}
          onAdvanceDate={handleAdvanceDate}
          onOpenSeasonSummary={() => setSeasonSummaryOpen(true)}
        />

        <main className="flex-1 p-3.5 sm:p-6 max-w-[1440px] w-full mx-auto min-w-0">
          {activeSection === 'overview' && (
            <OverviewView
              career={career}
              userClub={userClub}
              userPlayers={userPlayers}
              seasonComplete={seasonComplete}
              isAdmin={cloud.isAdmin}
              onNavigate={setActiveSection}
              onAdvanceDate={handleAdvanceDate}
              onSimulateRound={handleSimulateRound}
              onOpenSeasonSummary={() => setSeasonSummaryOpen(true)}
              onUpdateClubLogoUrl={handleUpdateClubLogoUrl}
              onUpdatePlayerPhotoUrl={handleUpdatePlayerPhotoUrl}
            />
          )}

          {activeSection === 'matchday' && (
            <MatchdayView
              career={career}
              userClub={userClub}
              seasonComplete={seasonComplete}
              onCommitMatchResult={handleCommitMatchResult}
              onNavigate={setActiveSection}
              onOpenSeasonSummary={() => setSeasonSummaryOpen(true)}
            />
          )}

          {activeSection === 'squad' && (
            <SquadTacticsView
              club={userClub}
              players={userPlayers}
              isCustomSquad={career.elencosCustomizadosIds.includes(userClub.id)}
              isAdmin={cloud.isAdmin}
              onUpdateTactics={handleUpdateTactics}
              onToggleTransferList={handleToggleTransferList}
              onUpdatePlayerPhotoUrl={handleUpdatePlayerPhotoUrl}
              onOpenSquadImport={() => {
                setImportSquadClubId(userClub.id);
                setActiveSection('save');
              }}
            />
          )}

          {activeSection === 'calendar' && (
            <CalendarView career={career} userClub={userClub} />
          )}

          {activeSection === 'competitions' && (
            <CompetitionsView
              career={career}
              userClub={userClub}
              isAdmin={cloud.isAdmin}
              onUpdateClubLogoUrl={handleUpdateClubLogoUrl}
              onUpdatePlayerPhotoUrl={handleUpdatePlayerPhotoUrl}
              onJumpToImportClubSquad={(clubId) => {
                setImportSquadClubId(clubId);
                setActiveSection('save');
              }}
            />
          )}

          {activeSection === 'market' && (
            <MarketView
              career={career}
              userClub={userClub}
              isAdmin={cloud.isAdmin}
              onCompleteTransfer={handleCompleteTransfer}
              onSellPlayer={handleSellPlayer}
              onToggleTransferList={handleToggleTransferList}
              onUpdatePlayerPhotoUrl={handleUpdatePlayerPhotoUrl}
            />
          )}

          {activeSection === 'finances' && (
            <FinancesView career={career} userClub={userClub} userPlayers={userPlayers} />
          )}

          {activeSection === 'editor' && cloud.isAdmin && (
            <DatabaseEditorView
              mode="in-career"
              clubs={career.clubes}
              players={career.jogadores}
              customSquadClubIds={career.elencosCustomizadosIds}
              competitionTrophies={careerCompetitionTrophies}
              customDbPack={customDb}
              seasonYear={career.temporada.ano}
              onApplyBulkLogos={handleApplyBulkLogos}
              onApplyBulkTrophies={handleApplyBulkTrophies}
              onApplyBulkPlayerPhotos={handleApplyBulkPlayerPhotos}
              onApplyBulkJsonEntries={handleApplyBulkJsonEntries}
              onResetCustomDatabase={handleResetCustomDatabase}
            />
          )}

          {activeSection === 'save' && (
            <SaveLoadView
              career={career}
              userClub={userClub}
              initialTargetClubId={importSquadClubId}
              cloudUser={cloud.user}
              cloudCareers={cloud.cloudCareers}
              cloudBusy={cloud.busy}
              onOpenAuth={() => setAuthModalOpen(true)}
              onSignOut={handleCloudSignOut}
              onSaveCareerCloud={handleSaveCareerCloud}
              onLoadCloudCareer={handleLoadCloudCareer}
              onDeleteCloudCareer={handleDeleteCloudCareer}
              onPublishGlobalDb={handlePublishGlobalDb}
              onReloadGlobalDb={handleReloadGlobalDb}
              onManualSave={handleManualSave}
              onImportCareerJson={handleImportCareerJson}
              onImportClubSquadJson={handleImportClubSquadJson}
              onRegenerateClubSquad={handleRegenerateClubSquad}
              onUpdateClubLogoUrl={handleUpdateClubLogoUrl}
              onUpdatePlayerPhotoUrl={handleUpdatePlayerPhotoUrl}
              onRequestNewGame={() => setNewGameConfirmOpen(true)}
            />
          )}
        </main>
      </div>

      {/* New Game Confirmation Modal */}
      {newGameConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-100">Voltar para Novo Jogo?</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              Sua carreira atual com o <strong>{userClub.nome}</strong> já está salva automaticamente no navegador. Você poderá retomá-la ou iniciar uma nova carreira escolhendo outro clube.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewGameConfirmOpen(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Permanecer no Clube
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewGameConfirmOpen(false);
                  setCareer(null);
                }}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Ir para Tela Inicial
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cloud Auth Modal */}
      <AuthModal
        open={authModalOpen}
        busy={cloud.busy}
        onClose={() => setAuthModalOpen(false)}
        onSignIn={handleCloudSignIn}
        onSignUp={handleCloudSignUp}
      />

      {/* Season End Summary & Rollover Modal */}
      {seasonSummaryOpen && seasonSummary && (
        <SeasonSummaryModal
          summary={seasonSummary}
          onConfirmRollover={handleExecuteSeasonRollover}
          onClose={() => setSeasonSummaryOpen(false)}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-[#182234] border border-emerald-500/40 text-slate-100 px-4 py-2.5 rounded-lg text-xs font-medium shadow-xl max-w-md"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
