import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BoardResponseOptionId,
  CareerSave,
  Club,
  ClubTactics,
  FinancialTransaction,
  GameDifficulty,
  MarketTransferRecord,
  NavSection,
  NewsItem,
  PlayerTransferRequest,
  SponsorOffer,
  TrainingFocus,
  TransferObligation,
} from './types';
import { createNewCareer } from './engine/scheduleGenerator';
import { ensureCareerSupercups, migrateUnstartedLeagueSchedules } from './engine/fixtureGenerator';
import {
  MAX_BENCH_SIZE,
  autoReplaceUnavailableStarters,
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
  CompletedLoanInPayload,
  CompletedRenewalPayload,
  CompletedTransferPayload,
  SQUAD_ROLE_LABELS,
  evaluateIncomingOfferCounter,
  getPlayerReleaseClauseBRL,
  getUpfrontTransferCost,
} from './engine/transferNegotiation';
import { createIncomingOffersForListedPlayer, getTransferWindowStatus } from './engine/transferWindow';
import {
  activateSponsorOffer,
  buildActiveSponsorRenewalOffer,
  calculateSponsorBreakFee,
  canRenewActiveSponsor,
  generateMarketSponsorOffers,
  isSponsorContractExpired,
} from './engine/sponsorshipEngine';
import {
  isTransferEmbargoActive,
  normalizeLegacyCareerFinances,
  syncClubFinancialHealth,
} from './engine/financeEngine';
import { clampSalaryToPositionCap } from './engine/salaryEngine';
import { formatCurrencyBRL, formatDateBR, sanitizeImageUrl } from './engine/formatters';
import { parseCareerJson } from './engine/storage';
import { upsertNewsItems } from './engine/newsFeed';
import {
  TRAINING_FOCUS_PROFILES,
  ensureCareerDevelopmentState,
  loanOutPlayer,
  promoteYouthProspect,
  recallLoanedPlayer,
  releaseYouthProspect,
} from './engine/developmentEngine';
import {
  acceptJobOfferAfterDismissal,
  ensureCareerBoardState,
  getInitialManagerReputation,
  registerYouthPromotionForBoard,
  respondToBoardMeeting,
} from './engine/boardEngine';
import {
  CustomDatabasePack,
  ParsedBulkClubEntry,
  applyBulkEntriesToCareer,
  applyCustomDatabaseToData,
  applyGlobalPackMetadataToCareer,
  applyTrophiesToCompetitions,
  buildPreviewDatabaseData,
  countCustomizedClubs,
  countCustomizedTrophies,
  createEmptyCustomDatabase,
  extractTrophyMapFromCompetitions,
  getCustomClubLogosMap,
  mergeBulkEntriesIntoPack,
  sanitizeCustomDatabasePack,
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
import { TrainingBaseView } from './components/views/TrainingBaseView';
import { CalendarView } from './components/views/CalendarView';
import { CompetitionsView } from './components/views/CompetitionsView';
import { MarketView } from './components/views/MarketView';
import { FinancesView } from './components/views/FinancesView';
import { BoardView } from './components/views/BoardView';
import { DismissalModal } from './components/views/DismissalModal';
import { SaveLoadView } from './components/views/SaveLoadView';
import { DatabaseEditorView } from './components/views/DatabaseEditorView';
import { SeasonSummaryModal } from './components/views/SeasonSummaryModal';
import { AuthModal } from './components/AuthModal';
import { AppLoader } from './components/AppLoader';
import { WelcomeScreen } from './components/WelcomeScreen';
import { InCareerTutorialBanner } from './components/OnboardingTutorial';
import { useCloudAccount } from './hooks/useCloudAccount';
import { useOnboardingTutorial } from './hooks/useOnboardingTutorial';
import { soundEngine } from './engine/soundEffects';
import { DEFAULT_CLUB_LOGOS } from './data/defaultClubLogos';

function getCareerIdFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('career')?.trim();
    return id || null;
  } catch {
    return null;
  }
}

function setCareerIdInUrl(careerId: string | null): void {
  try {
    const url = new URL(window.location.href);
    if (careerId) {
      url.searchParams.set('career', careerId);
    } else {
      url.searchParams.delete('career');
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore history errors
  }
}

const PUBLIC_CLUB_LOGOS_CACHE_KEY = 'brazuka_public_club_logos_v1';

function readCachedClubLogos(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(PUBLIC_CLUB_LOGOS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, string> = {};
    for (const [clubId, url] of Object.entries(parsed)) {
      if (typeof url === 'string' && /^https?:\/\//i.test(url.trim())) {
        clean[clubId] = url.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeCachedClubLogos(logos: Record<string, string>): void {
  try {
    if (Object.keys(logos).length === 0) return;
    const merged = { ...readCachedClubLogos(), ...logos };
    window.localStorage.setItem(PUBLIC_CLUB_LOGOS_CACHE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
}

export default function App() {
  const [customDb, setCustomDb] = useState<CustomDatabasePack>(() => createEmptyCustomDatabase());
  const [cachedClubLogos, setCachedClubLogos] = useState<Record<string, string>>(() =>
    readCachedClubLogos()
  );
  const [preGameEditorOpen, setPreGameEditorOpen] = useState(false);
  const [career, setCareer] = useState<CareerSave | null>(null);
  const [restoringCareer, setRestoringCareer] = useState<boolean>(() => Boolean(getCareerIdFromUrl()));
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newGameConfirmOpen, setNewGameConfirmOpen] = useState(false);
  const [seasonSummaryOpen, setSeasonSummaryOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('login');
  const [importSquadClubId, setImportSquadClubId] = useState<string | null>(null);
  const [loadingOverlay, setLoadingOverlay] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const cloud = useCloudAccount();
  const tutorial = useOnboardingTutorial(
    cloud.user?.id ?? null,
    cloud.cloudCareers.length,
    Boolean(career)
  );

  const skipNextAutoSaveRef = useRef(false);
  const autoSaveTimerRef = useRef<number | null>(null);
  const restoredCareerAttemptRef = useRef(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Carrega automaticamente a Base Oficial do jogo publicada pelo Admin no Supabase
  // (executa imediatamente no carregamento inicial para exibir escudos oficiais na landing page
  // e re-executa após login/restauração de sessão para enviar o token autenticado)
  useEffect(() => {
    let active = true;
    void cloud.loadGlobalDbFromCloud().then((res) => {
      if (!active || !res.ok) return;
      if (!res.pack) {
        if (cloud.isAdmin && res.code === '42501') {
          showToast(
            res.message ??
              'Permissão de leitura negada no Supabase (42501). Execute o GRANT SELECT no SQL Editor.'
          );
        }
        return;
      }
      const normalized = sanitizeCustomDatabasePack(res.pack);
      setCustomDb(normalized);
      const fetchedLogos = getCustomClubLogosMap(normalized);
      if (Object.keys(fetchedLogos).length > 0) {
        writeCachedClubLogos(fetchedLogos);
        setCachedClubLogos((prev) => ({ ...prev, ...fetchedLogos }));
      }
      setCareer((prev) => {
        if (!prev) return prev;
        const overlaid = applyGlobalPackMetadataToCareer(prev, normalized);
        if (!overlaid.changed) return prev;
        skipNextAutoSaveRef.current = true;
        return overlaid.career;
      });
    });
    return () => {
      active = false;
    };
  }, [cloud.hydrating, cloud.user?.id, cloud.isAdmin, cloud.loadGlobalDbFromCloud, showToast]);

  // Também aproveita os escudos oficiais presentes na carreira carregada para manter o cache local sempre quente
  useEffect(() => {
    if (!career) return;
    const fromCareer: Record<string, string> = {};
    for (const c of career.clubes) {
      if (c.logoUrl && /^https?:\/\//i.test(c.logoUrl.trim())) {
        fromCareer[c.id] = c.logoUrl.trim();
      }
    }
    if (Object.keys(fromCareer).length > 0) {
      writeCachedClubLogos(fromCareer);
      setCachedClubLogos((prev) => {
        let changed = false;
        for (const [k, v] of Object.entries(fromCareer)) {
          if (prev[k] !== v) {
            changed = true;
            break;
          }
        }
        return changed ? { ...prev, ...fromCareer } : prev;
      });
    }
  }, [career]);

  // Ao recarregar a página com sessão ativa e ?career=<id>, restaura diretamente do Supabase
  useEffect(() => {
    if (cloud.hydrating) return;
    if (!cloud.user) {
      setRestoringCareer(false);
      restoredCareerAttemptRef.current = false;
      return;
    }
    if (career || restoredCareerAttemptRef.current) {
      setRestoringCareer(false);
      return;
    }
    const urlCareerId = getCareerIdFromUrl();
    if (!urlCareerId) {
      setRestoringCareer(false);
      return;
    }

    restoredCareerAttemptRef.current = true;
    setRestoringCareer(true);
    void cloud.loadCareerFromCloud(urlCareerId).then((res) => {
      if (res.ok && res.career) {
        const migrated = ensureCareerBoardState(
          ensureCareerDevelopmentState(
            migrateUnstartedLeagueSchedules(
              ensureCareerSupercups(normalizeLegacyCareerFinances(res.career))
            )
          )
        );
        const overlaid = applyGlobalPackMetadataToCareer(migrated, customDb);
        skipNextAutoSaveRef.current = true;
        setCareer(overlaid.career);
        setActiveSection('overview');
      } else {
        setCareerIdInUrl(null);
      }
      setRestoringCareer(false);
    });
  }, [cloud.hydrating, cloud.user, cloud.loadCareerFromCloud, career, customDb]);

  // Sincroniza ?career=<id> na URL para manter o usuário na carreira ao recarregar
  useEffect(() => {
    if (!cloud.hydrating && cloud.user) {
      setCareerIdInUrl(career?.id ?? null);
    }
  }, [career?.id, cloud.hydrating, cloud.user]);

  // Se o usuário perder permissão de admin (ex.: logout), fecha telas exclusivas de edição
  useEffect(() => {
    if (!cloud.isAdmin) {
      setPreGameEditorOpen(false);
      if (activeSection === 'editor') {
        setActiveSection('overview');
      }
    }
  }, [cloud.isAdmin, activeSection]);

  // Auto-persistência EXCLUSIVA no banco de dados (Supabase) com debounce
  useEffect(() => {
    if (!career || !cloud.user) return;
    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    const snapshot = career;
    autoSaveTimerRef.current = window.setTimeout(() => {
      void cloud.saveCareerToCloud(snapshot, { silent: true });
    }, 1500);
    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [career, cloud.user, cloud.saveCareerToCloud]);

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
  const customClubLogos = useMemo(
    () => ({ ...DEFAULT_CLUB_LOGOS, ...cachedClubLogos, ...getCustomClubLogosMap(customDb) }),
    [cachedClubLogos, customDb]
  );
  const preGamePreviewData = useMemo(
    () => (preGameEditorOpen && !career ? buildPreviewDatabaseData(customDb, 2026) : null),
    [preGameEditorOpen, career, customDb]
  );
  const careerCompetitionTrophies = useMemo(
    () => (career ? extractTrophyMapFromCompetitions(career.temporada.competicoes) : {}),
    [career]
  );

  const handleStartNewCareer = (
    managerName: string,
    clubId: string,
    difficulty: GameDifficulty = 'FACIL',
    selectedSponsor?: SponsorOffer
  ) => {
    let freshCareer = createNewCareer(managerName, clubId, 2026, difficulty, selectedSponsor);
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

    freshCareer = ensureCareerBoardState(ensureCareerDevelopmentState(freshCareer));
    skipNextAutoSaveRef.current = true;
    setCareer(freshCareer);
    setCareerIdInUrl(freshCareer.id);
    setPreGameEditorOpen(false);
    setActiveSection('overview');
    tutorial.advanceFromStep('choose_club');
    setLoadingOverlay('Preparando sua nova carreira...');
    void cloud
      .saveCareerToCloud(freshCareer, { silent: true })
      .then((res) => {
        if (res.ok) {
          showToast('Nova carreira iniciada e salva na sua conta.');
        } else {
          showToast(`Carreira iniciada. Aviso ao sincronizar: ${res.error ?? 'tente salvar novamente.'}`);
        }
      })
      .finally(() => setLoadingOverlay(null));
  };

  const handleContinueCareer = () => {
    const mostRecent = cloud.cloudCareers[0];
    if (mostRecent) {
      void handleLoadCloudCareer(mostRecent.careerId);
    }
  };

  const handleManualSave = () => {
    if (!career) return;
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const updated: CareerSave = { ...career, atualizadoEm: new Date().toISOString() };
    skipNextAutoSaveRef.current = true;
    setCareer(updated);
    setLoadingOverlay('Salvando carreira no banco de dados...');
    void cloud
      .saveCareerToCloud(updated)
      .then((cloudRes) => {
        showToast(
          cloudRes.ok
            ? 'Carreira salva no banco de dados com sucesso.'
            : (cloudRes.error ?? 'Erro ao salvar carreira no banco de dados.')
        );
      })
      .finally(() => setLoadingOverlay(null));
  };

  const handleCloudSignIn = async (email: string, password: string) => {
    setLoadingOverlay('Conectando à sua conta...');
    try {
      const res = await cloud.signIn(email, password);
      if (res.ok) {
        const pulled = await cloud.loadGlobalDbFromCloud();
        if (pulled.ok && pulled.pack) {
          setCustomDb(sanitizeCustomDatabasePack(pulled.pack));
        }
        setAuthModalOpen(false);
        showToast('Conta conectada com sucesso.');
      }
      return res;
    } finally {
      setLoadingOverlay(null);
    }
  };

  const handleCloudSignUp = async (email: string, password: string, displayName: string) => {
    setLoadingOverlay('Criando sua conta...');
    try {
      const res = await cloud.signUp(email, password, displayName);
      if (res.ok && !res.requiresEmailConfirmation) {
        setAuthModalOpen(false);
        showToast('Conta criada e conectada com sucesso.');
      }
      return res;
    } finally {
      setLoadingOverlay(null);
    }
  };

  const handleCloudSignOut = () => {
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    cloud.signOut();
    setCareer(null);
    setCareerIdInUrl(null);
    setPreGameEditorOpen(false);
    setActiveSection('overview');
    showToast('Você saiu da sua conta.');
  };

  const handleSaveCareerCloud = async () => {
    if (!career) return;
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const updated: CareerSave = { ...career, atualizadoEm: new Date().toISOString() };
    skipNextAutoSaveRef.current = true;
    setCareer(updated);
    setLoadingOverlay('Salvando carreira na nuvem...');
    try {
      const res = await cloud.saveCareerToCloud(updated);
      showToast(
        res.ok
          ? 'Evolução da carreira salva no banco de dados com sucesso.'
          : (res.error ?? 'Não foi possível salvar no banco de dados.')
      );
    } finally {
      setLoadingOverlay(null);
    }
  };

  const handleLoadCloudCareer = async (careerId: string) => {
    setLoadingOverlay('Carregando carreira...');
    try {
      const res = await cloud.loadCareerFromCloud(careerId);
      if (!res.ok || !res.career) {
        showToast(res.error ?? 'Não foi possível carregar a carreira.');
        return;
      }
      const migratedCareer = ensureCareerBoardState(
        ensureCareerDevelopmentState(
          migrateUnstartedLeagueSchedules(
            ensureCareerSupercups(normalizeLegacyCareerFinances(res.career))
          )
        )
      );
      const overlaid = applyGlobalPackMetadataToCareer(migratedCareer, customDb);
      skipNextAutoSaveRef.current = true;
      setCareer(overlaid.career);
      setCareerIdInUrl(overlaid.career.id);
      setPreGameEditorOpen(false);
      setActiveSection('overview');
      showToast('Carreira carregada do banco de dados.');
    } finally {
      setLoadingOverlay(null);
    }
  };

  const handleDeleteCloudCareer = async (careerId: string) => {
    setLoadingOverlay('Removendo carreira...');
    try {
      const res = await cloud.deleteCareerFromCloud(careerId);
      if (res.ok && career?.id === careerId) {
        setCareer(null);
        setCareerIdInUrl(null);
      }
      showToast(
        res.ok ? 'Carreira removida da sua conta.' : (res.error ?? 'Erro ao remover carreira.')
      );
    } finally {
      setLoadingOverlay(null);
    }
  };

  const handlePublishGlobalDb = async () => {
    if (!cloud.isAdmin) {
      showToast('Apenas o administrador pode publicar a Base Oficial do jogo.');
      return;
    }
    setLoadingOverlay('Publicando Base Oficial...');
    try {
      const res = await cloud.publishGlobalDbToCloud(customDb);
      showToast(
        res.ok
          ? `Base Oficial publicada no Supabase para todos os jogadores (${res.clubsCount ?? 0} clubes, ${res.trophiesCount ?? 0} troféus).`
          : (res.error ?? 'Erro ao publicar Base Oficial no Supabase.')
      );
    } finally {
      setLoadingOverlay(null);
    }
  };

  const handleReloadGlobalDb = async () => {
    setLoadingOverlay('Atualizando dados do servidor...');
    try {
      const res = await cloud.loadGlobalDbFromCloud();
      if (!res.ok) {
        showToast(res.error ?? 'Erro ao atualizar dados do servidor.');
        return;
      }
      if (!res.pack) {
        showToast('Nenhuma atualização disponível no momento.');
        return;
      }
      const normalized = sanitizeCustomDatabasePack(res.pack);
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
      showToast('Dados atualizados com sucesso.');
    } finally {
      setLoadingOverlay(null);
    }
  };

  const handleImportCareerJson = (rawJson: string): { ok: boolean; message: string } => {
    if (!cloud.isAdmin) {
      return { ok: false, message: 'Apenas o administrador pode importar arquivos JSON.' };
    }
    try {
      const imported = parseCareerJson(rawJson);
      skipNextAutoSaveRef.current = true;
      setCareer(imported);
      setCareerIdInUrl(imported.id);
      setActiveSection('overview');
      void cloud.saveCareerToCloud(imported, { silent: true });
      showToast('Save importado e sincronizado com o banco de dados.');
      return { ok: true, message: 'Save importado e salvo no banco de dados.' };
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

  const handleSaveTactics = (tactics: ClubTactics) => {
    if (!career || !userClub) return;
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const updated: CareerSave = {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: career.clubes.map((c) => (c.id === userClub.id ? { ...c, tatica: tactics } : c)),
    };
    skipNextAutoSaveRef.current = true;
    setCareer(updated);
    tutorial.advanceFromStep('setup_xi');
    void cloud.saveCareerToCloud(updated, { silent: true }).then((res) => {
      if (res.ok) {
        soundEngine.playSaveConfirm();
      }
      showToast(
        res.ok
          ? 'Tática e escalação salvas no banco de dados!'
          : `Erro ao salvar tática: ${res.error ?? 'tente novamente.'}`
      );
    });
  };

  const handleToggleTransferList = (playerId: string) => {
    if (!career) return;
    const targetPlayer = career.jogadores.find((p) => p.id === playerId);
    if (!targetPlayer) return;
    const willList = !targetPlayer.listadoTransferencia;

    const updatedPlayers = career.jogadores.map((p) =>
      p.id === playerId ? { ...p, listadoTransferencia: willList } : p
    );

    let nextOffers = career.propostasRecebidas ?? [];
    let nextNews = career.noticias ?? [];
    let toastMsg = willList
      ? `${targetPlayer.nome} listado no mercado de transferências.`
      : `${targetPlayer.nome} retirado da lista de transferências.`;

    if (
      willList &&
      targetPlayer.clubId === career.clubIdUsuario &&
      getTransferWindowStatus(career.temporada.dataAtual).isMarketOpen
    ) {
      const tempCareer: CareerSave = { ...career, jogadores: updatedPlayers };
      const generated = createIncomingOffersForListedPlayer(tempCareer, targetPlayer, 1);
      if (generated.offers.length > 0) {
        nextOffers = [...generated.offers, ...nextOffers].slice(0, 40);
        nextNews = upsertNewsItems(nextNews, generated.news, 50);
        const buyer = career.clubes.find((c) => c.id === generated.offers[0].buyerClubId);
        toastMsg = `${targetPlayer.nome} listado! ${
          buyer ? buyer.nome : 'Um clube'
        } já demonstrou interesse — confira na aba Propostas.`;
        soundEngine.playNotificationPing();
      }
    }

    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      jogadores: updatedPlayers,
      propostasRecebidas: nextOffers,
      noticias: nextNews,
    });
    showToast(toastMsg);
  };

  const handleAcceptIncomingOffer = (offerId: string) => {
    if (!career || !userClub) return;
    const offer = (career.propostasRecebidas ?? []).find(
      (o) => o.id === offerId && o.status === 'PENDENTE'
    );
    if (!offer) return;
    const player = career.jogadores.find(
      (p) => p.id === offer.playerId && p.clubId === userClub.id
    );
    const buyer = career.clubes.find((c) => c.id === offer.buyerClubId);
    if (!player || !buyer) return;

    const isLoanOffer = offer.tipo === 'EMPRESTIMO';
    const updatedPlayers = career.jogadores.map((p) =>
      p.id === player.id
        ? isLoanOffer
          ? {
              ...p,
              clubId: buyer.id,
              listadoTransferencia: false,
              emprestimo: {
                clubeOrigemId: userClub.id,
                clubeDestinoId: buyer.id,
                ateTemporada: career.temporada.ano,
                salarioPercentualClubeDestino: offer.salarioPercentualClubeDestino ?? 80,
                iniciadoEm: career.temporada.dataAtual,
                taxaEmprestimoBRL: offer.valorBRL,
                opcaoCompraBRL: offer.opcaoCompraBRL ?? null,
              },
            }
          : {
              ...p,
              clubId: buyer.id,
              listadoTransferencia: false,
              emprestimo: null,
              clausulaRescisaoBRL: getPlayerReleaseClauseBRL(p, buyer.reputacao),
            }
        : p
    );

    const remainingUserPlayers = updatedPlayers.filter((p) => p.clubId === userClub.id);
    const updatedUserStarters = userClub.tatica.titularesIds.filter((id) => id !== player.id);
    const nextXI =
      updatedUserStarters.length === 11
        ? updatedUserStarters
        : selectBestStartingXI(remainingUserPlayers, userClub.tatica.formacao);
    const nextBench = selectBestBench(remainingUserPlayers, nextXI, MAX_BENCH_SIZE);

    const updatedClubs = career.clubes.map((c) => {
      if (c.id === userClub.id) {
        return {
          ...c,
          orcamentoAtual: c.orcamentoAtual + offer.valorBRL,
          tatica: {
            ...c.tatica,
            titularesIds: nextXI,
            reservasIds: nextBench,
            capitaoId:
              c.tatica.capitaoId && nextXI.includes(c.tatica.capitaoId)
                ? c.tatica.capitaoId
                : nextXI[0],
          },
        };
      }
      if (c.id === buyer.id) {
        const buyerSquad = updatedPlayers.filter((p) => p.clubId === buyer.id);
        const healedBuyer = autoReplaceUnavailableStarters(
          { ...c, orcamentoAtual: Math.max(0, c.orcamentoAtual - offer.valorBRL) },
          buyerSquad
        );
        return {
          ...c,
          orcamentoAtual: Math.max(0, c.orcamentoAtual - offer.valorBRL),
          tatica: healedBuyer.tactics,
        };
      }
      return c;
    });

    const ts = Date.now();
    const saleNews: NewsItem = {
      id: `news-accept-${ts}`,
      eventKey: `transfer-lifecycle:${player.id}`,
      data: career.temporada.dataAtual,
      titulo: isLoanOffer
        ? `${userClub.nome} empresta ${player.nome} ao ${buyer.nome}`
        : `${userClub.nome} aceita proposta e vende ${player.nome} ao ${buyer.nome}`,
      resumo: isLoanOffer
        ? `Empréstimo até o fim de ${career.temporada.ano} com taxa de ${formatCurrencyBRL(
            offer.valorBRL,
            true
          )} e ${offer.salarioPercentualClubeDestino ?? 80}% do salário pago pelo destino.`
        : `Transferência concluída por ${formatCurrencyBRL(offer.valorBRL, true)}.`,
      tipo: 'VENDA',
      playerId: player.id,
      clubId: buyer.id,
      fromClubId: userClub.id,
      valor: offer.valorBRL,
    };

    const marketRecord: MarketTransferRecord = {
      id: `mkt-offer-acc-${ts}-${player.id.slice(-4)}`,
      data: career.temporada.dataAtual,
      tipo: isLoanOffer ? 'EMPRESTIMO' : 'COMPRA',
      playerId: player.id,
      playerNome: player.nome,
      posicao: player.posicao,
      overall: player.overall,
      idade: player.idade,
      fromClubId: userClub.id,
      fromClubNome: userClub.nome,
      toClubId: buyer.id,
      toClubNome: buyer.nome,
      valorBRL: offer.valorBRL,
      detalhe: isLoanOffer
        ? `${offer.salarioPercentualClubeDestino ?? 80}% salário${
            offer.opcaoCompraBRL
              ? ` · Opção ${formatCurrencyBRL(offer.opcaoCompraBRL, true)}`
              : ''
          }`
        : 'Proposta aceita',
      envolveUsuario: true,
    };

    const nextOffers = (career.propostasRecebidas ?? []).map((o) => {
      if (o.id === offerId) return { ...o, status: 'ACEITA' as const };
      if (o.playerId === player.id && o.status === 'PENDENTE') {
        return { ...o, status: 'RECUSADA' as const };
      }
      return o;
    });

    const nextUserCashAfterOffer = userClub.orcamentoAtual + offer.valorBRL;
    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      financasEstado: syncClubFinancialHealth(
        nextUserCashAfterOffer,
        career.financasEstado,
        career.temporada.dataAtual
      ),
      propostasRecebidas: nextOffers,
      movimentacoesMercado: [marketRecord, ...(career.movimentacoesMercado ?? [])].slice(0, 120),
      financasHistorico:
        offer.valorBRL > 0
          ? [
              ...career.financasHistorico,
              {
                id: `tx-offer-${ts}`,
                data: career.temporada.dataAtual,
                descricao: isLoanOffer
                  ? `Taxa de empréstimo de ${player.nome} para ${buyer.nome}`
                  : `Venda de ${player.nome} para ${buyer.nome} (proposta aceita)`,
                categoria: 'TRANSFERENCIA',
                valor: offer.valorBRL,
              },
            ]
          : career.financasHistorico,
      noticias: upsertNewsItems(career.noticias, saleNews, 50),
    });
    soundEngine.playSaveConfirm();
    showToast(
      isLoanOffer
        ? `${player.nome} emprestado ao ${buyer.nome} (taxa ${formatCurrencyBRL(offer.valorBRL, true)})!`
        : `${player.nome} vendido para o ${buyer.nome} por ${formatCurrencyBRL(offer.valorBRL, true)}!`
    );
  };

  const handleCounterIncomingOffer = (offerId: string, requestedValueBRL: number) => {
    if (!career || !userClub) return;
    const offer = (career.propostasRecebidas ?? []).find(
      (o) => o.id === offerId && o.status === 'PENDENTE'
    );
    if (!offer) return;
    const player = career.jogadores.find(
      (p) => p.id === offer.playerId && p.clubId === userClub.id
    );
    const buyer = career.clubes.find((c) => c.id === offer.buyerClubId);
    if (!player || !buyer) return;

    const result = evaluateIncomingOfferCounter(
      player,
      buyer,
      offer,
      requestedValueBRL,
      career.dificuldade ?? 'FACIL'
    );

    if (result.status === 'RECUSADA') {
      setCareer({
        ...career,
        atualizadoEm: new Date().toISOString(),
        propostasRecebidas: (career.propostasRecebidas ?? []).map((o) =>
          o.id === offerId ? { ...o, status: 'RECUSADA' as const, mensagem: result.mensagem } : o
        ),
      });
      showToast(result.mensagem);
      return;
    }

    const updatedValue = result.newValueBRL ?? offer.valorBRL;
    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      propostasRecebidas: (career.propostasRecebidas ?? []).map((o) =>
        o.id === offerId
          ? {
              ...o,
              valorBRL: updatedValue,
              contrapropostaCount: (o.contrapropostaCount ?? 0) + 1,
              mensagem: result.mensagem,
            }
          : o
      ),
    });
    soundEngine.playNotificationPing();
    showToast(result.mensagem);
  };

  const handleRejectIncomingOffer = (offerId: string) => {
    if (!career) return;
    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      propostasRecebidas: (career.propostasRecebidas ?? []).map((o) =>
        o.id === offerId ? { ...o, status: 'RECUSADA' as const } : o
      ),
    });
    showToast('Proposta recusada.');
  };

  const handleCompleteContractRenewal = (payload: CompletedRenewalPayload): boolean => {
    if (!career || !userClub) return false;
    const player = career.jogadores.find(
      (p) => p.id === payload.playerId && p.clubId === userClub.id
    );
    if (!player) return false;

    const luvas = Math.max(0, payload.contract.luvasBRL);
    if (userClub.orcamentoAtual < luvas) {
      showToast('Saldo insuficiente para pagar as luvas de renovação.');
      return false;
    }

    const newContractEndYear = career.temporada.ano + payload.contract.anosContrato;
    const cappedSalary = clampSalaryToPositionCap(payload.contract.salarioMensal, player.posicao);
    const updatedPlayers = career.jogadores.map((p) =>
      p.id === player.id
        ? {
            ...p,
            salarioMensal: cappedSalary,
            contratoAteAno: newContractEndYear,
            clausulaRescisaoBRL:
              payload.contract.clausulaRescisaoBRL ??
              getPlayerReleaseClauseBRL(p, userClub.reputacao),
            papelElenco: payload.contract.papelElenco,
            listadoTransferencia: false,
            pediuTransferencia: false,
            motivoInsatisfacao: undefined,
            atributos: {
              ...p.atributos,
              moral: Math.min(100, Math.max(76, p.atributos.moral + 20)),
            },
          }
        : p
    );

    const updatedClubs =
      luvas > 0
        ? career.clubes.map((c) =>
            c.id === userClub.id
              ? { ...c, orcamentoAtual: Math.max(0, c.orcamentoAtual - luvas) }
              : c
          )
        : career.clubes;

    const updatedRequests: PlayerTransferRequest[] = (career.pedidosTransferencia ?? []).map(
      (r) =>
        r.playerId === player.id && r.status === 'PENDENTE'
          ? { ...r, status: 'RESOLVIDO_RENOVACAO' as const }
          : r
    );

    const ts = Date.now();
    const nextTransactions: FinancialTransaction[] =
      luvas > 0
        ? [
            ...career.financasHistorico,
            {
              id: `tx-renew-${ts}`,
              data: career.temporada.dataAtual,
              descricao: `Luvas de renovação de contrato — ${player.nome} (até ${newContractEndYear})`,
              categoria: 'SALARIOS',
              valor: -luvas,
            },
          ]
        : career.financasHistorico;

    const renewalNews: NewsItem = {
      id: `news-renew-${ts}`,
      eventKey: `contract-lifecycle:${player.id}`,
      data: career.temporada.dataAtual,
      titulo: `OFICIAL: ${player.nome} renova contrato com o ${userClub.nome} até ${newContractEndYear}`,
      resumo: `Novo vínculo com salário de ${formatCurrencyBRL(
        cappedSalary,
        true
      )}/mês (${SQUAD_ROLE_LABELS[payload.contract.papelElenco]})${
        luvas > 0 ? ` e ${formatCurrencyBRL(luvas, true)} de luvas` : ''
      }.`,
      tipo: 'RENOVACAO',
      playerId: player.id,
      clubId: userClub.id,
      valor: luvas,
    };

    const nextCareer: CareerSave = {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      pedidosTransferencia: updatedRequests,
      financasHistorico: nextTransactions,
      noticias: upsertNewsItems(career.noticias, renewalNews, 50),
    };

    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    skipNextAutoSaveRef.current = true;
    setCareer(nextCareer);
    soundEngine.playSaveConfirm();
    showToast(`${player.nome} renovou até ${newContractEndYear}!`);
    void cloud.saveCareerToCloud(nextCareer, { silent: true });
    return true;
  };

  const handleRenewalFailedTransferRequest = (playerId: string, reason: string) => {
    if (!career || !userClub) return;
    const player = career.jogadores.find((p) => p.id === playerId && p.clubId === userClub.id);
    if (!player) return;

    const existingPending = (career.pedidosTransferencia ?? []).some(
      (r) => r.playerId === player.id && r.status === 'PENDENTE'
    );
    const ts = Date.now();
    const newReq: PlayerTransferRequest | null = existingPending
      ? null
      : {
          id: `treq-${player.id}-${ts}`,
          playerId: player.id,
          data: career.temporada.dataAtual,
          motivo: reason,
          status: 'PENDENTE',
        };

    const newsItem: NewsItem = {
      id: `news-unhappy-renew-${ts}`,
      eventKey: `contract-lifecycle:${player.id}`,
      data: career.temporada.dataAtual,
      titulo: `${player.nome} recusa renovação e pede para ser colocado na lista de transferências`,
      resumo: reason,
      tipo: 'INSATISFACAO',
      playerId: player.id,
      clubId: userClub.id,
    };

    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      jogadores: career.jogadores.map((p) =>
        p.id === player.id
          ? {
              ...p,
              pediuTransferencia: true,
              motivoInsatisfacao: reason,
              atributos: {
                ...p.atributos,
                moral: Math.max(20, p.atributos.moral - 8),
              },
            }
          : p
      ),
      pedidosTransferencia: newReq
        ? [newReq, ...(career.pedidosTransferencia ?? [])].slice(0, 25)
        : career.pedidosTransferencia,
      noticias: upsertNewsItems(career.noticias, newsItem, 50),
    });
    soundEngine.playNotificationPing();
    showToast(`${player.nome} pediu oficialmente para ser colocado na lista de transferências!`);
  };

  const handleRespondTransferRequest = (requestId: string, action: 'LIST' | 'REJECT') => {
    if (!career || !userClub) return;
    const req = (career.pedidosTransferencia ?? []).find(
      (r) => r.id === requestId && r.status === 'PENDENTE'
    );
    if (!req) return;
    const player = career.jogadores.find((p) => p.id === req.playerId && p.clubId === userClub.id);
    if (!player) return;

    if (action === 'LIST') {
      const updatedPlayers = career.jogadores.map((p) =>
        p.id === player.id ? { ...p, listadoTransferencia: true } : p
      );
      const tempCareer: CareerSave = { ...career, jogadores: updatedPlayers };
      const generated = createIncomingOffersForListedPlayer(tempCareer, player, 1);
      const nextOffers = [...generated.offers, ...(career.propostasRecebidas ?? [])].slice(0, 40);
      const nextNews = upsertNewsItems(career.noticias, generated.news, 50);

      setCareer({
        ...career,
        atualizadoEm: new Date().toISOString(),
        jogadores: updatedPlayers,
        propostasRecebidas: nextOffers,
        noticias: nextNews,
        pedidosTransferencia: (career.pedidosTransferencia ?? []).map((r) =>
          r.id === requestId ? { ...r, status: 'ATENDIDO' as const } : r
        ),
      });

      if (generated.offers.length > 0) {
        soundEngine.playNotificationPing();
        const buyer = career.clubes.find((c) => c.id === generated.offers[0].buyerClubId);
        showToast(
          `${player.nome} colocado na lista! ${buyer?.nome ?? 'Um clube'} já enviou proposta.`
        );
      } else {
        showToast(`${player.nome} colocado na lista de transferências conforme solicitado.`);
      }
      return;
    }

    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      jogadores: career.jogadores.map((p) =>
        p.id === player.id
          ? {
              ...p,
              atributos: {
                ...p.atributos,
                moral: Math.max(20, p.atributos.moral - 10),
              },
            }
          : p
      ),
      pedidosTransferencia: (career.pedidosTransferencia ?? []).map((r) =>
        r.id === requestId ? { ...r, status: 'RECUSADO' as const } : r
      ),
    });
    showToast(`Pedido de saída de ${player.nome} recusado. A moral do jogador caiu.`);
  };

  const handleSignSponsorOffer = (offer: SponsorOffer): boolean => {
    if (!career || !userClub) return false;
    const currentDate = career.temporada.dataAtual;
    const currentYear = career.temporada.ano;
    const currentMonthKey = currentDate.slice(0, 7);
    const active = career.patrocinioAtivo ?? null;
    const expired = isSponsorContractExpired(active, currentYear);
    const breakFee = active && !expired ? calculateSponsorBreakFee(active, currentDate) : 0;

    if (userClub.orcamentoAtual + offer.luvasAssinaturaBRL < breakFee) {
      showToast('Saldo insuficiente para pagar a multa rescisória do contrato atual.');
      return false;
    }

    const monthAlreadyPaid = Boolean(active && active.ultimoMesPago === currentMonthKey);
    const immediateMonthly = monthAlreadyPaid ? 0 : offer.valorMensalBRL;
    const activated = activateSponsorOffer(offer, currentYear, currentDate);
    activated.totalRecebidoBRL = offer.luvasAssinaturaBRL + immediateMonthly;

    const cashDelta = offer.luvasAssinaturaBRL + immediateMonthly - breakFee;
    const ts = Date.now();
    const newTransactions: FinancialTransaction[] = [];
    if (breakFee > 0 && active) {
      newTransactions.push({
        id: `tx-spon-break-${ts}`,
        data: currentDate,
        descricao: `Multa rescisória — quebra de contrato com ${active.empresa}`,
        categoria: 'PATROCINIO',
        valor: -breakFee,
      });
    }
    if (offer.luvasAssinaturaBRL > 0) {
      newTransactions.push({
        id: `tx-spon-luvas-${ts}`,
        data: currentDate,
        descricao: `Luvas de assinatura Patrocínio Master — ${offer.empresa}`,
        categoria: 'PATROCINIO',
        valor: offer.luvasAssinaturaBRL,
      });
    }
    if (immediateMonthly > 0) {
      newTransactions.push({
        id: `tx-spon-m1-${ts}`,
        data: currentDate,
        descricao: `1ª parcela mensal Patrocínio Master — ${offer.empresa}`,
        categoria: 'PATROCINIO',
        valor: immediateMonthly,
      });
    }

    const newsItem: NewsItem = {
      id: `news-spon-sign-${ts}`,
      eventKey: `sponsor-lifecycle:${offer.empresa.toLowerCase().trim()}`,
      data: currentDate,
      titulo:
        breakFee > 0 && active
          ? `${userClub.nome} encerra vínculo com ${active.empresa} e fecha com ${offer.empresa}`
          : `OFICIAL: ${offer.empresa} é o novo Patrocinador Master do ${userClub.nome}`,
      resumo: `Acordo de ${formatCurrencyBRL(offer.valorAnualBRL, true)}/ano por ${
        offer.duracaoAnos
      } ano(s) (${offer.setorLabel}), com luvas de ${formatCurrencyBRL(
        offer.luvasAssinaturaBRL,
        true
      )}${breakFee > 0 ? ` após quitação de multa de ${formatCurrencyBRL(breakFee, true)}` : ''}.`,
      tipo: 'PATROCINIO',
      clubId: userClub.id,
      valor: offer.valorAnualBRL,
    };

    const nextUserCashAfterSponsor = userClub.orcamentoAtual + cashDelta;
    const nextCareer: CareerSave = {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: career.clubes.map((c) =>
        c.id === userClub.id ? { ...c, orcamentoAtual: nextUserCashAfterSponsor } : c
      ),
      patrocinioAtivo: activated,
      ofertasPatrocinio: (career.ofertasPatrocinio ?? []).filter((o) => o.id !== offer.id),
      financasEstado: syncClubFinancialHealth(
        nextUserCashAfterSponsor,
        career.financasEstado,
        currentDate
      ),
      financasHistorico: [...career.financasHistorico, ...newTransactions],
      noticias: upsertNewsItems(career.noticias, newsItem, 50),
    };

    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    skipNextAutoSaveRef.current = true;
    setCareer(nextCareer);
    soundEngine.playSaveConfirm();
    showToast(
      `Novo patrocínio assinado com ${offer.empresa} (${formatCurrencyBRL(offer.valorAnualBRL, true)}/ano)!`
    );
    void cloud.saveCareerToCloud(nextCareer, { silent: true });
    return true;
  };

  const handleRenewActiveSponsor = (): boolean => {
    if (!career || !userClub) return false;
    const active = career.patrocinioAtivo;
    if (!active || !canRenewActiveSponsor(active, career.temporada.ano)) return false;

    const currentDate = career.temporada.dataAtual;
    const currentYear = career.temporada.ano;
    const currentMonthKey = currentDate.slice(0, 7);
    const renewalOffer = buildActiveSponsorRenewalOffer(
      active,
      userClub,
      currentDate,
      career.dificuldade ?? 'FACIL',
      career
    );

    const monthAlreadyPaid = active.ultimoMesPago === currentMonthKey;
    const immediateMonthly = monthAlreadyPaid ? 0 : renewalOffer.valorMensalBRL;
    const activated = activateSponsorOffer(renewalOffer, currentYear, currentDate);
    activated.totalRecebidoBRL =
      active.totalRecebidoBRL + renewalOffer.luvasAssinaturaBRL + immediateMonthly;

    const cashDelta = renewalOffer.luvasAssinaturaBRL + immediateMonthly;
    const ts = Date.now();
    const newTransactions: FinancialTransaction[] = [];
    if (renewalOffer.luvasAssinaturaBRL > 0) {
      newTransactions.push({
        id: `tx-spon-renew-luvas-${ts}`,
        data: currentDate,
        descricao: `Luvas de renovação Patrocínio Master — ${active.empresa}`,
        categoria: 'PATROCINIO',
        valor: renewalOffer.luvasAssinaturaBRL,
      });
    }
    if (immediateMonthly > 0) {
      newTransactions.push({
        id: `tx-spon-renew-m-${ts}`,
        data: currentDate,
        descricao: `Parcela mensal Patrocínio Master — ${active.empresa}`,
        categoria: 'PATROCINIO',
        valor: immediateMonthly,
      });
    }

    const newsItem: NewsItem = {
      id: `news-spon-renew-${ts}`,
      eventKey: `sponsor-lifecycle:${active.empresa.toLowerCase().trim()}`,
      data: currentDate,
      titulo: `${userClub.nome} renova Patrocínio Master com ${active.empresa}`,
      resumo: `Parceria estendida até ${activated.anoFim} por ${formatCurrencyBRL(
        renewalOffer.valorAnualBRL,
        true
      )}/ano, com luvas de ${formatCurrencyBRL(renewalOffer.luvasAssinaturaBRL, true)}.`,
      tipo: 'PATROCINIO',
      clubId: userClub.id,
      valor: renewalOffer.valorAnualBRL,
    };

    const nextUserCashAfterRenew = userClub.orcamentoAtual + cashDelta;
    const nextCareer: CareerSave = {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: career.clubes.map((c) =>
        c.id === userClub.id ? { ...c, orcamentoAtual: nextUserCashAfterRenew } : c
      ),
      patrocinioAtivo: activated,
      financasEstado: syncClubFinancialHealth(
        nextUserCashAfterRenew,
        career.financasEstado,
        currentDate
      ),
      financasHistorico: [...career.financasHistorico, ...newTransactions],
      noticias: upsertNewsItems(career.noticias, newsItem, 50),
    };

    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    skipNextAutoSaveRef.current = true;
    setCareer(nextCareer);
    soundEngine.playSaveConfirm();
    showToast(
      `Patrocínio renovado com ${active.empresa} por ${formatCurrencyBRL(
        renewalOffer.valorAnualBRL,
        true
      )}/ano!`
    );
    void cloud.saveCareerToCloud(nextCareer, { silent: true });
    return true;
  };

  const handleScoutSponsorOffers = () => {
    if (!career || !userClub) return;
    const fresh = generateMarketSponsorOffers(
      userClub,
      career.patrocinioAtivo,
      [],
      career.temporada.dataAtual,
      career.dificuldade ?? 'FACIL',
      4,
      career
    );
    if (fresh.length === 0) {
      showToast('Nenhuma nova empresa apresentou proposta hoje.');
      return;
    }
    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      ofertasPatrocinio: fresh,
    });
    soundEngine.playNotificationPing();
    showToast(`${fresh.length} propostas de patrocínio master recebidas para análise!`);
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
    tutorial.advanceFromStep('play_round');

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
    if (career.diretoria?.demitido) {
      showToast('Você foi demitido. Escolha uma proposta de novo clube para continuar.');
      return;
    }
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
    if (career.diretoria?.demitido) {
      showToast('Você foi demitido. Escolha uma proposta de novo clube para continuar.');
      return;
    }
    if (isSeasonComplete(career)) {
      setSeasonSummaryOpen(true);
      return;
    }

    const res = advanceDateOrRound(career, 'sim-round');
    setCareer(res.career);
    tutorial.advanceFromStep('play_round');

    if (res.career.diretoria?.demitido) {
      showToast('A diretoria comunicou sua demissão! Analise as propostas de outros clubes.');
      return;
    }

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
    const loanSuffix =
      report.returnedLoansCount > 0
        ? `, ${report.returnedLoansCount} retorno(s) de empréstimo`
        : '';
    showToast(
      `Temporada ${report.nextYear} iniciada! ${report.evolvedCount} jovens evoluíram, ${report.declinedCount} veteranos caíram, ${report.newYouthIntakeCount} novos talentos na base${loanSuffix}.`
    );
  };

  const handleChangeTrainingFocus = (focus: TrainingFocus) => {
    if (!career) return;
    const ensured = ensureCareerDevelopmentState(career);
    setCareer({
      ...ensured,
      atualizadoEm: new Date().toISOString(),
      treino: {
        ...ensured.treino!,
        focoSemanal: focus,
      },
    });
    soundEngine.playNotificationPing();
    showToast(`Foco semanal atualizado para ${TRAINING_FOCUS_PROFILES[focus].label}.`);
  };

  const handlePromoteYouthProspect = (prospectId: string) => {
    if (!career) return;
    const { career: nextCareer, promotedPlayer } = promoteYouthProspect(career, prospectId);
    if (!promotedPlayer) {
      showToast('Não foi possível promover este jovem da base.');
      return;
    }
    setCareer(registerYouthPromotionForBoard(nextCareer));
    soundEngine.playSaveConfirm();
    showToast(
      `${promotedPlayer.nome} (${promotedPlayer.posicao}, OVR ${promotedPlayer.overall}) promovido ao elenco profissional! Já pode ser escalado em Elenco & Tática.`
    );
  };

  const handleRespondBoardMeeting = (meetingId: string, option: BoardResponseOptionId) => {
    if (!career) return;
    const res = respondToBoardMeeting(career, meetingId, option);
    setCareer(res.career);
    soundEngine.playNotificationPing();
    showToast(res.message);
  };

  const handleAcceptJobOfferAfterDismissal = (offerId: string) => {
    if (!career) return;
    const res = acceptJobOfferAfterDismissal(career, offerId);
    if (!res.ok) {
      showToast(res.message);
      return;
    }
    setCareer(res.career);
    setActiveSection('overview');
    soundEngine.playSaveConfirm();
    showToast(res.message);
  };

  const handleReleaseYouthProspect = (prospectId: string) => {
    if (!career) return;
    const target = (career.baseJogadores ?? []).find((y) => y.id === prospectId);
    setCareer(releaseYouthProspect(career, prospectId));
    if (target) {
      showToast(`${target.nome} foi dispensado das categorias de base.`);
    }
  };

  const handleLoanOutPlayer = (
    playerId: string,
    destinationClubId: string,
    wageCoveragePct: number
  ) => {
    if (!career) return;
    const res = loanOutPlayer(career, playerId, destinationClubId, wageCoveragePct);
    if (!res.ok) {
      showToast(res.message);
      return;
    }
    setCareer(res.career);
    soundEngine.playSaveConfirm();
    showToast(res.message);
  };

  const handleRecallLoanedPlayer = (playerId: string) => {
    if (!career) return;
    const res = recallLoanedPlayer(career, playerId);
    if (!res.ok) {
      showToast(res.message);
      return;
    }
    setCareer(res.career);
    soundEngine.playNotificationPing();
    showToast(res.message);
  };

  const handleCompleteTransfer = (payload: CompletedTransferPayload): boolean => {
    if (!career || !userClub) return false;
    const player = career.jogadores.find((p) => p.id === payload.playerId);
    if (!player || player.clubId === userClub.id) {
      showToast('Este jogador já pertence ao seu clube ou não foi encontrado.');
      return false;
    }

    if (isTransferEmbargoActive(userClub.orcamentoAtual)) {
      showToast(
        'Contratações bloqueadas pela diretoria: regularize o caixa negativo vendendo atletas ou reduzindo a folha.'
      );
      return false;
    }

    const windowStatus = getTransferWindowStatus(career.temporada.dataAtual);
    if (!payload.isFreeAgent && !windowStatus.isMarketOpen) {
      showToast(`Janela de transferências fechada (${windowStatus.nextWindowLabel}).`);
      return false;
    }

    const upfrontCost = getUpfrontTransferCost(payload.clubAgreement, payload.playerContract);
    if (userClub.orcamentoAtual < upfrontCost) {
      showToast('Saldo insuficiente no caixa para concluir a contratação.');
      return false;
    }

    const effectiveSellerClubId =
      payload.sellerClubId ?? (!payload.isFreeAgent ? player.clubId : undefined);
    const sellerClub = effectiveSellerClubId
      ? career.clubes.find((c) => c.id === effectiveSellerClubId)
      : undefined;

    const usedShirts = new Set(userPlayers.map((p) => p.numeroCamisa));
    let newShirt = player.numeroCamisa;
    while (usedShirts.has(newShirt)) newShirt++;

    const cappedSalary = clampSalaryToPositionCap(
      payload.playerContract.salarioMensal,
      player.posicao
    );
    const updatedPlayers = career.jogadores.map((p) =>
      p.id === player.id
        ? {
            ...p,
            clubId: userClub.id,
            numeroCamisa: newShirt,
            listadoTransferencia: false,
            emprestimo: null,
            salarioMensal: cappedSalary,
            contratoAteAno: career.temporada.ano + payload.playerContract.anosContrato,
            clausulaRescisaoBRL:
              payload.playerContract.clausulaRescisaoBRL ??
              getPlayerReleaseClauseBRL(p, userClub.reputacao),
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
        const currentStarters = c.tatica.titularesIds;
        const currentBench = (c.tatica.reservasIds ?? []).filter(
          (id) => id !== player.id && !currentStarters.includes(id)
        );
        let nextBench = currentBench;
        if (!currentStarters.includes(player.id)) {
          if (currentBench.length < MAX_BENCH_SIZE) {
            nextBench = [player.id, ...currentBench];
          } else {
            const benchPlayers = currentBench
              .map((id) => updatedPlayers.find((p) => p.id === id))
              .filter((p): p is NonNullable<typeof p> => Boolean(p));
            const gkBenchCount = benchPlayers.filter((p) => p.posicao === 'GOL').length;
            const replaceable = benchPlayers
              .filter((p) => !(p.posicao === 'GOL' && gkBenchCount <= 1))
              .sort((a, b) => a.overall - b.overall);
            const dropId = replaceable[0]?.id ?? currentBench[currentBench.length - 1];
            nextBench = [player.id, ...currentBench.filter((id) => id !== dropId)].slice(
              0,
              MAX_BENCH_SIZE
            );
          }
        }
        return {
          ...c,
          orcamentoAtual: Math.max(0, c.orcamentoAtual - upfrontCost),
          tatica: {
            ...c.tatica,
            reservasIds: nextBench,
          },
        };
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
            capitaoId:
              c.tatica.capitaoId && bestXI.includes(c.tatica.capitaoId)
                ? c.tatica.capitaoId
                : bestXI[0],
          },
        };
      }
      if (
        c.tatica.titularesIds.includes(player.id) ||
        (c.tatica.reservasIds ?? []).includes(player.id) ||
        c.tatica.capitaoId === player.id
      ) {
        const clubSquad = updatedPlayers.filter((p) => p.clubId === c.id);
        const bestXI = selectBestStartingXI(clubSquad, c.tatica.formacao);
        return {
          ...c,
          tatica: {
            ...c.tatica,
            titularesIds: bestXI,
            reservasIds: selectBestBench(clubSquad, bestXI, MAX_BENCH_SIZE),
            capitaoId:
              c.tatica.capitaoId && bestXI.includes(c.tatica.capitaoId)
                ? c.tatica.capitaoId
                : bestXI[0],
          },
        };
      }
      return c;
    });

    const newTransactions: FinancialTransaction[] = [];
    const newObligations: TransferObligation[] = [];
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
    if (payload.clubAgreement && sellerClub && payload.clubAgreement.valorParceladoBRL > 0) {
      const totalParcelado = payload.clubAgreement.valorParceladoBRL;
      const numParcelas = 12;
      newObligations.push({
        id: `ob-parc-${ts}-${player.id.slice(-4)}`,
        tipo: 'PARCELA',
        playerId: player.id,
        playerNome: player.nome,
        otherClubId: sellerClub.id,
        otherClubNome: sellerClub.nome,
        valorRestanteBRL: totalParcelado,
        parcelaMensalBRL: Math.round(totalParcelado / numParcelas),
        parcelasRestantes: numParcelas,
        criadoEm: career.temporada.dataAtual,
      });
    }
    if (payload.clubAgreement && sellerClub && payload.clubAgreement.bonusMetasBRL > 0) {
      newObligations.push({
        id: `ob-bonus-${ts}-${player.id.slice(-4)}`,
        tipo: 'BONUS_META',
        playerId: player.id,
        playerNome: player.nome,
        otherClubId: sellerClub.id,
        otherClubNome: sellerClub.nome,
        valorRestanteBRL: payload.clubAgreement.bonusMetasBRL,
        metaDescricao: payload.clubAgreement.metaDescricao,
        metaJogosAlvo: 20,
        metaParticipacoesAlvo: 10,
        criadoEm: career.temporada.dataAtual,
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
      eventKey: `transfer-lifecycle:${player.id}`,
      data: career.temporada.dataAtual,
      titulo: signingHeadline,
      resumo: signingSummary,
      tipo: 'CONTRATACAO',
      playerId: player.id,
      clubId: userClub.id,
      fromClubId: sellerClub?.id,
      valor: upfrontCost,
    };

    const marketRecord: MarketTransferRecord = {
      id: `mkt-sign-${ts}-${player.id.slice(-4)}`,
      data: career.temporada.dataAtual,
      tipo: payload.isFreeAgent ? 'LIVRE' : 'COMPRA',
      playerId: player.id,
      playerNome: player.nome,
      posicao: player.posicao,
      overall: player.overall,
      idade: player.idade,
      fromClubId: sellerClub?.id ?? null,
      fromClubNome: sellerClub?.nome ?? 'Sem clube',
      toClubId: userClub.id,
      toClubNome: userClub.nome,
      valorBRL: payload.clubAgreement?.valorBaseBRL ?? 0,
      detalhe: payload.isFreeAgent
        ? `Contrato até ${career.temporada.ano + payload.playerContract.anosContrato}`
        : payload.clubAgreement?.formaPagamento === 'PARCELADO'
          ? 'Parcelado'
          : 'À vista',
      envolveUsuario: true,
    };

    const nextCareer: CareerSave = {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      obrigacoesTransferencia: [...(career.obrigacoesTransferencia ?? []), ...newObligations],
      movimentacoesMercado: [marketRecord, ...(career.movimentacoesMercado ?? [])].slice(0, 120),
      financasHistorico: [...career.financasHistorico, ...newTransactions],
      noticias: upsertNewsItems(career.noticias, signingNews, 50),
    };

    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    skipNextAutoSaveRef.current = true;
    setCareer(nextCareer);
    soundEngine.playSaveConfirm();
    showToast(`${player.nome} anunciado oficialmente pelo ${userClub.nome} e integrado ao elenco!`);

    void cloud.saveCareerToCloud(nextCareer, { silent: true }).then((res) => {
      if (!res.ok && res.error) {
        showToast(`${player.nome} chegou ao ${userClub.nome}, mas falhou ao sincronizar: ${res.error}`);
      }
    });

    return true;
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
      eventKey: `transfer-lifecycle:${player.id}`,
      data: career.temporada.dataAtual,
      titulo: `${userClub.nome} conclui venda de ${player.nome} para o ${buyer.nome}`,
      resumo: `Negócio fechado por ${formatCurrencyBRL(saleValue, true)}, reforçando o caixa do clube para novas investidas.`,
      tipo: 'VENDA',
      playerId: player.id,
      clubId: buyer.id,
      fromClubId: userClub.id,
      valor: saleValue,
    };

    const nextUserCashAfterSale = userClub.orcamentoAtual + saleValue;
    const directSaleRecord: MarketTransferRecord = {
      id: `mkt-sell-${Date.now()}-${player.id.slice(-4)}`,
      data: career.temporada.dataAtual,
      tipo: 'COMPRA',
      playerId: player.id,
      playerNome: player.nome,
      posicao: player.posicao,
      overall: player.overall,
      idade: player.idade,
      fromClubId: userClub.id,
      fromClubNome: userClub.nome,
      toClubId: buyer.id,
      toClubNome: buyer.nome,
      valorBRL: saleValue,
      detalhe: 'Venda direta',
      envolveUsuario: true,
    };
    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      financasEstado: syncClubFinancialHealth(
        nextUserCashAfterSale,
        career.financasEstado,
        career.temporada.dataAtual
      ),
      movimentacoesMercado: [directSaleRecord, ...(career.movimentacoesMercado ?? [])].slice(0, 120),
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
      noticias: upsertNewsItems(career.noticias, saleNews, 50),
    });
    showToast(`${player.nome} vendido para o ${buyer.nome}.`);
  };

  const handleCompleteLoanIn = (payload: CompletedLoanInPayload): boolean => {
    if (!career || !userClub) return false;
    if (isTransferEmbargoActive(userClub.orcamentoAtual)) {
      showToast('Contratações bloqueadas: regularize o caixa negativo primeiro.');
      return false;
    }
    const windowStatus = getTransferWindowStatus(career.temporada.dataAtual);
    if (!windowStatus.isMarketOpen) {
      showToast(`Janela de transferências fechada (${windowStatus.nextWindowLabel}).`);
      return false;
    }
    const player = career.jogadores.find(
      (p) => p.id === payload.playerId && p.clubId === payload.ownerClubId && !p.emprestimo
    );
    const ownerClub = career.clubes.find((c) => c.id === payload.ownerClubId);
    if (!player || !ownerClub) return false;

    const fee = Math.max(0, payload.loanTerms.taxaEmprestimoBRL);
    if (userClub.orcamentoAtual < fee) {
      showToast('Saldo insuficiente para pagar a taxa de empréstimo.');
      return false;
    }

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
            emprestimo: {
              clubeOrigemId: ownerClub.id,
              clubeDestinoId: userClub.id,
              ateTemporada: payload.loanTerms.ateTemporada,
              salarioPercentualClubeDestino: payload.loanTerms.salarioPercentualUsuario,
              iniciadoEm: career.temporada.dataAtual,
              taxaEmprestimoBRL: fee,
              opcaoCompraBRL: payload.loanTerms.opcaoCompraBRL,
            },
          }
        : p
    );

    const updatedClubs = career.clubes.map((c) => {
      if (c.id === userClub.id) {
        const currentBench = (c.tatica.reservasIds ?? []).filter(
          (id) => id !== player.id && !c.tatica.titularesIds.includes(id)
        );
        const nextBench = [player.id, ...currentBench].slice(0, MAX_BENCH_SIZE);
        return {
          ...c,
          orcamentoAtual: Math.max(0, c.orcamentoAtual - fee),
          tatica: { ...c.tatica, reservasIds: nextBench },
        };
      }
      if (c.id === ownerClub.id) {
        const rem = updatedPlayers.filter((p) => p.clubId === ownerClub.id);
        const bestXI = selectBestStartingXI(rem, c.tatica.formacao);
        return {
          ...c,
          orcamentoAtual: c.orcamentoAtual + fee,
          tatica: {
            ...c.tatica,
            titularesIds: bestXI,
            reservasIds: selectBestBench(rem, bestXI, MAX_BENCH_SIZE),
          },
        };
      }
      return c;
    });

    const ts = Date.now();
    const loanNews: NewsItem = {
      id: `news-loan-in-${ts}`,
      eventKey: `loan:${player.id}:${career.temporada.ano}`,
      data: career.temporada.dataAtual,
      tipo: 'CONTRATACAO',
      titulo: `EMPRÉSTIMO: ${userClub.nome} acerta chegada de ${player.nome} do ${ownerClub.nome}`,
      resumo: `Vínculo até o fim de ${payload.loanTerms.ateTemporada} (${payload.loanTerms.salarioPercentualUsuario}% do salário${
        payload.loanTerms.opcaoCompraBRL
          ? ` · opção de compra de ${formatCurrencyBRL(payload.loanTerms.opcaoCompraBRL, true)}`
          : ''
      }).`,
      playerId: player.id,
      clubId: userClub.id,
      fromClubId: ownerClub.id,
      valor: fee,
    };

    const loanRecord: MarketTransferRecord = {
      id: `mkt-loan-in-${ts}-${player.id.slice(-4)}`,
      data: career.temporada.dataAtual,
      tipo: 'EMPRESTIMO',
      playerId: player.id,
      playerNome: player.nome,
      posicao: player.posicao,
      overall: player.overall,
      idade: player.idade,
      fromClubId: ownerClub.id,
      fromClubNome: ownerClub.nome,
      toClubId: userClub.id,
      toClubNome: userClub.nome,
      valorBRL: fee,
      detalhe: `${payload.loanTerms.salarioPercentualUsuario}% salário${
        payload.loanTerms.opcaoCompraBRL
          ? ` · Opção ${formatCurrencyBRL(payload.loanTerms.opcaoCompraBRL, true)}`
          : ''
      }`,
      envolveUsuario: true,
    };

    const nextCareer: CareerSave = {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      movimentacoesMercado: [loanRecord, ...(career.movimentacoesMercado ?? [])].slice(0, 120),
      financasHistorico:
        fee > 0
          ? [
              ...career.financasHistorico,
              {
                id: `tx-loan-in-${ts}`,
                data: career.temporada.dataAtual,
                descricao: `Taxa de empréstimo — ${player.nome} (${ownerClub.sigla})`,
                categoria: 'TRANSFERENCIA',
                valor: -fee,
              },
            ]
          : career.financasHistorico,
      noticias: upsertNewsItems(career.noticias, loanNews, 60),
    };

    setCareer(nextCareer);
    soundEngine.playSaveConfirm();
    showToast(`${player.nome} chegou por empréstimo ao ${userClub.nome}!`);
    return true;
  };

  const handleExerciseLoanBuyOption = (playerId: string) => {
    if (!career || !userClub) return;
    if (isTransferEmbargoActive(userClub.orcamentoAtual)) {
      showToast('Contratações bloqueadas: regularize o caixa negativo primeiro.');
      return;
    }
    const player = career.jogadores.find(
      (p) => p.id === playerId && p.clubId === userClub.id && p.emprestimo?.clubeDestinoId === userClub.id
    );
    const loan = player?.emprestimo;
    if (!player || !loan || !loan.opcaoCompraBRL || loan.opcaoCompraBRL <= 0) return;

    const optionFee = loan.opcaoCompraBRL;
    if (userClub.orcamentoAtual < optionFee) {
      showToast('Saldo insuficiente para exercer a opção de compra.');
      return;
    }

    const ownerClub = career.clubes.find((c) => c.id === loan.clubeOrigemId);
    const newEndYear = career.temporada.ano + 3;
    const updatedPlayers = career.jogadores.map((p) =>
      p.id === player.id
        ? {
            ...p,
            emprestimo: null,
            contratoAteAno: newEndYear,
            clausulaRescisaoBRL: getPlayerReleaseClauseBRL(p, userClub.reputacao),
          }
        : p
    );

    const updatedClubs = career.clubes.map((c) => {
      if (c.id === userClub.id) {
        return { ...c, orcamentoAtual: Math.max(0, c.orcamentoAtual - optionFee) };
      }
      if (ownerClub && c.id === ownerClub.id) {
        return { ...c, orcamentoAtual: c.orcamentoAtual + optionFee };
      }
      return c;
    });

    const ts = Date.now();
    const record: MarketTransferRecord = {
      id: `mkt-opt-user-${ts}-${player.id.slice(-4)}`,
      data: career.temporada.dataAtual,
      tipo: 'OPCAO_COMPRA',
      playerId: player.id,
      playerNome: player.nome,
      posicao: player.posicao,
      overall: player.overall,
      idade: player.idade,
      fromClubId: ownerClub?.id ?? null,
      fromClubNome: ownerClub?.nome ?? 'Clube de origem',
      toClubId: userClub.id,
      toClubNome: userClub.nome,
      valorBRL: optionFee,
      detalhe: `Compra definitiva até ${newEndYear}`,
      envolveUsuario: true,
    };

    const news: NewsItem = {
      id: `news-opt-user-${ts}`,
      eventKey: `loan-option:${player.id}:${career.temporada.ano}`,
      data: career.temporada.dataAtual,
      tipo: 'CONTRATACAO',
      titulo: `DEFINITIVO: ${userClub.nome} exerce opção de compra por ${player.nome}`,
      resumo: `Clube pagou ${formatCurrencyBRL(optionFee, true)} ao ${
        ownerClub?.nome ?? 'clube de origem'
      } e garantiu contrato até ${newEndYear}.`,
      playerId: player.id,
      clubId: userClub.id,
      fromClubId: ownerClub?.id,
      valor: optionFee,
    };

    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      movimentacoesMercado: [record, ...(career.movimentacoesMercado ?? [])].slice(0, 120),
      financasHistorico: [
        ...career.financasHistorico,
        {
          id: `tx-opt-user-${ts}`,
          data: career.temporada.dataAtual,
          descricao: `Opção de compra exercida — ${player.nome} (${ownerClub?.sigla ?? 'Clube'})`,
          categoria: 'TRANSFERENCIA',
          valor: -optionFee,
        },
      ],
      noticias: upsertNewsItems(career.noticias, news, 60),
    });
    soundEngine.playSaveConfirm();
    showToast(`${player.nome} comprado em definitivo até ${newEndYear}!`);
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
      setCustomDb(nextPack);
      void cloud.publishGlobalDbToCloud(nextPack).then((pubRes) => {
        if (pubRes.ok) {
          showToast(
            `Base Oficial salva no Supabase (${pubRes.clubsCount ?? 0} clubes, ${pubRes.trophiesCount ?? 0} troféus).`
          );
        } else if (pubRes.error) {
          showToast(`Erro ao salvar no Supabase: ${pubRes.error}`);
        }
      });
    },
    [showToast, cloud]
  );

  const handleApplyBulkLogos = (
    logoUpdates: Record<string, string>,
    alsoSaveGlobal: boolean
  ) => {
    if (!cloud.isAdmin) {
      showToast('Apenas o administrador pode alterar escudos oficiais.');
      return;
    }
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
    if (!cloud.isAdmin) {
      showToast('Apenas o administrador pode alterar fotos oficiais.');
      return;
    }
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
    if (!cloud.isAdmin) {
      showToast('Apenas o administrador pode alterar troféus oficiais.');
      return;
    }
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
    if (!cloud.isAdmin) {
      showToast('Apenas o administrador pode importar dados oficiais em lote.');
      return;
    }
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
    const emptyPack = createEmptyCustomDatabase();
    setCustomDb(emptyPack);
    void cloud.clearGlobalDbInCloud().then((res) => {
      showToast(
        res.ok
          ? 'Base Oficial restaurada no Supabase.'
          : (res.error ?? 'Erro ao restaurar Base Oficial.')
      );
    });
  };

  // Tela de carregamento inicial enquanto restaura sessão do servidor (sem piscar tela de login)
  if (cloud.hydrating || restoringCareer) {
    return (
      <AppLoader
        variant="fullscreen"
        message={restoringCareer ? 'Carregando sua carreira...' : 'Restaurando sua sessão...'}
      />
    );
  }

  // Tela inicial de apresentação (30 segundos) antes do login/cadastro
  if (!cloud.user) {
    return (
      <>
        <WelcomeScreen
          customClubLogos={customClubLogos}
          onOpenSignUp={() => {
            setAuthModalMode('signup');
            setAuthModalOpen(true);
          }}
          onOpenSignIn={() => {
            setAuthModalMode('login');
            setAuthModalOpen(true);
          }}
        />
        <AuthModal
          open={authModalOpen}
          initialMode={authModalMode}
          busy={cloud.busy}
          onClose={() => setAuthModalOpen(false)}
          onSignIn={handleCloudSignIn}
          onSignUp={handleCloudSignUp}
        />
        {loadingOverlay && <AppLoader variant="overlay" message={loadingOverlay} />}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 bg-[#182234] border border-emerald-500/40 text-slate-100 px-4 py-2.5 rounded-lg text-xs font-medium shadow-xl max-w-md"
          >
            {toast}
          </div>
        )}
      </>
    );
  }

  // Tela Inicial (Novo Jogo / Carreiras na Nuvem / Editor Global Pré-Jogo somente Admin)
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
          {loadingOverlay && <AppLoader variant="overlay" message={loadingOverlay} />}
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
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-emerald-500 focus:text-slate-950 focus:font-semibold focus:text-sm"
        >
          Pular para o conteúdo principal
        </a>
        <NewGameScreen
          existingSave={null}
          customDbCount={customDbCount}
          customClubLogos={customClubLogos}
          cloudUser={cloud.user}
          cloudCareers={cloud.cloudCareers}
          cloudBusy={cloud.busy}
          onOpenAuth={() => {
            setAuthModalMode('login');
            setAuthModalOpen(true);
          }}
          onSignOut={handleCloudSignOut}
          onLoadCloudCareer={handleLoadCloudCareer}
          onDeleteCloudCareer={handleDeleteCloudCareer}
          onOpenDatabaseEditor={() => setPreGameEditorOpen(true)}
          onContinueCareer={handleContinueCareer}
          onStartNewCareer={handleStartNewCareer}
          onImportCareerJson={handleImportCareerJson}
          showTutorialStep1={tutorial.visible && tutorial.step === 'choose_club'}
          onDismissTutorial={() => {
            tutorial.dismiss();
            showToast('Guia rápido dispensado. Você pode reabri-lo a qualquer momento.');
          }}
          onRestartTutorial={() => tutorial.restart(false)}
        />
        <AuthModal
          open={authModalOpen}
          initialMode={authModalMode}
          busy={cloud.busy}
          onClose={() => setAuthModalOpen(false)}
          onSignIn={handleCloudSignIn}
          onSignUp={handleCloudSignUp}
        />
        {loadingOverlay && <AppLoader variant="overlay" message={loadingOverlay} />}
        {toast && (
          <div
            role="status"
            aria-live="polite"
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
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-emerald-500 focus:text-slate-950 focus:font-semibold focus:text-sm"
      >
        Pular para o conteúdo principal
      </a>

      <Sidebar
        club={userClub}
        managerName={career.nomeTecnico}
        seasonYear={career.temporada.ano}
        activeSection={activeSection}
        cloudUser={cloud.user}
        pendingOffersCount={
          (career.propostasRecebidas ?? []).filter((o) => o.status === 'PENDENTE').length +
          (career.pedidosTransferencia ?? []).filter(
            (r) =>
              r.status === 'PENDENTE' &&
              career.jogadores.some((p) => p.id === r.playerId && p.clubId === userClub.id)
          ).length
        }
        boardAlertCount={
          (career.diretoria?.reunioes ?? []).filter((m) => m.exigeResposta && !m.respondida)
            .length + (career.diretoria?.ultimatoAtivo?.ativo ? 1 : 0)
        }
        boardConfidence={career.diretoria?.confianca}
        difficulty={career.dificuldade ?? 'FACIL'}
        onSelectSection={setActiveSection}
        onQuickSave={handleManualSave}
        onOpenAuth={() => {
          setAuthModalMode('login');
          setAuthModalOpen(true);
        }}
        onSignOut={handleCloudSignOut}
        onRequestNewGame={() => setNewGameConfirmOpen(true)}
        onRestartTutorial={() => {
          tutorial.restart(true);
          showToast('Guia rápido reativado no topo da tela.');
        }}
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

        <main id="main-content" className="flex-1 p-3.5 sm:p-6 max-w-[1440px] w-full mx-auto min-w-0">
          {tutorial.visible && !career.diretoria?.demitido && (
            <InCareerTutorialBanner
              step={tutorial.step}
              activeSection={activeSection}
              club={userClub}
              onNavigate={setActiveSection}
              onSimulateFirstRound={handleSimulateRound}
              onAdvanceStep={tutorial.advanceFromStep}
              onComplete={() => {
                tutorial.complete();
                showToast('Guia inicial concluído! Boa temporada no comando do clube.');
              }}
              onDismiss={() => {
                tutorial.dismiss();
                showToast('Guia dispensado. Reabra em "Guia Rápido" no menu lateral quando quiser.');
              }}
            />
          )}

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
              competitions={career.temporada.competicoes}
              nextCompetitionId={
                career.temporada.partidas
                  .filter(
                    (f) =>
                      f.status === 'AGENDADO' &&
                      (f.homeClubId === userClub.id || f.awayClubId === userClub.id)
                  )
                  .sort((a, b) => a.data.localeCompare(b.data))[0]?.competitionId
              }
              isCustomSquad={career.elencosCustomizadosIds.includes(userClub.id)}
              isAdmin={cloud.isAdmin}
              onUpdateTactics={handleUpdateTactics}
              onSaveTactics={handleSaveTactics}
              onToggleTransferList={handleToggleTransferList}
              onUpdatePlayerPhotoUrl={handleUpdatePlayerPhotoUrl}
              onOpenSquadImport={() => {
                setImportSquadClubId(userClub.id);
                setActiveSection('save');
              }}
            />
          )}

          {activeSection === 'training' && (
            <TrainingBaseView
              career={career}
              userClub={userClub}
              onChangeTrainingFocus={handleChangeTrainingFocus}
              onPromoteYouthProspect={handlePromoteYouthProspect}
              onReleaseYouthProspect={handleReleaseYouthProspect}
              onLoanOutPlayer={handleLoanOutPlayer}
              onRecallLoanedPlayer={handleRecallLoanedPlayer}
              onNavigateToSquad={() => setActiveSection('squad')}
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
              onCompleteLoanIn={handleCompleteLoanIn}
              onExerciseLoanBuyOption={handleExerciseLoanBuyOption}
              onRecallLoanedPlayer={handleRecallLoanedPlayer}
              onCompleteContractRenewal={handleCompleteContractRenewal}
              onRenewalFailedTransferRequest={handleRenewalFailedTransferRequest}
              onRespondTransferRequest={handleRespondTransferRequest}
              onSellPlayer={handleSellPlayer}
              onAcceptOffer={handleAcceptIncomingOffer}
              onRejectOffer={handleRejectIncomingOffer}
              onCounterOffer={handleCounterIncomingOffer}
              onToggleTransferList={handleToggleTransferList}
              onUpdatePlayerPhotoUrl={handleUpdatePlayerPhotoUrl}
            />
          )}

          {activeSection === 'finances' && (
            <FinancesView
              career={career}
              userClub={userClub}
              userPlayers={userPlayers}
              onSignSponsorOffer={handleSignSponsorOffer}
              onRenewActiveSponsor={handleRenewActiveSponsor}
              onScoutSponsorOffers={handleScoutSponsorOffers}
              onDismissSalaryMigration={() => {
                if (!career.financasEstado?.migracaoSalarial) return;
                setCareer({
                  ...career,
                  atualizadoEm: new Date().toISOString(),
                  financasEstado: {
                    ...career.financasEstado,
                    migracaoSalarial: {
                      ...career.financasEstado.migracaoSalarial,
                      dispensado: true,
                    },
                  },
                });
              }}
            />
          )}

          {activeSection === 'board' && (
            <BoardView
              career={career}
              userClub={userClub}
              seasonComplete={seasonComplete}
              onRespondMeeting={handleRespondBoardMeeting}
              onNavigate={setActiveSection}
              onOpenSeasonSummary={() => setSeasonSummaryOpen(true)}
            />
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
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-game-confirm-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-[#121824] border border-slate-700 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 id="new-game-confirm-title" className="text-base font-bold text-slate-100">
              Voltar para Novo Jogo?
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              Sua carreira atual com o <strong>{userClub.nome}</strong> está vinculada e salva na sua conta na nuvem. Você poderá retomá-la ou iniciar uma nova carreira escolhendo outro clube.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewGameConfirmOpen(false)}
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 cursor-pointer"
              >
                Permanecer no Clube
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewGameConfirmOpen(false);
                  setCareer(null);
                }}
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950 cursor-pointer"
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
        initialMode={authModalMode}
        busy={cloud.busy}
        onClose={() => setAuthModalOpen(false)}
        onSignIn={handleCloudSignIn}
        onSignUp={handleCloudSignUp}
      />

      {/* Season End Summary & Rollover Modal */}
      {seasonSummaryOpen && seasonSummary && !career.diretoria?.demitido && (
        <SeasonSummaryModal
          summary={seasonSummary}
          onConfirmRollover={handleExecuteSeasonRollover}
          onClose={() => setSeasonSummaryOpen(false)}
        />
      )}

      {/* Dismissal & New Club Job Offers Modal */}
      {career.diretoria?.demitido && (
        <DismissalModal
          dismissedClub={userClub}
          managerName={career.nomeTecnico}
          managerReputation={
            career.reputacaoTecnico ?? getInitialManagerReputation(userClub)
          }
          dismissedDate={career.diretoria.demitidoEm ?? career.temporada.dataAtual}
          reason={
            career.diretoria.motivoDemissao ??
            'A confiança da diretoria chegou a 0% após a sequência recente.'
          }
          offers={career.diretoria.ofertasNovoClube ?? []}
          allClubs={career.clubes}
          onAcceptOffer={handleAcceptJobOfferAfterDismissal}
          onReturnToMenu={() => {
            setCareer(null);
            setCareerIdInUrl(null);
          }}
        />
      )}

      {/* Branded Logo Loading Overlay */}
      {loadingOverlay && <AppLoader variant="overlay" message={loadingOverlay} />}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 bg-[#182234] border border-emerald-500/40 text-slate-100 px-4 py-2.5 rounded-lg text-xs font-medium shadow-xl max-w-md"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
