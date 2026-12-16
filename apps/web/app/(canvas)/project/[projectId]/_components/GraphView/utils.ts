import type {
  BackendNodeType,
  BackendNodeData,
  BackendNode,
  PageSection,
} from "@workspace/canvas/types";
import {
  parsePageRoute,
  DEFAULT_ZONES,
  getDefaultNodeEnvVars,
  createDefaultLangGraphNodeData,
  buildEmailData,
} from "@workspace/canvas";
import { toVarName } from "@/lib/compiler/utils";

export function createGraphNodeData(
  type: BackendNodeType,
  label: string,
  existingNodes: BackendNode[],
): BackendNodeData {
  const data = getRawGraphNodeData(type, label, existingNodes);
  if (!data.envVars || data.envVars.length === 0) {
    const defaults = getDefaultNodeEnvVars(type, data);
    if (defaults.length > 0) {
      data.envVars = defaults;
    }
  }
  return data;
}

function getRawGraphNodeData(
  type: BackendNodeType,
  label: string,
  existingNodes: BackendNode[],
): BackendNodeData {
  const baseData: BackendNodeData = {
    label: label || "",
  };

  if (type === "webApp") {
    const existingWebApps = existingNodes.filter((n) => n.type === "webApp");
    const count = existingWebApps.length;
    const effectiveLabel = label || "";
    const slug = effectiveLabel
      ? effectiveLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")
      : `web-app-${count + 1}`;
    const existingPorts = new Set(
      existingNodes
        .filter((n) => n.type === "webApp")
        .map((n) => parseInt(String(n.data?.port || "3000"), 10))
        .filter((p) => !isNaN(p)),
    );
    let nextPort = 3000;
    while (existingPorts.has(nextPort)) {
      nextPort++;
    }

    return {
      ...baseData,
      label: effectiveLabel,
      appSlug: slug,
      port: String(nextPort),
      zones: DEFAULT_ZONES,
    };
  }

  if (type === "service") {
    const existingPorts = new Set(
      existingNodes
        .filter((n) => n.type === "service")
        .map((n) => parseInt(String(n.data?.port || "8080"), 10))
        .filter((p) => !isNaN(p)),
    );
    let nextPort = 8080;
    while (existingPorts.has(nextPort)) {
      nextPort++;
    }

    const existingGrpcPorts = new Set(
      existingNodes
        .filter((n) => n.type === "service")
        .map((n) => parseInt(String(n.data?.grpcPort || "50051"), 10))
        .filter((p) => !isNaN(p)),
    );
    let nextGrpcPort = 50051;
    while (existingGrpcPorts.has(nextGrpcPort)) {
      nextGrpcPort++;
    }

    return {
      ...baseData,
      port: String(nextPort),
      grpcPort: String(nextGrpcPort),
      inputs: [],
      logic: [],
      outputs: [],
    };
  }

  if (type === "transformer") {
    const existingTransformers = existingNodes.filter((n) => n.type === "transformer");
    const existingNames = new Set(
      existingTransformers
        .map((n) => toVarName(n.data?.functionName || n.data?.label || "").toLowerCase())
        .filter(Boolean),
    );
    let fnName = label ? toVarName(label) : "";
    if (fnName && existingNames.has(fnName.toLowerCase())) {
      let counter = 2;
      while (existingNames.has(`${fnName.toLowerCase()}${counter}`)) {
        counter++;
      }
      fnName = `${fnName}${counter}`;
    }
    return {
      ...baseData,
      label: fnName,
      functionName: fnName,
      scope: "global",
      inputSchema: [
        { id: "in_name", name: "name", type: "string", required: true },
      ],
      logicMode: "code",
      code: "return {\n  slug: name.toLowerCase().replace(/\\s+/g, '-'),\n};",
      returnSchema: [
        { id: "out_slug", name: "slug", type: "string", required: true },
      ],
    };
  }

  if (type === "transformer_ref") {
    return {
      ...baseData,
      label: label || "Transformer Ref",
    };
  }

  if (type === "hook") {
    return {
      ...baseData,
      hookName: label || "",
      scope: "global",
      hookType: "query",
      inputParams: [],
      returnSchema: [],
    };
  }

  if (type === "hook_ref") {
    return {
      ...baseData,
      label: label || "Hook Ref",
    };
  }

  if (type === "types") {
    return {
      ...baseData,
      label: label || "",
      scope: "global",
      definitionMode: "visual",
      types: [
        {
          id: `type-${Date.now()}-1`,
          name: "CustomType",
          kind: "interface",
          description: "Reusable type definition",
          fields: [
            { id: "f-1", name: "id", type: "string", required: true, isArray: false },
            { id: "f-2", name: "name", type: "string", required: true, isArray: false },
            { id: "f-3", name: "createdAt", type: "string", required: true, isArray: false },
          ],
        },
      ],
      rawTypeScript: `export interface CustomType {\n  id: string;\n  name: string;\n  createdAt: string;\n}\n`,
    };
  }

  if (type === "webPage") {
    return {
      ...baseData,
      label: label ? parsePageRoute(label) : "",
      sections: [
        {
          id: `sec-${Date.now()}`,
          name: "Main Section",
          renderMode: "server",
          loadStrategy: "eager",
          actions: [
            {
              id: `evt-${Date.now()}`,
              name: "pageLoad",
              event: "pageLoad",
            },
          ],
        } satisfies PageSection,
      ],
    };
  }

  if (type === "external") {
    return {
      ...baseData,
      actions: [],
    };
  }

  if (type === "kafka") {
    return {
      ...baseData,
      topics: [],
      kafkaBroker: {},
    };
  }

  if (type === "redis-streams") {
    return {
      ...baseData,
      streams: [],
      redisBroker: {},
    };
  }

  if (type === "sqs") {
    return {
      ...baseData,
      queues: [],
      sqsBroker: {},
    };
  }

  if (type === "redis-pubsub") {
    return {
      ...baseData,
      channels: [],
    };
  }

  if (type === "websocket") {
    return {
      ...baseData,
      label: label || "WebSocket",
      engine: "ws",
      attachMode: "attach",
      serverConfig: {
        enabled: false,
      },
      emitters: [],
      listeners: [],
      clientEmitters: [],
      clientListeners: [],
    };
  }

  if (type === "webrtc") {
    return {
      ...baseData,
      label: label || "WebRTC",
      topology: "mesh",
      signalingTransport: "websocket",
      attachMode: "attach",
      rtcServerConfig: {
        enabled: true,
        signalingTransport: "websocket",
        path: "/webrtc-signal",
        trickleIce: true,
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      },
      rtcClientConfig: {
        enabled: true,
        autoConnect: true,
        peerRole: "peer",
        mediaMode: "data",
        enableDataChannel: true,
        dataChannelLabel: "data-channel",
      },
      rtcEmitters: [],
      rtcListeners: [],
      rtcClientEmitters: [],
      rtcClientListeners: [],
    };
  }

  if (type === "storage") {
    return {
      ...baseData,
      buckets: [],
    };
  }

  if (
    type === "storage_operation_ref" ||
    type === "storage_ref" ||
    type === "bucket_ref"
  ) {
    return {
      ...baseData,
      label: label || "Bucket Ref",
      storageOperations: [],
    };
  }

  if (type === "worker") {
    return {
      ...baseData,
      tasks: [],
    };
  }

  if (type === "serverless" || type === "api_gateway") {
    return {
      ...baseData,
      endpoints: [],
      ...(type === "api_gateway" ? { authRules: [] } : {}),
    };
  }

  if (type === "search_index") {
    return {
      ...baseData,
      searchSources: [],
    };
  }

  if (type === "load_balancer") {
    return {
      ...baseData,
      targetGroups: [],
    };
  }

  if (type === "llm" || type === "mcp_server") {
    return {
      ...baseData,
      prompts: [],
      tools: [],
      ...(type === "mcp_server" ? { resources: [] } : {}),
    };
  }

  if (type === "langgraph") {
    return {
      ...baseData,
      ...createDefaultLangGraphNodeData(label || "LangGraph Agent"),
    };
  }

  if (type === "state_store") {
    const existingStores = existingNodes.filter((n) => n.type === "state_store");
    const count = existingStores.length;
    const defaultLabel = label || `AppStore${count > 0 ? count + 1 : ""}`;
    return {
      ...baseData,
      label: defaultLabel,
      storeName: defaultLabel,
      fields: [
        { id: crypto.randomUUID(), name: "value", type: "string", defaultValue: "" },
      ],
      actions: [],
    };
  }

  if (type === "browser_storage") {
    const existingStores = existingNodes.filter((n) => n.type === "browser_storage");
    const count = existingStores.length;
    const defaultLabel = label || `BrowserStorage${count > 0 ? count + 1 : ""}`;
    return {
      ...baseData,
      label: defaultLabel,
      storageName: defaultLabel,
      storageEngine: "localStorage",
      namespace: "",
      keys: [
        {
          id: crypto.randomUUID(),
          name: "auth_token",
          type: "string",
          defaultValue: "",
          description: "Authentication / Session Token",
        },
      ],
    };
  }

  if (type === "payments") {
    return {
      ...baseData,
      label: label || "Payment",
      provider: "creem",
      version: "v1.0",
      integrationMode: "better_auth_plugin",
      apiKeyEnv: "CREEM_API_KEY",
      webhookSecretEnv: "CREEM_WEBHOOK_SECRET",
      testModeEnv: "CREEM_TEST_MODE",
      successUrl: "/billing/success",
      gracePeriodDays: 3,
      capabilities: {
        portal: true,
        subscriptionManagement: true,
        transactions: true,
        discounts: false,
        licenses: false,
        credits: false,
        meters: false,
      },
      plans: [
        { id: "plan-free", name: "Free Tier", price: "$0", billingType: "recurring", interval: "monthly" },
        { id: "plan-pro", name: "Pro Plan", price: "$29", billingType: "recurring", interval: "monthly" },
        { id: "plan-enterprise", name: "Enterprise", price: "$199", billingType: "recurring", interval: "monthly" },
      ],
    };
  }

  if (type === "email") {
    return {
      ...baseData,
      ...buildEmailData({ label: label || "Email" }),
    };
  }

  if (type === "auth") {
    return {
      ...baseData,
      label: label || "Auth Server",
      framework: "better_auth",
      version: "v1.4",
      providers: {
        emailPassword: {
          enabled: true,
          requireVerification: false,
          minLength: 8,
          requireUppercase: true,
          requireNumbers: true,
          requireSpecialChars: false,
          rateLimit: {
            maxAttempts: 5,
            windowSeconds: 60,
            lockoutDurationSeconds: 900,
          },
        },
        socialEnabled: false,
        oauth: [],
        accountLinking: {
          policy: "merge",
          trustedProviders: [],
          allowDifferentEmails: false,
        },
        magicLink: false,
        passkey: false,
      },
      plugins: ["bearer", "admin", "organization"],
      organization: {
        enabled: true,
      },
    };
  }

  return baseData;
}
