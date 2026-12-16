import type { LinkedRealtimeConnectionInfo } from "../types";

export function generateWebRtcEffects(
  webrtcConnections: LinkedRealtimeConnectionInfo[],
  hasAuth: boolean,
): string {
  if (webrtcConnections.length === 0) return "";

  const rtcByUrl = new Map<string, LinkedRealtimeConnectionInfo[]>();
  webrtcConnections.forEach((conn) => {
    const url = conn.streamUrl!;
    if (!rtcByUrl.has(url)) rtcByUrl.set(url, []);
    rtcByUrl.get(url)!.push(conn);
  });

  const effectBlocks: string[] = [];
  rtcByUrl.forEach((conns, streamUrl) => {
    const rooms = Array.from(
      new Set(
        conns
          .map((c) => c.room?.trim())
          .filter((r): r is string => Boolean(r)),
      ),
    );

    const channelLabels = Array.from(
      new Set(
        conns
          .map((c) => c.eventName?.trim())
          .filter((e): e is string => Boolean(e)),
      ),
    );
    const defaultChannelLabel = channelLabels[0] || "data-channel";

    const joinStatements = rooms
      .map((r) => `          ws?.send(JSON.stringify({ action: "join", room: "${r}" }));`)
      .join("\n");

    const leaveStatements = rooms
      .map((r) => `        if (ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify({ action: "leave", room: "${r}" })); }`)
      .join("\n");

    const activeMediaConns = conns.filter((c) => c.mediaMode !== "data");
    const connHasMic = activeMediaConns.some(
      (c) =>
        c.enableMic === true ||
        (c.enableMic === undefined &&
          (c.enableAudio === true || c.mediaMode === "audio" || c.mediaMode === "audio-video")),
    );
    const connHasSpeaker = activeMediaConns.some(
      (c) =>
        c.enableSpeaker === true ||
        (c.enableSpeaker === undefined && (c.mediaMode === "audio" || c.mediaMode === "audio-video")),
    );
    const connHasCamera = activeMediaConns.some(
      (c) =>
        c.enableCamera === true ||
        (c.enableCamera === undefined &&
          (c.enableVideo === true || c.mediaMode === "video" || c.mediaMode === "audio-video")),
    );
    const connHasScreenShare = activeMediaConns.some((c) => c.enableScreenShare === true);
    const connHasRemoteVideo = activeMediaConns.some(
      (c) =>
        c.enableRemoteVideo === true ||
        (c.enableRemoteVideo === undefined &&
          (c.enableVideo === true || c.mediaMode === "video" || c.mediaMode === "audio-video")),
    );
    const connIsMedia = connHasMic || connHasSpeaker || connHasCamera || connHasScreenShare || connHasRemoteVideo;
    const customIceServer = conns.find((c) => c.iceServerUrl)?.iceServerUrl || "stun:stun.l.google.com:19302";
    const rtcServerCfg = conns.find((c) => c.rtcServerConfig)?.rtcServerConfig;
    const rtcClientCfg = conns.find((c) => c.rtcClientConfig)?.rtcClientConfig;
    const dcCfg = conns.find((c) => c.dataChannelConfig)?.dataChannelConfig;
    const resolvedChannelLabel = dcCfg?.label || defaultChannelLabel;

    const iceServersList =
      rtcServerCfg?.iceServers && rtcServerCfg.iceServers.length > 0
        ? rtcServerCfg.iceServers
        : [{ urls: customIceServer }];

    const rtcConfigObj: Record<string, unknown> = {
      iceServers: iceServersList,
    };
    if (rtcServerCfg?.iceTransportPolicy) rtcConfigObj.iceTransportPolicy = rtcServerCfg.iceTransportPolicy;
    if (rtcServerCfg?.bundlePolicy) rtcConfigObj.bundlePolicy = rtcServerCfg.bundlePolicy;
    if (rtcServerCfg?.rtcpMuxPolicy) rtcConfigObj.rtcpMuxPolicy = rtcServerCfg.rtcpMuxPolicy;
    if (rtcClientCfg?.iceCandidatePoolSize !== undefined) {
      rtcConfigObj.iceCandidatePoolSize = rtcClientCfg.iceCandidatePoolSize;
    }
    if (rtcClientCfg?.peerIdentity) rtcConfigObj.peerIdentity = rtcClientCfg.peerIdentity;
    const hasAdvancedRtcConfig =
      Boolean(rtcServerCfg?.iceTransportPolicy) ||
      Boolean(rtcServerCfg?.bundlePolicy) ||
      Boolean(rtcServerCfg?.rtcpMuxPolicy) ||
      rtcClientCfg?.iceCandidatePoolSize !== undefined ||
      Boolean(rtcClientCfg?.peerIdentity) ||
      iceServersList.length > 1 ||
      Boolean(iceServersList[0]?.username) ||
      Boolean(iceServersList[0]?.credential);

    const rtcConfigLiteral = hasAdvancedRtcConfig
      ? JSON.stringify(rtcConfigObj, null, 2).replace(/\n/g, "\n        ")
      : `{\n          iceServers: [{ urls: "${iceServersList[0]?.urls || customIceServer}" }],\n        }`;

    const buildAudioConstraint = (): string => {
      if (!connHasMic) return "false";
      const ac = rtcClientCfg?.audioConstraints;
      const devId = rtcClientCfg?.audioDeviceId;
      if (!ac && !devId) return "true";
      const obj: Record<string, unknown> = {};
      if (ac?.echoCancellation !== undefined) obj.echoCancellation = ac.echoCancellation;
      if (ac?.noiseSuppression !== undefined) obj.noiseSuppression = ac.noiseSuppression;
      if (ac?.autoGainControl !== undefined) obj.autoGainControl = ac.autoGainControl;
      if (devId) obj.deviceId = { exact: devId };
      return Object.keys(obj).length > 0 ? JSON.stringify(obj) : "true";
    };

    const buildVideoConstraint = (): string => {
      if (!connHasCamera) return "false";
      const vc = rtcClientCfg?.videoConstraints;
      const devId = rtcClientCfg?.videoDeviceId;
      if (!vc && !devId) return "true";
      const obj: Record<string, unknown> = {};
      if (vc?.width !== undefined) obj.width = vc.width;
      if (vc?.height !== undefined) obj.height = vc.height;
      if (vc?.frameRate !== undefined) obj.frameRate = vc.frameRate;
      if (vc?.aspectRatio !== undefined) obj.aspectRatio = vc.aspectRatio;
      if (vc?.facingMode) obj.facingMode = vc.facingMode;
      if (devId) obj.deviceId = { exact: devId };
      return Object.keys(obj).length > 0 ? JSON.stringify(obj) : "true";
    };

    const dcInitObj: Record<string, unknown> = {};
    if (dcCfg?.ordered !== undefined) dcInitObj.ordered = dcCfg.ordered;
    if (dcCfg?.maxRetransmits !== undefined) dcInitObj.maxRetransmits = dcCfg.maxRetransmits;
    if (dcCfg?.maxPacketLifeTime !== undefined) dcInitObj.maxPacketLifeTime = dcCfg.maxPacketLifeTime;
    if (dcCfg?.protocol) dcInitObj.protocol = dcCfg.protocol;
    if (dcCfg?.negotiated !== undefined) dcInitObj.negotiated = dcCfg.negotiated;
    if (dcCfg?.id !== undefined) dcInitObj.id = dcCfg.id;
    const dcInitArg = Object.keys(dcInitObj).length > 0 ? `, ${JSON.stringify(dcInitObj)}` : "";
    const dcBinaryType = dcCfg?.binaryType;

    const reconnectEnabled = rtcServerCfg?.reconnection?.enabled !== false;
    const reconnectBackoffMs = rtcServerCfg?.reconnection?.backoffMs ?? 3000;
    const reconnectMaxAttempts = rtcServerCfg?.reconnection?.maxAttempts;
    const heartbeatEnabled = Boolean(rtcServerCfg?.heartbeat?.enabled);
    const heartbeatIntervalMs = rtcServerCfg?.heartbeat?.intervalMs ?? 25000;
    const statsEnabled = Boolean(rtcClientCfg?.diagnostics?.statsEnabled);
    const statsIntervalMs = rtcClientCfg?.diagnostics?.statsIntervalMs ?? 2000;
    const iceRestartOnFail = rtcClientCfg?.recovery?.iceRestartOnFail === true;

    effectBlocks.push(`  // Real-time WebRTC Data Channel listener for ${conns[0]?.sourceServiceName || "Service"}
  useEffect(() => {
    let pc: RTCPeerConnection | null = null;
    let dc: RTCDataChannel | null = null;
    let ws: WebSocket | null = null;
    ${connHasMic || connHasCamera ? "let localStream: MediaStream | null = null;\n    " : ""}let isMounted = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    ${heartbeatEnabled ? "let heartbeatTimer: ReturnType<typeof setInterval> | null = null;\n    " : ""}${statsEnabled ? "let statsTimer: ReturnType<typeof setInterval> | null = null;\n    " : ""}${reconnectMaxAttempts !== undefined ? "let reconnectAttempts = 0;\n    " : ""}

    function handleIncomingData(raw: unknown, sourceChannel: string) {
      if (!isMounted) return;
      let parsed: unknown = raw;
      try {
        parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      } catch {
        parsed = raw;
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
          : sourceChannel || "message";
      const evtData =
        parsedObj && "data" in parsedObj && parsedObj.data !== undefined
          ? parsedObj.data
          : parsed;

      setTriggerLogs((prev) => [
        {
          id: Math.random().toString(36).substring(2, 9),
          eventName: evtName,
          eventType: "WebRTC",
          timestamp: new Date().toLocaleTimeString(),
          url: "${streamUrl}",
          method: "RTC",
          data: evtData,
        },
        ...prev,
      ]);
    }

    async function initWebRtc() {
      if (!isMounted) return;
      try {
        if (typeof window === "undefined" || !("RTCPeerConnection" in window)) {
          console.warn("[WebRTC] RTCPeerConnection not supported in this environment");
          return;
        }

        pc = new RTCPeerConnection(${rtcConfigLiteral});
        ${connIsMedia ? "pcRef.current = pc;\n        " : ""}
        ${connHasMic || connHasCamera ? `if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
          try {
            if (localStream) {
              try { localStream.getTracks().forEach((t) => t.stop()); } catch {}
            }
            localStream = await navigator.mediaDevices.getUserMedia({
              audio: ${buildAudioConstraint()},
              video: ${buildVideoConstraint()},
            });
            if (!isMounted || !pc) {
              localStream?.getTracks().forEach((t) => t.stop());
              return;
            }
            localMediaStreamRef.current = localStream;
            ${connHasCamera ? `if (localVideoRef.current) {
              localVideoRef.current.srcObject = localStream;
            }\n            ` : ""}setMediaActive(true);
            localStream.getTracks().forEach((track) => {
              if (isMounted && pc && localStream) {
                pc.addTrack(track, localStream);
              }
            });
          } catch (mErr) {
            console.warn("[WebRTC] Media access not available or denied:", mErr);
            if (isMounted) {
              setMediaError(mErr instanceof Error ? mErr.message : "Media permissions denied");
            }
          }
        }\n\n        ` : ""}${connHasRemoteVideo || connHasSpeaker ? `pc.ontrack = (event) => {
          if (!isMounted) return;
          console.log("[WebRTC] Received remote track:", event.track.kind);
          ${connHasRemoteVideo ? `if (remoteVideoRef.current && event.streams[0]) {
            remoteVideoRef.current.srcObject = event.streams[0];
            setMediaActive(true);
          }\n          ` : ""}${connHasSpeaker ? `if (remoteAudioRef.current && event.streams[0]) {
            remoteAudioRef.current.srcObject = event.streams[0];
            setMediaActive(true);
          }\n          ` : ""}
        };\n        ` : ""}

        if (!isMounted || !pc) return;

        // Setup local Data Channel
        dc = pc.createDataChannel("${resolvedChannelLabel}"${dcInitArg});
        ${dcBinaryType ? `dc.binaryType = "${dcBinaryType}";\n        ` : ""}dc.onopen = () => {
          if (isMounted) console.log("[WebRTC] Data channel open (${resolvedChannelLabel})");
        };
        dc.onmessage = (event) => {
          handleIncomingData(event.data, dc?.label || "${resolvedChannelLabel}");
        };
        dc.onerror = (err) => {
          if (isMounted) console.warn("[WebRTC] Data channel error:", err);
        };

        // Handle remote inbound Data Channel
        pc.ondatachannel = (event) => {
          const remoteDc = event.channel;
          ${dcBinaryType ? `remoteDc.binaryType = "${dcBinaryType}";\n          ` : ""}remoteDc.onmessage = (e) => {
            handleIncomingData(e.data, remoteDc.label);
          };
        };${iceRestartOnFail ? `

        pc.onconnectionstatechange = () => {
          if (!isMounted || !pc) return;
          if (pc.connectionState === "failed" && typeof pc.restartIce === "function") {
            console.warn("[WebRTC] Connection failed; triggering ICE restart");
            pc.restartIce();
          }
        };` : ""}${statsEnabled ? `

        statsTimer = setInterval(async () => {
          if (!isMounted || !pc) return;
          try {
            const report = await pc.getStats();
            if (report && report.size > 0) {
              console.debug("[WebRTC] Stats collected:", report.size);
            }
          } catch {}
        }, ${statsIntervalMs});` : ""}

        if (!isMounted || !pc) return;

        // Setup signaling via WebSocket
        ${hasAuth ? `const rawToken = await getAuthBearerToken();
        const token = rawToken ? rawToken.replace(/^Bearer\\s+/i, "") : null;
        const targetUrl = token ? \`${streamUrl}?token=\${encodeURIComponent(token)}\` : "${streamUrl}";` : `const targetUrl = "${streamUrl}";`}
        ws = new WebSocket(targetUrl);

        ws.onopen = async () => {
          if (!isMounted || !pc) return;
          ${reconnectMaxAttempts !== undefined ? "reconnectAttempts = 0;\n          " : ""}console.log("[WebRTC] Signaling channel connected to " + targetUrl);
          ${heartbeatEnabled ? `if (heartbeatTimer) clearInterval(heartbeatTimer);
          heartbeatTimer = setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ action: "ping" }));
            }
          }, ${heartbeatIntervalMs});\n          ` : ""}
${joinStatements ? `${joinStatements}\n` : ""}          if (isMounted && pc) {
            try {
              const offer = await pc.createOffer();
              if (!isMounted || !pc) return;
              await pc.setLocalDescription(offer);
              if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({
                  action: "signal",
                  room: ${rooms[0] ? `"${rooms[0]}"` : "undefined"},
                  signalType: "offer",
                  signalData: offer,
                }));
              }
            } catch (err) {
              console.warn("[WebRTC] Failed to create offer:", err);
            }
          }
        };

        pc.onicecandidate = (event) => {
          if (event.candidate && ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              action: "signal",
              room: ${rooms[0] ? `"${rooms[0]}"` : "undefined"},
              signalType: "candidate",
              signalData: event.candidate,
            }));
          }
        };

        ws.onmessage = async (event) => {
          if (!isMounted || !pc) return;
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === "webrtc-data") {
              handleIncomingData(msg.data, msg.event || "${defaultChannelLabel}");
              return;
            }
            if (msg.type === "webrtc-signal" || msg.action === "signal") {
              const signal = msg.signalData || msg.data;
              const sType = msg.signalType || signal?.type;
              if (sType === "offer" && isMounted && pc) {
                await pc.setRemoteDescription(new RTCSessionDescription(signal));
                if (!isMounted || !pc) return;
                const answer = await pc.createAnswer();
                if (!isMounted || !pc) return;
                await pc.setLocalDescription(answer);
                if (ws && ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({
                    action: "signal",
                    room: msg.room || ${rooms[0] ? `"${rooms[0]}"` : "undefined"},
                    signalType: "answer",
                    signalData: answer,
                  }));
                }
              } else if (sType === "answer" && isMounted && pc) {
                await pc.setRemoteDescription(new RTCSessionDescription(signal));
              } else if (sType === "candidate" && isMounted && pc && signal) {
                await pc.addIceCandidate(new RTCIceCandidate(signal));
              }
            }
          } catch {
            // Non-JSON frame ignored
          }
        };

        ws.onerror = (_event) => {
          if (!isMounted) return;
          console.warn("[WebRTC] Signaling channel error (${streamUrl})");
        };

        ws.onclose = (_event) => {
          if (!isMounted) return;
          ${heartbeatEnabled ? "if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }\n          " : ""}${
            reconnectEnabled
              ? reconnectMaxAttempts !== undefined
                ? `if (reconnectAttempts < ${reconnectMaxAttempts}) {
            reconnectAttempts += 1;
            console.warn("[WebRTC] Signaling channel closed (${streamUrl}). Reconnecting in ${reconnectBackoffMs}ms...");
            reconnectTimer = setTimeout(initWebRtc, ${reconnectBackoffMs});
          }`
                : `console.warn("[WebRTC] Signaling channel closed (${streamUrl}). Reconnecting in ${reconnectBackoffMs}ms...");
          reconnectTimer = setTimeout(initWebRtc, ${reconnectBackoffMs});`
              : `console.warn("[WebRTC] Signaling channel closed (${streamUrl}).");`
          }
        };
      } catch (err) {
        if (!isMounted) return;
        console.error("[WebRTC] Failed to initialize WebRTC (${streamUrl}):", err);
        reconnectTimer = setTimeout(initWebRtc, 5000);
      }
    }

    initWebRtc();

    return () => {
      isMounted = false;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      ${heartbeatEnabled ? `if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }\n      ` : ""}${statsEnabled ? `if (statsTimer) {
        clearInterval(statsTimer);
        statsTimer = null;
      }\n      ` : ""}
      ${connIsMedia ? `${connHasScreenShare ? `if (screenStreamRef.current) {
        try {
          screenStreamRef.current.getTracks().forEach((t) => t.stop());
        } catch {}
        screenStreamRef.current = null;
      }\n      ` : ""}${connHasMic || connHasCamera ? `if (localMediaStreamRef.current) {
        try {
          localMediaStreamRef.current.getTracks().forEach((t) => t.stop());
        } catch {}
        localMediaStreamRef.current = null;
      }\n      ` : ""}${connHasMic || connHasCamera ? `if (localStream) {
        try {
          localStream.getTracks().forEach((t) => t.stop());
        } catch {}
        localStream = null;
      }\n      ` : ""}` : ""}
      if (dc) {
        try { dc.close(); } catch {}
        dc = null;
      }
      if (pc) {
        try { pc.close(); } catch {}
        pc = null;
      }
      ${connIsMedia ? "pcRef.current = null;\n      " : ""}
      if (ws) {
        try {
${leaveStatements ? `${leaveStatements}\n` : ""}          ws.close();
        } catch {}
        ws = null;
      }
    };
  }, []);`);
  });

  return effectBlocks.join("\n\n") + "\n\n";
}
