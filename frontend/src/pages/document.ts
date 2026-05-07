import type { AuthUser } from "../auth-user.js";
import { getStoredAuthToken } from "../api.js";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";

const DOC_META_KEY = "docs_clone_doc_meta";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function readTitleForId(docId: string): string {
  try {
    const raw = sessionStorage.getItem(DOC_META_KEY);
    if (!raw) return "Untitled document";
    const map = JSON.parse(raw) as Record<string, string>;
    const t = map[docId];
    return t && t.trim() ? t : "Untitled document";
  } catch {
    return "Untitled document";
  }
}

function collabWsBase(): string {
  const fromEnv = import.meta.env.VITE_COLLAB_WS as string | undefined;
  if (fromEnv?.trim()) {
    return fromEnv.replace(/\/$/, "");
  }
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  return `${protocol}://${window.location.hostname}:1234`;
}

function applyStringDelta(ytext: Y.Text, prev: string, next: string): void {
  let i = 0;
  const minLen = Math.min(prev.length, next.length);
  while (i < minLen && prev.charCodeAt(i) === next.charCodeAt(i)) {
    i++;
  }
  let j = 0;
  while (
    j < prev.length - i &&
    j < next.length - i &&
    prev.charCodeAt(prev.length - 1 - j) === next.charCodeAt(next.length - 1 - j)
  ) {
    j++;
  }
  const delLen = prev.length - i - j;
  const insert = next.slice(i, next.length - j);
  if (delLen > 0) ytext.delete(i, delLen);
  if (insert.length > 0) ytext.insert(i, insert);
}

export function mountDocument(user: AuthUser, docId: string): void {
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) throw new Error("#app missing");

  const name = user.display_name?.trim() || user.email;
  const initial = name.charAt(0).toUpperCase();
  const title = readTitleForId(docId);

  app.innerHTML = `
    <style>
      .de { min-height: 100vh; background: #f8f9fa; font-family: Roboto, system-ui, sans-serif; color: #202124; }
      .de-bar {
        display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 8px 0 4px;
        background: #fff; border-bottom: 1px solid #dadce0;
      }
      .de-back {
        width: 40px; height: 40px; border: none; border-radius: 50%; background: transparent; cursor: pointer;
        display: flex; align-items: center; justify-content: center; color: #5f6368;
      }
      .de-back:hover { background: #f1f3f4; }
      .de-title-wrap { flex: 1; min-width: 0; }
      .de-title {
        font-size: 18px; font-weight: 400; border: none; width: 100%; max-width: 560px;
        padding: 4px 8px; margin: 0; border-radius: 4px; background: transparent;
      }
      .de-title:hover, .de-title:focus { background: #f1f3f4; outline: none; }
      .de-user { display: flex; align-items: center; gap: 8px; }
      .de-avatar {
        width: 32px; height: 32px; border-radius: 50%; background: #1a73e8; color: #fff;
        display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 500;
      }
      .de-toolbar {
        height: 40px; background: #edf2fa; border-bottom: 1px solid #dadce0;
        display: flex; align-items: center; padding: 0 16px; gap: 8px; font-size: 13px; color: #5f6368;
      }
      .de-sheet-wrap { padding: 24px 24px 48px; display: flex; justify-content: center; }
      .de-sheet {
        width: 100%; max-width: 816px; min-height: 1056px; background: #fff;
        box-shadow: 0 1px 3px 1px rgba(60,64,67,.15); padding: 72px 96px 96px;
        box-sizing: border-box; border: 1px solid #dadce0;
      }
      .de-placeholder { color: #80868b; font-size: 14px; line-height: 1.6; margin: 0; }
      .de-status { font-size: 12px; color: #5f6368; margin-right: 12px; }
      .de-status.live { color: #188038; }
      .de-body {
        width: 100%;
        min-height: 800px;
        border: none;
        resize: none;
        font: 16px/1.7 "Google Sans Text", Roboto, system-ui, sans-serif;
        color: #202124;
        outline: none;
      }
    </style>
    <div class="de">
      <header class="de-bar">
        <button type="button" class="de-back" id="de-back" aria-label="Back to documents">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>
        </button>
        <div class="de-title-wrap">
          <input class="de-title" type="text" value="${escapeHtml(title)}" readonly aria-readonly="true" />
        </div>
        <div class="de-user">
          <span class="de-status" id="de-status">Connecting…</span>
          <div class="de-avatar" aria-hidden="true">${escapeHtml(initial)}</div>
        </div>
      </header>
      <div class="de-toolbar">File · Edit · View · Insert · Format · Tools</div>
      <div class="de-sheet-wrap">
        <article class="de-sheet">
          <textarea id="de-body" class="de-body" aria-label="Document editor" placeholder="Start typing…"></textarea>
        </article>
      </div>
    </div>
  `;

  document.getElementById("de-back")?.addEventListener("click", () => {
    location.href = "/home";
  });

  const statusEl = app.querySelector<HTMLSpanElement>("#de-status");
  const bodyEl = app.querySelector<HTMLTextAreaElement>("#de-body");
  if (!statusEl || !bodyEl) return;

  const wsToken = new URLSearchParams(window.location.search).get("token") || getStoredAuthToken();
  if (!wsToken) {
    statusEl.textContent = "No auth token";
    return;
  }

  const ydoc = new Y.Doc();
  const ytext = ydoc.getText("body");
  const provider = new WebsocketProvider(collabWsBase(), docId, ydoc, {
    params: { token: wsToken },
  });

  let previous = "";
  const onYText = (): void => {
    const value = ytext.toString();
    if (bodyEl.value !== value) {
      bodyEl.value = value;
    }
    previous = value;
  };
  ytext.observe(onYText);

  const onInput = (): void => {
    const next = bodyEl.value;
    ydoc.transact(() => applyStringDelta(ytext, previous, next));
    previous = ytext.toString();
  };

  const setStatus = (text: string, isLive: boolean): void => {
    statusEl.textContent = text;
    statusEl.classList.toggle("live", isLive);
  };

  setStatus("Connecting…", false);
  bodyEl.value = ytext.toString();
  previous = bodyEl.value;
  bodyEl.addEventListener("input", onInput);

  provider.on("status", (ev: { status: "connected" | "disconnected" | "connecting" }) => {
    if (ev.status === "connected") setStatus("Live", true);
    if (ev.status === "connecting") setStatus("Connecting…", false);
    if (ev.status === "disconnected") setStatus("Offline", false);
  });

  if (provider.wsconnected) {
    setStatus("Live", true);
  }

  window.addEventListener(
    "beforeunload",
    () => {
      bodyEl.removeEventListener("input", onInput);
      ytext.unobserve(onYText);
      provider.destroy();
      ydoc.destroy();
    },
    { once: true },
  );
}
