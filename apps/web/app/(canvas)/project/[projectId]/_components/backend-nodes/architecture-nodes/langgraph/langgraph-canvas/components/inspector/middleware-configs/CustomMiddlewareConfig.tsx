import React from "react";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import type { MiddlewareConfigProps } from "./types";
import {
  BusinessLogicBlock,
  generateCodeWithAIResult,
} from "@/app/(canvas)/project/[projectId]/_components/shared/BusinessLogicBlock";

export function CustomMiddlewareConfig({
  data,
  onUpdate,
}: MiddlewareConfigProps) {
  const params = useParams();
  const projectId =
    typeof params?.projectId === "string" ? params.projectId : undefined;

  return (
    <BusinessLogicBlock
      mode={data.implementationMode || "natural_language"}
      onModeChange={(implementationMode) => onUpdate({ implementationMode })}
      prompt={data.prompt || ""}
      onPromptChange={(prompt) => onUpdate({ prompt })}
      code={data.customBody || ""}
      onCodeChange={(customBody) => onUpdate({ customBody })}
      nodeId={data.middlewareId}
      title="Custom Middleware Logic"
      description="Define interceptor rules in natural language or write a custom middleware function"
      codePlaceholder={
        '// Write function body ONLY (available vars: request, state, next)\nconsole.log("Before request:", request);\nconst response = await next();\nconsole.log("After response:", response);\nreturn response;'
      }
      onGenerateCode={async () => {
        const result = await generateCodeWithAIResult({
          contextType: "middleware",
          projectId,
          nodeId: data.middlewareId,
          middlewareName: data.name || data.label || "CustomMiddleware",
          prompt: data.prompt,
        });
        onUpdate({
          customBody: result.code,
          implementationMode: "code",
        });
        if (result.isFallback) {
          toast.info("Generated middleware template (AI service unavailable)");
        } else {
          toast.success("Middleware code generated");
        }
      }}
    />
  );
}
