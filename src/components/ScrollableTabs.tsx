import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface ScrollableTabsProps {
  children: ReactNode;
  className?: string;
  scrollClassName?: string;
  fadeBgClass?: string;
  ariaLabel?: string;
}

/**
 * Container horizontal rolável com indicação visual automática (sombra degradê + setas clicáveis)
 * apenas quando há conteúdo fora da área visível à esquerda ou à direita.
 * No desktop, quando tudo cabe na largura, nenhum controle extra é exibido.
 */
export function ScrollableTabs({
  children,
  className = '',
  scrollClassName = '',
  fadeBgClass = 'from-[#121824]',
  ariaLabel,
}: ScrollableTabsProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateOverflow = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(maxScroll > 6 && el.scrollLeft < maxScroll - 4);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    updateOverflow();

    const onScroll = () => updateOverflow();
    el.addEventListener('scroll', onScroll, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => updateOverflow());
      ro.observe(el);
      if (el.firstElementChild) {
        ro.observe(el.firstElementChild);
      }
    }
    window.addEventListener('resize', updateOverflow);

    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', updateOverflow);
      ro?.disconnect();
    };
  }, [updateOverflow, children]);

  const scrollByDelta = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(140, Math.round(el.clientWidth * 0.65));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <div className={`relative min-w-0 max-w-full ${className}`} aria-label={ariaLabel}>
      <div
        ref={scrollerRef}
        className={`overflow-x-auto scrollbar-none scroll-smooth ${scrollClassName}`}
      >
        {children}
      </div>

      {canScrollLeft && (
        <div
          className={`pointer-events-none absolute inset-y-0 left-0 flex items-center pl-0.5 pr-4 bg-gradient-to-r ${fadeBgClass} via-transparent to-transparent`}
        >
          <button
            type="button"
            onClick={() => scrollByDelta(-1)}
            aria-label="Rolar abas para a esquerda"
            className="pointer-events-auto w-8 h-8 sm:w-7 sm:h-7 rounded-full bg-slate-900/95 border border-slate-600/90 text-slate-100 hover:text-white hover:border-emerald-400/70 shadow-md flex items-center justify-center cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {canScrollRight && (
        <div
          className={`pointer-events-none absolute inset-y-0 right-0 flex items-center pl-4 pr-0.5 bg-gradient-to-l ${fadeBgClass} via-transparent to-transparent`}
        >
          <button
            type="button"
            onClick={() => scrollByDelta(1)}
            aria-label="Rolar abas para a direita"
            className="pointer-events-auto w-8 h-8 sm:w-7 sm:h-7 rounded-full bg-slate-900/95 border border-slate-600/90 text-slate-100 hover:text-white hover:border-emerald-400/70 shadow-md flex items-center justify-center cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
