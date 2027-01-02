import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BankLoanLineId,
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
import { ALL_EXTERNAL_CLUBS } from './data/externalClubs';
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
import {
  DirectSaleMode,
  MIN_USER_SQUAD_SIZE,
  createIncomingOffersForListedPlayer,
  executeDirectSale,
  getTransferWindowStatus,
} from './engine/transferWindow';
import {
  activateSponsorOffer,
  buildActiveSponsorRenewalOffer,
  calculateSponsorBreakFee,
  canRenewActiveSponsor,
  generateMarketSponsorOffers,
  isSponsorContractExpired,
} from './engine/sponsorshipEngine';
import {
  contractBankLoan,
  isTransferBanActive,
  normalizeLegacyCareerFinances,
  payOffBankLoanEarly,
  settleOverdueDebts,
  syncClubFinancialHealth,
} from './engine/financeEngine';
import {
  calculateBaseMonthlySalary,
  clampSalaryToPositionCap,
  estimateClubMonthlyRevenue,
} from './engine/salaryEngine';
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
  applyTrophiesToCompetitions,
  countCustomizedClubs,
  countCustomizedTrophies,
  createEmptyCustomDatabase,
  getCustomClubLogosMap,
  sanitizeCustomDatabasePack,
  updatePackLogos,
} from './engine/customDatabase';
import {
  SeasonDataPack,
  SeasonPackRegistry,
  applyPackVisualAndClubEditsToOpenCareer,
  buildLegacyCustomDbFromRegistry,
  createCareerFromSeasonPack,
  loadSeasonPackRegistry,
  saveSeasonPackRegistry,
} from './engine/dataPackEngine';
import { NewGameScreen } from './components/NewGameScreen';
import { Sidebar } from './components/Sidebar';
import { SECTION_TITLES, TopBar } from './components/TopBar';
import {
  MobileBottomNav,
  SaveSyncStatus,
} from './components/MobileBottomNav';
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
import { OnlineView } from './components/views/OnlineView';
import { OnlineInviteAlertBanner } from './components/views/online/OnlineInviteAlertBanner';
import { DatabaseEditorView } from './components/views/DatabaseEditorView';
import { SeasonSummaryModal } from './components/views/SeasonSummaryModal';
import { AuthModal } from './components/AuthModal';
import { AppLoader } from './components/AppLoader';
import { WelcomeScreen } from './components/WelcomeScreen';
import { InCareerTutorialBanner } from './components/OnboardingTutorial';
import { OfflineIndicator } from './components/OfflineIndicator';
import { useCloudAccount } from './hooks/useCloudAccount';
import { useOnlinePresence } from './hooks/useOnlinePresence';
import { useOnboardingTutorial } from './hooks/useOnboardingTutorial';
import { useSoundSettings } from './hooks/useSoundSettings';
import { OnlineRoomView } from './types/online';
import { soundEngine } from './engine/soundEffects';
import { DEFAULT_CLUB_LOGOS } from './data/defaultClubLogos';
import {
  getChallengeCodeFromUrl,
  getInitialNavSection,
  getSectionFromUrl,
  isPwaOrDirectAuthLaunch,
  readPersistedUIState,
  syncNavigationUrl,
  writePersistedUIState,
} from './utils/uiPersistence';

const PENDING_CHALLENGE_STORAGE_KEY = 'brazuka_pending_challenge_code_v1';

function readInitialChallengeCode(): string | null {
  const fromUrl = getChallengeCodeFromUrl();
  if (fromUrl) {
    try {
      window.sessionStorage.setItem(PENDING_CHALLENGE_STORAGE_KEY, fromUrl);
    } catch {
      // ignore storage errors
    }
    return fromUrl;
  }
  try {
    const stored = window.sessionStorage.getItem(PENDING_CHALLENGE_STORAGE_KEY)?.trim().toUpperCase();
    return stored && /^[A-Z0-9]{4,10}$/.test(stored) ? stored : null;
  } catch {
    return null;
  }
}

function getCareerIdFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('career')?.trim();
    return id || null;
  } catch {
    return null;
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
  const [seasonPackRegistry, setSeasonPackRegistry] = useState<SeasonPackRegistry>(() =>
    loadSeasonPackRegistry()
  );
  const [cachedClubLogos, setCachedClubLogos] = useState<Record<string, string>>(() =>
    readCachedClubLogos()
  );
  const [preGameEditorOpen, setPreGameEditorOpen] = useState<boolean>(
    () => readPersistedUIState().preGameEditorOpen
  );
  const [isPwaLaunch] = useState<boolean>(() => isPwaOrDirectAuthLaunch());
  const [career, setCareer] = useState<CareerSave | null>(null);
  const [restoringCareer, setRestoringCareer] = useState<boolean>(() => {
    const persisted = readPersistedUIState();
    return Boolean(
      getCareerIdFromUrl() ||
        persisted.lastCareerId ||
        (isPwaOrDirectAuthLaunch() && !persisted.preferNewGameMenu)
    );
  });
  const [activeSection, setActiveSection] = useState<NavSection>(() => getInitialNavSection());
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [mobileDockVisible, setMobileDockVisible] = useState(true);
  const [saveStatus, setSaveStatus] = useState<SaveSyncStatus>('saved');
  const [lastSaveError, setLastSaveError] = useState<string | null>(null);
  const autoSaveErrorShownRef = useRef<string | null>(null);
  const [seenAlertSignatures, setSeenAlertSignatures] = useState<
    Partial<Record<'market' | 'squad' | 'board', string>>
  >({});
  const [boardDropAlert, setBoardDropAlert] = useState<{ from: number; to: number } | null>(null);
  const [newGameConfirmOpen, setNewGameConfirmOpen] = useState(false);
  const [seasonSummaryOpen, setSeasonSummaryOpen] = useState(false);
  const [pendingChallengeCode, setPendingChallengeCode] = useState<string | null>(() =>
    readInitialChallengeCode()
  );
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(() => Boolean(readInitialChallengeCode()));
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('login');
  const [importSquadClubId, setImportSquadClubId] = useState<string | null>(null);
  const [loadingOverlay, setLoadingOverlay] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [externalOnlineRoom, setExternalOnlineRoom] = useState<OnlineRoomView | null>(null);
  const cloud = useCloudAccount();
  const soundSettings = useSoundSettings();
  const tutorial = useOnboardingTutorial(
    cloud.user?.id ?? null,
    cloud.cloudCareers.length,
    Boolean(career)
  );

  const skipNextAutoSaveRef = useRef(false);
  const autoSaveTimerRef = useRef<number | null>(null);
  const restoredCareerAttemptRef = useRef(false);
  const scrollPositionsRef = useRef<Partial<Record<NavSection, number>>>({});
  const activeSectionRef = useRef<NavSection>(activeSection);
  const prevBoardConfidenceRef = useRef<{ careerId: string; value: number } | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  const clearPendingChallengeCode = useCallback(() => {
    setPendingChallengeCode(null);
    try {
      window.sessionStorage.removeItem(PENDING_CHALLENGE_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const loadCareerSnapshotOnly = useCallback(
    async (careerId: string): Promise<CareerSave | null> => {
      const res = await cloud.loadCareerFromCloud(careerId);
      return res.ok && res.career ? res.career : null;
    },
    [cloud.loadCareerFromCloud]
  );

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
      setSeasonPackRegistry((prev) => {
        const merged = loadSeasonPackRegistry(normalized);
        // Preserva pacotes adicionais criados localmente pelo usuário
        const remoteIds = new Set(merged.packs.map((p) => p.id));
        const localOnly = prev.packs.filter((p) => !remoteIds.has(p.id));
        return localOnly.length > 0
          ? { ...merged, packs: [...merged.packs, ...localOnly] }
          : merged;
      });
      const fetchedLogos = getCustomClubLogosMap(normalized);
      if (Object.keys(fetchedLogos).length > 0) {
        writeCachedClubLogos(fetchedLogos);
        setCachedClubLogos((prev) => ({ ...prev, ...fetchedLogos }));
      }
      // Carreiras já abertas permanecem fixadas na versão do pacote em que foram iniciadas.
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

  // Ao recarregar a página ou reabrir o PWA instalado, restaura a última carreira e a tela exata
  // No PWA instalado, se não houver lastCareerId salvo localmente mas o usuário já tiver carreira no banco,
  // abre direto a carreira mais recente sem passar pela landing page nem pedir login novamente.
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
    const persisted = readPersistedUIState();
    const fallbackCloudCareerId =
      (isPwaLaunch || Boolean(pendingChallengeCode)) &&
      !persisted.preferNewGameMenu &&
      cloud.cloudCareers.length > 0
        ? cloud.cloudCareers[0].careerId
        : pendingChallengeCode && cloud.cloudCareers.length > 0
          ? cloud.cloudCareers[0].careerId
          : null;
    const targetCareerId = getCareerIdFromUrl() ?? persisted.lastCareerId ?? fallbackCloudCareerId;
    if (!targetCareerId) {
      setRestoringCareer(false);
      return;
    }

    restoredCareerAttemptRef.current = true;
    setRestoringCareer(true);
    void cloud.loadCareerFromCloud(targetCareerId).then((res) => {
      if (res.ok && res.career) {
        const migrated = ensureCareerBoardState(
          ensureCareerDevelopmentState(
            migrateUnstartedLeagueSchedules(
              ensureCareerSupercups(normalizeLegacyCareerFinances(res.career))
            )
          )
        );
        skipNextAutoSaveRef.current = true;
        setCareer(migrated);
        setPreGameEditorOpen(false);
        if (pendingChallengeCode) {
          setActiveSection('online');
          writePersistedUIState({
            lastCareerId: migrated.id,
            activeSection: 'online',
            preferNewGameMenu: false,
          });
        } else {
          writePersistedUIState({ lastCareerId: migrated.id, preferNewGameMenu: false });
        }
      } else {
        writePersistedUIState({ lastCareerId: null });
        syncNavigationUrl(null, null);
      }
      setRestoringCareer(false);
    });
  }, [
    cloud.hydrating,
    cloud.user,
    cloud.cloudCareers,
    cloud.loadCareerFromCloud,
    career,
    isPwaLaunch,
    pendingChallengeCode,
  ]);

  // Se o usuário já está com carreira aberta e tem um convite online pendente, vai direto para Online
  useEffect(() => {
    if (cloud.user && career && pendingChallengeCode && activeSection !== 'online') {
      setActiveSection('online');
    }
  }, [cloud.user, career, pendingChallengeCode, activeSection]);

  useEffect(() => {
    activeSectionRef.current = activeSection;
  }, [activeSection]);

  // Reset de alertas vistos, rolagem e folha "Mais" ao trocar ou fechar carreira
  useEffect(() => {
    setMoreSheetOpen(false);
    setSeenAlertSignatures({});
    setBoardDropAlert(null);
    setSaveStatus('saved');
    scrollPositionsRef.current = {};
    prevBoardConfidenceRef.current = null;
  }, [career?.id]);

  // Detecta queda na confiança da diretoria para acender selinho de aviso
  useEffect(() => {
    if (!career || typeof career.diretoria?.confianca !== 'number') return;
    const nextVal = career.diretoria.confianca;
    const prev = prevBoardConfidenceRef.current;
    if (prev && prev.careerId === career.id) {
      if (nextVal < prev.value) {
        setBoardDropAlert({ from: prev.value, to: nextVal });
      } else if (nextVal > prev.value) {
        setBoardDropAlert(null);
      }
    }
    prevBoardConfidenceRef.current = { careerId: career.id, value: nextVal };
  }, [career?.id, career?.diretoria?.confianca]);

  const navigateToSection = useCallback(
    (nextSection: NavSection, options?: { fromPopState?: boolean }) => {
      const current = activeSectionRef.current;
      if (typeof window !== 'undefined') {
        scrollPositionsRef.current[current] = window.scrollY;
      }
      setMoreSheetOpen(false);
      if (nextSection !== current) {
        setActiveSection(nextSection);
        if (!options?.fromPopState && career?.id) {
          syncNavigationUrl(career.id, nextSection, 'push');
        }
      }
      if (typeof window !== 'undefined') {
        const targetY = scrollPositionsRef.current[nextSection] ?? 0;
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: targetY, behavior: 'auto' });
        });
      }
    },
    [career?.id]
  );

  const consumeExternalOnlineRoom = useCallback(() => {
    setExternalOnlineRoom(null);
  }, []);

  const handleOnlineRoomMatchedOrAccepted = useCallback(
    (matchedRoom: OnlineRoomView) => {
      setExternalOnlineRoom(matchedRoom);
      navigateToSection('online');
    },
    [navigateToSection]
  );

  const onlinePresence = useOnlinePresence({
    cloudUser: cloud.user,
    career,
    getAccessToken: cloud.getAccessToken,
    onRoomMatchedOrAccepted: handleOnlineRoomMatchedOrAccepted,
    onShowToast: (msg) => showToast(msg),
  });

  // Suporte ao botão Voltar/Avançar do navegador entre seções sem recarregar a carreira
  useEffect(() => {
    const handlePopState = () => {
      if (!career) return;
      const urlSection = getSectionFromUrl();
      if (urlSection && urlSection !== activeSectionRef.current) {
        navigateToSection(urlSection, { fromPopState: true });
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [career, navigateToSection]);

  // Persiste a tela atual, o editor pré-jogo e a URL (?career=&section=) para sobreviver ao F5 e ao PWA
  useEffect(() => {
    writePersistedUIState({ activeSection, preGameEditorOpen });
  }, [activeSection, preGameEditorOpen]);

  useEffect(() => {
    if (!cloud.hydrating && cloud.user && !restoringCareer) {
      const careerId = career?.id ?? null;
      writePersistedUIState({ lastCareerId: careerId });
      syncNavigationUrl(careerId, careerId ? activeSection : null, 'replace');
    }
  }, [career?.id, activeSection, cloud.hydrating, cloud.user, restoringCareer]);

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
    setSaveStatus('saving');
    const snapshot = career;
    let cancelled = false;
    autoSaveTimerRef.current = window.setTimeout(() => {
      void cloud.saveCareerToCloud(snapshot, { silent: true }).then((res) => {
        if (!cancelled) {
          if (res.ok) {
            setSaveStatus('saved');
            setLastSaveError(null);
            autoSaveErrorShownRef.current = null;
          } else {
            const errMsg = res.error ?? 'Erro ao salvar carreira no banco de dados.';
            const detail = res.code ? `${errMsg} [${res.code}]` : errMsg;
            setSaveStatus('error');
            setLastSaveError(detail);
            console.error('[cloud-save]', { status: res.status ?? null, code: res.code ?? null, error: errMsg });
            if (autoSaveErrorShownRef.current !== detail) {
              autoSaveErrorShownRef.current = detail;
              showToast(`Erro ao salvar: ${detail}`);
            }
          }
        }
      });
    }, 1500);
    return () => {
      cancelled = true;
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

  const nextUserFixture = useMemo(() => {
    if (!career || !userClub) return null;
    return (
      career.temporada.partidas
        .filter(
          (f) =>
            f.status === 'AGENDADO' &&
            (f.homeClubId === userClub.id || f.awayClubId === userClub.id)
        )
        .sort((a, b) => a.data.localeCompare(b.data))[0] ?? null
    );
  }, [career, userClub]);

  // Selinhos de aviso (Mercado, Elenco, Diretoria) com assinatura para sumirem ao visitar a seção
  const rawNavAlerts = useMemo(() => {
    if (!career || !userClub) {
      return {
        marketCount: 0,
        marketSig: '',
        squadCount: 0,
        squadSig: '',
        boardCount: 0,
        boardSig: '',
      };
    }

    const userPlayerIds = new Set(userPlayers.map((p) => p.id));
    const pendingOffers = (career.propostasRecebidas ?? []).filter(
      (o) => o.status === 'PENDENTE'
    );
    const pendingRequests = (career.pedidosTransferencia ?? []).filter(
      (r) => r.status === 'PENDENTE' && userPlayerIds.has(r.playerId)
    );
    const marketCount = pendingOffers.length + pendingRequests.length;
    const marketSig =
      marketCount > 0
        ? [
            ...pendingOffers.map((o) => `o:${o.id}`).sort(),
            ...pendingRequests.map((r) => `r:${r.id}`).sort(),
          ].join('|')
        : '';

    const flaggedSquadPlayers = userPlayers.filter(
      (p) => p.lesionadoRodadas > 0 || p.atributos.energia < 45
    );
    const squadCount = flaggedSquadPlayers.length;
    const squadSig =
      squadCount > 0
        ? flaggedSquadPlayers
            .map((p) => `${p.id}:${p.lesionadoRodadas}:${p.atributos.energia < 45 ? 'E' : 'O'}`)
            .sort()
            .join('|')
        : '';

    const pendingBoardMeetings = (career.diretoria?.reunioes ?? []).filter(
      (m) => m.exigeResposta && !m.respondida
    );
    const hasUltimatum = Boolean(career.diretoria?.ultimatoAtivo?.ativo);
    const confidence = career.diretoria?.confianca;
    const isLowConfidence = typeof confidence === 'number' && confidence < 50;
    const urgentBoardCount = pendingBoardMeetings.length + (hasUltimatum ? 1 : 0);
    const boardCount =
      urgentBoardCount > 0 ? urgentBoardCount : isLowConfidence || boardDropAlert ? 1 : 0;
    const boardSig =
      boardCount > 0
        ? [
            ...pendingBoardMeetings.map((m) => `m:${m.id}`).sort(),
            hasUltimatum ? 'ult' : '',
            isLowConfidence ? `low:${confidence}` : '',
            boardDropAlert ? `drop:${boardDropAlert.from}-${boardDropAlert.to}` : '',
          ]
            .filter(Boolean)
            .join('|')
        : '';

    return {
      marketCount,
      marketSig,
      squadCount,
      squadSig,
      boardCount,
      boardSig,
    };
  }, [career, userClub, userPlayers, boardDropAlert]);

  // Marca o selinho como visto assim que o usuário visita a seção correspondente
  useEffect(() => {
    if (!career) return;
    if (activeSection === 'market' && rawNavAlerts.marketSig) {
      setSeenAlertSignatures((prev) =>
        prev.market === rawNavAlerts.marketSig
          ? prev
          : { ...prev, market: rawNavAlerts.marketSig }
      );
    } else if (activeSection === 'squad' && rawNavAlerts.squadSig) {
      setSeenAlertSignatures((prev) =>
        prev.squad === rawNavAlerts.squadSig ? prev : { ...prev, squad: rawNavAlerts.squadSig }
      );
    } else if (activeSection === 'board' && rawNavAlerts.boardSig) {
      setSeenAlertSignatures((prev) =>
        prev.board === rawNavAlerts.boardSig ? prev : { ...prev, board: rawNavAlerts.boardSig }
      );
    }
  }, [
    career,
    activeSection,
    rawNavAlerts.marketSig,
    rawNavAlerts.squadSig,
    rawNavAlerts.boardSig,
  ]);

  const navAlerts = useMemo(
    () => ({
      market:
        rawNavAlerts.marketSig && seenAlertSignatures.market !== rawNavAlerts.marketSig
          ? rawNavAlerts.marketCount
          : 0,
      squad:
        rawNavAlerts.squadSig && seenAlertSignatures.squad !== rawNavAlerts.squadSig
          ? rawNavAlerts.squadCount
          : 0,
      board:
        rawNavAlerts.boardSig && seenAlertSignatures.board !== rawNavAlerts.boardSig
          ? rawNavAlerts.boardCount
          : 0,
    }),
    [rawNavAlerts, seenAlertSignatures]
  );

  const seasonComplete = useMemo(
    () => (career ? isSeasonComplete(career) : false),
    [career]
  );

  const seasonSummary = useMemo(
    () => (career && seasonComplete ? buildSeasonSummary(career) : null),
    [career, seasonComplete]
  );

  const customDbCount = useMemo(
    () => Math.max(seasonPackRegistry.packs.length, countCustomizedClubs(customDb) + countCustomizedTrophies(customDb)),
    [seasonPackRegistry.packs.length, customDb]
  );
  const activePackLogos = useMemo(() => {
    const activePack =
      seasonPackRegistry.packs.find((p) => p.id === seasonPackRegistry.activePackId) ??
      seasonPackRegistry.packs[0];
    const map: Record<string, string> = {};
    if (activePack) {
      for (const c of activePack.clubs) {
        if (c.escudoUrl) map[c.id] = c.escudoUrl;
      }
    }
    return map;
  }, [seasonPackRegistry]);
  const customClubLogos = useMemo(
    () => ({
      ...DEFAULT_CLUB_LOGOS,
      ...cachedClubLogos,
      ...getCustomClubLogosMap(customDb),
      ...activePackLogos,
    }),
    [cachedClubLogos, customDb, activePackLogos]
  );

  const handleChangeSeasonPackRegistry = useCallback((nextRegistry: SeasonPackRegistry) => {
    setSeasonPackRegistry(nextRegistry);
    saveSeasonPackRegistry(nextRegistry);
    const derivedCustomDb = buildLegacyCustomDbFromRegistry(nextRegistry);
    setCustomDb(derivedCustomDb);
    const nextLogos = getCustomClubLogosMap(derivedCustomDb);
    if (Object.keys(nextLogos).length > 0) {
      writeCachedClubLogos(nextLogos);
      setCachedClubLogos((prev) => ({ ...prev, ...nextLogos }));
    }
  }, []);

  const handleStartNewCareer = (
    managerName: string,
    clubId: string,
    difficulty: GameDifficulty = 'FACIL',
    selectedSponsor?: SponsorOffer,
    packId?: string
  ) => {
    const targetPack =
      seasonPackRegistry.packs.find((p) => p.id === (packId ?? seasonPackRegistry.activePackId)) ??
      seasonPackRegistry.packs[0];

    let freshCareer = targetPack
      ? createCareerFromSeasonPack(targetPack, managerName, clubId, difficulty, selectedSponsor)
      : createNewCareer(managerName, clubId, 2026, difficulty, selectedSponsor);

    freshCareer = ensureCareerBoardState(ensureCareerDevelopmentState(freshCareer));
    skipNextAutoSaveRef.current = true;
    setCareer(freshCareer);
    const initialSectionAfterCreate: NavSection = pendingChallengeCode ? 'online' : 'overview';
    writePersistedUIState({
      lastCareerId: freshCareer.id,
      activeSection: initialSectionAfterCreate,
      preGameEditorOpen: false,
      preferNewGameMenu: false,
    });
    syncNavigationUrl(freshCareer.id, initialSectionAfterCreate);
    setPreGameEditorOpen(false);
    setActiveSection(initialSectionAfterCreate);
    tutorial.advanceFromStep('choose_club');
    setLoadingOverlay('Preparando sua nova carreira...');
    void cloud
      .saveCareerToCloud(freshCareer, { silent: true })
      .then((res) => {
        if (res.ok) {
          showToast(
            targetPack
              ? `Nova carreira iniciada com "${targetPack.name} v${targetPack.version}" e salva na sua conta.`
              : 'Nova carreira iniciada e salva na sua conta.'
          );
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
    setSaveStatus('saving');
    setLoadingOverlay('Salvando carreira no banco de dados...');
    void cloud
      .saveCareerToCloud(updated)
      .then((cloudRes) => {
        if (cloudRes.ok) {
          setSaveStatus('saved');
          setLastSaveError(null);
          autoSaveErrorShownRef.current = null;
          showToast('Carreira salva no banco de dados com sucesso.');
        } else {
          const errMsg = cloudRes.error ?? 'Erro ao salvar carreira no banco de dados.';
          const detail = cloudRes.code ? `${errMsg} [${cloudRes.code}]` : errMsg;
          setSaveStatus('error');
          setLastSaveError(detail);
          console.error('[cloud-save-manual]', {
            status: cloudRes.status ?? null,
            code: cloudRes.code ?? null,
            error: errMsg,
          });
          showToast(`Erro ao salvar: ${detail}`);
        }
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
    writePersistedUIState({
      lastCareerId: null,
      activeSection: 'overview',
      preGameEditorOpen: false,
      preferNewGameMenu: false,
    });
    syncNavigationUrl(null, null);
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
      skipNextAutoSaveRef.current = true;
      setCareer(migratedCareer);
      writePersistedUIState({
        lastCareerId: migratedCareer.id,
        activeSection: 'overview',
        preGameEditorOpen: false,
        preferNewGameMenu: false,
      });
      syncNavigationUrl(migratedCareer.id, 'overview');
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
        writePersistedUIState({ lastCareerId: null, activeSection: 'overview' });
        syncNavigationUrl(null, null);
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
      writePersistedUIState({
        lastCareerId: imported.id,
        activeSection: 'overview',
        preGameEditorOpen: false,
      });
      syncNavigationUrl(imported.id, 'overview');
      setPreGameEditorOpen(false);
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
    tutorial.advanceFromStep('setup_xi');
  };

  const handleToggleTransferList = (
    playerId: string,
    options?: { askingPriceBRL?: number; forceList?: boolean }
  ) => {
    if (!career) return;
    const targetPlayer = career.jogadores.find((p) => p.id === playerId);
    if (!targetPlayer) return;
    if (targetPlayer.emprestimo) {
      showToast('Este atleta possui vínculo de empréstimo ativo e não pode ser listado para venda.');
      return;
    }

    const windowStatus = getTransferWindowStatus(career.temporada.dataAtual);
    const isPriceUpdateOnly = Boolean(options?.forceList && targetPlayer.listadoTransferencia);
    const willList = options?.forceList ? true : !targetPlayer.listadoTransferencia;

    if (willList && !isPriceUpdateOnly && !windowStatus.isMarketOpen) {
      showToast(
        `Janela fechada — você poderá listar jogadores quando ela reabrir em ${windowStatus.nextOpenDateBR}.`
      );
      return;
    }

    const nextAskingPrice = willList
      ? Math.max(
          50_000,
          Math.round(
            (options?.askingPriceBRL && options.askingPriceBRL > 0
              ? options.askingPriceBRL
              : targetPlayer.valorPedidoBRL && targetPlayer.valorPedidoBRL > 0
                ? targetPlayer.valorPedidoBRL
                : targetPlayer.valorMercado) / 50_000
          ) * 50_000
        )
      : undefined;

    const updatedPlayers = career.jogadores.map((p) =>
      p.id === playerId
        ? {
            ...p,
            listadoTransferencia: willList,
            listadoEmprestimo: willList ? false : p.listadoEmprestimo,
            listadoEmData: willList
              ? p.listadoEmData ?? career.temporada.dataAtual
              : undefined,
            valorPedidoBRL: nextAskingPrice,
          }
        : p
    );

    let nextOffers = career.propostasRecebidas ?? [];
    let nextNews = career.noticias ?? [];
    let toastMsg = isPriceUpdateOnly
      ? `Valor pedido por ${targetPlayer.nome} atualizado para ${formatCurrencyBRL(nextAskingPrice ?? targetPlayer.valorMercado, true)}.`
      : willList
        ? `${targetPlayer.nome} listado por ${formatCurrencyBRL(nextAskingPrice ?? targetPlayer.valorMercado, true)}.`
        : `${targetPlayer.nome} retirado da lista de transferências.`;

    if (
      willList &&
      !isPriceUpdateOnly &&
      targetPlayer.clubId === career.clubIdUsuario &&
      windowStatus.isMarketOpen
    ) {
      const tempCareer: CareerSave = { ...career, jogadores: updatedPlayers };
      const generated = createIncomingOffersForListedPlayer(
        tempCareer,
        {
          ...targetPlayer,
          listadoTransferencia: true,
          listadoEmprestimo: false,
          listadoEmData: career.temporada.dataAtual,
          valorPedidoBRL: nextAskingPrice,
        },
        1
      );
      if (generated.offers.length > 0) {
        nextOffers = [...generated.offers, ...nextOffers].slice(0, 40);
        nextNews = upsertNewsItems(nextNews, generated.news, 50);
        const buyer = career.clubes.find((c) => c.id === generated.offers[0].buyerClubId);
        toastMsg = `${targetPlayer.nome} listado! ${
          buyer ? buyer.nome : 'Um clube'
        } enviou proposta — confira em Propostas.`;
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

  const handleToggleLoanList = (playerId: string) => {
    if (!career) return;
    const targetPlayer = career.jogadores.find((p) => p.id === playerId);
    if (!targetPlayer) return;
    if (targetPlayer.emprestimo) {
      showToast('Este atleta já possui vínculo de empréstimo ativo.');
      return;
    }
    const willLoanList = !targetPlayer.listadoEmprestimo;

    const updatedPlayers = career.jogadores.map((p) =>
      p.id === playerId
        ? {
            ...p,
            listadoEmprestimo: willLoanList,
            listadoTransferencia: willLoanList ? false : p.listadoTransferencia,
          }
        : p
    );

    let nextOffers = career.propostasRecebidas ?? [];
    let nextNews = career.noticias ?? [];
    let toastMsg = willLoanList
      ? `${targetPlayer.nome} disponibilizado na lista de empréstimos.`
      : `${targetPlayer.nome} retirado da lista de empréstimos.`;

    if (
      willLoanList &&
      targetPlayer.clubId === career.clubIdUsuario &&
      getTransferWindowStatus(career.temporada.dataAtual).isMarketOpen
    ) {
      const tempCareer: CareerSave = { ...career, jogadores: updatedPlayers };
      const generated = createIncomingOffersForListedPlayer(
        tempCareer,
        { ...targetPlayer, listadoEmprestimo: true, listadoTransferencia: false },
        1,
        { allowLoan: true, forceLoan: true }
      );
      if (generated.offers.length > 0) {
        nextOffers = [...generated.offers, ...nextOffers].slice(0, 40);
        nextNews = upsertNewsItems(nextNews, generated.news, 50);
        const buyer = career.clubes.find((c) => c.id === generated.offers[0].buyerClubId);
        toastMsg = `${targetPlayer.nome} listado para empréstimo! ${
          buyer ? buyer.nome : 'Um clube'
        } enviou proposta — confira na aba Propostas.`;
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

    const userCurrentSquad = career.jogadores.filter((p) => p.clubId === userClub.id);
    if (userCurrentSquad.length <= MIN_USER_SQUAD_SIZE) {
      showToast(
        `Elenco mínimo de ${MIN_USER_SQUAD_SIZE} atletas atingido. Contrate antes de liberar mais jogadores.`
      );
      return;
    }
    if (player.posicao === 'GOL' && userCurrentSquad.filter((p) => p.posicao === 'GOL').length <= 1) {
      showToast('Você precisa manter pelo menos 1 goleiro disponível no elenco.');
      return;
    }

    const isLoanOffer = offer.tipo === 'EMPRESTIMO';

    // Consistência financeira estrita: comprador precisa ter caixa real para honrar a proposta
    if (buyer.orcamentoAtual < offer.valorBRL) {
      setCareer({
        ...career,
        atualizadoEm: new Date().toISOString(),
        propostasRecebidas: (career.propostasRecebidas ?? []).map((o) =>
          o.id === offerId
            ? {
                ...o,
                status: 'RECUSADA' as const,
                mensagem: `${buyer.nome} retirou a proposta por indisponibilidade de caixa no momento.`,
              }
            : o
        ),
      });
      showToast(
        `${buyer.nome} não tem mais caixa suficiente (${formatCurrencyBRL(
          buyer.orcamentoAtual,
          true
        )}) e retirou a proposta.`
      );
      return;
    }

    const buyerSquadBefore = career.jogadores.filter((p) => p.clubId === buyer.id);
    const usedBuyerShirts = new Set(buyerSquadBefore.map((p) => p.numeroCamisa));
    let newBuyerShirt = player.numeroCamisa;
    if (usedBuyerShirts.has(newBuyerShirt)) {
      for (let n = 1; n <= 99; n++) {
        if (!usedBuyerShirts.has(n)) {
          newBuyerShirt = n;
          break;
        }
      }
    }

    const buyerRevenue = estimateClubMonthlyRevenue(buyer);
    const newPermanentSalary = clampSalaryToPositionCap(
      calculateBaseMonthlySalary(player.posicao, player.overall, player.idade, buyer.reputacao, {
        potencial: player.potencial,
        divisao: buyer.divisao,
        clubMonthlyRevenueBRL: buyerRevenue.receitaMensalTotal,
        isYouthContract: player.ehBaseOuCoringa && player.idade <= 19,
      }),
      player.posicao,
      buyerRevenue.receitaMensalTotal
    );
    const newContractYears = player.idade >= 33 ? 1 : player.idade >= 30 ? 2 : player.idade <= 23 ? 4 : 3;

    const updatedPlayers = career.jogadores.map((p) =>
      p.id === player.id
        ? isLoanOffer
          ? {
              ...p,
              clubId: buyer.id,
              numeroCamisa: newBuyerShirt,
              listadoTransferencia: false,
              listadoEmprestimo: false,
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
              numeroCamisa: newBuyerShirt,
              salarioMensal: newPermanentSalary,
              contratoAteAno: career.temporada.ano + newContractYears,
              listadoTransferencia: false,
              listadoEmprestimo: false,
              pediuTransferencia: false,
              motivoInsatisfacao: undefined,
              emprestimo: null,
              clausulaRescisaoBRL: getPlayerReleaseClauseBRL(
                { ...p, salarioMensal: newPermanentSalary },
                buyer.reputacao
              ),
              atributos: {
                ...p.atributos,
                moral: Math.min(95, Math.max(68, p.atributos.moral + 6)),
              },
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
        const buyerSquadAfter = updatedPlayers.filter((p) => p.clubId === buyer.id);
        const buyerXI = selectBestStartingXI(buyerSquadAfter, c.tatica.formacao);
        const buyerBench = selectBestBench(buyerSquadAfter, buyerXI, MAX_BENCH_SIZE);
        return {
          ...c,
          orcamentoAtual: c.orcamentoAtual - offer.valorBRL,
          tatica: {
            ...c.tatica,
            titularesIds: buyerXI,
            reservasIds: buyerBench,
            capitaoId:
              c.tatica.capitaoId && buyerXI.includes(c.tatica.capitaoId)
                ? c.tatica.capitaoId
                : buyerXI[0],
          },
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
        career.temporada.dataAtual,
        {
          club: { ...userClub, orcamentoAtual: nextUserCashAfterOffer },
          activeSponsor: career.patrocinioAtivo ?? null,
          loans: career.emprestimosBancarios ?? [],
          obligations: career.obrigacoesTransferencia ?? [],
        }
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
        currentDate,
        {
          club: { ...userClub, orcamentoAtual: nextUserCashAfterSponsor },
          activeSponsor: activated,
          loans: career.emprestimosBancarios ?? [],
          obligations: career.obrigacoesTransferencia ?? [],
        }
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
        currentDate,
        {
          club: { ...userClub, orcamentoAtual: nextUserCashAfterRenew },
          activeSponsor: activated,
          loans: career.emprestimosBancarios ?? [],
          obligations: career.obrigacoesTransferencia ?? [],
        }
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
      navigateToSection('matchday');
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
    wageCoveragePct: number,
    opcaoCompraBRL: number | null = null,
    taxaEmprestimoBRL = 0
  ): boolean => {
    if (!career) return false;
    const res = loanOutPlayer(
      career,
      playerId,
      destinationClubId,
      wageCoveragePct,
      opcaoCompraBRL,
      taxaEmprestimoBRL
    );
    if (!res.ok) {
      showToast(res.message);
      return false;
    }
    setCareer(res.career);
    soundEngine.playSaveConfirm();
    showToast(res.message);
    return true;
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

  const handleContractBankLoan = (lineId: BankLoanLineId): boolean => {
    if (!career) return false;
    const res = contractBankLoan(career, lineId);
    if (!res.ok) {
      showToast(res.message);
      return false;
    }
    setCareer(ensureCareerBoardState(res.career));
    soundEngine.playSaveConfirm();
    showToast(res.message);
    return true;
  };

  const handlePayOffBankLoan = (loanId: string): boolean => {
    if (!career) return false;
    const res = payOffBankLoanEarly(career, loanId);
    if (!res.ok) {
      showToast(res.message);
      return false;
    }
    setCareer(ensureCareerBoardState(res.career));
    soundEngine.playSaveConfirm();
    showToast(res.message);
    return true;
  };

  const handleSettleOverdueDebts = (
    target?: { kind: 'LOAN' | 'OBLIGATION'; id: string }
  ): boolean => {
    if (!career) return false;
    const res = settleOverdueDebts(career, target);
    if (!res.ok) {
      showToast(res.message);
      return false;
    }
    setCareer(ensureCareerBoardState(res.career));
    soundEngine.playSaveConfirm();
    showToast(res.message);
    return true;
  };

  const handleCompleteTransfer = (payload: CompletedTransferPayload): boolean => {
    if (!career || !userClub) return false;
    const player = career.jogadores.find((p) => p.id === payload.playerId);
    if (!player || player.clubId === userClub.id) {
      showToast('Este jogador já pertence ao seu clube ou não foi encontrado.');
      return false;
    }

    if (isTransferBanActive(career)) {
      showToast(
        'Transfer Ban ativo: compras, empréstimos de entrada e agentes livres estão bloqueados até quitar as pendências em Finanças.'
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

    const rawSwapIds = Array.from(
      new Set(payload.swapPlayerIds ?? payload.clubAgreement?.jogadoresTrocaIds ?? [])
    ).slice(0, 2);

    if (rawSwapIds.length > 0 && (payload.isFreeAgent || !sellerClub)) {
      showToast('Troca de jogadores só é válida em negociações diretas com outro clube.');
      return false;
    }

    const swapPlayers = rawSwapIds
      .map((id) => career.jogadores.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    if (swapPlayers.length !== rawSwapIds.length) {
      showToast('Um dos atletas selecionados para troca não foi encontrado no elenco.');
      return false;
    }
    for (const sp of swapPlayers) {
      if (sp.clubId !== userClub.id || sp.id === player.id) {
        showToast(`${sp.nome} não pertence ao seu elenco disponível para troca.`);
        return false;
      }
      if (sp.emprestimo) {
        showToast(`${sp.nome} está sob vínculo de empréstimo e não pode ser envolvido em troca.`);
        return false;
      }
    }

    const swapIdSet = new Set(swapPlayers.map((sp) => sp.id));
    if (swapPlayers.length > 0) {
      const netUserSquadSize = userPlayers.length - swapPlayers.length + 1;
      if (netUserSquadSize < MIN_USER_SQUAD_SIZE) {
        showToast(
          `Esta troca reduziria seu elenco para ${netUserSquadSize} atletas (mínimo permitido: ${MIN_USER_SQUAD_SIZE}).`
        );
        return false;
      }
      const remainingUserGKs =
        userPlayers.filter((p) => p.posicao === 'GOL' && !swapIdSet.has(p.id)).length +
        (player.posicao === 'GOL' ? 1 : 0);
      if (remainingUserGKs < 1) {
        showToast('Você precisa manter pelo menos 1 goleiro no elenco após a troca.');
        return false;
      }
    }

    const usedShirts = new Set(
      userPlayers.filter((p) => !swapIdSet.has(p.id)).map((p) => p.numeroCamisa)
    );
    let newShirt = player.numeroCamisa;
    while (usedShirts.has(newShirt)) newShirt++;

    const sellerRevenue = sellerClub ? estimateClubMonthlyRevenue(sellerClub) : null;
    const usedSellerShirts = new Set(
      sellerClub
        ? career.jogadores
            .filter((p) => p.clubId === sellerClub.id && p.id !== player.id)
            .map((p) => p.numeroCamisa)
        : []
    );
    const swapTransfersById = new Map<
      string,
      { numeroCamisa: number; salarioMensal: number; contratoAteAno: number }
    >();
    if (sellerClub && sellerRevenue) {
      for (const sp of swapPlayers) {
        let assignedShirt = sp.numeroCamisa;
        if (usedSellerShirts.has(assignedShirt)) {
          for (let n = 1; n <= 99; n++) {
            if (!usedSellerShirts.has(n)) {
              assignedShirt = n;
              break;
            }
          }
        }
        usedSellerShirts.add(assignedShirt);
        const recalculatedSalary = clampSalaryToPositionCap(
          calculateBaseMonthlySalary(sp.posicao, sp.overall, sp.idade, sellerClub.reputacao, {
            potencial: sp.potencial,
            divisao: sellerClub.divisao,
            clubMonthlyRevenueBRL: sellerRevenue.receitaMensalTotal,
            isYouthContract: sp.ehBaseOuCoringa && sp.idade <= 19,
          }),
          sp.posicao,
          sellerRevenue.receitaMensalTotal
        );
        const contractYears = sp.idade >= 33 ? 1 : sp.idade >= 30 ? 2 : sp.idade <= 23 ? 4 : 3;
        swapTransfersById.set(sp.id, {
          numeroCamisa: assignedShirt,
          salarioMensal: recalculatedSalary,
          contratoAteAno: career.temporada.ano + contractYears,
        });
      }
    }

    const cappedSalary = clampSalaryToPositionCap(
      payload.playerContract.salarioMensal,
      player.posicao
    );
    const updatedPlayers = career.jogadores.map((p) => {
      if (p.id === player.id) {
        return {
          ...p,
          clubId: userClub.id,
          numeroCamisa: newShirt,
          listadoTransferencia: false,
          listadoEmprestimo: false,
          pediuTransferencia: false,
          motivoInsatisfacao: undefined,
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
        };
      }
      const swapMeta = swapTransfersById.get(p.id);
      if (swapMeta && sellerClub) {
        return {
          ...p,
          clubId: sellerClub.id,
          numeroCamisa: swapMeta.numeroCamisa,
          salarioMensal: swapMeta.salarioMensal,
          contratoAteAno: swapMeta.contratoAteAno,
          listadoTransferencia: false,
          listadoEmprestimo: false,
          pediuTransferencia: false,
          motivoInsatisfacao: undefined,
          emprestimo: null,
          clausulaRescisaoBRL: getPlayerReleaseClauseBRL(
            { ...p, salarioMensal: swapMeta.salarioMensal },
            sellerClub.reputacao
          ),
          atributos: {
            ...p.atributos,
            moral: Math.min(95, Math.max(66, p.atributos.moral + 4)),
          },
        };
      }
      return p;
    });

    const clubUpfront = payload.clubAgreement?.valorEntradaBRL ?? 0;
    const updatedClubs = career.clubes.map((c) => {
      if (c.id === userClub.id) {
        const nextUserSquad = updatedPlayers.filter((p) => p.clubId === userClub.id);
        const keptStarters = c.tatica.titularesIds.filter((id) => !swapIdSet.has(id));
        const nextStarters =
          keptStarters.length === 11
            ? keptStarters
            : selectBestStartingXI(nextUserSquad, c.tatica.formacao);
        const currentBench = (c.tatica.reservasIds ?? []).filter(
          (id) => id !== player.id && !swapIdSet.has(id) && !nextStarters.includes(id)
        );
        let nextBench =
          keptStarters.length === 11
            ? currentBench
            : selectBestBench(nextUserSquad, nextStarters, MAX_BENCH_SIZE);
        if (!nextStarters.includes(player.id) && !nextBench.includes(player.id)) {
          if (nextBench.length < MAX_BENCH_SIZE) {
            nextBench = [player.id, ...nextBench];
          } else {
            const benchPlayers = nextBench
              .map((id) => updatedPlayers.find((p) => p.id === id))
              .filter((p): p is NonNullable<typeof p> => Boolean(p));
            const gkBenchCount = benchPlayers.filter((p) => p.posicao === 'GOL').length;
            const replaceable = benchPlayers
              .filter((p) => !(p.posicao === 'GOL' && gkBenchCount <= 1))
              .sort((a, b) => a.overall - b.overall);
            const dropId = replaceable[0]?.id ?? nextBench[nextBench.length - 1];
            nextBench = [player.id, ...nextBench.filter((id) => id !== dropId)].slice(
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
            titularesIds: nextStarters,
            reservasIds: nextBench,
            capitaoId:
              c.tatica.capitaoId && nextStarters.includes(c.tatica.capitaoId)
                ? c.tatica.capitaoId
                : nextStarters[0],
          },
        };
      }
      if (sellerClub && c.id === sellerClub.id) {
        const nextSellerPlayers = updatedPlayers.filter((p) => p.clubId === sellerClub.id);
        const bestXI = selectBestStartingXI(nextSellerPlayers, c.tatica.formacao);
        return {
          ...c,
          orcamentoAtual: c.orcamentoAtual + clubUpfront,
          tatica: {
            ...c.tatica,
            titularesIds: bestXI,
            reservasIds: selectBestBench(nextSellerPlayers, bestXI, MAX_BENCH_SIZE),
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

    const swapNamesList = swapPlayers.map((sp) => sp.nome).join(' e ');
    const isSwapDeal = swapPlayers.length > 0;
    const isPureSwap = isSwapDeal && (payload.clubAgreement?.valorBaseBRL ?? 0) === 0;

    const newTransactions: FinancialTransaction[] = [];
    const newObligations: TransferObligation[] = [];
    const ts = Date.now();
    if (payload.clubAgreement && clubUpfront > 0) {
      const modeTag =
        payload.clubAgreement.formaPagamento === 'PARCELADO'
          ? `parcelado, entrada ${formatCurrencyBRL(clubUpfront, true)}`
          : 'à vista';
      const swapTag = isSwapDeal ? ` + troca (${swapNamesList})` : '';
      const sellOnTag =
        payload.clubAgreement.percentualVendaFutura > 0
          ? ` + ${payload.clubAgreement.percentualVendaFutura}% revenda`
          : '';
      newTransactions.push({
        id: `tx-buy-fee-${ts}`,
        data: career.temporada.dataAtual,
        descricao: `Contratação de ${player.nome} (${sellerClub?.sigla ?? 'Clube'} · ${modeTag}${swapTag}${sellOnTag})`,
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
      : isPureSwap
        ? `TROCA OFICIAL: ${userClub.nome} acerta chegada de ${player.nome} envolvendo ${swapNamesList}`
        : isSwapDeal
          ? `OFICIAL: ${userClub.nome} fecha contratação de ${player.nome} com troca de ${swapNamesList}`
          : `OFICIAL: ${userClub.nome} fecha a contratação de ${player.nome} junto ao ${sellerClub?.nome ?? 'mercado'}`;

    const signingSummary = payload.isFreeAgent
      ? `${player.posicao} de ${player.idade} anos (OVR ${player.overall}) assina por ${payload.playerContract.anosContrato} ano(s) como ${SQUAD_ROLE_LABELS[payload.playerContract.papelElenco]}, com salário de ${formatCurrencyBRL(cappedSalary, true)}/mês${payload.playerContract.luvasBRL > 0 ? ` e ${formatCurrencyBRL(payload.playerContract.luvasBRL, true)} de luvas` : ''}.`
      : isPureSwap
        ? `Troca direta com o ${sellerClub?.nome ?? 'clube'}: ${swapNamesList} segue(m) em definitivo na negociação sem compensação financeira. ${player.nome} assina até ${career.temporada.ano + payload.playerContract.anosContrato} (${formatCurrencyBRL(cappedSalary, true)}/mês).`
        : `Negociação concluída em ${formatCurrencyBRL(payload.clubAgreement?.valorBaseBRL ?? 0, true)}${isSwapDeal ? ` + ${swapNamesList} na troca` : ''}${payload.clubAgreement?.bonusMetasBRL ? ` + ${formatCurrencyBRL(payload.clubAgreement.bonusMetasBRL, true)} em metas` : ''}. Vínculo até ${career.temporada.ano + payload.playerContract.anosContrato} (${formatCurrencyBRL(cappedSalary, true)}/mês).`;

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

    const incomingMarketRecord: MarketTransferRecord = {
      id: `mkt-sign-${ts}-${player.id.slice(-4)}`,
      data: career.temporada.dataAtual,
      tipo: isSwapDeal ? 'TROCA' : payload.isFreeAgent ? 'LIVRE' : 'COMPRA',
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
      detalhe: isPureSwap
        ? `Troca pura (${swapNamesList})`
        : isSwapDeal
          ? `Dinheiro + ${swapNamesList}`
          : payload.isFreeAgent
            ? `Contrato até ${career.temporada.ano + payload.playerContract.anosContrato}`
            : payload.clubAgreement?.formaPagamento === 'PARCELADO'
              ? 'Parcelado'
              : 'À vista',
      envolveUsuario: true,
    };

    const outgoingSwapRecords: MarketTransferRecord[] =
      sellerClub
        ? swapPlayers.map((sp, idx) => ({
            id: `mkt-swap-out-${ts}-${idx}-${sp.id.slice(-4)}`,
            data: career.temporada.dataAtual,
            tipo: 'TROCA' as const,
            playerId: sp.id,
            playerNome: sp.nome,
            posicao: sp.posicao,
            overall: sp.overall,
            idade: sp.idade,
            fromClubId: userClub.id,
            fromClubNome: userClub.nome,
            toClubId: sellerClub.id,
            toClubNome: sellerClub.nome,
            valorBRL: 0,
            detalhe: `Envolvido na troca por ${player.nome}`,
            envolveUsuario: true,
          }))
        : [];

    const nextIncomingOffers =
      swapIdSet.size > 0
        ? (career.propostasRecebidas ?? []).map((o) =>
            swapIdSet.has(o.playerId) && o.status === 'PENDENTE'
              ? {
                  ...o,
                  status: 'RECUSADA' as const,
                  mensagem: 'Atleta envolvido em negociação de troca.',
                }
              : o
          )
        : (career.propostasRecebidas ?? []);

    const nextCareer: CareerSave = {
      ...career,
      atualizadoEm: new Date().toISOString(),
      clubes: updatedClubs,
      jogadores: updatedPlayers,
      propostasRecebidas: nextIncomingOffers,
      obrigacoesTransferencia: [...(career.obrigacoesTransferencia ?? []), ...newObligations],
      movimentacoesMercado: [
        incomingMarketRecord,
        ...outgoingSwapRecords,
        ...(career.movimentacoesMercado ?? []),
      ].slice(0, 120),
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
    showToast(
      isSwapDeal
        ? `${player.nome} anunciado pelo ${userClub.nome}! ${swapNamesList} seguiu(ram) para o ${sellerClub?.nome ?? 'clube'}.`
        : `${player.nome} anunciado oficialmente pelo ${userClub.nome} e integrado ao elenco!`
    );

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
      clubes: career.clubes.map((c) =>
        c.id === clubId ? { ...c, escudoUrl: cleaned, logoUrl: cleaned } : c
      ),
    });
    persistCustomDbPack(updatePackLogos(customDb, { [clubId]: cleaned ?? '' }));
    showToast(cleaned ? 'Escudo do clube atualizado e salvo na Base Oficial.' : 'Escudo restaurado para o padrão.');
  };

  const handleSellPlayer = (
    playerId: string,
    mode: DirectSaleMode = { kind: 'DOMESTIC_STANDARD' }
  ): boolean => {
    if (!career || !userClub) return false;
    const result = executeDirectSale(career, playerId, mode);
    if (!result.ok) {
      showToast(result.message);
      return false;
    }
    setCareer(result.career);
    soundEngine.playSaveConfirm();
    showToast(result.message);
    return true;
  };

  const handleCompleteLoanIn = (payload: CompletedLoanInPayload): boolean => {
    if (!career || !userClub) return false;
    if (isTransferBanActive(career)) {
      showToast(
        'Transfer Ban ativo: empréstimos de entrada bloqueados até quitar pendências em Finanças.'
      );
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
    if (isTransferBanActive(career)) {
      showToast(
        'Transfer Ban ativo: opções de compra bloqueadas até regularizar a situação em Finanças.'
      );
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
    const clubPoolMap = new Map<string, Club>();
    for (const c of ALL_EXTERNAL_CLUBS) clubPoolMap.set(c.id, c);
    for (const c of career.clubesAuxiliares ?? []) clubPoolMap.set(c.id, c);
    for (const c of career.clubes) clubPoolMap.set(c.id, c);
    const allClubs = Array.from(clubPoolMap.values());

    const detectedClub = detectClubFromSquadJson(rawJson, allClubs);
    const targetClub = detectedClub ?? allClubs.find((c) => c.id === clubId);
    if (!targetClub) return { ok: false, message: 'Clube não encontrado.' };

    const isPlayableClub = career.clubes.some((c) => c.id === targetClub.id);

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

      const updatedClub: Club = {
        ...targetClub,
        ...(clubPatch ?? {}),
        tatica: {
          ...targetClub.tatica,
          titularesIds: bestXI,
          reservasIds: bestBench,
          capitaoId: captain?.id,
        },
      };

      const customIds = Array.from(new Set([...career.elencosCustomizadosIds, targetClub.id]));
      const nextAuxClubs = isPlayableClub
        ? career.clubesAuxiliares
        : [
            ...(career.clubesAuxiliares ?? []).filter((c) => c.id !== targetClub.id),
            updatedClub,
          ];

      setCareer({
        ...career,
        atualizadoEm: new Date().toISOString(),
        jogadores: [...otherPlayers, ...importedSquad],
        clubes: isPlayableClub
          ? career.clubes.map((c) => (c.id === targetClub.id ? updatedClub : c))
          : career.clubes,
        clubesAuxiliares: nextAuxClubs,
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
    const playableClub = career.clubes.find((c) => c.id === clubId);
    if (!playableClub) {
      const auxClub =
        career.clubesAuxiliares?.find((c) => c.id === clubId) ??
        ALL_EXTERNAL_CLUBS.find((c) => c.id === clubId);
      if (!auxClub) return;
      setCareer({
        ...career,
        atualizadoEm: new Date().toISOString(),
        jogadores: career.jogadores.filter((p) => p.clubId !== auxClub.id),
        elencosCustomizadosIds: career.elencosCustomizadosIds.filter((id) => id !== auxClub.id),
      });
      showToast(`Elenco padrão de ${auxClub.nome} restaurado.`);
      return;
    }

    const regenerated = generateSquadForClub(playableClub, career.temporada.ano, Date.now() % 10000);
    const otherPlayers = career.jogadores.filter((p) => p.clubId !== playableClub.id);
    const bestXI = selectBestStartingXI(regenerated, playableClub.tatica.formacao);
    const bestBench = selectBestBench(regenerated, bestXI, MAX_BENCH_SIZE);

    setCareer({
      ...career,
      atualizadoEm: new Date().toISOString(),
      jogadores: [...otherPlayers, ...regenerated],
      clubes: career.clubes.map((c) =>
        c.id === playableClub.id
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
      elencosCustomizadosIds: career.elencosCustomizadosIds.filter((id) => id !== playableClub.id),
    });
    showToast(`Elenco padrão de ${playableClub.nome} regenerado.`);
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

  const handleApplyPackToCurrentCareer = (pack: SeasonDataPack) => {
    if (!career) return;
    const updated = applyPackVisualAndClubEditsToOpenCareer(career, pack);
    setCareer(updated);
    showToast(`Dados visuais e clubes de "${pack.name}" aplicados na carreira atual.`);
  };

  const handlePublishSeasonPacksToCloud = async (
    nextRegistry: SeasonPackRegistry
  ): Promise<{ ok: boolean; message: string }> => {
    if (!cloud.isAdmin) {
      return { ok: false, message: 'Apenas o administrador pode publicar na nuvem.' };
    }
    const payload = buildLegacyCustomDbFromRegistry(nextRegistry);
    setCustomDb(payload);
    setLoadingOverlay('Publicando pacotes oficiais na nuvem...');
    try {
      const res = await cloud.publishGlobalDbToCloud(payload);
      if (res.ok) {
        return {
          ok: true,
          message: `Pacotes oficiais publicados na nuvem (${res.clubsCount ?? 0} clubes, ${res.trophiesCount ?? 0} troféus).`,
        };
      }
      return {
        ok: false,
        message: res.error ?? 'Erro ao publicar pacotes oficiais na nuvem.',
      };
    } finally {
      setLoadingOverlay(null);
    }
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

  // Sem usuário autenticado:
  // - No PWA instalado (ou rota /app, /login): abre direto a tela cheia de Login (sem landing page)
  // - No navegador comum em /: exibe a landing page com modal de login/cadastro
  if (!cloud.user) {
    if (isPwaLaunch) {
      return (
        <>
          <OfflineIndicator />
          <AuthModal
            open={true}
            variant="gate"
            initialMode="login"
            busy={cloud.busy}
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

    return (
      <>
        <OfflineIndicator />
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

  // Tela Inicial (Novo Jogo / Carreiras na Nuvem / Editor de Dados Pré-Jogo)
  if (!career || !userClub) {
    if (preGameEditorOpen) {
      return (
        <>
          <OfflineIndicator />
          <DatabaseEditorView
            mode="pre-game"
            registry={seasonPackRegistry}
            authorName={cloud.user?.displayName || 'Treinador'}
            isAdmin={cloud.isAdmin}
            cloudPublishBusy={cloud.busy}
            onChangeRegistry={handleChangeSeasonPackRegistry}
            onPublishGlobalCloud={cloud.isAdmin ? handlePublishSeasonPacksToCloud : undefined}
            onClose={() => setPreGameEditorOpen(false)}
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
        <OfflineIndicator />
        {pendingChallengeCode && (
          <div className="bg-emerald-500/15 border-b border-emerald-500/35 px-4 py-2.5 text-center text-xs text-emerald-100">
            Convite de amistoso online para a sala{' '}
            <strong className="font-mono text-white">{pendingChallengeCode}</strong>: carregue uma
            carreira ou escolha seu clube para entrar direto na sala.
          </div>
        )}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-emerald-500 focus:text-slate-950 focus:font-semibold focus:text-sm"
        >
          Pular para o conteúdo principal
        </a>
        <NewGameScreen
          existingSave={null}
          seasonPacks={seasonPackRegistry.packs}
          selectedPackId={seasonPackRegistry.activePackId}
          onSelectPackId={(id) =>
            handleChangeSeasonPackRegistry({ ...seasonPackRegistry, activePackId: id })
          }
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
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-emerald-500 focus:text-slate-950 focus:font-semibold focus:text-sm"
      >
        Pular para o conteúdo principal
      </a>

      {/* Anúncio acessível para leitores de tela ao trocar de seção */}
      <div className="sr-only" role="status" aria-live="polite">
        Seção atual: {SECTION_TITLES[activeSection]}
      </div>

      <Sidebar
        club={userClub}
        managerName={career.nomeTecnico}
        seasonYear={career.temporada.ano}
        activeSection={activeSection}
        cloudUser={cloud.user}
        pendingOffersCount={navAlerts.market}
        squadAlertCount={navAlerts.squad}
        boardAlertCount={navAlerts.board}
        onlineInviteCount={onlinePresence.pendingReceivedCount}
        boardConfidence={career.diretoria?.confianca}
        difficulty={career.dificuldade ?? 'FACIL'}
        onSelectSection={navigateToSection}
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
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-x-clip">
        <OfflineIndicator />
        <TopBar
          club={userClub}
          seasonYear={career.temporada.ano}
          activeSection={activeSection}
          currentDate={career.temporada.dataAtual}
          currentRound={currentRound}
          seasonComplete={seasonComplete}
          saveStatus={saveStatus}
          saveError={lastSaveError}
          onQuickSave={handleManualSave}
          onOpenMatchday={() => navigateToSection('matchday')}
          onAdvanceDate={handleAdvanceDate}
          onOpenSeasonSummary={() => setSeasonSummaryOpen(true)}
        />

        <main
          id="main-content"
          className="flex-1 p-3.5 sm:p-6 max-w-[1440px] w-full mx-auto min-w-0 pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-8"
        >
          {tutorial.visible && !career.diretoria?.demitido && (
            <InCareerTutorialBanner
              step={tutorial.step}
              activeSection={activeSection}
              club={userClub}
              onNavigate={navigateToSection}
              onSimulateFirstRound={handleSimulateRound}
              onAdvanceStep={tutorial.advanceFromStep}
              onComplete={() => {
                tutorial.complete();
                showToast('Guia inicial concluído! Boa temporada no comando do clube.');
              }}
              onDismiss={() => {
                tutorial.dismiss();
                showToast('Guia dispensado. Reabra em "Guia Rápido" quando quiser.');
              }}
            />
          )}

          {onlinePresence.incomingBannerInvite && !externalOnlineRoom && (
            <OnlineInviteAlertBanner
              invite={onlinePresence.incomingBannerInvite}
              busy={onlinePresence.inviteActionBusyId === onlinePresence.incomingBannerInvite.id}
              onAccept={(inviteId) => void onlinePresence.acceptInvite(inviteId)}
              onDecline={(inviteId) => void onlinePresence.declineInvite(inviteId)}
              onDismiss={onlinePresence.dismissIncomingBanner}
            />
          )}

          {activeSection === 'overview' && (
            <OverviewView
              career={career}
              userClub={userClub}
              userPlayers={userPlayers}
              seasonComplete={seasonComplete}
              isAdmin={cloud.isAdmin}
              onNavigate={navigateToSection}
              onAdvanceDate={handleAdvanceDate}
              onSimulateRound={handleSimulateRound}
              onOpenSeasonSummary={() => setSeasonSummaryOpen(true)}
              onUpdateClubLogoUrl={handleUpdateClubLogoUrl}
            />
          )}

          {activeSection === 'matchday' && (
            <MatchdayView
              career={career}
              userClub={userClub}
              seasonComplete={seasonComplete}
              onCommitMatchResult={handleCommitMatchResult}
              onAdvanceDate={handleAdvanceDate}
              onNavigate={navigateToSection}
              onOpenSeasonSummary={() => setSeasonSummaryOpen(true)}
            />
          )}

          {activeSection === 'squad' && (
            <SquadTacticsView
              club={userClub}
              players={userPlayers}
              competitions={career.temporada.competicoes}
              nextCompetitionId={nextUserFixture?.competitionId}
              mobileDockVisible={mobileDockVisible}
              isCustomSquad={career.elencosCustomizadosIds.includes(userClub.id)}
              isAdmin={cloud.isAdmin}
              onUpdateTactics={handleUpdateTactics}
              onToggleTransferList={handleToggleTransferList}
              onOpenSquadImport={() => {
                setImportSquadClubId(userClub.id);
                navigateToSection('save');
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
              onNavigateToSquad={() => navigateToSection('squad')}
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
              onJumpToImportClubSquad={(clubId) => {
                setImportSquadClubId(clubId);
                navigateToSection('save');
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
              onToggleLoanList={handleToggleLoanList}
              onLoanOutPlayer={handleLoanOutPlayer}
              onNavigateToFinances={() => navigateToSection('finances')}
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
              onContractBankLoan={handleContractBankLoan}
              onPayOffBankLoan={handlePayOffBankLoan}
              onSettleOverdueDebts={handleSettleOverdueDebts}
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
              onNavigate={navigateToSection}
              onOpenSeasonSummary={() => setSeasonSummaryOpen(true)}
            />
          )}

          {activeSection === 'editor' && (
            <DatabaseEditorView
              mode="in-career"
              registry={seasonPackRegistry}
              authorName={cloud.user?.displayName || career.nomeTecnico || 'Treinador'}
              isAdmin={cloud.isAdmin}
              cloudPublishBusy={cloud.busy}
              currentCareerPackInfo={{
                packId: career.dataPackId,
                packName: career.dataPackName,
                packVersion: career.dataPackVersion,
              }}
              onChangeRegistry={handleChangeSeasonPackRegistry}
              onApplyPackToCurrentCareer={handleApplyPackToCurrentCareer}
              onPublishGlobalCloud={cloud.isAdmin ? handlePublishSeasonPacksToCloud : undefined}
            />
          )}

          {activeSection === 'online' && (
            <OnlineView
              career={career}
              cloudUser={cloud.user}
              cloudCareers={cloud.cloudCareers}
              getAccessToken={cloud.getAccessToken}
              loadCareerFromCloud={loadCareerSnapshotOnly}
              initialChallengeCode={pendingChallengeCode}
              onClearInitialChallengeCode={clearPendingChallengeCode}
              externalRoom={externalOnlineRoom}
              onConsumeExternalRoom={consumeExternalOnlineRoom}
              presence={onlinePresence}
              onOpenAuth={() => {
                setAuthModalMode('login');
                setAuthModalOpen(true);
              }}
              onShowToast={showToast}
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
                  writePersistedUIState({
                    lastCareerId: null,
                    activeSection: 'overview',
                    preGameEditorOpen: false,
                    preferNewGameMenu: true,
                  });
                  syncNavigationUrl(null, null);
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
            writePersistedUIState({
              lastCareerId: null,
              activeSection: 'overview',
              preferNewGameMenu: true,
            });
            syncNavigationUrl(null, null);
          }}
        />
      )}

      {/* Mobile Fixed Bottom Navigation Bar + "Mais" Bottom Sheet */}
      <MobileBottomNav
        club={userClub}
        managerName={career.nomeTecnico}
        seasonYear={career.temporada.ano}
        activeSection={activeSection}
        alerts={{ ...navAlerts, online: onlinePresence.pendingReceivedCount }}
        boardConfidence={career.diretoria?.confianca}
        saveStatus={saveStatus}
        cloudUser={cloud.user}
        muted={soundSettings.muted}
        onToggleMute={soundSettings.toggleMute}
        moreOpen={moreSheetOpen}
        onSetMoreOpen={setMoreSheetOpen}
        onSelectSection={navigateToSection}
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
        onVisibilityChange={setMobileDockVisible}
      />

      {/* Branded Logo Loading Overlay */}
      {loadingOverlay && <AppLoader variant="overlay" message={loadingOverlay} />}

      {/* Subtle Toast Notification (lifted above mobile bottom nav) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-5 left-3 right-3 md:left-auto md:right-5 z-50 bg-[#182234] border border-emerald-500/40 text-slate-100 px-4 py-2.5 rounded-lg text-xs font-medium shadow-xl max-w-md"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
