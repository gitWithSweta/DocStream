const LS_TOKEN_KEY = "docs_clone_token";
const LS_USER_KEY = "docs_clone_user_id";

export function getStoredAuthToken(): string | null {
  return localStorage.getItem(LS_TOKEN_KEY);
}

export function setStoredAuthToken(token: string): void {
  localStorage.setItem(LS_TOKEN_KEY, token);
}

export function clearStoredUserId(): void {
  localStorage.removeItem(LS_USER_KEY);
  localStorage.removeItem(LS_TOKEN_KEY);
}

export function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  const token = getStoredAuthToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(input, { credentials: "include", ...init, headers });
}
