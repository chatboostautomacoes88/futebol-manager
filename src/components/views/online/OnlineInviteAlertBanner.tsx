import { Check, Loader2, Swords, X } from 'lucide-react';
import { ONLINE_SPEED_CONFIG, OnlineDirectInvite } from '../../../types/online';

interface OnlineInviteAlertBannerProps {
  invite: OnlineDirectInvite;
  busy: boolean;
  onAccept: (inviteId: string) => void;
  onDecline: (inviteId: string) => void;
  onDismiss: () => void;
}

/**
 * Notificação instantânea dentro do jogo ao receber um desafio online.
 * Exibe técnico, clube, força (OVR) e ações diretas Aceitar / Recusar,
 * sem duplicar botões da barra de navegação.
 */
export function OnlineInviteAlertBanner({
  invite,
  busy,
  onAccept,
  onDecline,
  onDismiss,
}: OnlineInviteAlertBannerProps) {
  const speedMeta = ONLINE_SPEED_CONFIG[invite.speedPreset];

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="mb-3.5 rounded-2xl border border-emerald-500/45 bg-gradient-to-r from-emerald-950/80 via-[#121C2B] to-[#121824] px-3.5 py-3 shadow-lg"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/35">
            <Swords className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-white leading-snug break-words">
              {invite.isRematch ? 'Pedido de revanche' : 'Desafio online'} de{' '}
              <span className="text-emerald-300">{invite.fromManagerName}</span>
            </p>
            <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
              {invite.fromClub?.nome ?? 'Clube da carreira'}
              {invite.fromOverallXI !== null ? ` · OVR ${invite.fromOverallXI.toFixed(1)}` : ''} ·{' '}
              {speedMeta.label} ({speedMeta.durationLabel})
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Minimizar notificação de desafio"
          className="p-1 text-slate-400 hover:text-white shrink-0 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onAccept(invite.id)}
          className="min-h-[38px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          <span>Aceitar</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onDecline(invite.id)}
          className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          <X className="h-3.5 w-3.5" />
          <span>Recusar</span>
        </button>
      </div>
    </div>
  );
}
