import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:bottom-4 left-3 right-3 md:right-auto md:left-4 z-50 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#182234] border border-amber-500/45 text-amber-200 text-xs font-medium shadow-xl"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
      <span>Sem conexão — alterações sincronizam ao voltar online</span>
    </div>
  );
}
