import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react';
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
  subscribeAuthState,
} from './lib/firebase';

const getSessionCookieAttributes = () =>
  typeof window !== 'undefined' && window.location.protocol === 'https:'
    ? 'SameSite=None; Secure'
    : 'SameSite=Lax';

const MAX_LOGIN_ATTEMPTS = 10;
const RECOVERY_GENERIC_ERROR = 'Não foi possível concluir a recuperação. Tente novamente.';

const sanitizeRecoveryFailure = (_data: any = {}) => ({
  error: RECOVERY_GENERIC_ERROR,
});

export default function App() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const recoveryCodeRefs = useRef<Array<HTMLInputElement | null>>([]);
  const finalizedLoginUidRef = useRef<string | null>(null);
  // A tela de login é sempre a primeira tela da aplicação. Uma sessão salva
  // não deve liberar o iframe antes de uma nova autenticação explícita.
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [loginPending, setLoginPending] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginAttempts, setLoginAttempts] = useState(0);
  const [nameLogin, setNameLogin] = useState('');
  const [emailLogin, setEmailLogin] = useState('');
  const [phoneLogin, setPhoneLogin] = useState('');
  const [passwordLogin, setPasswordLogin] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginMode, setLoginMode] = useState<'enter' | 'create'>('enter');
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<'email' | 'code' | 'password'>('email');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryToken, setRecoveryToken] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [recoveryMessage, setRecoveryMessage] = useState('');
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
    // /admin não é uma rota pública: volta para a entrada normal e remove
    // qualquer modo administrativo persistido no navegador.
    try {
      if (/^\/admin(?:\/|$)/i.test(window.location.pathname)) {
        localStorage.removeItem('areavip_admin_mode_v1');
        localStorage.removeItem('areavip_admin_tab_v1');
        window.history.replaceState({}, '', '/');
      }
    } catch {}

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

      // A autenticação do Firebase já foi concluída. Não bloqueie a entrada
      // esperando a validação externa e a gravação no banco: essa sincronização
      // continua em segundo plano para a Área VIP abrir sem a demora da API.
      void (async () => {
        const syncController = new AbortController();
        const syncTimeout = window.setTimeout(() => syncController.abort(), 6000);
        try {
          const idToken = await fbUser.getIdToken();
          const syncRes = await fetch('/api/auth/google-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...baseUser, idToken }),
            signal: syncController.signal,
          });
          if (syncRes.ok) {
            const syncData = await syncRes.json().catch(() => null);
            const syncedUser = syncData?.user ? {
              ...baseUser,
              ...syncData.user,
              googleLinked: true,
              googleUid: fbUser.uid,
              avatarUrl: syncData.user.avatarUrl || baseUser.avatarUrl,
            } : baseUser;
            const userStr = JSON.stringify(syncedUser);
            localStorage.setItem('areavip_permanent_user_v1', userStr);
            localStorage.setItem('areavip_current_user_v1', userStr);
            localStorage.setItem('areavip_saved_session_v1', userStr);
            iframeRef.current?.contentWindow?.postMessage({ type: 'AREAVIP_RESTORE_SESSION', user: syncedUser }, '*');
          }
        } catch {}
        finally {
          window.clearTimeout(syncTimeout);
        }
      })();

      const userStr = JSON.stringify(baseUser);
      try {
        localStorage.setItem('areavip_permanent_user_v1', userStr);
        localStorage.setItem('areavip_current_user_v1', userStr);
        localStorage.setItem('areavip_saved_session_v1', userStr);
      } catch {}
      return { ok: true, user: baseUser };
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

    const completeFirebaseLogin = async (fbUser: any) => {
      if (!fbUser?.uid || finalizedLoginUidRef.current === fbUser.uid) return;
      finalizedLoginUidRef.current = fbUser.uid;
      const finalized = await finalizeGoogleUser(fbUser);
      if (finalized.ok) {
        try { sessionStorage.removeItem('areavip_google_login_intent_v1'); localStorage.removeItem('areavip_google_login_intent_v1'); } catch {}
        setLoginError('');
        setLoginAttempts(0);
        // O retorno do popup e o observador do Firebase usam exatamente a
        // mesma transição, evitando corrida entre duas montagens do iframe.
        openAppWithUser(finalized.user);
      } else {
        finalizedLoginUidRef.current = null;
        setLoginError(finalized.error);
      }
    };

    let unsubscribeRedirectAuth = () => {};
    let redirectAuthPoll: number | null = null;
    if (typeof window !== 'undefined') {
      unsubscribeRedirectAuth = subscribeAuthState((firebaseUser) => {
        let loginIntent = false;
        try { loginIntent = sessionStorage.getItem('areavip_google_login_intent_v1') === '1' || localStorage.getItem('areavip_google_login_intent_v1') === '1'; } catch {}
        if (firebaseUser && loginIntent) {
          void completeFirebaseLogin(firebaseUser);
        }
      });
      // Em alguns celulares o Firebase restaura currentUser depois de
      // getRedirectResult(). Este fallback cobre essa ordem de eventos sem
      // restaurar sessões antigas, pois exige a intenção criada neste login.
      redirectAuthPoll = window.setInterval(() => {
        let loginIntent = false;
        try { loginIntent = sessionStorage.getItem('areavip_google_login_intent_v1') === '1' || localStorage.getItem('areavip_google_login_intent_v1') === '1'; } catch {}
        if (loginIntent && auth.currentUser) {
          void completeFirebaseLogin(auth.currentUser);
          return;
        }
        if (loginIntent) {
          try {
            const saved = localStorage.getItem('areavip_current_user_v1') || localStorage.getItem('areavip_permanent_user_v1');
            if (saved) {
              const savedUser = JSON.parse(saved);
              if (savedUser?.id || savedUser?.uid) {
                sessionStorage.removeItem('areavip_google_login_intent_v1');
                localStorage.removeItem('areavip_google_login_intent_v1');
                finalizedLoginUidRef.current = savedUser.id || savedUser.uid;
                setLoginError('');
                setIsAuthenticated(true);
                window.setTimeout(sendRestoreSession, 0);
                window.setTimeout(sendRestoreSession, 300);
                window.setTimeout(sendRestoreSession, 1000);
              }
            }
          } catch {}
        }
      }, 250);
      checkGoogleRedirectResult()
        .then(async (redirectRes) => {
          if (redirectRes && 'user' in redirectRes) {
            await completeFirebaseLogin(redirectRes.user);
          } else if (redirectRes && 'error' in redirectRes) {
            try { sessionStorage.removeItem('areavip_google_login_intent_v1'); localStorage.removeItem('areavip_google_login_intent_v1'); } catch {}
            setLoginError('Erro ao conectar. Tente novamente.');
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
            data = {};
          }
          return { ok: resp.ok, data: resp.ok ? data : sanitizeRecoveryFailure(data) };
        } finally {
          window.clearTimeout(timeoutId);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return { ok: false, data: sanitizeRecoveryFailure() };
        }
        return { ok: false, data: sanitizeRecoveryFailure() };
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
            data = {};
          }
        return { ok: resp.ok, data: resp.ok ? data : sanitizeRecoveryFailure(data) };
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return { ok: false, data: sanitizeRecoveryFailure() };
        }
        return { ok: false, data: sanitizeRecoveryFailure() };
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
            data = {};
          }
        return { ok: resp.ok, data: resp.ok ? data : sanitizeRecoveryFailure(data) };
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return { ok: false, data: sanitizeRecoveryFailure() };
        }
        return { ok: false, data: sanitizeRecoveryFailure() };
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
          
          // Persiste também no servidor
          fetch('/api/users/sync-client', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: userStr
          }).catch(() => {});
        } else if (event.data?.type === 'AREAVIP_SESSION_LOGOUT') {
          setIsAuthenticated(false);
          setIframeLoaded(false);
          setLoginError('');
          localStorage.removeItem('areavip_permanent_user_v1');
          localStorage.removeItem('areavip_current_user_v1');
          localStorage.removeItem('areavip_saved_session_v1');
          try { sessionStorage.removeItem('areavip_google_login_intent_v1'); localStorage.removeItem('areavip_google_login_intent_v1'); } catch {}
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
          if (result.ok && result.data?.success && result.data?.user) {
            const safeUser = result.data.user;
            setIsAuthenticated(true);
            setLoginError('');
            try {
              const userStr = JSON.stringify(safeUser);
              localStorage.setItem('areavip_permanent_user_v1', userStr);
              localStorage.setItem('areavip_current_user_v1', userStr);
              localStorage.setItem('areavip_saved_session_v1', userStr);
            } catch {}
            iframeRef.current?.contentWindow?.postMessage({ type: 'AREAVIP_RESTORE_SESSION', user: safeUser }, '*');
          }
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
      unsubscribeRedirectAuth();
      if (redirectAuthPoll !== null) window.clearInterval(redirectAuthPoll);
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
    setIframeLoaded(true);
    sendRestoreSession();
    setTimeout(sendRestoreSession, 300);
    setTimeout(sendRestoreSession, 1000);
    setTimeout(sendRestoreSession, 2500);
  };
  const handleGoogleLogin = async () => {
    if (loginPending) return;
    setLoginPending(true);
    setLoginError('');
    try {
      const bridge = (window as any).__areavipGoogleSignIn;
      if (typeof bridge !== 'function') {
        throw new Error('O login ainda está carregando. Tente novamente em alguns segundos.');
      }
      // O Firebase deve abrir e controlar o próprio popup dentro do gesto do clique.
      // Um popup about:blank pré-aberto pode ficar sem concluir o handshake OAuth.
      const result = await bridge('login');
      if (!result?.ok || !result.user) {
        throw new Error(result?.error || 'Não foi possível conectar com o Google.');
      }
      openAppWithUser(result.user);
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage({
          type: 'GOOGLE_SIGN_IN_SUCCESS',
          user: result.user,
        }, '*');
      }
    } catch (error: any) {
      setLoginError('Erro ao conectar. Tente novamente.');
    } finally {
      setLoginPending(false);
    }
  };

  const openAppWithUser = (user: any) => {
    const userStr = JSON.stringify(user);
    try {
      localStorage.setItem('areavip_permanent_user_v1', userStr);
      localStorage.setItem('areavip_current_user_v1', userStr);
      localStorage.setItem('areavip_saved_session_v1', userStr);
    } catch {}
    setLoginError('');
    // A tela inicial e o app legado eram separados por um iframe. Em alguns
    // navegadores o login concluía, mas a mensagem de restauração chegava
    // antes do listener do iframe. Como a sessão já está no localStorage do
    // mesmo domínio, abrir diretamente o shell autenticado elimina essa
    // corrida e mantém o login obrigatório antes do app.
    const target = `/mirror/index.html?v=20261208_v56&auth=1`;
    window.location.replace(target);
  };

  const handleEmailLogin = async () => {
    if (loginPending) return;
    const identifier = emailLogin.trim();
    if (!identifier || !passwordLogin) {
      setLoginError('Preencha seu e-mail ou telefone e sua senha.');
      return;
    }
    if (loginAttempts >= MAX_LOGIN_ATTEMPTS) {
      setLoginError('Erro ao conectar. Tente novamente.');
      return;
    }
    if (loginMode === 'create' && !nameLogin.trim()) {
      setLoginError('Informe seu nome completo para criar a conta.');
      return;
    }
    if (loginMode === 'create') {
      const email = identifier.toLowerCase();
      const phoneDigits = phoneLogin.replace(/\D/g, '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phoneDigits.length < 8 || phoneDigits.length > 15) {
        setLoginError('Informe um e-mail e um telefone válidos para criar a conta.');
        return;
      }
      if (passwordLogin.length < 6 || passwordLogin.length > 128) {
        setLoginError('A senha deve ter entre 6 e 128 caracteres.');
        return;
      }
    }
    setLoginPending(true);
    setLoginError('');
    try {
      const endpoint = loginMode === 'create' ? '/api/auth/register' : '/api/auth/login';
      const payload = loginMode === 'create'
        ? { name: nameLogin.trim(), email: identifier.toLowerCase(), phone: phoneLogin.trim(), password: passwordLogin }
        : { identifier, password: passwordLogin };
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.user) {
        setLoginAttempts((current) => Math.min(MAX_LOGIN_ATTEMPTS, current + 1));
        throw new Error('Erro ao conectar. Tente novamente.');
      }
      setLoginAttempts(0);
      openAppWithUser(data.user);
    } catch (error: any) {
      setLoginError('Erro ao conectar. Tente novamente.');
    } finally {
      setLoginPending(false);
    }
  };

  const handleForgotPassword = () => {
    setRecoveryOpen(true);
    setRecoveryStep('email');
    setRecoveryError('');
    setRecoveryMessage('');
  };

  const handleRecoveryCodeChange = (index: number, value: string) => {
    const digit = value.replace(/\D/g, '').slice(-1);
    const digits = recoveryCode.padEnd(6, '').split('');
    digits[index] = digit;
    setRecoveryCode(digits.join('').replace(/\s/g, '').slice(0, 6));
    if (digit && index < 5) recoveryCodeRefs.current[index + 1]?.focus();
  };

  const handleRecoveryCodeKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && !recoveryCode[index] && index > 0) {
      recoveryCodeRefs.current[index - 1]?.focus();
    }
  };

  const handleRecoveryCodePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    event.preventDefault();
    setRecoveryCode(pasted);
    recoveryCodeRefs.current[Math.min(pasted.length, 6) - 1]?.focus();
  };

  const handleRecoverySubmit = async () => {
    const email = emailLogin.trim().toLowerCase();
    setRecoveryError('');
    setRecoveryMessage('');
    if (!email || !email.includes('@')) {
      setRecoveryError('Informe o e-mail cadastrado para receber o código.');
      return;
    }
    setRecoveryBusy(true);
    try {
      if (recoveryStep === 'email') {
        const preOpenedWin = window.open('', '_blank', 'width=520,height=680');
        let localAccount: any = null;
        try {
          const saved = localStorage.getItem('areavip_permanent_user_v1')
            || localStorage.getItem('areavip_current_user_v1')
            || localStorage.getItem('areavip_saved_session_v1');
          const parsed = saved ? JSON.parse(saved) : null;
          if (parsed?.email && parsed.email.trim().toLowerCase() === email) {
            localAccount = {
              id: parsed.id || parsed.uid,
              name: parsed.name,
              email,
              phone: parsed.phone || '',
              role: parsed.role || 'CLIENT',
              avatarUrl: parsed.avatarUrl,
              googleLinked: Boolean(parsed.googleLinked),
              googleUid: parsed.googleUid,
              createdAt: parsed.createdAt,
              updatedAt: parsed.updatedAt,
            };
          }
        } catch {}
        let response = await fetch('/api/auth/send-recovery-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, localAccount }),
        });
        let data = await response.json().catch(() => ({}));
        // Se o Resend não aceitar o remetente ou a entrega, tenta o Gmail OAuth
        // autorizado pelo próprio usuário. A API continua exigindo o código enviado.
        if (!response.ok) {
          const gmailFallback = (window as any).__areavipSendRecoveryWithGmail;
          if (typeof gmailFallback === 'function') {
            const fallback = await gmailFallback(email, true, preOpenedWin, localAccount).catch(() => ({ ok: false, data: {} }));
            if (fallback?.ok) {
              response = { ok: true } as Response;
              data = fallback.data || {};
            }
          }
        } else if (preOpenedWin && !preOpenedWin.closed) {
          try { preOpenedWin.close(); } catch {}
        }
        if (!response.ok && preOpenedWin && !preOpenedWin.closed) {
          try { preOpenedWin.close(); } catch {}
        }
        if (!response.ok) throw new Error(RECOVERY_GENERIC_ERROR);
        setRecoveryStep('code');
        setRecoveryMessage('Código enviado. Confira seu e-mail.');
      } else if (recoveryStep === 'code') {
        const response = await fetch('/api/auth/verify-recovery-code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, code: recoveryCode }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.resetToken) throw new Error(RECOVERY_GENERIC_ERROR);
        setRecoveryToken(data.resetToken);
        setRecoveryStep('password');
        setRecoveryMessage('Código confirmado. Crie uma nova senha.');
      } else {
        if (recoveryPassword.length < 6 || recoveryPassword.length > 128) {
          setRecoveryError('A nova senha deve ter entre 6 e 128 caracteres.');
          return;
        }
        const response = await fetch('/api/auth/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, resetToken: recoveryToken, newPassword: recoveryPassword }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.user) throw new Error(RECOVERY_GENERIC_ERROR);
        openAppWithUser(data.user);
        setRecoveryOpen(false);
      }
    } catch (error: any) {
      setRecoveryError(RECOVERY_GENERIC_ERROR);
    } finally {
      setRecoveryBusy(false);
    }
  };

  const iframeParams = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  iframeParams.set('v', '20261208_v54');
  const iframeSrc = `/mirror/index.html?${iframeParams.toString()}`;

  return (
    <div className={`fixed inset-0 w-full h-full overflow-hidden m-0 p-0 ${theme === 'light' ? 'bg-[#F1F5F9]' : 'bg-[#050505]'}`}>
      {isAuthenticated && (
        <>
          <iframe
            ref={iframeRef}
            src={iframeSrc}
            title="Área VIP | Barbearia & Agendamentos"
            onLoad={handleIframeLoad}
            onError={() => {
              window.setTimeout(() => {
                setIframeLoaded(true);
                sendRestoreSession();
              }, 1200);
            }}
            className="w-full h-full border-none block m-0 p-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; geolocation; camera; microphone"
          />
          {!iframeLoaded && (
            <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#050505] px-6 text-center">
              <div className="flex flex-col items-center gap-4">
                <img src="/logo-app.png" alt="Logo Área VIP" className="h-20 w-20 rounded-full border-2 border-[#D4AF37] object-cover shadow-[0_0_24px_rgba(212,175,55,0.35)]" />
                <p className="text-base font-semibold text-[#F0C83E]">Carregando a Área VIP...</p>
              </div>
            </div>
          )}
        </>
      )}
      {!isAuthenticated && (
        <div className="login-shell fixed inset-0 z-50 overflow-y-auto bg-[#070b17] px-3 py-4 sm:px-6 sm:py-6">
          <div className="mx-auto flex min-h-full w-full max-w-[540px] items-center justify-center">
            <div className="login-card relative w-full rounded-[24px] border border-[#D4AF37]/55 bg-[#151515] px-5 py-6 shadow-2xl shadow-black/60 sm:rounded-[28px] sm:px-8 sm:py-8">
              <div className="mx-auto flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-2 border-[#D4AF37] bg-black shadow-[0_0_22px_rgba(212,175,55,0.3)] sm:h-24 sm:w-24">
                <img src="/logo-app.png" alt="Logo Área VIP Barbearia" className="h-full w-full object-cover" />
              </div>
              <h1 className="login-heading mt-5 text-center text-[clamp(1.5rem,4vw,2.1rem)] font-black uppercase leading-tight tracking-tight text-white sm:mt-6">Área VIP</h1>
              <p className="login-subtitle mx-auto mt-2 max-w-md text-center text-sm font-medium leading-relaxed text-slate-300 sm:mt-3 sm:text-base">Entre com seu e-mail ou telefone e senha</p>

              <div className="mt-5 grid grid-cols-2 rounded-xl border border-[#D4AF37]/40 bg-black p-1 text-xs font-bold sm:mt-6 sm:rounded-2xl sm:text-sm">
                <button type="button" onClick={() => { setLoginMode('enter'); setLoginError(''); }} className={`login-tab flex min-h-11 items-center justify-center rounded-lg px-2 py-2 text-center leading-tight transition sm:rounded-xl sm:px-3 ${loginMode === 'enter' ? 'bg-gradient-to-r from-[#F0C83E] to-[#D4AF37] text-white shadow-lg shadow-amber-900/20' : 'text-slate-400 hover:text-white'}`}>Já tenho conta (Entrar)</button>
                <button type="button" onClick={() => { setLoginMode('create'); setLoginError(''); }} className={`login-tab flex min-h-11 items-center justify-center px-2 py-2 text-center leading-tight transition sm:px-3 ${loginMode === 'create' ? 'rounded-lg bg-gradient-to-r from-[#F0C83E] to-[#D4AF37] text-white shadow-lg shadow-amber-900/20 sm:rounded-xl' : 'text-slate-400 hover:text-white'}`}>Criar Nova Conta</button>
              </div>

              <div className="mt-5 space-y-4 sm:mt-6 sm:space-y-5">
                {loginMode === 'create' && (
                  <label className="block">
                    <span className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-slate-200 sm:mb-2 sm:text-base">
                      <UserRound className="h-4 w-4 text-slate-400 sm:h-5 sm:w-5" /> Nome Completo
                    </span>
                    <input type="text" value={nameLogin ?? ''} onChange={(event) => setNameLogin(event.target.value)} autoComplete="name" placeholder="Seu nome completo" className="login-input h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-black px-4 text-sm text-white outline-none placeholder:text-slate-500 focus:border-[#F0C83E] sm:rounded-2xl sm:px-5 sm:text-base" />
                  </label>
                )}
                <label className="block">
                  <span className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-slate-200 sm:mb-2 sm:text-base">
                    <UserRound className="h-4 w-4 text-slate-400 sm:h-5 sm:w-5" /> {loginMode === 'create' ? 'E-mail' : 'E-mail ou Telefone'}
                  </span>
                  <input type={loginMode === 'create' ? 'email' : 'text'} value={emailLogin ?? ''} onChange={(event) => setEmailLogin(event.target.value)} autoComplete={loginMode === 'create' ? 'email' : 'username'} placeholder={loginMode === 'create' ? 'seu@email.com' : 'seu@email.com ou (27) 99999-9999'} className="login-input h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-black px-4 text-sm text-white outline-none placeholder:text-slate-500 focus:border-[#F0C83E] sm:rounded-2xl sm:px-5 sm:text-base" />
                </label>
                {loginMode === 'create' && (
                  <label className="block">
                    <span className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-slate-200 sm:mb-2 sm:text-base">
                      <UserRound className="h-4 w-4 text-slate-400 sm:h-5 sm:w-5" /> Telefone
                    </span>
                    <input type="tel" value={phoneLogin ?? ''} onChange={(event) => setPhoneLogin(event.target.value)} autoComplete="tel" placeholder="(27) 99999-9999" className="login-input h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-black px-4 text-sm text-white outline-none placeholder:text-slate-500 focus:border-[#F0C83E] sm:rounded-2xl sm:px-5 sm:text-base" />
                  </label>
                )}
                <label className="block">
                  <span className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-slate-200 sm:mb-2 sm:text-base">
                    <span className="flex items-center gap-2"><LockKeyhole className="h-4 w-4 text-slate-400 sm:h-5 sm:w-5" /> Senha</span>
                    <span className="flex items-center gap-1 text-xs text-[#F0C83E] sm:gap-2 sm:text-sm">
                      <button
                        type="button"
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        aria-pressed={showPassword}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setShowPassword((visible) => !visible);
                        }}
                        className="flex min-h-8 items-center gap-1 rounded-md px-1.5 hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-[#F0C83E]"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4 sm:h-5 sm:w-5" /> : <Eye className="h-4 w-4 sm:h-5 sm:w-5" />}
                        {showPassword ? 'Ocultar' : 'Exibir'}
                      </button>
                      <button type="button" onClick={handleForgotPassword} className="ml-1 font-normal hover:text-white sm:ml-2">Esqueceu?</button>
                    </span>
                  </span>
                  <input type={showPassword ? 'text' : 'password'} value={passwordLogin ?? ''} onChange={(event) => setPasswordLogin(event.target.value)} autoComplete={loginMode === 'create' ? 'new-password' : 'current-password'} placeholder="Sua senha" className="login-input h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-black px-4 text-sm text-white outline-none placeholder:text-slate-500 focus:border-[#F0C83E] sm:rounded-2xl sm:px-5 sm:text-base" />
                </label>
              </div>

              <button type="button" onClick={handleEmailLogin} disabled={loginPending} className="login-primary mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F0C83E] to-[#D4AF37] text-base font-black text-white opacity-95 transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60 sm:mt-6 sm:h-14 sm:gap-3 sm:rounded-2xl sm:text-lg">
                {loginMode === 'create' ? 'Criar Conta' : 'Entrar na Conta'} <ArrowRight className="h-5 w-5 sm:h-6 sm:w-6" />
              </button>

              <div className="my-5 flex items-center gap-2 text-center text-xs font-medium text-slate-400 sm:my-6 sm:gap-3 sm:text-sm">
                <span className="h-px flex-1 bg-slate-600" />
                <span className="whitespace-nowrap">OU ACESSE COM</span>
                <span className="h-px flex-1 bg-slate-600" />
              </div>

              <button type="button" onClick={handleGoogleLogin} disabled={loginPending} className="login-google flex h-12 w-full items-center justify-center gap-3 rounded-xl bg-white px-4 text-sm font-bold text-[#202124] shadow-lg transition hover:bg-slate-100 disabled:cursor-wait disabled:opacity-60 sm:h-14 sm:gap-4 sm:rounded-2xl sm:px-5 sm:text-base">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white p-1 shadow-sm sm:h-9 sm:w-9">
                  <img src="/google-g-logo.svg" alt="Google" className="block h-full w-full object-contain" />
                </span>
                {loginPending ? 'Conectando ao Google...' : 'Fazer login'}
              </button>
              {loginError && (
                <p className="mt-5 rounded-2xl bg-red-950/70 px-4 py-3 text-center text-sm font-semibold leading-relaxed text-red-200">
                  {loginError}
                  {loginAttempts > 0 && loginAttempts < MAX_LOGIN_ATTEMPTS && (
                    <span className="mt-1 block text-xs font-medium text-red-200/80">
                      Tentativas restantes: {MAX_LOGIN_ATTEMPTS - loginAttempts}
                    </span>
                  )}
                  {loginAttempts >= MAX_LOGIN_ATTEMPTS && (
                    <span className="mt-1 block text-xs font-medium text-red-200/80">
                      Limite de {MAX_LOGIN_ATTEMPTS} tentativas atingido.
                    </span>
                  )}
                </p>
              )}
            </div>
          </div>
          {recoveryOpen && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/80 px-4 py-6 backdrop-blur-sm">
              <div className="w-full max-w-md rounded-3xl border border-[#D4AF37]/50 bg-[#151515] p-6 text-white shadow-2xl">
                <h2 className="text-xl font-black text-[#F0C83E]">Recuperar senha</h2>
                <p className="mt-2 text-sm text-slate-300">{recoveryStep === 'email' ? 'Enviaremos um código de 6 dígitos para o seu e-mail.' : recoveryStep === 'code' ? 'Digite o código recebido no e-mail.' : 'Defina uma nova senha para sua conta.'}</p>
                <div className="mt-5 space-y-3">
                  {recoveryStep === 'code' && (
                    <div className="flex justify-center gap-2" aria-label="Código de 6 dígitos">
                      {Array.from({ length: 6 }, (_, index) => (
                        <input
                          key={index}
                          ref={(element) => { recoveryCodeRefs.current[index] = element; }}
                          value={recoveryCode[index] || ''}
                          onChange={(event) => handleRecoveryCodeChange(index, event.target.value)}
                          onKeyDown={(event) => handleRecoveryCodeKeyDown(index, event)}
                          onPaste={handleRecoveryCodePaste}
                          inputMode="numeric"
                          autoComplete={index === 0 ? 'one-time-code' : 'off'}
                          maxLength={1}
                          aria-label={`Dígito ${index + 1}`}
                          className="h-12 w-10 rounded-xl border border-[#D4AF37]/35 bg-black text-center text-xl font-black text-white outline-none focus:border-[#F0C83E]"
                        />
                      ))}
                    </div>
                  )}
                  {recoveryStep === 'password' && <input type="password" value={recoveryPassword} onChange={(e) => setRecoveryPassword(e.target.value)} placeholder="Nova senha" className="h-12 w-full rounded-xl border border-[#D4AF37]/35 bg-black px-4 text-white outline-none" />}
                  {recoveryError && <p className="rounded-xl bg-red-950/70 px-3 py-2 text-sm text-red-200">{recoveryError}</p>}
                  {recoveryMessage && <p className="rounded-xl bg-emerald-950/70 px-3 py-2 text-sm text-emerald-200">{recoveryMessage}</p>}
                  <button type="button" onClick={handleRecoverySubmit} disabled={recoveryBusy} className="h-12 w-full rounded-xl bg-gradient-to-r from-[#F0C83E] to-[#D4AF37] font-black text-white disabled:opacity-60">{recoveryBusy ? 'Aguarde...' : recoveryStep === 'email' ? 'Enviar código' : recoveryStep === 'code' ? 'Validar código' : 'Salvar nova senha'}</button>
                  {recoveryStep === 'code' && <button type="button" onClick={() => { setRecoveryStep('email'); setRecoveryCode(''); setRecoveryError(''); setRecoveryMessage(''); }} className="h-10 w-full rounded-xl bg-white/5 text-sm font-semibold text-[#F0C83E]">Solicitar novo código</button>}
                  <button type="button" onClick={() => setRecoveryOpen(false)} className="h-10 w-full rounded-xl bg-white/5 text-sm text-slate-300">Voltar ao login</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
