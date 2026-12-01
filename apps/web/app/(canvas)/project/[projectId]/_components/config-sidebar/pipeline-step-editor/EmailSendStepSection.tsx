"use client";

import React, { useMemo } from "react";
import { BackendNode, BackendEdge } from "@workspace/canvas/types";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Mail, Sparkles } from "lucide-react";
import { PipelineStepDraft, ExpectedArg } from "./types";

export interface EmailSendStepSectionProps {
  step: PipelineStepDraft;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  expectedArgs?: ExpectedArg[];
  onChange: (updated: PipelineStepDraft) => void;
  onAutoMapArguments?: () => void;
  children?: React.ReactNode;
}

export const EmailSendStepSection: React.FC<EmailSendStepSectionProps> = ({
  step,
  allNodes,
  expectedArgs,
  onChange,
  onAutoMapArguments,
  children,
}) => {
  const emailNodes = useMemo(
    () => allNodes.filter((n) => n.type === "email"),
    [allNodes],
  );

  const selectedEmailNode = useMemo(() => {
    const targetId = step.emailNodeId || step.databaseId;
    if (targetId) {
      return emailNodes.find((n) => n.id === targetId);
    }
    return emailNodes[0];
  }, [emailNodes, step.emailNodeId, step.databaseId]);

  const templates = useMemo(
    () => selectedEmailNode?.data?.templates || [],
    [selectedEmailNode],
  );

  const handleSelectEmailNode = (nodeId: string) => {
    const emailNode = emailNodes.find((n) => n.id === nodeId);
    if (!emailNode) return;
    const firstTemplate = emailNode.data?.templates?.[0];
    onChange({
      ...step,
      emailNodeId: emailNode.id,
      databaseId: emailNode.id,
      emailTemplateId: step.emailTemplateId || firstTemplate?.id,
      functionRef: {
        name: step.emailMode === "reply" ? "replyToEmail" : "sendEmail",
        importPath: "@/lib/resend",
      },
    });
  };

  const handleModeChange = (mode: "send" | "batch" | "reply") => {
    const fnName =
      mode === "batch"
        ? "sendBatchEmails"
        : mode === "reply"
          ? "replyToEmail"
          : "sendEmail";
    onChange({
      ...step,
      emailMode: mode,
      functionRef: {
        name: fnName,
        importPath: "@/lib/resend",
      },
    });
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground flex items-center gap-1">
            <Mail className="w-3 h-3 text-sky-500" /> Email Service Node
          </Label>
          <Select
            value={selectedEmailNode?.id || ""}
            onValueChange={handleSelectEmailNode}
          >
            <SelectTrigger className="h-7 text-xs">
              <SelectValue placeholder="Select Email node..." />
            </SelectTrigger>
            <SelectContent>
              {emailNodes.map((n) => (
                <SelectItem key={n.id} value={n.id}>
                  {n.data?.label || "Resend Email"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">Delivery Mode</Label>
          <Select
            value={step.emailMode || "send"}
            onValueChange={(v) =>
              handleModeChange(v as "send" | "batch" | "reply")
            }
          >
            <SelectTrigger className="h-7 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="send">Transactional Send</SelectItem>
              <SelectItem value="reply">Mailbox Reply (Threaded)</SelectItem>
              <SelectItem value="batch">Batch Send</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {templates.length > 0 && (
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">
            Template (Optional)
          </Label>
          <Select
            value={step.emailTemplateId || "none"}
            onValueChange={(val) =>
              onChange({
                ...step,
                emailTemplateId: val === "none" ? undefined : val,
              })
            }
          >
            <SelectTrigger className="h-7 text-xs font-mono">
              <SelectValue placeholder="Inline HTML/Text" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Inline HTML / Text</SelectItem>
              {templates.map((tpl) => (
                <SelectItem key={tpl.id} value={tpl.id}>
                  {tpl.name} ({tpl.subject})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {onAutoMapArguments && expectedArgs && expectedArgs.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onAutoMapArguments}
            className="text-[10px] text-sky-500 hover:text-sky-400 flex items-center gap-1"
          >
            <Sparkles className="w-3 h-3" /> Auto-map email arguments
          </button>
        </div>
      )}

      {children}
    </div>
  );
};
