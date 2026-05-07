import http from "http";
import crypto from "crypto";
import { createRequire } from "module";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import pg from "pg";

/** Load `bin/utils.cjs` by path so hoisted `y-websocket@3` at repo root (no bin export) cannot break collab. */
const require = createRequire(import.meta.url);
const Y = require("yjs");
const ywsUtilsPath = join(dirname(fileURLToPath(import.meta.url)), "node_modules", "y-websocket", "bin", "utils.cjs");
const ywsUtils = require(ywsUtilsPath);
const { setupWSConnection, setPersistence, docs: ywsDocs } = ywsUtils;

const JWT_SECRET =
  process.env.JWT_SECRET ?? "replace-this-dev-secret-with-a-long-random-string";
const HOST = process.env.HOST ?? "0.0.0.0";
const PORT = Number.parseInt(process.env.PORT ?? "1234", 10);

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://postgres:postgres@localhost:5432/docs";

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const DEBUG_COLLAB = process.env.DEBUG_COLLAB === "1";

/** Room name: `<docUuid>/<sectionUuid>` (WebSocket path, no leading slash). */
const UUID_RE =
  "[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const ROOM_RE = new RegExp(`^(${UUID_RE})/(${UUID_RE})$`, "i");

function parseRoomName(docName) {
  const m = ROOM_RE.exec(docName ?? "");
  if (!m) return null;
  return { docId: m[1], sectionId: m[2] };
}

function shortDoc(id) {
  if (!id) return "unknown";
  return id.length <= 8 ? id : `${id.slice(0, 8)}...`;
}

function debugLog(event, fields = {}) {
  if (!DEBUG_COLLAB) return;
  const payload = { ts: new Date().toISOString(), event, ...fields };
  console.log("[collab:debug]", JSON.stringify(payload));
}

const pendingYjs = new Map();
const flushTimers = new Map();

function queueYjsUpdate(sectionId, update) {
  const list = pendingYjs.get(sectionId) ?? [];
  list.push(update);
  pendingYjs.set(sectionId, list);
  debugLog("queue-update", {
    section: shortDoc(sectionId),
    queuedCount: list.length,
    updateBytes: update?.length ?? 0,
  });
  if (flushTimers.has(sectionId)) clearTimeout(flushTimers.get(sectionId));
  const t = setTimeout(() => {
    flushTimers.delete(sectionId);
    void flushYjsUpdates(sectionId);
  }, 250);
  flushTimers.set(sectionId, t);
}

async function flushYjsUpdates(sectionId) {
  const parts = pendingYjs.get(sectionId);
  pendingYjs.delete(sectionId);
  if (!parts?.length) return;
  let merged;
  try {
    merged = Y.mergeUpdates(parts);
  } catch (e) {
    console.error("yjs merge failed", e);
    return;
  }
  try {
    await pool.query(
      `INSERT INTO yjs_section_updates (section_id, update_data) VALUES ($1::uuid, $2)`,
      [sectionId, Buffer.from(merged)],
    );
    debugLog("flush-updates", {
      section: shortDoc(sectionId),
      chunkCount: parts.length,
      mergedBytes: merged.length,
    });
  } catch (e) {
    console.error("yjs persist failed", e.message);
  }
}

async function flushPendingForSection(sectionId) {
  if (flushTimers.has(sectionId)) {
    clearTimeout(flushTimers.get(sectionId));
    flushTimers.delete(sectionId);
  }
  await flushYjsUpdates(sectionId);
}

async function loadYDocFromDb(sectionId, ydoc) {
  try {
    const snap = await pool.query(
      `SELECT snapshot FROM document_sections WHERE id = $1::uuid`,
      [sectionId],
    );
    const snapshotBytes = snap.rows[0]?.snapshot?.length ?? 0;
    if (snap.rows[0]?.snapshot) {
      Y.applyUpdate(ydoc, new Uint8Array(snap.rows[0].snapshot));
    }
    const { rows } = await pool.query(
      `SELECT update_data FROM yjs_section_updates WHERE section_id = $1::uuid ORDER BY id ASC`,
      [sectionId],
    );
    for (const row of rows) {
      Y.applyUpdate(ydoc, new Uint8Array(row.update_data));
    }
    debugLog("load-from-db", {
      section: shortDoc(sectionId),
      snapshotBytes,
      updatesCount: rows.length,
    });
  } catch (e) {
    console.error("load ydoc failed", e.message);
  }
}

const docPreloadCache = new Map();
const docPreloadPromises = new Map();

async function ensureDocPreloaded(docName) {
  const room = parseRoomName(docName);
  if (!room) return;
  const { sectionId } = room;
  if (docPreloadCache.has(docName)) return;
  const inflight = docPreloadPromises.get(docName);
  if (inflight) {
    await inflight;
    return;
  }
  const p = (async () => {
    await flushPendingForSection(sectionId);
    const tmp = new Y.Doc();
    await loadYDocFromDb(sectionId, tmp);
    const state = Y.encodeStateAsUpdate(tmp);
    docPreloadCache.set(docName, state);
    debugLog("preload-ready", { room: docName, preloadBytes: state.length });
  })();
  docPreloadPromises.set(docName, p);
  try {
    await p;
  } finally {
    docPreloadPromises.delete(docName);
  }
}

setPersistence({
  provider: pool,
  bindState: (docName, ydoc) => {
    const room = parseRoomName(docName);
    if (!room) {
      console.warn("[collab] bindState: invalid room name", docName);
      return;
    }
    const { sectionId } = room;
    if (docPreloadCache.has(docName)) {
      const state = docPreloadCache.get(docName);
      Y.applyUpdate(ydoc, state);
      docPreloadCache.delete(docName);
      debugLog("bind-state-preloaded", { room: docName, preloadBytes: state?.length ?? 0 });
    } else {
      debugLog("bind-state-fallback-load", { room: docName });
      void loadYDocFromDb(sectionId, ydoc).catch((e) =>
        console.error("bindState fallback load failed", e?.message ?? e),
      );
    }
    ydoc.on("update", (update) => {
      queueYjsUpdate(sectionId, update);
    });
  },
  writeState: async (docName, ydoc) => {
    const room = parseRoomName(docName);
    if (!room) return;
    const { sectionId } = room;
    await flushPendingForSection(sectionId);
    const merged = Y.encodeStateAsUpdate(ydoc);

    let prevSnapshotLen = 0;
    try {
      const r = await pool.query(
        `SELECT octet_length(snapshot) AS n FROM document_sections WHERE id = $1::uuid`,
        [sectionId],
      );
      prevSnapshotLen = Number(r.rows[0]?.n ?? 0);
    } catch {
      /* ignore */
    }
    if (merged.length <= 4 && prevSnapshotLen > 256) {
      console.warn(
        "[collab] skip snapshot: near-empty state would overwrite large snapshot (section",
        sectionId,
        "prev",
        prevSnapshotLen,
        "bytes)",
      );
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const up = await client.query(
        `UPDATE document_sections
         SET snapshot = $2,
             snapshot_at = now(),
             section_version = section_version + 1
         WHERE id = $1::uuid`,
        [sectionId, Buffer.from(merged)],
      );
      if (up.rowCount === 0) {
        await client.query("ROLLBACK");
        console.error("[collab] snapshot: no document_sections row for", sectionId);
        return;
      }
      await client.query(`DELETE FROM yjs_section_updates WHERE section_id = $1::uuid`, [sectionId]);
      await client.query("COMMIT");
      debugLog("snapshot-write", {
        section: shortDoc(sectionId),
        snapshotBytes: merged.length,
      });
    } catch (e) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* ignore */
      }
      console.error("snapshot persist failed", e.message);
    } finally {
      client.release();
    }
  },
});

console.info("[collab] Yjs: per-section rooms `<docId>/<sectionId>`; yjs_section_updates + document_sections.snapshot");

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function verifyJwt(token) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const signingInput = `${parts[0]}.${parts[1]}`;
  const expected = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(signingInput, "utf8")
    .digest("base64url");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(parts[2], "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const exp = payload.exp;
  if (typeof exp === "number" && Date.now() / 1000 >= exp) {
    return null;
  }
  const sub = payload.sub;
  return typeof sub === "string" ? sub : null;
}

async function verifyShareEditor(docId, rawToken) {
  if (!rawToken) return false;
  const hash = sha256Hex(rawToken.trim());
  try {
    const { rows } = await pool.query(
      `SELECT dsl.role::text AS role, dsl.allowed_email
       FROM document_share_links dsl
       JOIN documents d ON d.id = dsl.doc_id
       WHERE dsl.doc_id = $1::uuid
         AND dsl.token_hash = $2
         AND (dsl.expires_at IS NULL OR dsl.expires_at > now())
         AND d.deleted_at IS NULL`,
      [docId, hash],
    );
    if (rows.length === 0) return false;
    const role = rows[0].role;
    return role === "editor" || role === "owner";
  } catch (e) {
    console.error("share token db check failed", e.message);
    return false;
  }
}

async function findUserEmail(userId) {
  try {
    const { rows } = await pool.query(
      `SELECT email
       FROM users
       WHERE id = $1::uuid
       LIMIT 1`,
      [userId],
    );
    return rows.length > 0 ? rows[0].email : null;
  } catch (e) {
    console.error("user email lookup failed", e.message);
    return null;
  }
}

async function canUserAccessDoc(docId, userId) {
  try {
    const { rows } = await pool.query(
      `SELECT 1
       FROM documents d
       WHERE d.id = $1::uuid
         AND d.deleted_at IS NULL
         AND (
           d.owner_id = $2::uuid
           OR EXISTS (
             SELECT 1
             FROM document_members dm
             WHERE dm.doc_id = d.id AND dm.user_id = $2::uuid
           )
         )
       LIMIT 1`,
      [docId, userId],
    );
    return rows.length > 0;
  } catch (e) {
    console.error("doc access check failed", e.message);
    return false;
  }
}

async function verifyShareEditorForEmail(docId, rawToken, requesterEmail) {
  if (!rawToken) return false;
  const hash = sha256Hex(rawToken.trim());
  try {
    const { rows } = await pool.query(
      `SELECT dsl.role::text AS role, dsl.allowed_email
       FROM document_share_links dsl
       JOIN documents d ON d.id = dsl.doc_id
       WHERE dsl.doc_id = $1::uuid
         AND dsl.token_hash = $2
         AND (dsl.expires_at IS NULL OR dsl.expires_at > now())
         AND d.deleted_at IS NULL`,
      [docId, hash],
    );
    if (rows.length === 0) return false;
    const role = rows[0].role;
    if (role !== "editor" && role !== "owner") return false;
    const allowedEmail = rows[0].allowed_email;
    if (!allowedEmail) return true;
    if (!requesterEmail) return false;
    return allowedEmail.trim().toLowerCase() === requesterEmail.trim().toLowerCase();
  } catch (e) {
    console.error("share token email check failed", e.message);
    return false;
  }
}

async function sectionBelongsToDoc(sectionId, docId) {
  try {
    const { rows } = await pool.query(
      `SELECT 1 FROM document_sections WHERE id = $1::uuid AND doc_id = $2::uuid LIMIT 1`,
      [sectionId, docId],
    );
    return rows.length > 0;
  } catch (e) {
    console.error("section lookup failed", e.message);
    return false;
  }
}

/**
 * Editor-capable access: JWT member/owner, or share link with editor/owner (+ email gate).
 */
async function canEditRoom(docId, sectionId, token, shareToken) {
  if (!(await sectionBelongsToDoc(sectionId, docId))) return false;

  const jwtUserId = verifyJwt(token);
  if (jwtUserId) {
    if (await canUserAccessDoc(docId, jwtUserId)) return true;
    if (shareToken) {
      const requesterEmail = await findUserEmail(jwtUserId);
      return await verifyShareEditorForEmail(docId, shareToken, requesterEmail);
    }
    return false;
  }
  if (await verifyShareEditorForEmail(docId, token, null)) return true;
  if (shareToken && (await verifyShareEditorForEmail(docId, shareToken, null))) return true;
  return false;
}

const wss = new WebSocketServer({ noServer: true });

wss.on("connection", (ws, req) => {
  const reqUrl = req.url ?? "/";
  const docName = reqUrl.slice(1).split("?")[0] || "";
  const room = parseRoomName(docName);
  debugLog("ws-connection", { room: docName, url: reqUrl });
  setupWSConnection(ws, req);
  ws.on("close", () => {
    if (room) void flushPendingForSection(room.sectionId);
    debugLog("ws-close-flush", { room: docName });
  });
});

const server = http.createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("docs-collab ok\n");
});

server.on("upgrade", (request, socket, head) => {
  void (async () => {
    try {
      const host = request.headers.host ?? "localhost";
      const url = new URL(request.url ?? "/", `http://${host}`);
      const token = url.searchParams.get("token") ?? "";
      const shareToken = url.searchParams.get("share") ?? "";
      const docName = (request.url ?? "").slice(1).split("?")[0] || "";

      const room = parseRoomName(docName);
      if (!room) {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
        socket.destroy();
        return;
      }
      const { docId, sectionId } = room;

      const authorized = await canEditRoom(docId, sectionId, token, shareToken);
      const jwtUserId = verifyJwt(token);
      debugLog("auth-result", {
        doc: shortDoc(docId),
        section: shortDoc(sectionId),
        authorized,
        authPath: jwtUserId ? "jwt-or-share" : "share",
      });

      if (!authorized) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      if (docName && !ywsDocs.has(docName)) {
        await ensureDocPreloaded(docName);
      } else if (docName) {
        debugLog("preload-skip-memory-hot", { room: docName });
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request);
      });
    } catch (e) {
      console.error(e);
      try {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      } catch {
        /* ignore */
      }
      socket.destroy();
    }
  })();
});

server.listen(PORT, HOST, () => {
  console.log(
    `collab (Yjs) ws://${HOST}:${PORT}/<docId>/<sectionId>?token=<jwt|share>&share=<optional-share-token>`,
  );
});
