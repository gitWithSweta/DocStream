import type { RefObject } from "react";
import { useEffect, useState } from "react";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";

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
  if (delLen > 0) {
    ytext.delete(i, delLen);
  }
  if (insert.length > 0) {
    ytext.insert(i, insert);
  }
}

export function collabWsBase(): string {
  const fromEnv = import.meta.env.VITE_COLLAB_WS as string | undefined;
  if (fromEnv?.trim()) {
    return fromEnv.replace(/\/$/, "");
  }
  if (import.meta.env.DEV && typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    return `${proto}://${window.location.host}/collab-ws`;
  }
  const host = typeof window !== "undefined" ? window.location.hostname : "localhost";
  return `ws://${host}:1234`;
}

export type CollabIdentity = { id: string; name: string };

type StatusPayload = { status: "connected" | "disconnected" | "connecting" };

function readStatusArg(arg: unknown): StatusPayload | null {
  if (Array.isArray(arg) && arg[0] && typeof (arg[0] as StatusPayload).status === "string") {
    return arg[0] as StatusPayload;
  }
  if (arg && typeof (arg as StatusPayload).status === "string") {
    return arg as StatusPayload;
  }
  return null;
}

/**
 * Real-time shared body: Yjs CRDT + {@link WebsocketProvider}.
 * Waits for WebSocket `connected` before wiring the textarea: y-websocket only calls `ws.send`
 * when `wsconnected` is true, so edits made earlier would never reach other browsers.
 */
export function useYDocCollab(
  enabled: boolean,
  docId: string,
  identity: CollabIdentity,
  wsToken: string | null,
  shareToken: string | null,
  bodyRef: RefObject<HTMLTextAreaElement | null>,
): { collabReady: boolean } {
  const [collabReady, setCollabReady] = useState(false);

  useEffect(() => {
    setCollabReady(false);
    if (!enabled || !wsToken) return;
    const el = bodyRef.current;
    if (!el) return;

    const ydoc = new Y.Doc();
    const ytext = ydoc.getText("body");
    const params: Record<string, string> = { token: wsToken };
    if (shareToken) {
      params.share = shareToken;
    }
    const provider = new WebsocketProvider(collabWsBase(), docId, ydoc, {
      params,
    });

    provider.awareness.setLocalStateField("user", {
      id: identity.id,
      name: identity.name,
    });

    let prev = ytext.toString();
    let inputAttached = false;

    const onYText = (): void => {
      const v = ytext.toString();
      if (el.value !== v) {
        el.value = v;
      }
      prev = v;
    };
    ytext.observe(onYText);

    const onInput = (): void => {
      const next = el.value;
      ydoc.transact(() => applyStringDelta(ytext, prev, next));
      prev = ytext.toString();
    };

    function attachInput(): void {
      if (inputAttached) return;
      inputAttached = true;
      el.value = ytext.toString();
      prev = el.value;
      el.addEventListener("input", onInput);
    }

    const onStatus = (...args: unknown[]): void => {
      const ev = readStatusArg(args.length === 1 ? args[0] : args);
      const st = ev?.status;
      if (st === "connected") {
        setCollabReady(true);
        attachInput();
      } else if (st === "disconnected" || st === "connecting") {
        setCollabReady(false);
      }
    };

    provider.on("status", onStatus as (...a: unknown[]) => void);
    if (provider.wsconnected) {
      setCollabReady(true);
      attachInput();
    }

    return () => {
      provider.off("status", onStatus as (...a: unknown[]) => void);
      if (inputAttached) {
        el.removeEventListener("input", onInput);
      }
      ytext.unobserve(onYText);
      provider.destroy();
      ydoc.destroy();
      setCollabReady(false);
    };
  }, [enabled, docId, identity.id, identity.name, wsToken, shareToken, bodyRef]);

  return { collabReady };
}
