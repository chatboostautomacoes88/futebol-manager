import React, { useState } from 'react';
import { Download, Loader2, Lock, Mail, User, X } from 'lucide-react';

interface AuthModalProps {
  open: boolean;
  busy: boolean;
  variant?: 'modal' | 'gate';
  onClose?: () => void;
  onSignIn: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; code?: string }>;
  onSignUp: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<{
    ok: boolean;
    error?: string;
    code?: string;
    requiresEmailConfirmation?: boolean;
    message?: string;
  }>;
}

export function AuthModal({
  open,
  busy,
  variant = 'modal',
  onClose,
  onSignIn,
  onSignUp,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success' | 'setup';
    text: string;
  } | null>(null);

  const isGate = variant === 'gate';
  if (!isGate && !open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (mode === 'login') {
      const res = await onSignIn(email, password);
      if (res.ok) {
        setPassword('');
        onClose?.();
        return;
      }
      setFeedback({
        type: res.code === 'SUPABASE_NOT_CONFIGURED' ? 'setup' : 'error',
        text: res.error ?? 'Não foi possível entrar.',
      });
      return;
    }

    const res = await onSignUp(email, password, displayName);
    if (res.ok) {
      if (res.requiresEmailConfirmation) {
        setFeedback({
          type: 'success',
          text:
            res.message ??
            'Conta criada! Verifique seu e-mail para confirmar o cadastro e depois faça login.',
        });
        setMode('login');
        setPassword('');
        return;
      }
      setPassword('');
      onClose?.();
      return;
    }

    setFeedback({
      type: res.code === 'SUPABASE_NOT_CONFIGURED' ? 'setup' : 'error',
      text: res.error ?? 'Não foi possível criar a conta.',
    });
  };

  return (
    <div
      className={
        isGate
          ? 'min-h-screen w-full bg-[#0B0F17] flex items-center justify-center p-4'
          : 'fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4'
      }
      role={isGate ? 'main' : 'dialog'}
      aria-modal={isGate ? undefined : 'true'}
      aria-labelledby="auth-modal-title"
    >
      <div className="bg-[#121824] border border-slate-700/90 rounded-xl w-full max-w-md overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 bg-[#151D2C] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
              alt="Brazuka Manager"
              className="w-8 h-8 object-contain shrink-0"
            />
            <div className="min-w-0">
              <h2 id="auth-modal-title" className="text-sm font-bold text-slate-100 truncate">
                Brazuka Manager
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Acesse sua conta para jogar na nuvem
              </p>
            </div>
          </div>
          {!isGate && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela de conta"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {/* Brand Logo */}
          <div className="flex flex-col items-center justify-center pt-1 pb-0.5">
            <img
              src="/assets/aistudio/Gemini_Generated_Image_11aa40e26efa6cf2_f3d5a001.png"
              alt="Logotipo Brazuka Manager"
              className="w-28 h-28 object-contain drop-shadow-[0_6px_18px_rgba(16,185,129,0.2)]"
            />
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setFeedback(null);
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setFeedback(null);
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'signup'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Criar Conta
            </button>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-lg border text-xs leading-relaxed space-y-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/40 border-emerald-800/70 text-emerald-200'
                  : feedback.type === 'setup'
                    ? 'bg-amber-950/35 border-amber-700/60 text-amber-200'
                    : 'bg-rose-950/40 border-rose-800/70 text-rose-200'
              }`}
            >
              <p>{feedback.text}</p>
              {feedback.type === 'setup' && (
                <div className="pt-1 space-y-1.5 text-[11px] text-amber-100/90">
                  <p>
                    Adicione <code className="font-mono text-amber-300">SUPABASE_URL</code> e{' '}
                    <code className="font-mono text-amber-300">SUPABASE_ANON_KEY</code> em{' '}
                    <strong>Settings &rarr; Secrets</strong> e execute o script SQL no seu projeto Supabase:
                  </p>
                  <a
                    href="/api/supabase/schema.sql"
                    download="brazuka-manager-supabase-schema.sql"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Baixar supabase/schema.sql
                  </a>
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-display-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Nome do Técnico
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-display-name"
                    type="text"
                    required
                    maxLength={60}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ex: Carlos Alberto"
                    className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                E-mail
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tecnico@exemplo.com"
                  className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                Senha
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'login' ? 'Entrar na Conta' : 'Criar Conta e Conectar'}
            </button>
          </form>

          <p className="text-[11px] text-slate-500 text-center leading-relaxed">
            Todo o progresso da sua carreira é salvo automaticamente no banco de dados da sua conta.
          </p>
        </div>
      </div>
    </div>
  );
}
