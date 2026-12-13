import type { LinkedRealtimeConnectionInfo } from "../types";
import { generateRealtimeStoreSnippet } from "./sseEffectGenerator";

export function generateWebSocketEffects(
  wsConnections: LinkedRealtimeConnectionInfo[],
  hasAuth: boolean,
): string {
  if (wsConnections.length === 0) return "";

  // Group by (streamUrl, wsEngine, wsPath, wsNamespace) so a page opens ONE shared socket
  // connection per upstream WebSocket server + namespace.
  const wsByGroup = new Map<string, LinkedRealtimeConnectionInfo[]>();
  wsConnections.forEach((conn) => {
    const url = conn.streamUrl!;
    const engine = conn.wsEngine || "ws";
    const wsPath = conn.wsPath || (engine === "socket.io" ? "/socket.io" : "/ws");
    const ns = conn.wsNamespace || conn.socketIo?.namespace || "/";
    const groupKey = `${url}::${engine}::${wsPath}::${ns}`;
    if (!wsByGroup.has(groupKey)) wsByGroup.set(groupKey, []);
    wsByGroup.get(groupKey)!.push(conn);
  });

  const effectBlocks: string[] = [];
  wsByGroup.forEach((conns) => {
    const firstConn = conns[0];
    if (!firstConn?.streamUrl) return;
    const streamUrl = firstConn.streamUrl;
    const wsEngine = firstConn.wsEngine || "ws";
    const wsPath = firstConn.wsPath || (wsEngine === "socket.io" ? "/socket.io" : "/ws");
    const wsNamespace = firstConn.wsNamespace || firstConn.socketIo?.namespace || "/";
    const rooms = Array.from(
      new Set(
        conns
          .flatMap((c) => [c.room, ...(c.socketIo?.rooms || [])])
          .map((r) => r?.trim())
          .filter((r): r is string => Boolean(r)),
      ),
    );

    const hasPathBindings = conns.some(
      (c) => c.pathParamBindings && Object.keys(c.pathParamBindings).length > 0,
    );
    const hasQueryBindings = conns.some(
      (c) => c.queryParamBindings && Object.keys(c.queryParamBindings).length > 0,
    );
    const hasDynamicRoom = rooms.some((r) => /\$\{/.test(r));
    const isDynamic = hasPathBindings || hasQueryBindings || hasDynamicRoom || /(?:\/|^):[a-zA-Z0-9_-]+|\[[a-zA-Z0-9_.-]+\]/.test(streamUrl);

    const joinStatements = rooms
      .map((r) => {
        if (/\$\{/.test(r)) {
          const interpolated = r.replace(
            /\$\{params\.([a-zA-Z0-9_-]+)\}|\$\{([a-zA-Z0-9_-]+)\}/g,
            (_, p1, p2) => `\${routeParams?.["${p1 || p2}"] ?? ""}`,
          );
          return `        const effectiveRoom = \`${interpolated}\`;\n        ws?.send(JSON.stringify({ action: "join", room: effectiveRoom }));`;
        }
        return `        ws?.send(JSON.stringify({ action: "join", room: "${r}" }));`;
      })
      .join("\n");

    const leaveStatements = rooms
      .map((r) => {
        if (/\$\{/.test(r)) {
          const interpolated = r.replace(
            /\$\{params\.([a-zA-Z0-9_-]+)\}|\$\{([a-zA-Z0-9_-]+)\}/g,
            (_, p1, p2) => `\${routeParams?.["${p1 || p2}"] ?? ""}`,
          );
          return `        if (ws.readyState === WebSocket.OPEN) { const effectiveRoom = \`${interpolated}\`; ws.send(JSON.stringify({ action: "leave", room: effectiveRoom })); }`;
        }
        return `        if (ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify({ action: "leave", room: "${r}" })); }`;
      })
      .join("\n");

    const storeDispatchStatements = conns
      .flatMap((c) => {
        const bindings = c.storeActionBindings || (c.storeActionBinding ? [c.storeActionBinding] : []);
        return bindings.map((b) => ({ conn: c, binding: b }));
      })
      .filter(({ binding }) => Boolean(binding.storeName))
      .map(({ conn, binding }) => {
        if (conn.eventName && conn.eventName !== "message") {
          return `          if (evtName === "${conn.eventName}") {\n  ${generateRealtimeStoreSnippet(binding, "evtData").trim()}\n          }`;
        }
        return generateRealtimeStoreSnippet(binding, "evtData").trim();
      })
      .join("\n");

    let dynamicWsUrlBuilder = "";
    if (isDynamic) {
      const pathReplacements: string[] = [];
      conns.forEach((c) => {
        if (c.pathParamBindings) {
          Object.entries(c.pathParamBindings).forEach(([paramKey, accessor]) => {
            if (accessor.startsWith("params.")) {
              const routeKey = accessor.slice(7);
              pathReplacements.push(`        targetUrl = targetUrl.replace(new RegExp("[:\\\\[]${paramKey}\\\\]?", "g"), String(routeParams?.["${routeKey}"] ?? ""));`);
            } else if (accessor.startsWith("query.")) {
              const qKey = accessor.slice(6);
              pathReplacements.push(`        targetUrl = targetUrl.replace(new RegExp("[:\\\\[]${paramKey}\\\\]?", "g"), String(routeSearchParams?.get("${qKey}") ?? ""));`);
            } else {
              pathReplacements.push(`        targetUrl = targetUrl.replace(new RegExp("[:\\\\[]${paramKey}\\\\]?", "g"), ${JSON.stringify(accessor)});`);
            }
          });
        }
      });

      const queryAppends: string[] = [];
      const seenQueryKeys = new Set<string>();
      conns.forEach((c) => {
        if (c.queryParamBindings) {
          Object.entries(c.queryParamBindings).forEach(([qKey, accessor]) => {
            if (seenQueryKeys.has(qKey)) return;
            seenQueryKeys.add(qKey);
            if (accessor.startsWith("params.")) {
              const routeKey = accessor.slice(7);
              queryAppends.push(`        if (routeParams?.["${routeKey}"]) wsParams.set("${qKey}", String(routeParams["${routeKey}"]));`);
            } else if (accessor.startsWith("query.")) {
              const queryKey = accessor.slice(6);
              queryAppends.push(`        if (routeSearchParams?.get("${queryKey}")) wsParams.set("${qKey}", routeSearchParams.get("${queryKey}")!);`);
            } else {
              queryAppends.push(`        wsParams.set("${qKey}", ${JSON.stringify(accessor)});`);
            }
          });
        }
      });

      dynamicWsUrlBuilder = `${pathReplacements.join("\n")}${pathReplacements.length > 0 ? "\n" : ""}        targetUrl = targetUrl.replace(/:([a-zA-Z0-9_-]+)/g, (_, k) => String(routeParams?.[k] ?? ""));\n        targetUrl = targetUrl.replace(/\\[([a-zA-Z0-9_-]+)\\]/g, (_, k) => String(routeParams?.[k] ?? ""));\n${queryAppends.length > 0 ? `        const wsParams = new URLSearchParams();\n${queryAppends.join("\n")}\n        const wsQueryString = wsParams.toString();\n        if (wsQueryString) {\n          targetUrl += (targetUrl.includes("?") ? "&" : "?") + wsQueryString;\n        }\n` : ""}`;
    }

    const depsLine = isDynamic
      ? `  }, [routeParams, routeSearchParams]);`
      : `  }, []);`;

    if (wsEngine === "socket.io") {
      const nsSuffix = wsNamespace && wsNamespace !== "/" ? wsNamespace : "";
      const sioJoinStatements = rooms
        .map((r) => {
          if (/\$\{/.test(r)) {
            const interpolated = r.replace(
              /\$\{params\.([a-zA-Z0-9_-]+)\}|\$\{([a-zA-Z0-9_-]+)\}/g,
              (_, p1, p2) => `\${routeParams?.["${p1 || p2}"] ?? ""}`,
            );
            return `          socket?.emit("join", \`${interpolated}\`);`;
          }
          return `          socket?.emit("join", ${JSON.stringify(r)});`;
        })
        .join("\n");

      const eventNames = Array.from(
        new Set(conns.map((c) => c.eventName || "message").filter(Boolean)),
      );
      const eventHandlers = eventNames
        .map((evtName) => {
          const matchingStoreSnippets = conns
            .filter((c) => (c.eventName || "message") === evtName)
            .flatMap((c) => c.storeActionBindings || (c.storeActionBinding ? [c.storeActionBinding] : []))
            .filter((b) => Boolean(b.storeName))
            .map((binding) => generateRealtimeStoreSnippet(binding, "evtData").trim())
            .join("\n");

          return `        socket.on(${JSON.stringify(evtName)}, (evtData: unknown) => {
          if (!isMounted) return;
${matchingStoreSnippets ? `${matchingStoreSnippets}\n` : ""}          const logEntry = {
            id: Math.random().toString(36).substring(2, 9),
            eventName: ${JSON.stringify(evtName)},
            eventType: "Socket.IO",
            timestamp: new Date().toLocaleTimeString(),
            url: "${streamUrl}${nsSuffix}",
            method: "WS",
            data: evtData,
          };
          setTriggerLogs((prev) => [logEntry, ...prev]);
          if (showDebugLogs && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: logEntry }));
          }
        });`;
        })
        .join("\n");

      effectBlocks.push(`  // Shared Socket.IO client for ${conns[0]?.sourceServiceName || "Service"} (${wsNamespace})
  useEffect(() => {
    let socket: Socket | null = null;
    let isMounted = true;

    async function initSocketIo() {
      if (!isMounted) return;
      try {
        ${hasAuth ? `const rawToken = await getAuthBearerToken();
        const token = rawToken ? rawToken.replace(/^Bearer\\s+/i, "") : undefined;` : ""}
        let targetUrl = ${JSON.stringify(`${streamUrl}${nsSuffix}`)};
${dynamicWsUrlBuilder}        socket = ioClient(targetUrl, {
          path: ${JSON.stringify(wsPath)},${hasAuth ? `\n          auth: token ? { token } : undefined,` : ""}
          transports: ["websocket", "polling"],
        });

        socket.on("connect", () => {
          if (!isMounted) return;
          console.log("[Socket.IO] Connected to " + targetUrl);
          const connectLog = {
            id: Math.random().toString(36).substring(2, 9),
            eventName: "connect",
            eventType: "Socket.IO",
            timestamp: new Date().toLocaleTimeString(),
            url: targetUrl,
            method: "WS",
            data: { connected: true, id: socket?.id },
          };
          setTriggerLogs((prev) => [connectLog, ...prev]);
          if (showDebugLogs && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: connectLog }));
          }
${sioJoinStatements ? `${sioJoinStatements}\n` : ""}        });

        socket.on("connect_error", (err) => {
          if (!isMounted) return;
          console.warn("[Socket.IO] Connection error:", err?.message || err);
          const errLog = {
            id: Math.random().toString(36).substring(2, 9),
            eventName: "connect_error",
            eventType: "Socket.IO",
            timestamp: new Date().toLocaleTimeString(),
            url: targetUrl,
            method: "WS",
            error: err?.message || "Connection failed",
            data: null,
          };
          setTriggerLogs((prev) => [errLog, ...prev]);
          if (showDebugLogs && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: errLog }));
          }
        });

        socket.on("disconnect", (reason) => {
          if (!isMounted) return;
          console.warn("[Socket.IO] Disconnected:", reason);
          const disconnectLog = {
            id: Math.random().toString(36).substring(2, 9),
            eventName: "disconnect",
            eventType: "Socket.IO",
            timestamp: new Date().toLocaleTimeString(),
            url: targetUrl,
            method: "WS",
            data: { reason },
          };
          setTriggerLogs((prev) => [disconnectLog, ...prev]);
          if (showDebugLogs && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: disconnectLog }));
          }
        });

        if (showDebugLogs) {
          const handledEvents = new Set(${JSON.stringify(eventNames)});
          socket.onAny((anyEvt: string, ...anyArgs: unknown[]) => {
            if (!isMounted || handledEvents.has(anyEvt)) return;
            const anyData = anyArgs.length <= 1 ? anyArgs[0] : anyArgs;
            const anyLog = {
              id: Math.random().toString(36).substring(2, 9),
              eventName: anyEvt,
              eventType: "Socket.IO",
              timestamp: new Date().toLocaleTimeString(),
              url: targetUrl,
              method: "WS",
              data: anyData,
            };
            setTriggerLogs((prev) => [anyLog, ...prev]);
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: anyLog }));
            }
          });
        }

${eventHandlers}
      } catch (err) {
        console.error("[Socket.IO] Failed to initialize client:", err);
      }
    }

    initSocketIo();

    return () => {
      isMounted = false;
      if (socket) {
        socket.disconnect();
      }
    };
${depsLine}`);
      return;
    }

    effectBlocks.push(`  // Real-time WebSocket listener for ${conns[0]?.sourceServiceName || "Service"}
  useEffect(() => {
    let ws: WebSocket | null = null;
    let isMounted = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    async function initWs() {
      if (!isMounted) return;
      try {
        ${hasAuth ? `const rawToken = await getAuthBearerToken();
        const token = rawToken ? rawToken.replace(/^Bearer\\s+/i, "") : null;
        ${isDynamic ? "let" : "const"} targetUrl = token ? \`${streamUrl}?token=\${encodeURIComponent(token)}\` : "${streamUrl}";` : `${isDynamic ? "let" : "const"} targetUrl = "${streamUrl}";`}
${dynamicWsUrlBuilder}        ws = new WebSocket(targetUrl);

        ws.onopen = () => {
          if (!isMounted) return;
          console.log("[WebSocket] Connected to " + targetUrl);
          const openLog = {
            id: Math.random().toString(36).substring(2, 9),
            eventName: "open",
            eventType: "WebSocket",
            timestamp: new Date().toLocaleTimeString(),
            url: targetUrl,
            method: "WS",
            data: { connected: true },
          };
          setTriggerLogs((prev) => [openLog, ...prev]);
          if (showDebugLogs && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: openLog }));
          }
${joinStatements ? `${joinStatements}\n` : ""}        };

        ws.onmessage = (event) => {
          if (!isMounted) return;
          let parsed: unknown = event.data;
          try {
            parsed = JSON.parse(event.data);
          } catch {
            parsed = event.data;
          }

          const parsedObj =
            typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
              ? (parsed as Record<string, unknown>)
              : null;
          const evtName =
            parsedObj && typeof parsedObj.event === "string"
              ? parsedObj.event
              : parsedObj && typeof parsedObj.type === "string"
              ? String(parsedObj.type)
              : "message";
          const evtData =
            parsedObj && "data" in parsedObj && parsedObj.data !== undefined
              ? parsedObj.data
              : parsed;

${storeDispatchStatements ? `${storeDispatchStatements}\n` : ""}          const logEntry = {
            id: Math.random().toString(36).substring(2, 9),
            eventName: evtName,
            eventType: "WebSocket",
            timestamp: new Date().toLocaleTimeString(),
            url: "${streamUrl}",
            method: "WS",
            data: evtData,
          };
          setTriggerLogs((prev) => [logEntry, ...prev]);
          if (showDebugLogs && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: logEntry }));
          }
        };

        ws.onerror = (_event) => {
          if (!isMounted) return;
          console.warn("[WebSocket] Error on stream (${streamUrl})");
          const errLog = {
            id: Math.random().toString(36).substring(2, 9),
            eventName: "error",
            eventType: "WebSocket",
            timestamp: new Date().toLocaleTimeString(),
            url: "${streamUrl}",
            method: "WS",
            error: "WebSocket connection error",
            data: null,
          };
          setTriggerLogs((prev) => [errLog, ...prev]);
          if (showDebugLogs && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: errLog }));
          }
        };

        ws.onclose = (event) => {
          if (!isMounted) return;
          console.warn("[WebSocket] Connection closed (${streamUrl}). Reconnecting in 3s...");
          const closeLog = {
            id: Math.random().toString(36).substring(2, 9),
            eventName: "close",
            eventType: "WebSocket",
            timestamp: new Date().toLocaleTimeString(),
            url: "${streamUrl}",
            method: "WS",
            data: { code: event?.code, reason: event?.reason || "closed" },
          };
          setTriggerLogs((prev) => [closeLog, ...prev]);
          if (showDebugLogs && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: closeLog }));
          }
          reconnectTimer = setTimeout(initWs, 3000);
        };
      } catch (err) {
        console.error("[WebSocket] Failed to initialize WebSocket (${streamUrl}):", err);
        if (isMounted) {
          reconnectTimer = setTimeout(initWs, 5000);
        }
      }
    }

    initWs();

    return () => {
      isMounted = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) {
        try {
${leaveStatements ? `${leaveStatements}\n` : ""}          ws.close();
        } catch {}
      }
    };
${depsLine}`);
  });

  return effectBlocks.join("\n\n") + "\n\n";
}
