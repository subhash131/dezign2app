import { describe, it, expect } from "vitest";
import { compileMonorepo } from "../compileMonorepo";
import { compileDatabaseNodes } from "../compileDatabaseNodes";
import { compileExpressV4Service } from "../services/express/v4";
import { compileFastAPIService } from "../services/fastapi/v0";
import { compileGoV1Service } from "../services/go/v1";
import { prepareNodeForAddition } from "../../stores/backendCanvas/node/nodeCreation";
import { NodeCreationCanvasState } from "../../stores/backendCanvas/node/types";
import { createArchitectureNodeData } from "@/app/(canvas)/project/[projectId]/_components/ArchitectureView/utils";
import { BackendNode, BackendEdge } from "@/types/canvas";

describe("Resend Email, Incoming Mails & Mailbox Compiler Integration", () => {
  it("initializes email node with default Resend outbound, receiving & mailbox settings via prepareNodeForAddition", () => {
    const rawNode: Omit<BackendNode, "fractionalIndex"> = {
      id: "node-email-1",
      type: "email",
      position: { x: 100, y: 100 },
      data: {
        label: "Support Mail",
      },
    };

    const currentState: NodeCreationCanvasState = {
      nodes: [],
      edges: [],
      pendingNodeUpserts: [],
      pendingEdgeUpserts: [],
      endpoints: [],
      pendingEndpointUpserts: [],
    };

    const result = prepareNodeForAddition(rawNode, currentState);
    const addedNode = result.nodes.find((n) => n.id === "node-email-1");

    expect(addedNode).toBeDefined();
    expect(addedNode?.data?.provider).toBe("resend");
    expect(addedNode?.data?.apiKeyEnv).toBe("RESEND_API_KEY");
    expect(addedNode?.data?.fromEmailEnv).toBe("EMAIL_FROM");
    expect(addedNode?.data?.webhookSecretEnv).toBe("RESEND_WEBHOOK_SECRET");
    expect(addedNode?.data?.capabilities?.receiving).toBe(true);
    expect(addedNode?.data?.capabilities?.mailbox).toBe(true);
    expect(addedNode?.data?.mailboxConfig?.receivingDomain).toBe("inbox.resend.app");
  });

  it("creates default graph node data for email type in createArchitectureNodeData", () => {
    const data = createArchitectureNodeData("email", "Transactional Mail", []);
    expect(data.label).toBe("Transactional Mail");
    expect(data.provider).toBe("resend");
    expect(data.apiKeyEnv).toBe("RESEND_API_KEY");
    expect(data.templates?.length).toBeGreaterThanOrEqual(2);
  });

  it("compiles Resend client, Svix webhook (email.received), mailbox APIs, Inbox UI, and Better Auth callbacks when Email is wired", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Support Desk",
        appSlug: "support-desk",
        port: "3000",
      },
    };

    const pageNode: BackendNode = {
      id: "node-page-1",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        appSlug: "support-desk",
      },
    };

    const authNode: BackendNode = {
      id: "node-auth-1",
      type: "auth",
      position: { x: -200, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "Better Auth",
        framework: "better_auth",
        version: "v1.6",
        plugins: ["bearer", "admin", "organization", "magicLink"],
        providers: {
          emailPassword: { enabled: true, requireVerification: true, minLength: 8 },
          magicLink: true,
        },
      },
    };

    const emailNode: BackendNode = {
      id: "node-email-1",
      type: "email",
      position: { x: -420, y: 0 },
      fractionalIndex: "a3",
      data: {
        label: "Resend Email",
        provider: "resend",
        apiKeyEnv: "RESEND_API_KEY",
        fromEmailEnv: "EMAIL_FROM",
        webhookSecretEnv: "RESEND_WEBHOOK_SECRET",
        defaultFromEmail: "Support <support@acme.dev>",
        capabilities: {
          transactional: true,
          batch: true,
          webhooks: true,
          receiving: true,
          mailbox: true,
          attachments: true,
        },
        mailboxConfig: {
          receivingDomain: "support.acme.dev",
          addresses: ["support@acme.dev"],
          generateInboxUi: true,
        },
      },
    };

    const edges: BackendEdge[] = [
      {
        id: "edge-webapp-page",
        source: "node-webapp-1",
        sourceHandle: "public-in",
        target: "node-page-1",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "e0",
      },
      {
        id: "edge-auth-webapp",
        source: "node-auth-1",
        sourceHandle: "auth-out",
        target: "node-webapp-1",
        targetHandle: "auth-in",
        type: "connection",
        fractionalIndex: "e1",
      },
      {
        id: "edge-email-auth",
        source: "node-email-1",
        sourceHandle: "injects-plugin-out",
        target: "node-auth-1",
        targetHandle: "email-plugin-in",
        type: "identity-connection",
        fractionalIndex: "e2",
      },
    ];

    const result = compileMonorepo([webAppNode, pageNode, authNode, emailNode], [], [], edges);

    // 1. Core Resend client with outbound + receiving + reply helpers
    const resendFile = result.files.find((f) => f.filename === "apps/support-desk/lib/resend.ts");
    expect(resendFile).toBeDefined();
    expect(resendFile?.content).toContain('import { Resend } from "resend";');
    expect(resendFile?.content).toContain(".emails.receiving.get");
    expect(resendFile?.content).toContain(".emails.receiving.list");
    expect(resendFile?.content).toContain(".emails.receiving.attachments.get");
    expect(resendFile?.content).toContain("In-Reply-To");

    // 2. Svix-verified Resend Webhook (raw text body + email.received ingestion)
    const webhookRoute = result.files.find(
      (f) => f.filename === "apps/support-desk/app/api/webhooks/resend/route.ts",
    );
    expect(webhookRoute).toBeDefined();
    expect(webhookRoute?.content).toContain("await req.text()");
    expect(webhookRoute?.content).toContain("svix-id");
    expect(webhookRoute?.content).toContain("resend.webhooks.verify");
    expect(webhookRoute?.content).toContain('case "email.received"');
    expect(webhookRoute?.content).toContain("ingestInboundEmailById");

    // 3. Mailbox API routes & UI
    expect(
      result.files.find((f) => f.filename === "apps/support-desk/app/api/email/send/route.ts"),
    ).toBeDefined();
    expect(
      result.files.find((f) => f.filename === "apps/support-desk/app/api/mailbox/messages/route.ts"),
    ).toBeDefined();
    expect(
      result.files.find((f) => f.filename === "apps/support-desk/app/api/mailbox/messages/[id]/route.ts"),
    ).toBeDefined();
    expect(
      result.files.find((f) => f.filename === "apps/support-desk/app/api/mailbox/reply/route.ts"),
    ).toBeDefined();
    expect(
      result.files.find((f) => f.filename === "apps/support-desk/app/api/mailbox/sync/route.ts"),
    ).toBeDefined();
    expect(
      result.files.find((f) => f.filename === "apps/support-desk/components/mailbox/mailbox-inbox.tsx"),
    ).toBeDefined();

    // 4. Better Auth wired with Resend callbacks
    const authFile = result.files.find((f) => f.filename === "apps/support-desk/lib/auth.ts");
    expect(authFile).toBeDefined();
    expect(authFile?.content).toContain('import { Resend } from "resend";');
    expect(authFile?.content).toContain("sendResetPassword");
    expect(authFile?.content).toContain("sendVerificationEmail");
    expect(authFile?.content).toContain("sendMagicLink");
    expect(authFile?.content).toContain("sendInvitationEmail");

    // 5. package.json & .env
    const pkgFile = result.files.find((f) => f.filename === "apps/support-desk/package.json");
    const pkgJson = JSON.parse(pkgFile!.content);
    expect(pkgJson.dependencies["resend"]).toBe("^6.21.0");

    const envFile = result.files.find((f) => f.filename === "apps/support-desk/.env");
    expect(envFile?.content).toContain("RESEND_API_KEY=");
    expect(envFile?.content).not.toContain("your_api_key_here");
    expect(envFile?.content).not.toContain("re_your_resend_api_key_here");
    expect(envFile?.content).toContain("EMAIL_FROM=Support <support@acme.dev>");
    expect(envFile?.content).toContain("RESEND_WEBHOOK_SECRET=");
    expect(envFile?.content).not.toContain("whsec_your_resend_webhook_secret_here");
    expect(envFile?.content).toContain("RESEND_RECEIVING_DOMAIN=support.acme.dev");
  });

  it("synthesizes email_message, email_attachment, and email_webhook_event tables into database package", () => {
    const emailNode: BackendNode = {
      id: "node-email-db",
      type: "email",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Resend Mailbox",
        provider: "resend",
        capabilities: { mailbox: true, receiving: true, webhooks: true },
      },
    };

    const dbResult = compileDatabaseNodes([emailNode], []);
    const connectionFile = dbResult.files.find((f) => f.filename === "connection.ts");

    expect(connectionFile).toBeDefined();
    expect(connectionFile?.content).toContain('CREATE TABLE IF NOT EXISTS \\"email_message\\"');
    expect(connectionFile?.content).toContain('CREATE TABLE IF NOT EXISTS \\"email_attachment\\"');
    expect(connectionFile?.content).toContain('CREATE TABLE IF NOT EXISTS \\"email_webhook_event\\"');
    expect(dbResult.files.find((f) => f.filename === "helpers/emailMessage.ts")).toBeDefined();
  });

  it("compiles Express, FastAPI, and Go Resend client & webhook handlers plus email_send pipeline step", () => {
    const serviceNode: BackendNode = {
      id: "srv-mail-1",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Notification Service",
        port: "8080",
        endpoints: [
          {
            id: "ep-send",
            name: "sendWelcome",
            type: "POST",
            route: "/notify/welcome",
            pipelineSteps: [
              {
                id: "step-email-1",
                name: "Send Welcome Email",
                type: "email_send",
                emailNodeId: "node-email-srv",
                emailMode: "send",
                outputVariable: "emailRes",
                inputBindings: [
                  { argName: "to", source: { kind: "req_body", field: "email" } },
                  { argName: "subject", source: { kind: "inline", value: "Welcome!" } },
                  { argName: "html", source: { kind: "inline", value: "<p>Hi</p>" } },
                ],
              },
            ],
          },
        ],
      },
    };

    const emailNode: BackendNode = {
      id: "node-email-srv",
      type: "email",
      position: { x: 250, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Resend", provider: "resend" },
    };

    const edges: BackendEdge[] = [
      {
        id: "e-srv-email",
        source: "srv-mail-1",
        target: "node-email-srv",
        type: "connection",
        fractionalIndex: "e0",
      },
    ];

    const expressRes = compileExpressV4Service(serviceNode, [], [], [serviceNode, emailNode], edges);
    expect(expressRes.files.find((f) => f.filename === "src/lib/resend.ts")).toBeDefined();
    expect(expressRes.files.find((f) => f.filename === "src/routes/resendWebhook.ts")?.content).toContain(
      "resend.webhooks.verify",
    );
    const routeFile = expressRes.files.find(
      (f) =>
        f.filename.startsWith("src/routes/") &&
        f.filename !== "src/routes/index.ts" &&
        f.filename !== "src/routes/resendWebhook.ts",
    );
    expect(routeFile).toBeDefined();
    expect(routeFile?.content).toContain("await sendEmail(");

    const fastApiRes = compileFastAPIService(serviceNode, [], [], [serviceNode, emailNode], edges);
    expect(fastApiRes.files.find((f) => f.filename === "app/lib/resend_client.py")).toBeDefined();
    expect(fastApiRes.files.find((f) => f.filename === "app/routers/resend_webhook.py")?.content).toContain(
      "svix.webhooks",
    );

    const goRes = compileGoV1Service(serviceNode, [], [], [serviceNode, emailNode], edges);
    expect(goRes.files.find((f) => f.filename === "internal/email/resend.go")).toBeDefined();
    expect(goRes.files.find((f) => f.filename === "internal/handlers/resend_webhook.go")?.content).toContain(
      "svix-webhooks/go",
    );
  });

  it("resolves template to/cc/bcc/replyTo/from/subject/html from Email node when emailTemplateId is set with only variable bindings", () => {
    const emailNode: BackendNode = {
      id: "node-email-tpl",
      type: "email",
      position: { x: 250, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Resend",
        provider: "resend",
        templates: [
          {
            id: "tpl-welcome",
            name: "welcome",
            to: "{{email}}",
            cc: "ops@acme.dev; lead@acme.dev",
            bcc: "archive@acme.dev",
            replyTo: "{{replyList}}",
            from: "Welcome <welcome@acme.dev>",
            subject: "Welcome to {{appName}}",
            mode: "html",
            html: "<h1>Hello {{name}}</h1>",
            variables: [
              { name: "email", type: "string", required: true },
              { name: "replyList", type: "string[]", required: false },
              { name: "appName", type: "string", required: true },
              { name: "name", type: "string", required: true },
            ],
          },
        ],
      },
    };

    const serviceNode: BackendNode = {
      id: "srv-mail-tpl",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Notification Service",
        port: "8080",
        endpoints: [
          {
            id: "ep-tpl-send",
            name: "sendWelcomeTpl",
            type: "POST",
            route: "/notify/welcome-tpl",
            pipelineSteps: [
              {
                id: "step-email-tpl-1",
                name: "Send welcome",
                type: "email_send",
                emailNodeId: "node-email-tpl",
                emailTemplateId: "tpl-welcome",
                emailMode: "send",
                outputVariable: "emailRes",
                inputBindings: [
                  { argName: "email", source: { kind: "req_body", field: "email" } },
                  { argName: "replyList", source: { kind: "req_body", field: "replyList" } },
                  { argName: "appName", source: { kind: "inline", value: "Dezign2App" } },
                  { argName: "name", source: { kind: "req_body", field: "name" } },
                ],
              },
            ],
          },
        ],
      },
    };

    const res = compileExpressV4Service(serviceNode, [], [], [serviceNode, emailNode], []);
    const resendFile = res.files.find((f) => f.filename === "src/lib/resend.ts");
    expect(resendFile?.content).toContain("cc?: string | string[];");
    expect(resendFile?.content).toContain("bcc?: string | string[];");
    const routeFile = res.files.find(
      (f) =>
        f.filename.startsWith("src/routes/") &&
        f.filename !== "src/routes/index.ts" &&
        f.filename !== "src/routes/resendWebhook.ts",
    );
    expect(routeFile?.content).toContain('from: "Welcome <welcome@acme.dev>"');
    expect(routeFile?.content).toContain('cc: ["ops@acme.dev", "lead@acme.dev"]');
    expect(routeFile?.content).toContain('bcc: "archive@acme.dev"');
    expect(routeFile?.content).toContain("replyTo: body.replyList");
    expect(routeFile?.content).toContain("Welcome to ${");
    expect(routeFile?.content).toContain("<h1>Hello ${");

    const webhookServiceNode: BackendNode = {
      ...serviceNode,
      data: {
        ...serviceNode.data,
        endpoints: [
          ...(serviceNode.data?.endpoints || []),
          {
            id: "ep-bounce",
            name: "handleBounce",
            type: "POST",
            route: "/notify/bounced",
            pipelineSteps: [],
          },
        ],
      },
    };
    const webhookRes = compileExpressV4Service(
      webhookServiceNode,
      [],
      [],
      [
        webhookServiceNode,
        {
          ...emailNode,
          data: {
            ...emailNode.data,
            webhookHandlers: [
              {
                id: "wh-failures",
                events: ["email.bounced", "email.complained"],
                pipelineSteps: [
                  {
                    id: "wh-step-1",
                    name: "Capture bounced email",
                    type: "variable",
                    outputVariable: "bouncedEmailId",
                    variableOperation: "declare",
                    declarationKind: "const",
                    variableDataType: "string",
                    variableSource: { kind: "req_body", field: "data.email_id" },
                  },
                ],
              },
            ],
          },
        },
      ],
      [
        {
          id: "e-webhook-bounce",
          source: "node-email-tpl",
          target: "srv-mail-tpl",
          sourceHandle: "email-out-webhook-wh-failures",
          targetHandle: "endpoint-in-ep-bounce",
          type: "message",
          fractionalIndex: "e0",
          data: {
            emailWebhookHandlerId: "wh-failures",
            emailWebhookEvents: ["email.bounced", "email.complained"],
            label: "email.bounced, email.complained",
          },
        },
      ],
    );
    const webhookFile = webhookRes.files.find(
      (f) => f.filename === "src/routes/resendWebhook.ts",
    );
    expect(webhookFile?.content).toContain("dispatchTargets");
    expect(webhookFile?.content).toContain('"email.bounced"');
    expect(webhookFile?.content).toContain('"email.complained"');
    expect(webhookFile?.content).toContain('"/notify/bounced"');
    expect(webhookFile?.content).toContain("const bouncedEmailId");
    expect(webhookFile?.content).toContain("payload.data.email_id");
  });
});
