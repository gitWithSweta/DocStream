import { apiFetch, clearStoredUserId } from "../api.js";
import type { AuthUser } from "../auth-user.js";

const DOC_META_KEY = "docs_clone_doc_meta";

type DocJson = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatRelative(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const diff = Date.now() - t;
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day} day${day === 1 ? "" : "s"} ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function saveDocMeta(docs: DocJson[]): void {
  const map: Record<string, string> = {};
  for (const d of docs) {
    map[d.id] = d.title;
  }
  sessionStorage.setItem(DOC_META_KEY, JSON.stringify(map));
}

export function mountHome(user: AuthUser): void {
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) throw new Error("#app missing");

  const name = user.display_name?.trim() || user.email;
  const initial = name.charAt(0).toUpperCase();

  app.innerHTML = `
    <style>
      .gd { min-height: 100vh; background: #f8f9fa; font-family: Roboto, system-ui, sans-serif; color: #202124; }
      .gd-top {
        display: flex; align-items: center; gap: 1rem;
        height: 64px; padding: 0 24px; background: #fff;
        border-bottom: 1px solid #dadce0;
      }
      .gd-brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: inherit; }
      .gd-brand span { font-size: 22px; font-weight: 400; letter-spacing: -0.5px; }
      .gd-search {
        flex: 1; max-width: 720px; margin: 0 auto;
      }
      .gd-search input {
        width: 100%; height: 48px; border-radius: 24px; border: 1px solid transparent;
        background: #f1f3f4; padding: 0 20px; font-size: 15px; outline: none;
        box-sizing: border-box;
      }
      .gd-search input:focus { background: #fff; border-color: #dadce0; box-shadow: 0 1px 1px rgba(0,0,0,.08); }
      .gd-user { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
      .gd-avatar {
        width: 36px; height: 36px; border-radius: 50%; background: #1a73e8; color: #fff;
        display: flex; align-items: center; justify-content: center; font-size: 15px; font-weight: 500;
      }
      .gd-user a { color: #1a73e8; text-decoration: none; font-size: 14px; }
      .gd-user a:hover { text-decoration: underline; }
      .gd-main { max-width: 1200px; margin: 0 auto; padding: 32px 24px 48px; }
      .gd-section-title { font-size: 15px; font-weight: 500; margin: 0 0 16px; color: #202124; }
      .gd-templates { display: flex; flex-wrap: wrap; gap: 20px; margin-bottom: 40px; }
      .gd-tpl-wrap { display: flex; flex-direction: column; align-items: center; gap: 10px; }
      .gd-tpl-card {
        width: 152px; height: 192px; border-radius: 4px; border: 1px solid #dadce0;
        background: #fff; cursor: pointer; transition: box-shadow .15s, border-color .15s;
        display: flex; flex-direction: column; overflow: hidden;
      }
      .gd-tpl-card:hover { box-shadow: 0 1px 6px rgba(32,33,36,.28); border-color: #dadce0; }
      .gd-tpl-card:focus-visible { outline: 2px solid #1a73e8; outline-offset: 2px; }
      .gd-tpl-inner { flex: 1; margin: 12px; background: #fff; border: 1px solid #e8eaed; border-radius: 2px; position: relative; }
      .gd-tpl-inner::after {
        content: ""; position: absolute; left: 12px; right: 12px; top: 28px; height: 2px;
        background: linear-gradient(90deg, #1a73e8 0 28%, #e8eaed 28% 100%);
      }
      .gd-tpl-label { font-size: 14px; color: #202124; }
      .gd-banner { display: none; padding: 12px 16px; border-radius: 8px; margin-bottom: 20px; font-size: 14px; }
      .gd-banner.err { display: block; background: #fce8e6; color: #c5221f; }
      .gd-doc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 20px; }
      .gd-doc-card {
        background: #fff; border: 1px solid #dadce0; border-radius: 4px; overflow: hidden;
        cursor: pointer; text-align: left; padding: 0; font: inherit; color: inherit;
        transition: box-shadow .15s;
      }
      .gd-doc-card:hover { box-shadow: 0 1px 6px rgba(32,33,36,.28); }
      .gd-doc-thumb { height: 120px; background: linear-gradient(180deg, #e8f0fe 0%, #fff 45%); border-bottom: 1px solid #e8eaed; }
      .gd-doc-body { padding: 14px 16px 16px; }
      .gd-doc-title { font-size: 14px; font-weight: 500; margin: 0 0 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .gd-doc-meta { font-size: 12px; color: #5f6368; margin: 0; }
      .gd-empty { color: #5f6368; font-size: 14px; padding: 24px 0; }
      .gd-loading { color: #5f6368; font-size: 14px; }
    </style>
    <div class="gd">
      <header class="gd-top">
        <a class="gd-brand" href="/home" id="gd-logo">
          <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
            <path fill="#1a73e8" d="M24 4h10v10H24V4z"/>
            <path fill="#188038" d="M14 14h10v10H14V14z"/>
            <path fill="#f9ab00" d="M24 14h10v10H24V14z"/>
            <path fill="#ea4335" d="M14 4h10v10H14V4z"/>
          </svg>
          <span>Docs</span>
        </a>
        <div class="gd-search"><input type="search" placeholder="Search" disabled aria-disabled="true" /></div>
        <div class="gd-user">
          <span style="font-size:14px;color:#5f6368;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(
            name,
          )}">${escapeHtml(name)}</span>
          <div class="gd-avatar" aria-hidden="true">${escapeHtml(initial)}</div>
          <a href="#" id="signout">Sign out</a>
        </div>
      </header>
      <main class="gd-main">
        <div id="banner" class="gd-banner" role="alert"></div>
        <h2 class="gd-section-title">Start a new document</h2>
        <div class="gd-templates">
          <div class="gd-tpl-wrap">
            <button type="button" class="gd-tpl-card" id="create-blank" aria-label="Create blank document">
              <div class="gd-tpl-inner"></div>
            </button>
            <span class="gd-tpl-label">Blank</span>
          </div>
        </div>
        <h2 class="gd-section-title">Recent documents</h2>
        <div id="doc-list" class="gd-loading">Loading…</div>
      </main>
    </div>
  `;

  document.getElementById("signout")?.addEventListener("click", (e) => {
    e.preventDefault();
    clearStoredUserId();
    location.href = "/login";
  });

  const banner = app.querySelector<HTMLDivElement>("#banner")!;
  const docList = app.querySelector<HTMLDivElement>("#doc-list")!;

  async function loadDocuments(): Promise<void> {
    docList.className = "gd-loading";
    docList.textContent = "Loading…";
    try {
      const res = await apiFetch("/v1/documents");
      const data = (await res.json()) as { documents?: DocJson[] };
      if (!res.ok) {
        docList.className = "gd-empty";
        docList.textContent = "Could not load documents.";
        return;
      }
      const docs = data.documents ?? [];
      saveDocMeta(docs);
      renderDocGrid(docList, docs);
    } catch {
      docList.className = "gd-empty";
      docList.textContent = "Could not load documents.";
    }
  }

  document.getElementById("create-blank")?.addEventListener("click", async () => {
    banner.classList.remove("err");
    banner.style.display = "none";
    try {
      const res = await apiFetch("/v1/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "" }),
      });
      const data = (await res.json()) as { document?: DocJson; error?: string };
      if (!res.ok) {
        banner.textContent = data.error ?? "Could not create document.";
        banner.classList.add("err");
        banner.style.display = "block";
        return;
      }
      const doc = data.document;
      if (doc?.id) {
        const raw = sessionStorage.getItem(DOC_META_KEY);
        const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
        map[doc.id] = doc.title;
        sessionStorage.setItem(DOC_META_KEY, JSON.stringify(map));
        location.href = `/doc/${doc.id}`;
        return;
      }
      banner.textContent = "Unexpected response from server.";
      banner.classList.add("err");
      banner.style.display = "block";
    } catch {
      banner.textContent = "Network error. Try again.";
      banner.classList.add("err");
      banner.style.display = "block";
    }
  });

  void loadDocuments();
}

function renderDocGrid(container: HTMLDivElement, docs: DocJson[]): void {
  if (docs.length === 0) {
    container.className = "gd-empty";
    container.textContent = "No documents yet. Create a blank document above.";
    return;
  }
  container.className = "gd-doc-grid";
  container.innerHTML = docs
    .map(
      (d) => `
    <button type="button" class="gd-doc-card" data-doc-id="${escapeHtml(d.id)}">
      <div class="gd-doc-thumb"></div>
      <div class="gd-doc-body">
        <p class="gd-doc-title">${escapeHtml(d.title || "Untitled")}</p>
        <p class="gd-doc-meta">Opened ${escapeHtml(formatRelative(d.updated_at))}</p>
      </div>
    </button>`,
    )
    .join("");

  container.querySelectorAll<HTMLButtonElement>(".gd-doc-card").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.docId;
      if (id) location.href = `/doc/${id}`;
    });
  });
}
