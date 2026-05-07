import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { apiFetch, clearStoredUserId, getStoredAuthToken, setStoredAuthToken } from "./api";
import type { AuthUser } from "./auth-user";
import { collabWsBase, type CollabIdentity } from "./collab/useYDocCollab";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Collaboration from "@tiptap/extension-collaboration";

type AppRoute = { type: "login" } | { type: "home" } | { type: "doc"; id: string };

type Doc = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

type SectionSummary = {
  id: string;
  ordinal: number;
  title: string | null;
};

function parseRoute(pathname: string): AppRoute | null {
  const path = pathname.replace(/\/$/, "") || "/";
  if (path === "/" || path === "/login") return { type: "login" };
  if (path === "/home") return { type: "home" };
  const docMatch = path.match(/^\/doc\/([^/]+)$/);
  if (docMatch) return { type: "doc", id: docMatch[1] };
  return null;
}

function readShareTokenFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("share");
}

async function fetchMe(): Promise<AuthUser | null> {
  const res = await apiFetch("/v1/auth/me");
  if (!res.ok) return null;
  const data = (await res.json()) as { user?: AuthUser };
  return data.user ?? null;
}

export function App() {
  const route = useMemo(() => parseRoute(window.location.pathname), []);
  const shareToken = useMemo(() => readShareTokenFromUrl(), []);
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    async function boot() {
      const isInviteDoc = route?.type === "doc" && Boolean(shareToken);

      if (isInviteDoc) {
        const me = await fetchMe();
        setUser(me);
        setReady(true);
        if (!route) {
          window.location.replace("/");
        }
        return;
      }

      const me = await fetchMe();
      setUser(me);
      setReady(true);

      if (!route) {
        window.location.replace("/");
        return;
      }
      if (route.type === "login" && me && window.location.pathname !== "/home") {
        window.location.replace("/home");
      }
      if ((route.type === "home" || route.type === "doc") && !me) {
        window.location.replace("/login");
      }
    }
    void boot();
  }, [route, shareToken]);

  if (!ready || !route) return <div className="app-loading">Loading...</div>;

  if (route.type === "login") return <LoginPage />;
  if (route.type === "doc" && shareToken) {
    return <DocumentPage docId={route.id} user={user} shareToken={shareToken} />;
  }
  if (!user) return <div className="app-loading">Redirecting...</div>;
  if (route.type === "home") return <HomePage user={user} />;
  return <DocumentPage docId={route.id} user={user} shareToken={null} />;
}

function LoginPage() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const displayName = String(form.get("name") ?? "").trim();
    setLoading(true);
    setError("");
    try {
      const endpoint = mode === "signup" ? "/v1/auth/register" : "/v1/auth/login";
      const res = await apiFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          ...(mode === "signup" ? { displayName: displayName || null } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; token?: string };
      if (!res.ok) {
        setError(data.error ?? "Authentication failed");
        return;
      }
      if (data.token) setStoredAuthToken(data.token);
      window.location.href = "/home";
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-wrap">
        <h1>Welcome</h1>
        <p>Sign in or create an account.</p>
        <div className="tabs">
          <button className={mode === "signin" ? "active" : ""} onClick={() => setMode("signin")}>
            Sign in
          </button>
          <button className={mode === "signup" ? "active" : ""} onClick={() => setMode("signup")}>
            Sign up
          </button>
        </div>
        <form onSubmit={onSubmit}>
          {mode === "signup" && (
            <>
              <label htmlFor="name">Display name</label>
              <input id="name" name="name" />
            </>
          )}
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required />
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" required minLength={8} />
          <button className="submit" type="submit" disabled={loading}>
            {mode === "signin" ? "Sign in" : "Create account"}
          </button>
          {error && <p className="err">{error}</p>}
        </form>
      </div>
    </main>
  );
}

function HomePage({ user }: { user: AuthUser }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const name = user.display_name?.trim() || user.email;

  async function loadDocs() {
    setLoading(true);
    const res = await apiFetch("/v1/documents");
    const data = (await res.json().catch(() => ({}))) as { documents?: Doc[]; error?: string };
    if (!res.ok) {
      setError(data.error ?? "Could not load documents.");
      setLoading(false);
      return;
    }
    setDocs(data.documents ?? []);
    setLoading(false);
  }

  useEffect(() => {
    void loadDocs();
  }, []);

  async function createBlank() {
    setError("");
    const res = await apiFetch("/v1/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "" }),
    });
    const data = (await res.json().catch(() => ({}))) as { document?: Doc; error?: string };
    if (!res.ok || !data.document) {
      setError(data.error ?? "Could not create document.");
      return;
    }
    window.location.href = `/doc/${data.document.id}`;
  }

  return (
    <div className="home-page">
      <header className="topbar">
        <h2>Docs</h2>
        <div className="user">
          <span>{name}</span>
          <button
            onClick={() => {
              clearStoredUserId();
              window.location.href = "/login";
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      <main>
        <section>
          <h3>Start a new document</h3>
          <button className="blank-card" onClick={createBlank}>
            Blank
          </button>
        </section>
        <section>
          <h3>Recent documents</h3>
          {loading && <p>Loading...</p>}
          {error && <p className="err">{error}</p>}
          <div className="doc-grid">
            {docs.map((doc) => (
              <button key={doc.id} className="doc-card" onClick={() => (window.location.href = `/doc/${doc.id}`)}>
                <strong>{doc.title || "Untitled"}</strong>
                <span>{new Date(doc.updated_at).toLocaleString()}</span>
              </button>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

function DocumentPage({
  docId,
  user,
  shareToken,
}: {
  docId: string;
  user: AuthUser | null;
  shareToken: string | null;
}) {
  const displayName = user?.display_name?.trim() || user?.email || "Guest";
  const [doc, setDoc] = useState<Doc | null>(null);
  const [shareRole, setShareRole] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [titleDraft, setTitleDraft] = useState("Untitled");
  const [savingTitle, setSavingTitle] = useState(false);
  const [titleMessage, setTitleMessage] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteLink, setInviteLink] = useState("");
  const [inviteErr, setInviteErr] = useState("");
  const [inviteAccess, setInviteAccess] = useState<"anyone" | "email">("anyone");
  const [inviteEmail, setInviteEmail] = useState("");
  const [deletingDoc, setDeletingDoc] = useState(false);
  const [persistedRevisionHead, setPersistedRevisionHead] = useState<number | null>(null);
  const [collabReady, setCollabReady] = useState(false);
  const [sections, setSections] = useState<SectionSummary[]>([]);
  const [sectionsLoading, setSectionsLoading] = useState(true);
  const [sectionsErr, setSectionsErr] = useState("");

  const collabIdentity: CollabIdentity = user
    ? { id: user.id, name: displayName }
    : { id: "guest", name: "Guest (invite link)" };

  const authToken = getStoredAuthToken();
  const wsToken = authToken ?? shareToken;

  const onAggregateLive = useCallback((live: boolean) => {
    setCollabReady(live);
  }, []);

  useEffect(() => {
    if (!doc || error) {
      setSections([]);
      setSectionsLoading(false);
      setSectionsErr("");
      return;
    }
    let cancelled = false;
    async function loadSections() {
      setSectionsLoading(true);
      setSectionsErr("");
      const path = shareToken
        ? `/v1/shared/documents/${encodeURIComponent(docId)}/sections?token=${encodeURIComponent(shareToken)}`
        : `/v1/documents/${encodeURIComponent(docId)}/sections`;
      const res = await apiFetch(path);
      const data = (await res.json().catch(() => ({}))) as {
        sections?: SectionSummary[];
        error?: string;
      };
      if (cancelled) return;
      if (!res.ok) {
        setSectionsErr(data.error ?? "Could not load sections.");
        setSections([]);
        setSectionsLoading(false);
        return;
      }
      setSections(data.sections ?? []);
      setSectionsLoading(false);
    }
    void loadSections();
    return () => {
      cancelled = true;
    };
  }, [docId, shareToken, doc, error]);

  const collabEnabled =
    Boolean(doc) &&
    !error &&
    Boolean(wsToken) &&
    !sectionsLoading &&
    sections.length > 0 &&
    !sectionsErr;

  useEffect(() => {
    if (!collabEnabled) {
      setCollabReady(false);
    }
  }, [collabEnabled]);

  useEffect(() => {
    async function loadDoc() {
      if (shareToken) {
        const url = `/v1/shared/documents/${encodeURIComponent(docId)}?token=${encodeURIComponent(shareToken)}`;
        const res = await apiFetch(url);
        const data = (await res.json().catch(() => ({}))) as {
          document?: Doc;
          share_role?: string;
          error?: string;
        };
        if (!res.ok) {
          setError(data.error ?? "Could not load document from invite link.");
          return;
        }
        const loaded = data.document ?? null;
        setDoc(loaded);
        setShareRole(data.share_role ?? null);
        setTitleDraft(loaded?.title?.trim() ? loaded.title : "Untitled");
        return;
      }
      const res = await apiFetch(`/v1/documents/${docId}`);
      const data = (await res.json().catch(() => ({}))) as { document?: Doc; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not load document");
        return;
      }
      const loaded = data.document ?? null;
      setDoc(loaded);
      setShareRole(null);
      setTitleDraft(loaded?.title?.trim() ? loaded.title : "Untitled");
    }
    void loadDoc();
  }, [docId, shareToken]);

  const docMetaReady = doc !== null;
  useEffect(() => {
    if (!user || shareToken) {
      setPersistedRevisionHead(null);
      return;
    }
    if (!docMetaReady) return;
    void (async () => {
      const res = await apiFetch(`/v1/documents/${docId}/content-versions?limit=1&offset=0`);
      const data = (await res.json().catch(() => ({}))) as { latest_revision?: number };
      if (res.ok && typeof data.latest_revision === "number") {
        setPersistedRevisionHead(data.latest_revision);
      }
    })();
  }, [docId, user, shareToken, docMetaReady]);

  async function saveTitle(): Promise<void> {
    if (!user) return;
    const normalized = titleDraft.trim() || "Untitled";
    if (!doc) return;
    if ((doc.title || "Untitled") === normalized) return;

    setSavingTitle(true);
    setTitleMessage("");
    const res = await apiFetch(`/v1/documents/${docId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: normalized }),
    });
    const data = (await res.json().catch(() => ({}))) as { document?: Doc; error?: string };
    if (!res.ok || !data.document) {
      setTitleMessage(data.error ?? "Could not update title");
      setSavingTitle(false);
      return;
    }
    setDoc(data.document);
    setTitleDraft(data.document.title || "Untitled");
    setTitleMessage("Saved");
    setSavingTitle(false);
    window.setTimeout(() => setTitleMessage(""), 1000);
  }

  async function deleteDocument(): Promise<void> {
    if (!user || shareToken || deletingDoc) return;
    const ok = window.confirm("Delete this document? This cannot be undone.");
    if (!ok) return;
    setDeletingDoc(true);
    setTitleMessage("");
    const res = await apiFetch(`/v1/documents/${docId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      window.location.href = "/home";
      return;
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    setTitleMessage(data.error ?? "Could not delete document");
    setDeletingDoc(false);
  }

  async function addSection(): Promise<void> {
    if (!user || shareToken) return;
    setSectionsErr("");
    const res = await apiFetch(`/v1/documents/${encodeURIComponent(docId)}/sections`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "" }),
    });
    const data = (await res.json().catch(() => ({}))) as { section_id?: string; error?: string };
    if (!res.ok) {
      setSectionsErr(data.error ?? "Could not add section.");
      return;
    }
    const res2 = await apiFetch(`/v1/documents/${encodeURIComponent(docId)}/sections`);
    const data2 = (await res2.json().catch(() => ({}))) as { sections?: SectionSummary[] };
    if (res2.ok && data2.sections) {
      setSections(data2.sections);
    } else if (data.section_id) {
      setSections((prev) => [
        ...prev,
        {
          id: data.section_id!,
          ordinal: prev.length,
          title: `Section ${prev.length + 1}`,
        },
      ]);
    }
  }

  async function createInviteLink(): Promise<void> {
    setInviteErr("");
    if (inviteAccess === "email" && !inviteEmail.trim()) {
      setInviteErr("Please enter an email for restricted invite.");
      return;
    }
    const res = await apiFetch(`/v1/documents/${docId}/share-links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: "editor",
        access: inviteAccess,
        invited_email: inviteAccess === "email" ? inviteEmail.trim().toLowerCase() : null,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
    if (!res.ok || !data.token) {
      setInviteErr(data.error ?? "Could not create invite link.");
      return;
    }
    const link = `${window.location.origin}/doc/${docId}?share=${encodeURIComponent(data.token)}`;
    setInviteLink(link);
  }

  function openInvite(): void {
    setInviteLink("");
    setInviteErr("");
    setInviteAccess("anyone");
    setInviteEmail("");
    setInviteOpen(true);
  }

  async function copyInvite(): Promise<void> {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setInviteErr("");
      setTitleMessage("Link copied");
      window.setTimeout(() => setTitleMessage(""), 1500);
    } catch {
      setInviteErr("Could not copy — select the link and copy manually.");
    }
  }

  const isOwnerDocSession = Boolean(user) && !shareToken;
  const titleReadOnly = !isOwnerDocSession;
  const showInvite = isOwnerDocSession;

  return (
    <div className="document-page">
      <header>
        <button type="button" onClick={() => (window.location.href = user ? "/home" : "/login")}>
          {user ? "Back" : "Sign in"}
        </button>
        <input
          className="doc-title-input"
          value={titleDraft}
          readOnly={titleReadOnly}
          aria-readonly={titleReadOnly}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => void saveTitle()}
          onKeyDown={(e) => {
            if (titleReadOnly) return;
            if (e.key === "Enter") {
              e.preventDefault();
              (e.currentTarget as HTMLInputElement).blur();
            }
          }}
          aria-label="Document title"
        />
        <span className="title-save-status">{savingTitle ? "Saving..." : titleMessage}</span>
        {showInvite && (
          <button type="button" className="btn-invite" onClick={openInvite}>
            Invite
          </button>
        )}
        {isOwnerDocSession && (
          <button type="button" className="btn-secondary" onClick={() => void addSection()}>
            Add section
          </button>
        )}
        {isOwnerDocSession && (
          <button type="button" className="btn-secondary" onClick={() => void deleteDocument()} disabled={deletingDoc}>
            {deletingDoc ? "Deleting..." : "Delete"}
          </button>
        )}
        <span className="doc-user-label">
          {displayName}
          {shareToken && shareRole ? ` · ${shareRole}` : ""}
        </span>
      </header>

      {inviteOpen && (
        <div className="invite-overlay" role="dialog" aria-labelledby="invite-title">
          <div className="invite-modal">
            <h3 id="invite-title">Invite collaborators</h3>
            <p>Choose link access: anyone with link, or only one specific email.</p>
            {inviteErr && <p className="err">{inviteErr}</p>}
            {inviteLink ? (
              <>
                <textarea className="invite-link-field" readOnly value={inviteLink} rows={3} />
                <div className="invite-actions">
                  <button type="button" onClick={() => void copyInvite()}>
                    Copy link
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setInviteOpen(false)}>
                    Close
                  </button>
                </div>
              </>
            ) : (
              <>
                <label>
                  Access
                  <select
                    value={inviteAccess}
                    onChange={(e) => setInviteAccess(e.target.value as "anyone" | "email")}
                  >
                    <option value="anyone">Anyone with the link</option>
                    <option value="email">Specific email only</option>
                  </select>
                </label>
                {inviteAccess === "email" && (
                  <label>
                    Invited email
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="name@example.com"
                    />
                  </label>
                )}
                <div className="invite-actions">
                  <button type="button" onClick={() => void createInviteLink()}>
                    Create link
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setInviteOpen(false)}>
                    Close
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <div className="editor-shell">
        <p className="doc-meta">
          Document id: {docId} · Rooms: <code>{collabWsBase()}</code>/<code>{"{docId}/{sectionId}"}</code>
          {user && !shareToken && persistedRevisionHead !== null
            ? ` · persisted revisions: ${persistedRevisionHead}`
            : ""}
          {shareToken ? " · joined via invite" : ""}
          {sectionsLoading ? " · loading sections…" : ""}
          {doc && !error && wsToken && !sectionsLoading && sections.length > 0 && !collabReady ? " · connecting…" : ""}
          {doc && !error && wsToken && collabReady ? " · live" : ""}
        </p>
        {error && <p className="err">{error}</p>}
        {sectionsErr && <p className="err">{sectionsErr}</p>}
        {doc && !error && wsToken && sectionsLoading && <p className="doc-meta">Loading sections…</p>}
        {doc && !error && wsToken && !sectionsLoading && sections.length === 0 && !sectionsErr && (
          <p className="err">No sections for this document.</p>
        )}
        {doc && !error && wsToken && !sectionsLoading && (
          <SectionedCollabDoc
            docId={docId}
            sections={sections}
            wsToken={wsToken}
            shareToken={shareToken}
            identity={collabIdentity}
            enabled={collabEnabled}
            onAggregateLive={onAggregateLive}
          />
        )}
      </div>
    </div>
  );
}

function SectionedCollabDoc({
  docId,
  sections,
  wsToken,
  shareToken,
  identity,
  enabled,
  onAggregateLive,
}: {
  docId: string;
  sections: SectionSummary[];
  wsToken: string;
  shareToken: string | null;
  identity: CollabIdentity;
  enabled: boolean;
  onAggregateLive: (live: boolean) => void;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const liveCount = useRef(0);

  const bump = useCallback(
    (d: number) => {
      liveCount.current = Math.max(0, liveCount.current + d);
      onAggregateLive(liveCount.current > 0);
    },
    [onAggregateLive],
  );

  useEffect(() => {
    liveCount.current = 0;
    onAggregateLive(false);
  }, [sections, onAggregateLive]);

  const virtualizer = useVirtualizer({
    count: sections.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 300,
    overscan: 1,
  });

  if (!enabled || sections.length === 0) {
    return (
      <div className="doc-body rich-doc-body is-disabled">
        {sections.length === 0 ? "No sections." : "Connecting to live session…"}
      </div>
    );
  }

  return (
    <div ref={parentRef} className="sections-virtual-host">
      <div className="sections-virtual-inner" style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {virtualizer.getVirtualItems().map((vi) => {
          const s = sections[vi.index];
          return (
            <div
              key={s.id}
              className="doc-section-row"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${vi.start}px)`,
              }}
              ref={virtualizer.measureElement}
              data-index={vi.index}
            >
              <div className="doc-section-card">
                <h4 className="doc-section-title">{s.title?.trim() || `Section ${vi.index + 1}`}</h4>
                <SectionCollabEditor
                  roomName={`${docId}/${s.id}`}
                  wsToken={wsToken}
                  shareToken={shareToken}
                  identity={identity}
                  enabled={enabled}
                  onLiveDelta={bump}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SectionCollabEditor({
  enabled,
  roomName,
  wsToken,
  shareToken,
  identity,
  onLiveDelta,
}: {
  enabled: boolean;
  roomName: string;
  wsToken: string;
  shareToken: string | null;
  identity: CollabIdentity;
  onLiveDelta: (d: number) => void;
}) {
  const ydoc = useMemo(() => new Y.Doc(), [roomName, wsToken, shareToken]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let connected = false;
    const params: Record<string, string> = { token: wsToken };
    if (shareToken) {
      params.share = shareToken;
    }
    const provider = new WebsocketProvider(collabWsBase(), roomName, ydoc, { params });
    provider.awareness.setLocalStateField("user", {
      id: identity.id,
      name: identity.name,
    });

    const onStatus = (event: { status: "connected" | "connecting" | "disconnected" }) => {
      const live = event.status === "connected";
      if (live && !connected) {
        connected = true;
        onLiveDelta(1);
      } else if (!live && connected) {
        connected = false;
        onLiveDelta(-1);
      }
    };
    provider.on("status", onStatus);
    onStatus({ status: provider.wsconnected ? "connected" : "connecting" });

    return () => {
      provider.off("status", onStatus);
      if (connected) {
        onLiveDelta(-1);
      }
      provider.destroy();
      ydoc.destroy();
    };
  }, [enabled, roomName, wsToken, shareToken, identity.id, identity.name, ydoc, onLiveDelta]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ undoRedo: false }),
      Collaboration.configure({
        document: ydoc,
      }),
    ],
    editable: enabled,
    editorProps: {
      attributes: {
        class: "doc-body rich-doc-body section-editor-body",
      },
    },
    immediatelyRender: false,
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(enabled);
  }, [editor, enabled]);

  if (!enabled) {
    return <div className="section-editor-body is-disabled">…</div>;
  }
  if (!editor) {
    return <div className="section-editor-body is-disabled">Loading editor…</div>;
  }
  return (
    <>
      <div className="rt-toolbar">
        <button
          type="button"
          className={editor.isActive("bold") ? "active" : ""}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          Bold
        </button>
        <button
          type="button"
          className={editor.isActive("italic") ? "active" : ""}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          Italic
        </button>
        <button
          type="button"
          className={editor.isActive("heading", { level: 1 }) ? "active" : ""}
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        >
          H1
        </button>
        <button
          type="button"
          className={editor.isActive("bulletList") ? "active" : ""}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          Bullet List
        </button>
      </div>
      <EditorContent editor={editor} />
    </>
  );
}
