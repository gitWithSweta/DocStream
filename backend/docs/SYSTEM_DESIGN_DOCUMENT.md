# Complete System Design Document

**Project:** GoogleClone — collaborative document editor  
**Audience:** Beginners (no code reading required)  
**Last updated:** 2026

---

## 1. High-Level Overview

### What this system does

This project is like a **small Google Docs** or **Notion page editor**:

- Many people can **open the same document** and **type at the same time**.
- Everyone sees changes **almost instantly** (real-time).
- The **document text** is saved so it is still there after refresh or later.

You do **not** need to press “Save” for every letter for the shared text — the system keeps the **live copy** in sync and also **stores** it in a database.

### Main components

| Piece | Plain-English job |
|--------|-------------------|
| **Web app (frontend)** | The screen you see: login, list of docs, and the **editor** where you type. Runs in the browser. |
| **Backend API (Spring)** | Answers normal web requests: **who are you?**, **list my documents**, **rename a doc**, **invite links**, **list sections**, etc. Uses **HTTP** (REST). |
| **Collaboration server (Node)** | A separate program that holds **live typing** connections. Uses **WebSockets** (a long-lived connection) so updates can flow quickly **both ways**. Works with **Yjs** (explained below). |
| **PostgreSQL (database)** | Stores **users**, **document info** (title, owner), **who can access what**, **share links**, and the **saved document content** as special binary data (Yjs format). |

### Simple analogy

- **Google Docs:** Many people, one doc, live typing, autosave.  
- **This project:** Same *idea*, but built with open pieces: **TipTap** (the editor you see), **Yjs** (the “merge everyone’s typing fairly” engine), **WebSocket** (the fast phone line), and **PostgreSQL** (the filing cabinet).

**Yjs (why it matters):** Imagine each person has a copy of the document. When two people type at once, Yjs is the rulebook that says how to **combine** both versions so **nobody’s work is randomly thrown away**. That is called a **CRDT** — you do not need to know more than: *it merges edits safely.*

---

## 2. System Architecture Diagram

### Big picture (ASCII)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         USER'S BROWSER                                   │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────────────────┐  │
│  │ Login / Home │    │ Document list │    │ Editor (TipTap) + Yjs    │  │
│  └──────┬───────┘    └──────┬───────┘    └────────────┬───────────────┘  │
│         │                   │                         │                   │
│         │ HTTP (REST)       │ HTTP                    │ WebSocket       │
└─────────┼───────────────────┼─────────────────────────┼───────────────────┘
          │                   │                         │
          ▼                   ▼                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  SPRING BACKEND (:8080)              │  COLLAB SERVER (:1234)            │
│  • /health                            │  • One "room" per doc section     │
│  • /v1/auth/...                       │  • Syncs Yjs binary messages      │
│  • /v1/documents/...                  │  • Reads/writes Yjs in Postgres   │
│  • /v1/shared/...                     │                                   │
└────────────────┬──────────────────────┴──────────────┬────────────────────┘
                 │                                     │
                 └──────────────────┬──────────────────┘
                                    ▼
                 ┌──────────────────────────────────────┐
                 │         POSTGRESQL DATABASE           │
                 │  users, documents, sections,        │
                 │  shares, yjs snapshots & updates      │
                 └──────────────────────────────────────┘
```

### Optional pieces (not required in this codebase, but common at scale)

- **Redis:** Fast cache / “who is online” / pub-sub between many servers.  
- **Kafka:** Queue for heavy work (search indexing, analytics).  
This project’s **core path** uses **PostgreSQL + collab server** only.

### Yjs flow (simple)

```
User A types  →  Yjs makes a tiny "update packet"  →  WebSocket  →  Collab server
                                                                    │
User B receives ←  same packet merged into shared state ←──────────┘
                                                                    │
                                                            PostgreSQL
                                                            (snapshots + updates)
```

---

## 3. All API Flows

Base URL examples: `http://localhost:8080` (backend), WebSocket via `ws://localhost:1234` or dev proxy.

### 3.1 REST APIs — full list

| Method | Path | Needs login? |
|--------|------|----------------|
| GET | `/health` | No |
| GET | `/v1/auth/me` | Yes (Bearer token) |
| POST | `/v1/auth/register` | No |
| POST | `/v1/auth/login` | No |
| GET | `/v1/documents` | Yes |
| POST | `/v1/documents` | Yes |
| GET | `/v1/documents/{id}` | Yes |
| GET | `/v1/documents/{id}/sections` | Yes |
| POST | `/v1/documents/{id}/sections` | Yes |
| GET | `/v1/documents/{id}/content-versions` | Yes |
| PATCH | `/v1/documents/{id}` | Yes |
| DELETE | `/v1/documents/{id}` | Yes |
| DELETE | `/v1/documents/{id}/members/{userId}` | Yes |
| POST | `/v1/documents/{id}/share-links` | Yes |
| GET | `/v1/shared/documents/{docId}?token=...` | No (share token in query) |
| GET | `/v1/shared/documents/{docId}/sections?token=...` | No |

---

#### GET `/health`

- **Purpose:** “Is the server up? Is the database reachable?”  
- **When used:** Monitoring, deploy checks, load balancers.  
- **Request example:** `GET /health`  
- **Response example (conceptual):** `{ "ok": true, "database": true }`  

---

#### POST `/v1/auth/register`

- **Purpose:** Create a new user account.  
- **When used:** First-time signup.  
- **Request example:**

```json
{
  "email": "you@example.com",
  "password": "your-secure-password",
  "displayName": "Your Name"
}
```

- **Response example (conceptual):** Returns a **JWT token** and user info so the app can log you in.  

---

#### POST `/v1/auth/login`

- **Purpose:** Sign in; get a token for later requests.  
- **When used:** Every time you log in.  
- **Request example:**

```json
{
  "email": "you@example.com",
  "password": "your-secure-password"
}
```

- **Response example (conceptual):** JWT token + user profile.  

---

#### GET `/v1/auth/me`

- **Purpose:** “Who am I?” using the token.  
- **When used:** App startup to show your name and confirm login.  
- **Headers:** `Authorization: Bearer <JWT>`  
- **Response example (conceptual):** User id, email, display name.  

---

#### GET `/v1/documents`

- **Purpose:** List **your** documents (for the home page).  
- **When used:** Opening the document list after login.  
- **Response example (conceptual):**

```json
{
  "documents": [
    {
      "id": "uuid-here",
      "title": "My Doc",
      "created_at": "2026-01-01T12:00:00Z",
      "updated_at": "2026-01-02T15:00:00Z"
    }
  ]
}
```

---

#### POST `/v1/documents`

- **Purpose:** Create a new empty document (with a default **section** for the body).  
- **When used:** Click “Blank” or “New document”.  
- **Request example:**

```json
{ "title": "Untitled" }
```

- **Response example (conceptual):** Same shape as one document object with new `id`.  

---

#### GET `/v1/documents/{id}`

- **Purpose:** Load **metadata** for one document (title, dates) — not the full live body over REST.  
- **When used:** Opening a document page as the **owner** (logged in).  

---

#### GET `/v1/documents/{id}/sections`

- **Purpose:** Get the **list of sections** (each section is a chunk of the doc body for collaboration).  
- **When used:** Right before connecting editors — tells the app **how many pieces** and **their ids**.  
- **Response example (conceptual):**

```json
{
  "sections": [
    { "id": "section-uuid-1", "ordinal": 0, "title": "Section 1" },
    { "id": "section-uuid-2", "ordinal": 1, "title": "Section 2" }
  ]
}
```

---

#### POST `/v1/documents/{id}/sections`

- **Purpose:** Add a **new section** at the end (another editable chunk).  
- **When used:** Owner clicks “Add section”.  
- **Request example:**

```json
{ "title": "Notes" }
```

(or empty body — server may pick a default title)  
- **Response example (conceptual):** `{ "section_id": "new-uuid" }`  

---

#### GET `/v1/documents/{id}/content-versions`

- **Purpose:** Show **recent stored Yjs “chunks”** (technical history of saved updates) for debugging/audit — **not** for normal editing.  
- **When used:** Rarely; owner looking at revision metadata in the UI.  

---

#### PATCH `/v1/documents/{id}`

- **Purpose:** Update document **metadata** (e.g. **title**, optional parent).  
- **When used:** Renaming the document in the title field.  

---

#### DELETE `/v1/documents/{id}`

- **Purpose:** Soft-delete a document (hide it; rules depend on implementation).  
- **When used:** Owner deletes the doc.  

---

#### DELETE `/v1/documents/{id}/members/{userId}`

- **Purpose:** Remove a **collaborator** from a document.  
- **When used:** Owner managing sharing.  

---

#### POST `/v1/documents/{id}/share-links`

- **Purpose:** Create an **invite link** (view/edit rules depend on role you pick).  
- **When used:** Owner clicks “Invite” and generates a link.  
- **Response includes:** A **secret token** once (save it — it is like a password in the URL).  

---

#### GET `/v1/shared/documents/{docId}?token=...`

- **Purpose:** Open a document **using an invite link** without using your normal “owner” API.  
- **When used:** Guest opens `.../doc/{id}?share=SECRET`.  

---

#### GET `/v1/shared/documents/{docId}/sections?token=...`

- **Purpose:** Same as listing sections, but for **invite** guests using the share token.  
- **When used:** Guest editor loading section ids before WebSocket connect.  

---

### 3.2 WebSocket flow (collaboration)

**Not** a REST “endpoint” in the same way — the client opens a **WebSocket** to the collab server.

#### How connection is established (simple steps)

1. User is allowed to edit (logged-in **or** valid **share** token with edit rights).  
2. The app builds a WebSocket URL like:  
   `ws://host:1234/<DOCUMENT_UUID>/<SECTION_UUID>?token=...&share=...`  
3. The collab server checks the token **before** upgrading to WebSocket.  
4. If OK, the connection stays open.

#### How sync works (step-by-step, beginner version)

1. **First moment:** Server has the “true” saved state for that **section** in the database. It loads that into memory and sends the client whatever Yjs needs so **both sides match**.  
2. After that, every **local change** in the editor becomes a **small binary “update”** (Yjs).  
3. That update goes **up** the WebSocket to the server.  
4. The server **applies** it to its copy and **sends** the same update to **every other** person in that section’s “room”.  
5. Other people’s editors **apply** that update — everyone’s text stays in sync.

#### How edits move from User A to User B

```
User A presses keys
    → Editor changes
    → Yjs creates update bytes
    → WebSocket to server
    → Server updates its shared copy
    → WebSocket to User B (and others)
    → User B’s Yjs applies update
    → User B’s screen updates
```

Separately, the server **batches** and **stores** updates in PostgreSQL so nothing is lost if everyone disconnects.

---

## 4. End-to-End Flows

### 4.1 When a user opens a document

**A) Logged-in owner (typical)**

| Step | What happens |
|------|----------------|
| 1 | Browser goes to `/doc/{id}` (or similar route). |
| 2 | Frontend calls **`GET /v1/documents/{id}`** → gets title and metadata from Spring. |
| 3 | Frontend calls **`GET /v1/documents/{id}/sections`** → gets section ids and titles. |
| 4 | For **each section** (or each visible one), frontend opens **WebSocket** to collab: `docId/sectionId`. |
| 5 | Collab server **loads** that section’s saved Yjs data from Postgres (snapshot + any queued updates), then **syncs** with the browser’s Yjs. |
| 6 | Editor shows the text once Yjs and TipTap are in sync. |

**B) Guest with invite link**

- Same idea, but metadata/sections come from **`/v1/shared/...`** with `token=` instead of Bearer-only flows.

**What the “backend” (Spring) does:** Only steps 2–3 (metadata + section list). It does **not** merge live typing — that is the **collab server**.

**What the database does on open (conceptually):**

- Spring: reads **`documents`**, **`document_sections`** (list).  
- Collab: reads **`document_sections.snapshot`** and **`yjs_section_updates`** for **that section** to rebuild the live document in memory.

---

### 4.2 When a user types

| Step | What happens |
|------|----------------|
| 1 | TipTap/ProseMirror applies the change in the browser. |
| 2 | **Yjs** turns that into one or more **update blobs** tied to that section’s `Y.Doc`. |
| 3 | **WebSocket** sends those blobs to the collab server (for that section’s room). |
| 4 | Server **merges** into the in-memory Yjs document and **broadcasts** to other clients. |
| 5 | Server **waits a short time** (debounce), then **merges** pending blobs and **inserts** a row into **`yjs_section_updates`** (append-only log). |
| 6 | When **nobody** is connected to that room anymore, server can write a **full snapshot** into **`document_sections`** and clear old update rows for that section (compaction). |

**Important:** Normal “typing” does **not** go through Spring REST — it goes **WebSocket → collab → Postgres**.

---

## 5. Database Design

### 5.1 Tables (all main ones)

| Table | In simple words |
|--------|------------------|
| **users** | People: email, password hash, display name. |
| **documents** | One row per document: owner, title, dates, soft-delete flag. |
| **document_members** | Who can access a doc besides the owner (roles). |
| **document_share_links** | Invite links: hashed token, role, optional email restriction, expiry. |
| **document_sections** | **Pieces** of the document body: order, title, and a **full saved snapshot** of that piece (binary). |
| **yjs_section_updates** | **Append-only** list of small binary **change packets** for a section (until compacted into snapshot). |
| **yjs_document_state** / **yjs_updates** | **Legacy** (older design: one big doc). May still exist in DB for old migrations; **current** live path uses **per-section** tables. |

### 5.2 Example rows (illustrative, not real UUIDs)

**users**

| id | email | display_name |
|----|--------|----------------|
| u1 | a@b.com | Alice |

**documents**

| id | owner_id | title | deleted_at |
|----|----------|-------|------------|
| d1 | u1 | My Report | NULL |

**document_sections**

| id | doc_id | ordinal | title | snapshot | section_version |
|----|--------|---------|-------|----------|-----------------|
| s1 | d1 | 0 | Section 1 | (binary blob) | 3 |

**yjs_section_updates**

| id | section_id | update_data | created_at |
|----|------------|-------------|------------|
| 101 | s1 | (binary) | 2026-05-01 … |
| 102 | s1 | (binary) | 2026-05-01 … |

### 5.3 Snapshots + updates (explained simply)

- **Snapshot:** A **full picture** of that section’s Yjs state — like a **frozen copy** of the whole section.  
- **Updates:** Small **deltas** saved while people are actively editing — like **append-only diary entries** of changes.  
- **Why both?** Loading **only** tiny updates forever would be slow (replay thousands). So the system sometimes **compacts**: write one big snapshot, then **delete** the old update rows for that section.

### 5.4 What queries run when (conceptual)

**On document list / metadata (Spring):**  
`SELECT` from `documents` (and joins for access).

**On open section for collaboration (collab server):**  
- Read **snapshot** from `document_sections` for that `section_id`.  
- Read **all pending** rows from `yjs_section_updates` for that section **in order**.  
- Apply them in memory so Yjs matches what was saved.

**While typing (collab server):**  
- **INSERT** merged binary into `yjs_section_updates` every short interval.

**When room is idle / last user leaves:**  
- **UPDATE** `document_sections` with a new snapshot.  
- **DELETE** `yjs_section_updates` for that section (after snapshot is safe).

---

## 6. Performance & Bottlenecks

### Why huge documents (e.g. 100k lines) hurt

- **One section still has a limit:** If everything is in **one** section, you still load **one big** Yjs state.  
- **Browser:** Building a giant editor document uses **a lot of memory** and **CPU**; scrolling and typing can lag.  
- **Network:** First sync can be a **large** download.  
- **Database:** Reading a **very large** snapshot and many update rows takes time and I/O.

### Where time is spent

| Area | What slows down |
|------|-------------------|
| **Network** | Large first sync; slow Wi‑Fi. |
| **CPU** | Applying huge Yjs state; editor layout for massive text. |
| **DB** | Big BYTEA reads; replaying many update rows if not compacted. |

### What breaks first (usually)

1. **Browser tab** (memory / UI freeze) before the database “dies”.  
2. **Initial open** feels slow before “steady typing” fails.

---

## 7. Current Limitations

- **Very large single sections** still behave like one huge blob — splitting into **many sections** helps, but each section can still grow large.  
- **No built-in “infinite doc” virtualization** in the basic editor — extreme sizes need product + engineering choices.  
- **One collab server** in small setups — production would run **many** instances + routing (not in this minimal design).  
- **Redis / Kafka** are **not** required here — so no built-in global presence cluster or async search pipeline unless you add them.

---

## 8. Improved Design (when you need scale)

**Ideas (same simple language):**

- **More sections:** Break the doc into **smaller pieces** — each has its own Yjs room and smaller load.  
- **Lazy loading:** Only connect WebSockets for **sections on screen** (or next/previous).  
- **Virtualization (UI):** Don’t render 100k DOM nodes — only what you see.  
- **Redis:** Fast “who is online” and messaging between many servers.  
- **Kafka:** Background jobs — search index, exports — without slowing typing.

---

## 9. One-Page Summary

- **What it is:** A **shared online document editor** — like a tiny Google Docs.  
- **Parts:** **Browser** (editor), **Spring** (login, lists, titles, invites, section list), **Collab server** (live typing), **PostgreSQL** (save everything important).  
- **Live typing path:** **WebSocket + Yjs** — not normal REST calls.  
- **Saving:** **Snapshots + update log** per **section** in Postgres.  
- **Invite links:** Special URLs with a **token** so guests can open without owning the account.  
- **Big docs:** Slow mostly because of **size in the browser + one big chunk of data** — fix with **smaller sections**, **lazy load**, and **UI virtualization**.  
- **This doc:** Explains the **ideas**; exact field names may vary slightly in code, but the **story** matches the system.

---

## Appendix: Exporting this file to PDF

From the `backend/docs` folder (if you have Pandoc installed):

```bash
pandoc SYSTEM_DESIGN_DOCUMENT.md -o SYSTEM_DESIGN_DOCUMENT.pdf --pdf-engine=xelatex -V geometry:margin=1in
```

Or open this `.md` in **VS Code / Cursor**, use a Markdown PDF extension, or **Print → Save as PDF** from a Markdown preview.

---

*End of document.*
