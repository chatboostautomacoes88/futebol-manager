import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  ChevronRight,
  Newspaper,
  X,
} from 'lucide-react';
import {
  CareerSave,
  Club,
  Competition,
  Fixture,
  NavSection,
  NewsItem,
  Player,
} from '../../types';
import { deduplicateNewsFeed } from '../../engine/newsFeed';
import { formatDateShortBR } from '../../engine/formatters';
import { ClubBadge } from '../ClubBadge';
import { EmptyStateCard } from '../EmptyStateCard';
import { PlayerAvatar } from '../PlayerAvatar';

interface NewsTickerBarProps {
  career: CareerSave;
  userClub: Club;
  userPlayers: Player[];
  clubMap: Map<string, Club>;
  playerMap: Map<string, Player>;
  nextFixture?: Fixture;
  nextComp?: Competition;
  seasonComplete: boolean;
  onNavigate: (section: NavSection) => void;
  onOpenSeasonSummary: () => void;
}

export interface TickerItem {
  id: string;
  headline: string;
  resumo: string;
  data: string;
  tipo: NewsItem['tipo'] | 'PROXIMO_JOGO';
  urgent: boolean;
  newsItem?: NewsItem;
  actionLabel?: string;
  actionSection?: NavSection;
}

const READ_STORAGE_PREFIX = 'brazuka_ticker_read_v1_';

function loadReadIds(careerId: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`${READ_STORAGE_PREFIX}${careerId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveReadIds(careerId: string, ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const capped = Array.from(ids).slice(-120);
    window.localStorage.setItem(`${READ_STORAGE_PREFIX}${careerId}`, JSON.stringify(capped));
  } catch {
    // ignore storage quota failures
  }
}

function getNewsMeta(tipo: NewsItem['tipo'] | 'PROXIMO_JOGO'): {
  label: string;
  colorClass: string;
  dotClass: string;
  actionLabel?: string;
  actionSection?: NavSection;
} {
  switch (tipo) {
    case 'PROXIMO_JOGO':
      return {
        label: 'Próximo Jogo',
        colorClass: 'text-emerald-400',
        dotClass: 'bg-emerald-400',
        actionLabel: 'Ir para Dia de Jogo',
        actionSection: 'matchday',
      };
    case 'PROPOSTA':
      return {
        label: 'Proposta Recebida',
        colorClass: 'text-amber-400',
        dotClass: 'bg-amber-400',
        actionLabel: 'Ver no Mercado',
        actionSection: 'market',
      };
    case 'INSATISFACAO':
      return {
        label: 'Alerta no Elenco',
        colorClass: 'text-rose-400',
        dotClass: 'bg-rose-400',
        actionLabel: 'Ver no Mercado',
        actionSection: 'market',
      };
    case 'LESAO':
      return {
        label: 'Departamento Médico',
        colorClass: 'text-rose-400',
        dotClass: 'bg-rose-400',
        actionLabel: 'Ajustar Elenco',
        actionSection: 'squad',
      };
    case 'SUSPENSAO':
      return {
        label: 'Suspensão',
        colorClass: 'text-amber-400',
        dotClass: 'bg-amber-400',
        actionLabel: 'Ajustar Elenco',
        actionSection: 'squad',
      };
    case 'DIRETORIA':
      return {
        label: 'Diretoria',
        colorClass: 'text-amber-300',
        dotClass: 'bg-amber-300',
        actionLabel: 'Ver Diretoria',
        actionSection: 'board',
      };
    case 'FINANCEIRO':
      return {
        label: 'Alerta Financeiro',
        colorClass: 'text-rose-400',
        dotClass: 'bg-rose-400',
        actionLabel: 'Ver Finanças',
        actionSection: 'finances',
      };
    case 'PATROCINIO':
      return {
        label: 'Patrocínio Master',
        colorClass: 'text-emerald-400',
        dotClass: 'bg-emerald-400',
        actionLabel: 'Ver Finanças',
        actionSection: 'finances',
      };
    case 'CONTRATACAO':
      return {
        label: 'Contratação Oficial',
        colorClass: 'text-emerald-400',
        dotClass: 'bg-emerald-400',
        actionLabel: 'Ver Elenco',
        actionSection: 'squad',
      };
    case 'VENDA':
      return {
        label: 'Venda Concluída',
        colorClass: 'text-amber-400',
        dotClass: 'bg-amber-400',
        actionLabel: 'Ver Mercado',
        actionSection: 'market',
      };
    case 'RENOVACAO':
      return {
        label: 'Renovação Oficial',
        colorClass: 'text-sky-400',
        dotClass: 'bg-sky-400',
      };
    case 'RESULTADO':
      return {
        label: 'Resultado',
        colorClass: 'text-sky-400',
        dotClass: 'bg-sky-400',
        actionLabel: 'Ver Competições',
        actionSection: 'competitions',
      };
    case 'DESTAQUE':
      return {
        label: 'Destaque em Campo',
        colorClass: 'text-sky-400',
        dotClass: 'bg-sky-400',
      };
    case 'RECORDE':
      return {
        label: 'Marca & Recorde',
        colorClass: 'text-amber-400',
        dotClass: 'bg-amber-400',
      };
    case 'BASE':
      return {
        label: 'Categorias de Base',
        colorClass: 'text-emerald-400',
        dotClass: 'bg-emerald-400',
        actionLabel: 'Ver Treino & Base',
        actionSection: 'training',
      };
    default:
      return {
        label: 'Clube',
        colorClass: 'text-sky-400',
        dotClass: 'bg-sky-400',
      };
  }
}

export const NewsTickerBar: React.FC<NewsTickerBarProps> = ({
  career,
  userClub,
  userPlayers,
  clubMap,
  playerMap,
  nextFixture,
  nextComp,
  seasonComplete,
  onNavigate,
  onOpenSeasonSummary,
}) => {
  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadIds(career.id));
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [selectedNews, setSelectedNews] = useState<TickerItem | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [newsFilter, setNewsFilter] = useState<'ALL' | 'PITCH' | 'MARKET'>('ALL');
  const [userBrowsingManually, setUserBrowsingManually] = useState(false);

  const resumeTimerRef = useRef<number | null>(null);
  const dragStartXRef = useRef<number | null>(null);
  const dragDeltaXRef = useRef<number>(0);
  const didDragRef = useRef<boolean>(false);

  // Recarrega IDs lidos ao trocar de carreira
  useEffect(() => {
    setReadIds(loadReadIds(career.id));
    setActiveIndex(0);
    setUserBrowsingManually(false);
  }, [career.id]);

  // Respeita a preferência de movimento reduzido do sistema
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  // Trava scroll do fundo quando alguma folha/modal está aberta
  useEffect(() => {
    if (!selectedNews && !listOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedNews(null);
        setListOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [selectedNews, listOpen]);

  const markAsRead = useCallback(
    (id: string) => {
      setReadIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        saveReadIds(career.id, next);
        return next;
      });
    },
    [career.id]
  );

  const deduplicatedNews = useMemo(
    () => deduplicateNewsFeed(career.noticias, 50),
    [career.noticias]
  );

  const starterIds = useMemo(
    () => new Set(userClub.tatica.titularesIds),
    [userClub.tatica.titularesIds]
  );

  const pendingOfferPlayerIds = useMemo(
    () =>
      new Set(
        (career.propostasRecebidas ?? [])
          .filter((o) => o.status === 'PENDENTE')
          .map((o) => o.playerId)
      ),
    [career.propostasRecebidas]
  );

  // Constrói o texto de fallback do próximo compromisso (usado quando não há notícias)
  const nextMatchFallback = useMemo<TickerItem>(() => {
    if (seasonComplete) {
      return {
        id: `fallback-season-end-${career.temporada.ano}`,
        headline: `Temporada ${career.temporada.ano} encerrada · Confira o resumo`,
        resumo: `Todas as rodadas da temporada ${career.temporada.ano} foram concluídas. Abra o resumo para ver campeões e avançar para a próxima temporada.`,
        data: career.temporada.dataAtual,
        tipo: 'PROXIMO_JOGO',
        urgent: false,
      };
    }
    if (nextFixture) {
      const home = clubMap.get(nextFixture.homeClubId);
      const away = clubMap.get(nextFixture.awayClubId);
      const compLabel = nextComp?.nomeCurto ?? 'Partida';
      const dateShort = formatDateShortBR(nextFixture.data);
      return {
        id: `fallback-next-match-${nextFixture.id}`,
        headline: `Próximo jogo: ${home?.nome ?? 'Mandante'} x ${away?.nome ?? 'Visitante'}, ${compLabel}, ${dateShort}`,
        resumo: `${nextComp?.nome ?? compLabel} · ${nextFixture.estadio} · ${dateShort} às ${nextFixture.horario}.`,
        data: nextFixture.data,
        tipo: 'PROXIMO_JOGO',
        urgent: false,
        actionLabel: 'Ir para Dia de Jogo',
        actionSection: 'matchday',
      };
    }
    return {
      id: `fallback-club-${career.temporada.dataAtual}`,
      headline: `${userClub.nome} · Temporada ${career.temporada.ano}`,
      resumo: 'Acompanhe resultados, propostas, lesões e novidades da diretoria conforme a temporada avança.',
      data: career.temporada.dataAtual,
      tipo: 'PROXIMO_JOGO',
      urgent: false,
    };
  }, [seasonComplete, career.temporada.ano, career.temporada.dataAtual, nextFixture, clubMap, nextComp, userClub.nome]);

  // Itens reais do letreiro (urgentes primeiro, depois mais recentes; se vazio, próximo compromisso)
  const tickerItems = useMemo<TickerItem[]>(() => {
    const urgentSynthetic: TickerItem[] = [];

    // 1. Propostas pendentes com prazo
    const pendingOffers = (career.propostasRecebidas ?? []).filter(
      (o) => o.status === 'PENDENTE'
    );
    for (const offer of pendingOffers) {
      const p = playerMap.get(offer.playerId);
      const buyer = clubMap.get(offer.buyerClubId);
      if (!p || !buyer) continue;
      const expShort = offer.expiraEm ? formatDateShortBR(offer.expiraEm) : null;
      urgentSynthetic.push({
        id: `urgent-offer-${offer.id}`,
        headline: `Proposta de ${buyer.nome} por ${p.nome}${expShort ? ` · prazo ${expShort}` : ''}`,
        resumo:
          offer.mensagem ||
          `${buyer.nome} enviou uma proposta oficial por ${p.nome}. Acesse o Mercado para aceitar, contrapropor ou recusar antes do prazo.`,
        data: offer.data,
        tipo: 'PROPOSTA',
        urgent: true,
        actionLabel: 'Responder no Mercado',
        actionSection: 'market',
      });
    }

    // 2. Titular lesionado ou suspenso no momento
    for (const p of userPlayers) {
      if (!starterIds.has(p.id)) continue;
      if (p.lesionadoRodadas > 0) {
        const desc = p.lesaoDescricao ?? 'Lesão';
        const retShort = p.lesaoRetornoData ? formatDateShortBR(p.lesaoRetornoData) : null;
        urgentSynthetic.push({
          id: `urgent-injury-${p.id}-${p.lesaoRetornoData ?? p.lesionadoRodadas}`,
          headline: `Titular fora: ${p.nome} (${desc}${retShort ? ` · volta ${retShort}` : ` · ${p.lesionadoRodadas}j`})`,
          resumo: `${p.nome} está escalado entre os titulares, mas encontra-se no Departamento Médico (${desc}${retShort ? `, retorno previsto em ${retShort}` : `, ${p.lesionadoRodadas} rodada(s) fora`}).`,
          data: career.temporada.dataAtual,
          tipo: 'LESAO',
          urgent: true,
          actionLabel: 'Ajustar Elenco',
          actionSection: 'squad',
        });
      } else {
        const compSuspMax = p.suspensoPorCompeticao
          ? Math.max(0, ...Object.values(p.suspensoPorCompeticao))
          : 0;
        const suspGames = Math.max(p.suspensoRodadas ?? 0, compSuspMax);
        if (suspGames > 0) {
          urgentSynthetic.push({
            id: `urgent-susp-${p.id}-${suspGames}`,
            headline: `Titular suspenso: ${p.nome} (${suspGames} jogo${suspGames === 1 ? '' : 's'})`,
            resumo: `${p.nome} está no XI titular mas cumpre suspensão (${suspGames} jogo${suspGames === 1 ? '' : 's'} fora). Ajuste a escalação antes da partida.`,
            data: career.temporada.dataAtual,
            tipo: 'SUSPENSAO',
            urgent: true,
            actionLabel: 'Ajustar Elenco',
            actionSection: 'squad',
          });
        }
      }
    }

    // 3. Notícias reais da carreira
    const newsMapped: TickerItem[] = deduplicatedNews.slice(0, 14).map((item) => {
      const meta = getNewsMeta(item.tipo);
      const isStarterAlert =
        (item.tipo === 'LESAO' || item.tipo === 'SUSPENSAO') &&
        Boolean(item.playerId && starterIds.has(item.playerId));
      const isActiveOfferNews =
        item.tipo === 'PROPOSTA' &&
        Boolean(!item.playerId || pendingOfferPlayerIds.has(item.playerId));
      const isUrgent =
        isStarterAlert ||
        isActiveOfferNews ||
        item.tipo === 'FINANCEIRO' ||
        item.tipo === 'INSATISFACAO';

      return {
        id: item.id,
        headline: item.titulo,
        resumo: item.resumo,
        data: item.data,
        tipo: item.tipo,
        urgent: isUrgent,
        newsItem: item,
        actionLabel: meta.actionLabel,
        actionSection: meta.actionSection,
      };
    });

    // Mescla sem duplicar alertas urgentes já presentes nas notícias
    const existingKeys = new Set<string>();
    const combined: TickerItem[] = [];

    for (const syn of urgentSynthetic) {
      combined.push(syn);
      existingKeys.add(syn.id);
    }

    for (const nm of newsMapped) {
      if (
        nm.tipo === 'PROPOSTA' &&
        pendingOffers.length > 0 &&
        nm.newsItem?.playerId &&
        pendingOfferPlayerIds.has(nm.newsItem.playerId)
      ) {
        continue;
      }
      if (!existingKeys.has(nm.id)) {
        combined.push(nm);
        existingKeys.add(nm.id);
      }
    }

    if (combined.length === 0) {
      return [nextMatchFallback];
    }

    return combined;
  }, [
    career.propostasRecebidas,
    career.temporada.dataAtual,
    userPlayers,
    starterIds,
    pendingOfferPlayerIds,
    playerMap,
    clubMap,
    deduplicatedNews,
    nextMatchFallback,
  ]);

  // Encontra notícia urgente não lida para manter fixa na barra até ser lida
  const pinnedUrgentIndex = useMemo(
    () => tickerItems.findIndex((item) => item.urgent && !readIds.has(item.id)),
    [tickerItems, readIds]
  );

  const safeIndex =
    !userBrowsingManually && pinnedUrgentIndex >= 0
      ? pinnedUrgentIndex
      : activeIndex % Math.max(1, tickerItems.length);

  const currentItem = tickerItems[safeIndex] ?? nextMatchFallback;
  const isPinnedUrgent = currentItem.urgent && !readIds.has(currentItem.id);

  // Mantém activeIndex dentro dos limites quando o array muda
  useEffect(() => {
    if (activeIndex >= tickerItems.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, tickerItems.length]);

  const scheduleResume = useCallback(() => {
    if (resumeTimerRef.current) {
      window.clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = window.setTimeout(() => {
      setIsPaused(false);
    }, 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current) {
        window.clearTimeout(resumeTimerRef.current);
      }
    };
  }, []);

  // Rotação automática legível (pausa se urgente fixa, arraste/hold, modal aberto ou movimento reduzido)
  useEffect(() => {
    if (
      prefersReducedMotion ||
      isPaused ||
      isPinnedUrgent ||
      selectedNews !== null ||
      listOpen ||
      tickerItems.length <= 1
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % tickerItems.length);
    }, 4600);

    return () => window.clearInterval(timer);
  }, [prefersReducedMotion, isPaused, isPinnedUrgent, selectedNews, listOpen, tickerItems.length]);

  const stepHeadline = useCallback(
    (delta: 1 | -1) => {
      if (tickerItems.length <= 1) return;
      setUserBrowsingManually(true);
      setActiveIndex((prev) => {
        const base = !userBrowsingManually && pinnedUrgentIndex >= 0 ? pinnedUrgentIndex : prev;
        return (base + delta + tickerItems.length) % tickerItems.length;
      });
      setIsPaused(true);
      scheduleResume();
    },
    [tickerItems.length, userBrowsingManually, pinnedUrgentIndex, scheduleResume]
  );

  // Gestos de arraste horizontal / toque e segurar para pausar
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartXRef.current = e.clientX;
    dragDeltaXRef.current = 0;
    didDragRef.current = false;
    setIsPaused(true);
    if (resumeTimerRef.current) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartXRef.current === null) return;
    const dx = e.clientX - dragStartXRef.current;
    dragDeltaXRef.current = dx;
    if (Math.abs(dx) > 10) {
      didDragRef.current = true;
    }
  };

  const handlePointerEnd = () => {
    if (dragStartXRef.current === null) return;
    const dx = dragDeltaXRef.current;
    dragStartXRef.current = null;
    dragDeltaXRef.current = 0;

    if (Math.abs(dx) >= 32 && tickerItems.length > 1) {
      stepHeadline(dx < 0 ? 1 : -1);
    } else {
      scheduleResume();
    }
  };

  const handleHeadlineClick = () => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    markAsRead(currentItem.id);
    if (currentItem.tipo === 'PROXIMO_JOGO') {
      if (seasonComplete) {
        onOpenSeasonSummary();
      } else if (nextFixture) {
        onNavigate('matchday');
      } else {
        setListOpen(true);
      }
      return;
    }
    setSelectedNews(currentItem);
  };

  const filteredAllNews = useMemo(() => {
    const pitchTypes = new Set(['RESULTADO', 'DESTAQUE', 'RECORDE', 'BASE', 'LESAO', 'SUSPENSAO']);
    const marketTypes = new Set([
      'CONTRATACAO',
      'VENDA',
      'PROPOSTA',
      'RENOVACAO',
      'INSATISFACAO',
      'PATROCINIO',
      'FINANCEIRO',
      'DIRETORIA',
    ]);
    if (newsFilter === 'PITCH') {
      return deduplicatedNews.filter((n) => pitchTypes.has(n.tipo));
    }
    if (newsFilter === 'MARKET') {
      return deduplicatedNews.filter((n) => marketTypes.has(n.tipo));
    }
    return deduplicatedNews;
  }, [deduplicatedNews, newsFilter]);

  const currentMeta = getNewsMeta(currentItem.tipo);
  const unreadUrgentCount = useMemo(
    () => tickerItems.filter((i) => i.urgent && !readIds.has(i.id)).length,
    [tickerItems, readIds]
  );

  return (
    <>
      {/* Barra fina horizontal de notícias estilo letreiro esportivo */}
      <section
        aria-label="Letreiro de notícias do clube"
        className={`rounded-xl border overflow-hidden transition-colors ${
          isPinnedUrgent
            ? 'bg-amber-950/25 border-amber-500/45'
            : 'bg-[#121824] border-slate-800/90'
        }`}
      >
        <div className="flex items-stretch min-h-[42px]">
          {/* Selo fixo "Notícias" à esquerda -> abre a lista completa com filtros */}
          <button
            type="button"
            onClick={() => setListOpen(true)}
            aria-label={
              unreadUrgentCount > 0
                ? `Abrir lista de notícias (${unreadUrgentCount} urgente${unreadUrgentCount > 1 ? 's' : ''})`
                : 'Abrir lista completa de notícias'
            }
            className={`shrink-0 px-2.5 sm:px-3 flex items-center gap-1.5 border-r text-[11px] font-bold tracking-tight transition-colors cursor-pointer ${
              isPinnedUrgent
                ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/35 text-amber-300'
                : 'bg-[#0E131E] hover:bg-slate-800/80 border-slate-800/90 text-emerald-400'
            }`}
          >
            {isPinnedUrgent ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Newspaper className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="whitespace-nowrap">Notícias</span>
            {unreadUrgentCount > 0 && (
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
            )}
          </button>

          {/* Área deslizável das manchetes */}
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onMouseEnter={() => setIsPaused(true)}
            onMouseLeave={() => scheduleResume()}
            className="flex-1 min-w-0 flex items-center touch-pan-y select-none"
          >
            <button
              type="button"
              onClick={handleHeadlineClick}
              className="flex-1 min-w-0 px-2.5 sm:px-3 py-2 flex items-center gap-2 text-left cursor-pointer focus-visible:outline-none"
            >
              {currentItem.tipo === 'PROXIMO_JOGO' ? (
                <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              ) : (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${currentMeta.dotClass}`}
                  aria-hidden="true"
                />
              )}
              <span
                key={currentItem.id}
                className={`ticker-slide-in text-xs leading-snug break-words ${
                  isPinnedUrgent ? 'font-semibold text-amber-100' : 'font-medium text-slate-100'
                }`}
              >
                {currentItem.headline}
              </span>
            </button>

            {/* Indicador discreto clicável quando há múltiplas manchetes (também permite avançar com movimento reduzido) */}
            {tickerItems.length > 1 && (
              <button
                type="button"
                onClick={() => stepHeadline(1)}
                aria-label={`Próxima manchete (${safeIndex + 1} de ${tickerItems.length})`}
                className="shrink-0 self-stretch px-2 flex items-center gap-0.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <span className="font-mono text-[10px] tabular-nums">
                  {safeIndex + 1}/{tickerItems.length}
                </span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Folha de Detalhe da Notícia */}
      {selectedNews && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="news-detail-title"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
            onClick={() => setSelectedNews(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full sm:max-w-lg bg-[#0E131E] border-t sm:border border-slate-700/90 rounded-t-3xl sm:rounded-2xl max-h-[86dvh] flex flex-col overflow-hidden shadow-2xl">
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
              <div className="w-10 h-1 rounded-full bg-slate-700" />
            </div>

            <div className="px-4 pt-2 sm:pt-4 pb-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`font-mono text-[11px] font-bold uppercase ${getNewsMeta(selectedNews.tipo).colorClass}`}
                >
                  {getNewsMeta(selectedNews.tipo).label}
                </span>
                <span className="text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {formatDateShortBR(selectedNews.data)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNews(null)}
                aria-label="Fechar notícia"
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
              <div className="flex items-start gap-3">
                {selectedNews.newsItem?.playerId && playerMap.get(selectedNews.newsItem.playerId) ? (
                  <PlayerAvatar
                    player={playerMap.get(selectedNews.newsItem.playerId)!}
                    club={
                      selectedNews.newsItem.clubId
                        ? clubMap.get(selectedNews.newsItem.clubId)
                        : userClub
                    }
                    size="md"
                  />
                ) : (
                  <ClubBadge
                    club={
                      (selectedNews.newsItem?.clubId
                        ? clubMap.get(selectedNews.newsItem.clubId)
                        : userClub) ?? userClub
                    }
                    size="md"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <h3
                    id="news-detail-title"
                    className="text-sm sm:text-base font-bold text-slate-100 leading-snug"
                  >
                    {selectedNews.headline}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {selectedNews.resumo}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedNews(null);
                    setListOpen(true);
                  }}
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  Ver todas as notícias
                </button>

                {selectedNews.actionSection && selectedNews.actionLabel && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedNews.actionSection!;
                      setSelectedNews(null);
                      onNavigate(target);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    <span>{selectedNews.actionLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Folha Completa de Notícias (substitui o boletim estático do fim da tela, preservando os filtros) */}
      {listOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="news-list-sheet-title"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
            onClick={() => setListOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full sm:max-w-xl bg-[#0E131E] border-t sm:border border-slate-700/90 rounded-t-3xl sm:rounded-2xl max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl">
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
              <div className="w-10 h-1 rounded-full bg-slate-700" />
            </div>

            <div className="px-4 pt-1.5 sm:pt-4 pb-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Newspaper className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <h3
                  id="news-list-sheet-title"
                  className="text-sm font-bold text-slate-100 leading-snug"
                >
                  Notícias da Carreira
                </h3>
                <span className="font-mono text-[11px] text-slate-400">
                  ({filteredAllNews.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setListOpen(false)}
                aria-label="Fechar lista de notícias"
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Filtros existentes preservados: Todas / Campo / Mercado */}
            <div className="px-4 py-2.5 border-b border-slate-800/80 shrink-0">
              <div
                role="group"
                aria-label="Filtrar notícias"
                className="grid grid-cols-3 gap-1 bg-[#0B0F17] border border-slate-800 rounded-xl p-1 text-xs"
              >
                {(
                  [
                    { id: 'ALL', label: 'Todas' },
                    { id: 'PITCH', label: 'Campo' },
                    { id: 'MARKET', label: 'Mercado' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={newsFilter === tab.id}
                    onClick={() => setNewsFilter(tab.id)}
                    className={`min-h-[36px] px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                      newsFilter === tab.id
                        ? 'bg-emerald-500 text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pb-4">
              {filteredAllNews.length === 0 ? (
                <div className="p-4">
                  <EmptyStateCard
                    compact
                    icon={Newspaper}
                    title={
                      newsFilter === 'ALL'
                        ? 'Nenhuma notícia publicada ainda'
                        : 'Nenhuma notícia nesta categoria'
                    }
                    description={
                      newsFilter === 'ALL'
                        ? 'Dispute rodadas ou negocie no Mercado para acompanhar resultados, destaques, base, departamento médico e transferências.'
                        : 'Alterne para "Todas" ou avance a temporada para ver eventos desta categoria.'
                    }
                    actions={
                      newsFilter !== 'ALL'
                        ? [
                            {
                              label: 'Mostrar Todas',
                              onClick: () => setNewsFilter('ALL'),
                              variant: 'primary',
                            },
                          ]
                        : [
                            {
                              label: 'Ir para Dia de Jogo',
                              onClick: () => {
                                setListOpen(false);
                                onNavigate('matchday');
                              },
                              variant: 'primary',
                            },
                          ]
                    }
                  />
                </div>
              ) : (
                <div className="divide-y divide-slate-800/60">
                  {filteredAllNews.map((item) => {
                    const newsPlayer = item.playerId ? playerMap.get(item.playerId) : undefined;
                    const newsClub = item.clubId ? clubMap.get(item.clubId) : userClub;
                    const meta = getNewsMeta(item.tipo);

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          markAsRead(item.id);
                          setListOpen(false);
                          setSelectedNews({
                            id: item.id,
                            headline: item.titulo,
                            resumo: item.resumo,
                            data: item.data,
                            tipo: item.tipo,
                            urgent: false,
                            newsItem: item,
                            actionLabel: meta.actionLabel,
                            actionSection: meta.actionSection,
                          });
                        }}
                        className="w-full p-4 flex items-start gap-3 text-left hover:bg-slate-800/35 transition-colors cursor-pointer"
                      >
                        <div className="shrink-0">
                          {newsPlayer ? (
                            <PlayerAvatar player={newsPlayer} club={newsClub} size="sm" />
                          ) : (
                            <ClubBadge club={newsClub ?? userClub} size="sm" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className={`font-mono font-bold uppercase ${meta.colorClass}`}>
                              {meta.label}
                            </span>
                            <span className="font-mono text-slate-500 tabular-nums shrink-0">
                              {formatDateShortBR(item.data)}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-slate-100 leading-snug">
                            {item.titulo}
                          </div>
                          <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                            {item.resumo}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
