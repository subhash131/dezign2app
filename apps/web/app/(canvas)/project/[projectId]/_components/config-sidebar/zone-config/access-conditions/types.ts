import { ConditionPrimitive, SessionClaimConfig, WebAppZone } from "@workspace/canvas";
import { BackendNode } from "@/types/canvas";

export interface AccessConditionsSectionProps {
  isOpen: boolean;
  onToggle: () => void;
  leaves: ConditionPrimitive[];
  connectedPages: BackendNode[];
  parentZone?: WebAppZone;
  authClaims?: SessionClaimConfig[];
  authNodeLabel?: string;
  authNode?: BackendNode | null;
  isAuthConnected?: boolean;
  allNodes?: BackendNode[];
  onAddCondition: (type: ConditionPrimitive["type"], customKey?: string) => void;
  onRemoveCondition: (index: number) => void;
  onUpdateCondition?: (index: number, condition: ConditionPrimitive) => void;
}

export interface ClaimColumnInfo {
  dataType: "enum" | "boolean" | "number" | "string";
  enumValues?: string[];
  entityName?: string;
  columnName?: string;
}
