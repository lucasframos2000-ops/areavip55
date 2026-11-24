import React, { useEffect, useRef, useState } from 'react';
import {
  validateFirestoreConnection,
  auth,
  initAuth,
  googleSignIn,
  googleSignInForLogin,
  checkGoogleRedirectResult,
  formatGoogleAuthError,
  getAccessToken,
  clearGoogleAuth,
} from './lib/firebase';

const getSessionCookieAttributes = () =>
  typeof window !== 'undefined' && window.location.protocol === 'https:'
    ? 'SameSite=None; Secure'
    : 'SameSite=Lax';

export default function App() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    try {
      return Boolean(
        localStorage.getItem('areavip_permanent_user_v1') ||
        localStorage.getItem('areavip_current_user_v1') ||
        localStorage.getItem('areavip_saved_session_v1')
      );
    } catch {
      return false;
    }
  });
  const [loginPending, setLoginPending] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('areavip_theme_v1') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    try {
      document.documentElement.classList.toggle('theme-light', theme === 'light');
      document.documentElement.setAttribute('data-theme', theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    validateFirestoreConnection();
    const unsubscribeAuth = initAuth();
    let deferredPrompt: any = null;

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredPrompt = e;
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage({ type: 'PWA_CAN_INSTALL' }, '*');
      }
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    // Sincroniza sessão imediatamente do servidor se o localStorage local estiver vazio
    const checkServerSession = async () => {
      try {
        const saved = localStorage.getItem('areavip_permanent_user_v1') || 
                      localStorage.getItem('areavip_current_user_v1') || 
                      localStorage.getItem('areavip_saved_session_v1');
        if (!saved) {
          const res = await fetch('/api/users/session');
          if (res.ok) {
            const data = await res.json();
            if (data.authenticated && data.user) {
              setIsAuthenticated(true);
              const uStr = JSON.stringify(data.user);
              localStorage.setItem('areavip_permanent_user_v1', uStr);
              localStorage.setItem('areavip_current_user_v1', uStr);
              localStorage.setItem('areavip_saved_session_v1', uStr);
              document.cookie = `areavip_session=${encodeURIComponent(uStr)}; max-age=315360000; path=/; ${getSessionCookieAttributes()};`;
              if (iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage({
                  type: 'AREAVIP_RESTORE_SESSION',
                  user: data.user
                }, '*');
              }
            }
          }
        }
      } catch (e) {}
    };
    checkServerSession();

    // Se retornou do Checkout do Stripe com session_id, verifica imediatamente no backend
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const sessionId = urlParams.get('session_id');
      const isSuccess = urlParams.get('checkout') === 'success' || urlParams.get('payment_success') === 'true';
      if (sessionId && isSuccess) {
        try { window.history.replaceState({}, '', window.location.pathname); } catch (e) {}
        fetch(`/api/stripe/verify-session?session_id=${encodeURIComponent(sessionId)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data && data.paid) {
              if (iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage({
                  type: 'STRIPE_PAYMENT_VERIFIED',
                  sessionId,
                  plan: urlParams.get('plan') || 'premium',
                  data
                }, '*');
              }
            }
          })
          .catch(() => {});
      }
    } catch (e) {}

    const finalizeGoogleUser = async (fbUser: any): Promise<{ ok: true; user: any } | { ok: false; error: string }> => {
      const resolvedEmail = (fbUser?.email || fbUser?.providerData?.[0]?.email || '').trim().toLowerCase();
      if (!resolvedEmail) {
        return { ok: false, error: 'Sua conta Google não informou um endereço de e-mail válido.' };
      }

      const baseUser = {
        id: fbUser.uid,
        name: fbUser.displayName || resolvedEmail.split('@')[0] || 'Cliente Área VIP',
        email: resolvedEmail,
        phone: fbUser.phoneNumber || '',
        avatarUrl: fbUser.photoURL || '',
        googleLinked: true,
        googleUid: fbUser.uid,
        role: resolvedEmail === 'barbeariaareavip01@gmail.com' ? 'OWNER' : 'CLIENT',
      };

      let syncedUser: any = baseUser;
      try {
        const syncRes = await fetch('/api/auth/google-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(baseUser),
        });
        if (syncRes.ok) {
          const syncData = await syncRes.json().catch(() => null);
          if (syncData?.user) {
            syncedUser = {
              ...baseUser,
              ...syncData.user,
              googleLinked: true,
              googleUid: fbUser.uid,
              avatarUrl: syncData.user.avatarUrl || baseUser.avatarUrl,
            };
          }
        }
      } catch {}

      try {
        const userStr = JSON.stringify(syncedUser);
        localStorage.setItem('areavip_permanent_user_v1', userStr);
        localStorage.setItem('areavip_current_user_v1', userStr);
        localStorage.setItem('areavip_saved_session_v1', userStr);
        document.cookie = `areavip_session=${encodeURIComponent(userStr)}; max-age=315360000; path=/; ${getSessionCookieAttributes()};`;
      } catch {}

      return { ok: true, user: syncedUser };
    };

    const runGoogleSignInFlow = async (
      _mode?: string,
      preOpenedWin?: Window | null
    ): Promise<{ ok: true; user: any } | { ok: false; error: string }> => {
      try {
        const { user: fbUser } = await googleSignInForLogin(preOpenedWin);
        return await finalizeGoogleUser(fbUser);
      } catch (gErr: any) {
        return { ok: false, error: formatGoogleAuthError(gErr) };
      }
    };

    if (typeof window !== 'undefined') {
      checkGoogleRedirectResult()
        .then(async (redirectRes) => {
          if (redirectRes && 'user' in redirectRes) {
            const finalized = await finalizeGoogleUser(redirectRes.user);
            if (finalized.ok) setIsAuthenticated(true);
            if (finalized.ok && iframeRef.current?.contentWindow) {
              iframeRef.current.contentWindow.postMessage({
                type: 'GOOGLE_SIGN_IN_SUCCESS',
                user: finalized.user,
              }, '*');
            }
          } else if (redirectRes && 'error' in redirectRes) {
            setLoginError(redirectRes.error);
          }
        })
        .catch(() => {});
    }

    const runSendRecoveryWithGmail = async (
      rawEmail: string,
      useGmailOAuth: boolean,
      preOpenedWin?: Window | null,
      localAccount?: any
    ): Promise<{ ok: boolean; data: any }> => {
      const targetEmail = (rawEmail || '').trim().toLowerCase();
      try {
        let token = getAccessToken();
        if (useGmailOAuth) {
          const currentEmail = auth.currentUser?.email?.trim().toLowerCase();
          if (!token || (currentEmail && currentEmail !== targetEmail)) {
            const authRes = await googleSignIn(preOpenedWin);
            token = authRes.accessToken;
          } else if (preOpenedWin && !preOpenedWin.closed) {
            try { preOpenedWin.close(); } catch {}
          }
        } else if (preOpenedWin && !preOpenedWin.closed) {
          try { preOpenedWin.close(); } catch {}
        }

        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 25000);
        try {
          const resp = await fetch('/api/auth/send-recovery-code', {
            method: 'POST',
            headers,
            body: JSON.stringify({ email: targetEmail, localAccount: localAccount || undefined }),
            signal: controller.signal,
          });
          const rawText = await resp.text().catch(() => '');
          let data: any = {};
          try {
            data = rawText ? JSON.parse(rawText) : {};
          } catch {
            data = { error: 'Resposta inesperada do servidor ao enviar o código.' };
          }
          return { ok: resp.ok, data };
        } finally {
          window.clearTimeout(timeoutId);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return { ok: false, data: { error: 'Tempo esgotado ao enviar o código. Tente novamente.' } };
        }
        const msg =
          err?.code === 'auth/popup-closed-by-user'
            ? 'Autorização com o Gmail cancelada. Para enviar o código para seu e-mail, confirme o acesso ao Gmail.'
            : err?.code === 'auth/popup-blocked'
            ? 'O navegador bloqueou a janela de login do Google. Libere pop-ups para enviar o código via Gmail.'
            : formatGoogleAuthError(err);
        return { ok: false, data: { error: msg } };
      }
    };

    const runVerifyRecoveryCode = async (
      rawEmail: string,
      rawCode: string
    ): Promise<{ ok: boolean; data: any }> => {
      const targetEmail = (rawEmail || '').trim().toLowerCase();
      const cleanCode = (rawCode || '').toString().trim().replace(/\D/g, '');
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 15000);
      try {
        const resp = await fetch('/api/auth/verify-recovery-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: targetEmail, code: cleanCode }),
          signal: controller.signal,
        });
        const rawText = await resp.text().catch(() => '');
        let data: any = {};
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = { error: 'Resposta inválida do servidor ao verificar o código.' };
        }
        return { ok: resp.ok, data };
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return { ok: false, data: { error: 'Tempo esgotado ao verificar o código. Tente novamente.' } };
        }
        return { ok: false, data: { error: 'Não foi possível conectar ao servidor para verificar o código.' } };
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

    const runResetPassword = async (
      rawEmail: string,
      resetToken: string,
      newPassword: string
    ): Promise<{ ok: boolean; data: any }> => {
      const targetEmail = (rawEmail || '').trim().toLowerCase();
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 15000);
      try {
        const resp = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: targetEmail, resetToken, newPassword }),
          signal: controller.signal,
        });
        const rawText = await resp.text().catch(() => '');
        let data: any = {};
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = { error: 'Resposta inválida do servidor ao salvar a nova senha.' };
        }
        return { ok: resp.ok, data };
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return { ok: false, data: { error: 'Tempo esgotado ao salvar a nova senha. Tente novamente.' } };
        }
        return { ok: false, data: { error: 'Erro de conexão ao salvar a nova senha.' } };
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

    // Expõe pontes síncronas para o iframe de mesma origem preservar o gesto do usuário (UserActivation) ao abrir o pop-up do Google
    (window as any).__areavipGoogleSignIn = runGoogleSignInFlow;
    (window as any).__areavipSendRecoveryWithGmail = runSendRecoveryWithGmail;
    (window as any).__areavipVerifyRecoveryCode = runVerifyRecoveryCode;
    (window as any).__areavipResetPassword = runResetPassword;

    const handleMessage = async (event: MessageEvent) => {
      try {
        if (event.data?.type === 'AREAVIP_SESSION_SYNC' && event.data.user) {
          const userStr = JSON.stringify(event.data.user);
          localStorage.setItem('areavip_permanent_user_v1', userStr);
          localStorage.setItem('areavip_current_user_v1', userStr);
          localStorage.setItem('areavip_saved_session_v1', userStr);
          document.cookie = `areavip_session=${encodeURIComponent(userStr)}; max-age=315360000; path=/; ${getSessionCookieAttributes()};`;
          
          // Persiste também no servidor
          fetch('/api/users/sync-client', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: userStr
          }).catch(() => {});
        } else if (event.data?.type === 'AREAVIP_SESSION_LOGOUT') {
          setIsAuthenticated(false);
          setLoginError('');
          localStorage.removeItem('areavip_permanent_user_v1');
          localStorage.removeItem('areavip_current_user_v1');
          localStorage.removeItem('areavip_saved_session_v1');
          document.cookie = `areavip_session=; max-age=0; path=/; ${getSessionCookieAttributes()};`;
          clearGoogleAuth();
          fetch('/api/users/logout', { method: 'POST' }).catch(() => {});
        } else if (event.data?.type === 'STRIPE_CHECKOUT_REDIRECT' && event.data.url) {
          try {
            const a = document.createElement('a');
            a.href = event.data.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
          } catch (e) {
            window.open(event.data.url, '_blank', 'noopener,noreferrer');
          }
        } else if (event.data?.type === 'PWA_PROMPT_INSTALL') {
          if (deferredPrompt) {
            deferredPrompt.prompt();
            const choiceResult = await deferredPrompt.userChoice;
            if (choiceResult.outcome === 'accepted') {
              deferredPrompt = null;
            }
          }
        } else if (event.data?.type === 'AREAVIP_THEME_CHANGE') {
          const nextTheme = event.data.theme === 'light' ? 'light' : 'dark';
          try {
            localStorage.setItem('areavip_theme_v1', nextTheme);
          } catch {}
          setTheme(nextTheme);
        } else if (event.data?.type === 'AREAVIP_SEND_RECOVERY_CODE') {
          const requestId = event.data.requestId;
          const targetEmail = (event.data.email || '').trim().toLowerCase();
          const useGmailOAuth = Boolean(event.data.useGmailOAuth);
          const localAccount = event.data.localAccount || null;
          const result = await runSendRecoveryWithGmail(targetEmail, useGmailOAuth, null, localAccount);
          if (iframeRef.current?.contentWindow) {
            iframeRef.current.contentWindow.postMessage({
              type: 'AREAVIP_SEND_RECOVERY_CODE_RESULT',
              requestId,
              ok: result.ok,
              data: result.data,
            }, '*');
          }
        } else if (event.data?.type === 'AREAVIP_VERIFY_RECOVERY_CODE') {
          const requestId = event.data.requestId;
          const targetEmail = (event.data.email || '').trim().toLowerCase();
          const code = (event.data.code || '').toString();
          const result = await runVerifyRecoveryCode(targetEmail, code);
          if (iframeRef.current?.contentWindow) {
            iframeRef.current.contentWindow.postMessage({
              type: 'AREAVIP_VERIFY_RECOVERY_CODE_RESULT',
              requestId,
              ok: result.ok,
              data: result.data,
            }, '*');
          }
        } else if (event.data?.type === 'AREAVIP_RESET_PASSWORD') {
          const requestId = event.data.requestId;
          const targetEmail = (event.data.email || '').trim().toLowerCase();
          const resetToken = (event.data.resetToken || '').toString();
          const newPassword = (event.data.newPassword || '').toString();
          const result = await runResetPassword(targetEmail, resetToken, newPassword);
          if (iframeRef.current?.contentWindow) {
            iframeRef.current.contentWindow.postMessage({
              type: 'AREAVIP_RESET_PASSWORD_RESULT',
              requestId,
              ok: result.ok,
              data: result.data,
            }, '*');
          }
        } else if (event.data?.type === 'GOOGLE_SIGN_IN' || event.data?.type === 'GOOGLE_LINK_ACCOUNT') {
          const result = await runGoogleSignInFlow();
          if (iframeRef.current?.contentWindow) {
            if (result.ok) {
              setIsAuthenticated(true);
              iframeRef.current.contentWindow.postMessage({
                type: 'GOOGLE_SIGN_IN_SUCCESS',
                user: result.user
              }, '*');
            } else {
              iframeRef.current.contentWindow.postMessage({
                type: 'GOOGLE_SIGN_IN_ERROR',
                error: result.error
              }, '*');
            }
          }
        }
      } catch (err) {}
    };

    window.addEventListener('message', handleMessage);

    return () => {
      unsubscribeAuth();
      delete (window as any).__areavipGoogleSignIn;
      delete (window as any).__areavipSendRecoveryWithGmail;
      delete (window as any).__areavipVerifyRecoveryCode;
      delete (window as any).__areavipResetPassword;
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  const sendRestoreSession = () => {
    try {
      const saved = localStorage.getItem('areavip_permanent_user_v1') || 
                    localStorage.getItem('areavip_current_user_v1') || 
                    localStorage.getItem('areavip_saved_session_v1');
      if (saved && iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage({
          type: 'AREAVIP_RESTORE_SESSION',
          user: JSON.parse(saved)
        }, '*');
      }
    } catch (e) {}
    try {
      const savedTheme = localStorage.getItem('areavip_theme_v1') === 'light' ? 'light' : 'dark';
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage({
          type: 'AREAVIP_THEME_SYNC',
          theme: savedTheme
        }, '*');
      }
    } catch (e) {}
  };

  const handleIframeLoad = () => {
    sendRestoreSession();
    setTimeout(sendRestoreSession, 300);
    setTimeout(sendRestoreSession, 1000);
  };
  const handleGoogleLogin = async () => {
    if (loginPending) return;
    setLoginPending(true);
    setLoginError('');
    let preOpenedWin: Window | null = null;
    try {
      const bridge = (window as any).__areavipGoogleSignIn;
      if (typeof bridge !== 'function') {
        throw new Error('O login ainda está carregando. Tente novamente em alguns segundos.');
      }
      try {
        preOpenedWin = window.open(
          'about:blank',
          `areavip_google_auth_${Date.now()}`,
          'location=yes,resizable=yes,statusbar=yes,toolbar=no,scrollbars=yes,width=500,height=640'
        );
      } catch {}
      const result = await bridge('login', preOpenedWin);
      if (!result?.ok || !result.user) {
        throw new Error(result?.error || 'Não foi possível conectar com o Google.');
      }
      setIsAuthenticated(true);
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage({
          type: 'GOOGLE_SIGN_IN_SUCCESS',
          user: result.user,
        }, '*');
      }
    } catch (error: any) {
      if (preOpenedWin && !preOpenedWin.closed) {
        try { preOpenedWin.close(); } catch {}
      }
      setLoginError(error?.message || 'Não foi possível conectar com o Google.');
    } finally {
      setLoginPending(false);
    }
  };

  const iframeParams = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  iframeParams.set('v', '20261119_v36');
  const iframeSrc = `/mirror/index.html?${iframeParams.toString()}`;

  return (
    <div className={`fixed inset-0 w-full h-full overflow-hidden m-0 p-0 ${theme === 'light' ? 'bg-[#F1F5F9]' : 'bg-[#050505]'}`}>
      <iframe
        ref={iframeRef}
        src={iframeSrc}
        title="Área VIP | Barbearia & Agendamentos"
        onLoad={handleIframeLoad}
        className={`w-full h-full border-none block m-0 p-0 ${!isAuthenticated ? 'pointer-events-none' : ''}`}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; geolocation; camera; microphone"
      />
      {!isAuthenticated && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050505] px-5 py-8">
          <div className="w-full max-w-sm rounded-3xl border-2 border-[#D4AF37]/60 bg-gradient-to-br from-[#1c1608] via-[#0f0d08] to-[#050505] p-7 text-center shadow-2xl shadow-amber-950/40 sm:p-9">
            <div className="mx-auto mb-5 flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-2 border-[#D4AF37] bg-[#050505] shadow-lg shadow-amber-900/40">
              <img src="/logo-app.png" alt="Logo Área VIP Barbearia" className="h-full w-full object-cover" />
            </div>
            <p className="text-[10px] font-black uppercase tracking-[0.28em] text-[#D4AF37]">Área VIP Barbearia</p>
            <h1 className="mt-2 text-2xl font-black uppercase tracking-tight text-white">Fazer login</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Entre com sua conta Google para acessar a Área VIP e fazer agendamentos.
            </p>
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loginPending}
              className="mt-7 flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#D4AF37] to-[#B8860B] px-5 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-amber-900/30 transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60"
            >
              <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border border-white/60 bg-[#050505]">
                <img src="/logo-app.png" alt="" aria-hidden="true" className="h-full w-full object-cover" />
              </span>
              {loginPending ? 'Conectando ao Google...' : 'Fazer login'}
            </button>
            {loginError && (
              <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold leading-relaxed text-red-700">
                {loginError}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
