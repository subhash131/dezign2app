import { describe, expect, it } from "vitest";
import { BackendNode } from "@/types/canvas";
import { compileNextjsV16WebClient } from "../webClients/nextjs/v16";
import { generateDockerFiles } from "../generators/dockerGenerator";

describe("WebAppNode custom PORT handling", () => {
  it("emits -p <port> in package.json dev and start scripts from webAppNode.data.port", () => {
    const webAppNode: BackendNode = {
      id: "web-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Customer App",
        appSlug: "customer-app",
        port: "4200",
      },
    };

    const result = compileNextjsV16WebClient(
      [],
      [],
      [],
      [webAppNode],
      [],
      "Test Project",
      [],
      "customer-app",
      webAppNode,
    );

    const pkgFile = result.files.find((f) => f.filename === "package.json");
    expect(pkgFile).toBeDefined();
    const pkg = JSON.parse(pkgFile!.content);
    expect(pkg.scripts.dev).toBe("next dev -p 4200");
    expect(pkg.scripts.start).toBe("next start -p 4200");
  });

  it("falls back to PORT envVars exampleValue when data.port is unset", () => {
    const webAppNode: BackendNode = {
      id: "web-2",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Admin App",
        appSlug: "admin-app",
        envVars: [{ id: "app-port", name: "PORT", exampleValue: "4500" }],
      },
    };

    const result = compileNextjsV16WebClient(
      [],
      [],
      [],
      [webAppNode],
      [],
      "Test Project",
      [],
      "admin-app",
      webAppNode,
    );

    const pkgFile = result.files.find((f) => f.filename === "package.json");
    expect(pkgFile).toBeDefined();
    const pkg = JSON.parse(pkgFile!.content);
    expect(pkg.scripts.dev).toBe("next dev -p 4500");
    expect(pkg.scripts.start).toBe("next start -p 4500");
  });

  it("uses WebAppNode port in Dockerfile, docker-compose.yml, and dev-setup.sh", () => {
    const webAppNode: BackendNode = {
      id: "web-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Customer App",
        appSlug: "customer-app",
        port: "4200",
      },
    };

    const files = generateDockerFiles({
      nodes: [webAppNode],
      edges: [],
      services: [],
      webApps: [{ id: "web-1", name: "Customer App", folderName: "customer-app" }],
      projectName: "ShopApp",
    });

    const dockerfile = files.find((f) => f.filename === "apps/customer-app/Dockerfile");
    expect(dockerfile?.content).toContain("ENV PORT=4200");
    expect(dockerfile?.content).toContain("EXPOSE 4200");
    expect(dockerfile?.content).toContain("http://localhost:4200");

    const compose = files.find((f) => f.filename === "docker-compose.yml");
    expect(compose?.content).toContain('"4200:4200"');
    expect(compose?.content).toContain("PORT=4200");

    const devSh = files.find((f) => f.filename === "dev-setup.sh");
    expect(devSh?.content).toContain("http://localhost:4200");
  });
});
