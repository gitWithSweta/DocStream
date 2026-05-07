import { apiFetch } from "./api.js";
import type { AuthUser } from "./auth-user.js";
import { mountDocument } from "./pages/document.js";
import { mountHome } from "./pages/home.js";
import { mountLogin } from "./pages/login.js";

function normalizePath(pathname: string): string {
  const p = pathname.replace(/\/$/, "") || "/";
  return p;
}

async function fetchMe(): Promise<AuthUser | null> {
  const res = await apiFetch("/v1/auth/me");
  if (!res.ok) {
    return null;
  }
  const data = (await res.json()) as { user?: AuthUser };
  return data.user ?? null;
}

async function boot(): Promise<void> {
  const path = normalizePath(window.location.pathname);

  if (path === "/login") {
    const user = await fetchMe();
    if (user) {
      location.replace("/home");
      return;
    }
    mountLogin();
    return;
  }

  if (path === "/home") {
    const user = await fetchMe();
    if (!user) {
      location.replace("/login");
      return;
    }
    mountHome(user);
    return;
  }

  const docMatch = path.match(/^\/doc\/([^/]+)$/);
  if (docMatch) {
    const docId = docMatch[1];
    const user = await fetchMe();
    if (!user) {
      location.replace("/login");
      return;
    }
    mountDocument(user, docId);
    return;
  }

  if (path === "/") {
    const user = await fetchMe();
    location.replace(user ? "/home" : "/login");
    return;
  }

  location.replace("/");
}

boot().catch((err) => {
  const app = document.querySelector("#app");
  if (app) {
    app.textContent = String(err);
  }
});
