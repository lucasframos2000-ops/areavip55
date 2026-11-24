import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  browserPopupRedirectResolver,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import previewFirebaseConfig from '../../firebase-applet-config.json';

// Usa o projeto oficial Área VIP Barbearia fornecido pelo usuário, que possui
// a configuração do Firebase Authentication/Google Sign-In para Preview e produção.
const firebaseConfig = previewFirebaseConfig;

export const app = initializeApp(firebaseConfig);
const configuredDatabaseId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;

export const db = configuredDatabaseId ? getFirestore(app, configuredDatabaseId) : getFirestore(app);
export const auth = getAuth(app);
export let analytics: ReturnType<typeof getAnalytics> | null = null;

if (typeof window !== 'undefined' && (firebaseConfig as { measurementId?: string }).measurementId) {
  isAnalyticsSupported()
    .then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {});
}

// Pre-aquece o iframe oculto do Firebase Auth no carregamento para evitar perda de gesto no clique
if (typeof window !== 'undefined') {
  try {
    (browserPopupRedirectResolver as any)?._initialize?.(auth)?.catch?.(() => {});
  } catch {}
}

export const googleLoginProvider = new GoogleAuthProvider();
googleLoginProvider.addScope('email');
googleLoginProvider.addScope('profile');
googleLoginProvider.setCustomParameters({ prompt: 'select_account' });

export const googleProvider = new GoogleAuthProvider();

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/userinfo.email',
];

for (const scope of GMAIL_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({ prompt: 'select_account' });

let isSigningIn = false;
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

function openFallbackPopupSync(): Window | null {
  if (typeof window === 'undefined') return null;
  const width = 500;
  const height = 640;
  const left = Math.max(Math.floor((window.screen.availWidth - width) / 2), 0);
  const top = Math.max(Math.floor((window.screen.availHeight - height) / 2), 0);
  const features = `location=yes,resizable=yes,statusbar=yes,toolbar=no,scrollbars=yes,width=${width},height=${height},top=${top},left=${left}`;
  const win = window.open('about:blank', 'areavip_google_auth_' + Date.now(), features);
  if (win) {
    try {
      if (win.document && win.document.body) {
        win.document.title = 'Área VIP Barbearia — Autenticação Google';
        win.document.body.style.cssText = 'margin:0;background:#050505;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center';
        win.document.body.innerHTML = '<div><p style="color:#D4AF37;font-weight:700;margin:0 0 6px">Área VIP Barbearia</p><small style="color:#94a3b8">Conectando com sua conta Google...</small></div>';
      }
    } catch {}
  }
  return win;
}

async function signInWithPreopenedPopup(provider: GoogleAuthProvider, preOpenedWin?: Window | null) {
  // No login principal, deixe o Firebase abrir e controlar o popup oficial
  // diretamente dentro do gesto do clique. O about:blank manual pode travar
  // o handshake OAuth e deixar a interface em "Conectando ao Google...".
  if (!preOpenedWin) {
    return signInWithPopup(auth, provider, browserPopupRedirectResolver);
  }

  const win = preOpenedWin ?? openFallbackPopupSync();
  if (!win) {
    throw Object.assign(new Error('Popup bloqueado pelo navegador.'), { code: 'auth/popup-blocked' });
  }
  if (win.closed) {
    throw Object.assign(new Error('Janela fechada pelo usuário.'), { code: 'auth/popup-closed-by-user' });
  }

  const originalOpen = window.open;
  let handedOff = false;

  window.open = ((url?: string | URL, target?: string, features?: string) => {
    if (!handedOff) {
      handedOff = true;
      window.open = originalOpen;
      if (win.closed) return null;
      try {
        if (target) win.name = target;
      } catch {}
      if (url) {
        const targetUrl = String(url);
        try {
          win.location.href = targetUrl;
        } catch {
          win.location.replace(targetUrl);
        }
      }
      try {
        win.focus();
      } catch {}
      return win;
    }
    return originalOpen.call(window, url as any, target, features);
  }) as typeof window.open;

  try {
    return await signInWithPopup(auth, provider, browserPopupRedirectResolver);
  } finally {
    window.open = originalOpen;
    if (!handedOff && !win.closed) {
      try {
        win.close();
      } catch {}
    }
  }
}

export const checkGoogleRedirectResult = async (): Promise<{
  user: User;
  accessToken: string | null;
} | { error: string } | null> => {
  if (typeof window === 'undefined') return null;
  try {
    const result = await getRedirectResult(auth, browserPopupRedirectResolver);
    if (!result) return null;
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
    }
    return { user: result.user, accessToken: credential?.accessToken || null };
  } catch (error: any) {
    return { error: formatGoogleAuthError(error) };
  }
};

export const googleSignInForLogin = async (
  preOpenedWin?: Window | null
): Promise<{ user: User; accessToken: string | null }> => {
  try {
    isSigningIn = true;
    try {
      const result = await signInWithPreopenedPopup(googleLoginProvider, preOpenedWin);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        cachedAccessToken = credential.accessToken;
      }
      return { user: result.user, accessToken: credential?.accessToken || null };
    } catch (popupErr: any) {
      const code = popupErr?.code || '';
      const shouldFallbackToRedirect =
        code === 'auth/popup-blocked' ||
          code === 'auth/web-storage-unsupported' ||
          code === 'auth/operation-not-supported-in-this-environment';

      if (shouldFallbackToRedirect) {
        if (preOpenedWin && !preOpenedWin.closed) {
          try { preOpenedWin.close(); } catch {}
        }
        await signInWithRedirect(auth, googleLoginProvider, browserPopupRedirectResolver);
        throw Object.assign(new Error('Redirecionando para login oficial do Google...'), {
          code: 'auth/redirect-started',
        });
      }
      throw popupErr;
    }
  } finally {
    isSigningIn = false;
  }
};

export const googleSignIn = async (
  preOpenedWin?: Window | null
): Promise<{ user: User; accessToken: string }> => {
  try {
    isSigningIn = true;
    const result = await signInWithPreopenedPopup(googleProvider, preOpenedWin);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Não foi possível obter a autorização do Gmail.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const formatGoogleAuthError = (err: any): string => {
  const code = err?.code || '';
  switch (code) {
    case 'auth/redirect-started':
      return 'Redirecionando para a autenticação segura do Google...';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela de login do Google. Libere os pop-ups na barra de endereço para este site e tente novamente.';
    case 'auth/popup-closed-by-user':
      return 'A janela de login do Google foi fechada antes de concluir a autenticação.';
    case 'auth/cancelled-popup-request':
      return 'Já existe uma janela do Google aberta. Conclua o login na janela aberta ou tente novamente.';
    case 'auth/unauthorized-domain':
      return `Este domínio (${typeof window !== 'undefined' ? window.location.hostname : ''}) não está autorizado no Firebase Authentication do projeto "${firebaseConfig.projectId}". Adicione-o em Authentication -> Settings -> Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'O login com Google não está habilitado no Firebase Authentication deste projeto.';
    case 'auth/configuration-not-found':
      return 'O Firebase Authentication ainda não foi ativado neste projeto. Ative Authentication -> Sign-in method -> Google no Firebase Console.';
    case 'auth/web-storage-unsupported':
      return 'Seu navegador bloqueou cookies/armazenamento de terceiros necessários para o login Google. Libere cookies para este site e tente novamente.';
    case 'auth/account-exists-with-different-credential':
      return 'Já existe uma conta com este e-mail vinculada a outro método de acesso.';
    case 'auth/network-request-failed':
      return 'Falha de conexão com os servidores do Google. Verifique sua internet e tente novamente.';
    case 'auth/internal-error':
      return 'Erro interno ao abrir a autenticação do Google. Recarregue a página e tente novamente.';
    default:
      return err?.message || 'Não foi possível conectar com sua conta Google.';
  }
};

export const getAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const clearGoogleAuth = async () => {
  cachedAccessToken = null;
  try {
    await signOut(auth);
  } catch {}
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map((provider) => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Connection validation as specified in SKILL.md
export async function validateFirestoreConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Please check your Firebase configuration or network status.');
    }
  }
}

export { signInWithPopup, signOut };
