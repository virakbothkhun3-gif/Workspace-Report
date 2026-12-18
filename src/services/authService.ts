import type { AuthRole, AuthUser } from '../../shared/authCrypto';

export type AuthProviderKind = 'cloudflare_kv' | 'local_server' | 'unconfigured';

export interface AuthSessionResponse {
  authenticated: boolean;
  user: AuthUser | null;
  token?: string;
  provider: AuthProviderKind;
  kvConfigured: boolean;
}

export interface AuthSuccessResponse {
  user: AuthUser;
  token: string;
  provider: AuthProviderKind;
  kvConfigured: boolean;
}

// Keep the Bearer session token strictly in memory (never in localStorage/sessionStorage).
let memorySessionToken: string | null = null;

export function setMemoryAuthToken(token: string | null): void {
  memorySessionToken = token && token.trim() ? token.trim() : null;
}

export function getMemoryAuthToken(): string | null {
  return memorySessionToken;
}

export function getAuthHeaders(includeJsonContentType = false): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (memorySessionToken) {
    headers.Authorization = `Bearer ${memorySessionToken}`;
  }
  return headers;
}

export async function fetchAuthSession(): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/session', {
    method: 'GET',
    credentials: 'same-origin',
    headers: getAuthHeaders(false),
  });
  if (!res.ok) {
    return {
      authenticated: false,
      user: null,
      provider: 'unconfigured',
      kvConfigured: false,
    };
  }
  const data = (await res.json()) as AuthSessionResponse;
  if (data.authenticated && data.token) {
    setMemoryAuthToken(data.token);
  }
  return data;
}

export async function signInAccount(
  username: string,
  password: string
): Promise<AuthSuccessResponse> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: getAuthHeaders(true),
    body: JSON.stringify({ username, password }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AuthSuccessResponse> & {
    error?: string;
  };
  if (!res.ok || !data.user || !data.token) {
    throw new Error(data.error || 'Unable to sign in. Please check your credentials.');
  }
  setMemoryAuthToken(data.token);
  return data as AuthSuccessResponse;
}

export async function createAccount(
  name: string,
  username: string,
  password: string
): Promise<AuthSuccessResponse> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: getAuthHeaders(true),
    body: JSON.stringify({ name, username, password }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AuthSuccessResponse> & {
    error?: string;
  };
  if (!res.ok || !data.user || !data.token) {
    throw new Error(data.error || 'Unable to create account.');
  }
  setMemoryAuthToken(data.token);
  return data as AuthSuccessResponse;
}

export async function signOutAccount(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAuthHeaders(true),
      body: JSON.stringify({}),
    });
  } finally {
    setMemoryAuthToken(null);
  }
}

export async function fetchManagedUsers(): Promise<AuthUser[]> {
  const res = await fetch('/api/auth/users', {
    method: 'GET',
    credentials: 'same-origin',
    headers: getAuthHeaders(false),
  });
  const data = (await res.json().catch(() => ({}))) as {
    users?: AuthUser[];
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.users)) {
    throw new Error(data.error || 'Unable to load workspace users.');
  }
  return data.users;
}

export async function updateUserRole(
  username: string,
  role: AuthRole
): Promise<AuthUser> {
  const res = await fetch(
    `/api/auth/users/${encodeURIComponent(username)}/role`,
    {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ role }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    user?: AuthUser;
    error?: string;
  };
  if (!res.ok || !data.user) {
    throw new Error(data.error || 'Unable to update user role.');
  }
  return data.user;
}
