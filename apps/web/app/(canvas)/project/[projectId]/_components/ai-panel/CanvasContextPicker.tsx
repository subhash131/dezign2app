"use client";

import React, { useMemo, useState, useEffect, useRef } from "react";
import {
  AtSign,
  Box,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  Folder,
  KeyRound,
  Layers,
  Radio,
  Route,
  Search,
  X,
} from "lucide-react";
import type {
  CanvasContextReference,
  CanvasContextRefKind,
  CanvasSubItemKind,
} from "@workspace/types";
import {
  deduplicateCanvasContextReferences,
  getCanvasContextReferenceKey,
} from "@workspace/types";
import type { BackendNode, SimulationTestCase } from "@/types/canvas";
import type {
  EndpointWithNode,
  EventWithNode,
  IdentityProviderWithNode,
} from "@/lib/stores/backendCanvasStore";
import { Button } from "@workspace/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";

export interface BuildCanvasContextOptionsInput {
  nodes: readonly BackendNode[];
  endpoints: readonly EndpointWithNode[];
  events: readonly EventWithNode[];
  identityProviders?: readonly IdentityProviderWithNode[];
  testCases: readonly SimulationTestCase[];
}

export interface PickerTreeItem {
  key: string;
  label: string;
  subtitle?: string;
  group: string;
  reference?: CanvasContextReference;
  children?: PickerTreeItem[];
}

type UnknownRecord = Record<string, unknown>;

function asRecord(val: unknown): UnknownRecord | undefined {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as UnknownRecord)
    : undefined;
}

function asArray(val: unknown): UnknownRecord[] {
  return Array.isArray(val)
    ? val.filter(
        (item): item is UnknownRecord =>
          typeof item === "object" && item !== null,
      )
    : [];
}

function strField(rec: UnknownRecord | undefined, ...keys: string[]): string {
  if (!rec) return "";
  for (const k of keys) {
    const v = rec[k];
    if (typeof v === "string" && v.trim().length > 0) return v.trim();
  }
  return "";
}

function getNodeDisplayLabel(node: BackendNode): string {
  const data = asRecord(node.data);
  return (
    strField(data, "label", "name", "tableName", "route") || node.id
  );
}

function makeSubItem(params: {
  subKind: CanvasSubItemKind;
  id: string;
  name: string;
  path: string;
  parentNodeId: string;
  parentNodeName: string;
  parentNodeType: string;
  ancestorIds?: string[];
  subtitle?: string;
  group: string;
  children?: PickerTreeItem[];
}): PickerTreeItem {
  return {
    key: `sub:${params.parentNodeId}:${params.subKind}:${(params.ancestorIds ?? []).join("/")}:${params.id}`,
    label: params.name,
    subtitle: params.subtitle,
    group: params.group,
    reference: {
      kind: "subItem",
      subKind: params.subKind,
      id: params.id,
      name: params.name,
      path: params.path,
      parentNodeId: params.parentNodeId,
      parentNodeName: params.parentNodeName,
      parentNodeType: params.parentNodeType,
      ...(params.ancestorIds && params.ancestorIds.length > 0
        ? { ancestorIds: params.ancestorIds }
        : {}),
    },
    ...(params.children && params.children.length > 0
      ? { children: params.children }
      : {}),
  };
}

function buildPipelineStepTreeItems(params: {
  steps: UnknownRecord[];
  parentNodeId: string;
  parentNodeName: string;
  parentNodeType: string;
  parentPath: string;
  ancestorIds: string[];
}): PickerTreeItem[] {
  return params.steps.map((step, idx) => {
    const stepId = strField(step, "id") || `step_${idx + 1}`;
    const stepName =
      strField(step, "label", "name", "type") || `Step ${idx + 1}`;
    const stepType = strField(step, "type");
    return makeSubItem({
      subKind: "pipelineStep",
      id: stepId,
      name: stepName,
      path: `${params.parentPath} > Pipeline Steps > ${stepName}`,
      parentNodeId: params.parentNodeId,
      parentNodeName: params.parentNodeName,
      parentNodeType: params.parentNodeType,
      ancestorIds: params.ancestorIds,
      subtitle: stepType || "step",
      group: "Pipeline Steps",
    });
  });
}

function buildNodeSubgroups(params: {
  node: BackendNode;
  nodeLabel: string;
  nodeType: string;
  endpoints: readonly EndpointWithNode[];
  events: readonly EventWithNode[];
  identityProviders: readonly IdentityProviderWithNode[];
  testCases: readonly SimulationTestCase[];
}): PickerTreeItem[] {
  const { node, nodeLabel, nodeType, endpoints, events, identityProviders, testCases } = params;
  const data = asRecord(node.data);
  const subgroups: PickerTreeItem[] = [];

  // 1. WebPage -> Sections -> (Actions -> Action Steps, State Objects, Components)
  if (nodeType === "webPage") {
    const sections = asArray(data?.sections);
    if (sections.length > 0) {
      const sectionItems: PickerTreeItem[] = sections.map((sec, sIdx) => {
        const secId = strField(sec, "id") || `sec_${sIdx + 1}`;
        const secName = strField(sec, "name", "label") || `Section ${sIdx + 1}`;
        const secPath = `${nodeLabel} > ${secName}`;
        const secSubgroups: PickerTreeItem[] = [];

        const actions = asArray(sec.actions);
        if (actions.length > 0) {
          secSubgroups.push({
            key: `folder:${node.id}:${secId}:actions`,
            label: "Actions",
            subtitle: `${actions.length} item(s)`,
            group: "Section Subgroups",
            children: actions.map((act, aIdx) => {
              const actId = strField(act, "id") || `act_${aIdx + 1}`;
              const actName = strField(act, "name", "event", "type") || `Action ${aIdx + 1}`;
              const actEvent = strField(act, "event", "type");
              const actPath = `${secPath} > Actions > ${actName}`;
              const actionSteps = asArray(act.actionSteps ?? act.steps);
              const stepItems = actionSteps.map((st, stIdx) => {
                const stId = strField(st, "id") || `astep_${stIdx + 1}`;
                const stName = strField(st, "label", "name", "type") || `Step ${stIdx + 1}`;
                return makeSubItem({
                  subKind: "actionStep",
                  id: stId,
                  name: stName,
                  path: `${actPath} > ${stName}`,
                  parentNodeId: node.id,
                  parentNodeName: nodeLabel,
                  parentNodeType: nodeType,
                  ancestorIds: [secId, actId],
                  subtitle: strField(st, "type") || "actionStep",
                  group: "Action Steps",
                });
              });

              return makeSubItem({
                subKind: "sectionAction",
                id: actId,
                name: actName,
                path: actPath,
                parentNodeId: node.id,
                parentNodeName: nodeLabel,
                parentNodeType: nodeType,
                ancestorIds: [secId],
                subtitle: actEvent || "action",
                group: "Actions",
                children: stepItems,
              });
            }),
          });
        }

        const stateObjs = asArray(sec.stateObjects);
        if (stateObjs.length > 0) {
          secSubgroups.push({
            key: `folder:${node.id}:${secId}:stateObjects`,
            label: "State Objects",
            subtitle: `${stateObjs.length} item(s)`,
            group: "Section Subgroups",
            children: stateObjs.map((st, stIdx) => {
              const stId = strField(st, "id") || `state_${stIdx + 1}`;
              const stName = strField(st, "name", "label") || `State ${stIdx + 1}`;
              return makeSubItem({
                subKind: "sectionState",
                id: stId,
                name: stName,
                path: `${secPath} > State > ${stName}`,
                parentNodeId: node.id,
                parentNodeName: nodeLabel,
                parentNodeType: nodeType,
                ancestorIds: [secId],
                subtitle: strField(st, "type") || "state",
                group: "State Objects",
              });
            }),
          });
        }

        const bindings = asArray(sec.componentBindings);
        if (bindings.length > 0) {
          secSubgroups.push({
            key: `folder:${node.id}:${secId}:components`,
            label: "Components",
            subtitle: `${bindings.length} item(s)`,
            group: "Section Subgroups",
            children: bindings.map((comp, cIdx) => {
              const compId = strField(comp, "id") || `comp_${cIdx + 1}`;
              const compName =
                strField(comp, "label", "componentName", "name", "type") ||
                `Component ${cIdx + 1}`;
              return makeSubItem({
                subKind: "sectionComponent",
                id: compId,
                name: compName,
                path: `${secPath} > Components > ${compName}`,
                parentNodeId: node.id,
                parentNodeName: nodeLabel,
                parentNodeType: nodeType,
                ancestorIds: [secId],
                subtitle: strField(comp, "type", "componentType") || "component",
                group: "Components",
              });
            }),
          });
        }

        return makeSubItem({
          subKind: "section",
          id: secId,
          name: secName,
          path: secPath,
          parentNodeId: node.id,
          parentNodeName: nodeLabel,
          parentNodeType: nodeType,
          subtitle: `${actions.length} actions · ${stateObjs.length} state`,
          group: "Sections",
          children: secSubgroups,
        });
      });

      subgroups.push({
        key: `folder:${node.id}:sections`,
        label: "Sections",
        subtitle: `${sectionItems.length} section(s)`,
        group: "Subgroups",
        children: sectionItems,
      });
    }
  }

  // 2. Service -> Endpoints (-> Pipeline Steps, Test Cases), Events (-> Pipeline Steps), Test Cases
  if (nodeType === "service") {
    const nodeEps = endpoints.filter((ep) => ep.nodeId === node.id);
    if (nodeEps.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:endpoints`,
        label: "Endpoints",
        subtitle: `${nodeEps.length} endpoint(s)`,
        group: "Subgroups",
        children: nodeEps.map((ep) => {
          const method = (ep.type || "GET").toUpperCase();
          const epLabel = `${method} ${ep.name || "/"}`;
          const epChildren: PickerTreeItem[] = [];
          const epSteps = asArray((ep as UnknownRecord).pipelineSteps);
          if (epSteps.length > 0) {
            epChildren.push({
              key: `folder:${node.id}:${ep.id}:steps`,
              label: "Pipeline Steps",
              subtitle: `${epSteps.length} step(s)`,
              group: "Endpoint Subgroups",
              children: buildPipelineStepTreeItems({
                steps: epSteps,
                parentNodeId: node.id,
                parentNodeName: nodeLabel,
                parentNodeType: nodeType,
                parentPath: `${nodeLabel} > ${epLabel}`,
                ancestorIds: [ep.id],
              }),
            });
          }
          const matchingTcs = testCases.filter(
            (tc) =>
              tc.targetNodeId === node.id &&
              (!tc.targetRouteId || tc.targetRouteId === ep.id),
          );
          if (matchingTcs.length > 0) {
            epChildren.push({
              key: `folder:${node.id}:${ep.id}:testCases`,
              label: "Test Cases",
              subtitle: `${matchingTcs.length} test(s)`,
              group: "Endpoint Subgroups",
              children: matchingTcs.map((tc) => ({
                key: `tc:${tc.id}`,
                label: tc.name || tc.id,
                subtitle: "testCase",
                group: "Test Cases",
                reference: {
                  kind: "testCase",
                  id: tc.id,
                  name: tc.name || tc.id,
                  targetNodeId: tc.targetNodeId,
                },
              })),
            });
          }

          return {
            key: `ep:${node.id}:${ep.id}`,
            label: epLabel,
            subtitle: epSteps.length > 0 ? `${epSteps.length} steps` : method,
            group: "Endpoints",
            reference: {
              kind: "endpoint",
              id: ep.id,
              name: epLabel,
              parentNodeId: node.id,
              parentNodeName: nodeLabel,
              method,
            },
            ...(epChildren.length > 0 ? { children: epChildren } : {}),
          };
        }),
      });
    }

    const nodeEvs = events.filter((ev) => ev.nodeId === node.id);
    if (nodeEvs.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:events`,
        label: "Events",
        subtitle: `${nodeEvs.length} event(s)`,
        group: "Subgroups",
        children: nodeEvs.map((ev) => {
          const evSteps = asArray((ev as UnknownRecord).pipelineSteps);
          const evChildren: PickerTreeItem[] =
            evSteps.length > 0
              ? [
                  {
                    key: `folder:${node.id}:${ev.id}:steps`,
                    label: "Pipeline Steps",
                    subtitle: `${evSteps.length} step(s)`,
                    group: "Event Subgroups",
                    children: buildPipelineStepTreeItems({
                      steps: evSteps,
                      parentNodeId: node.id,
                      parentNodeName: nodeLabel,
                      parentNodeType: nodeType,
                      parentPath: `${nodeLabel} > ${ev.name}`,
                      ancestorIds: [ev.id],
                    }),
                  },
                ]
              : [];
          return {
            key: `ev:${node.id}:${ev.id}`,
            label: ev.name || ev.id,
            subtitle: ev.variant || "event",
            group: "Events",
            reference: {
              kind: "event",
              id: ev.id,
              name: ev.name || ev.id,
              parentNodeId: node.id,
              parentNodeName: nodeLabel,
              variant: ev.variant,
            },
            ...(evChildren.length > 0 ? { children: evChildren } : {}),
          };
        }),
      });
    }
  }

  // 3. WebApp -> Zones
  if (nodeType === "webApp") {
    const zones = asArray(data?.zones);
    if (zones.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:zones`,
        label: "Zones",
        subtitle: `${zones.length} zone(s)`,
        group: "Subgroups",
        children: zones.map((z, idx) => {
          const zid = strField(z, "id") || `zone_${idx + 1}`;
          const zname = strField(z, "name", "id") || `Zone ${idx + 1}`;
          return makeSubItem({
            subKind: "zone",
            id: zid,
            name: zname,
            path: `${nodeLabel} > Zones > ${zname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: strField(z, "accessType") || "zone",
            group: "Zones",
          });
        }),
      });
    }
  }

  // 4. LangGraph -> Graph Steps (-> Pipeline Steps), State Channels
  if (nodeType === "langgraph") {
    const steps = asArray(data?.graphSteps);
    if (steps.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:graphSteps`,
        label: "Graph Steps",
        subtitle: `${steps.length} step(s)`,
        group: "Subgroups",
        children: steps.map((s, idx) => {
          const sid = strField(s, "id") || `gstep_${idx + 1}`;
          const sname = strField(s, "name", "label") || `Step ${idx + 1}`;
          const innerSteps = asArray(s.pipelineSteps);
          return makeSubItem({
            subKind: "graphStep",
            id: sid,
            name: sname,
            path: `${nodeLabel} > Graph Steps > ${sname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: strField(s, "type") || "step",
            group: "Graph Steps",
            children:
              innerSteps.length > 0
                ? buildPipelineStepTreeItems({
                    steps: innerSteps,
                    parentNodeId: node.id,
                    parentNodeName: nodeLabel,
                    parentNodeType: nodeType,
                    parentPath: `${nodeLabel} > ${sname}`,
                    ancestorIds: [sid],
                  })
                : undefined,
          });
        }),
      });
    }

    const channels = [
      ...asArray(data?.stateChannels),
      ...asArray(data?.inputChannels),
      ...asArray(data?.outputChannels),
    ];
    if (channels.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:channels`,
        label: "State Channels",
        subtitle: `${channels.length} channel(s)`,
        group: "Subgroups",
        children: channels.map((ch, idx) => {
          const chId = strField(ch, "id", "key", "name") || `ch_${idx + 1}`;
          const chName = strField(ch, "key", "name") || chId;
          return makeSubItem({
            subKind: "stateChannel",
            id: chId,
            name: chName,
            path: `${nodeLabel} > Channels > ${chName}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: strField(ch, "type") || "channel",
            group: "State Channels",
          });
        }),
      });
    }
  }

  // 5. Entity / Redis Schema -> Columns & Indexes
  if (nodeType === "entity" || nodeType === "redis_schema") {
    const cols = asArray(data?.columns ?? data?.fields);
    if (cols.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:columns`,
        label: "Columns",
        subtitle: `${cols.length} column(s)`,
        group: "Subgroups",
        children: cols.map((c, idx) => {
          const cid = strField(c, "id", "name") || `col_${idx + 1}`;
          const cname = strField(c, "name") || cid;
          return makeSubItem({
            subKind: "column",
            id: cid,
            name: cname,
            path: `${nodeLabel} > Columns > ${cname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: strField(c, "type") || "column",
            group: "Columns",
          });
        }),
      });
    }
    const idxs = asArray(data?.indexes);
    if (idxs.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:indexes`,
        label: "Indexes",
        subtitle: `${idxs.length} index(es)`,
        group: "Subgroups",
        children: idxs.map((ix, idx) => {
          const ixId = strField(ix, "id", "name") || `idx_${idx + 1}`;
          const ixName = strField(ix, "name", "columns") || ixId;
          return makeSubItem({
            subKind: "index",
            id: ixId,
            name: ixName,
            path: `${nodeLabel} > Indexes > ${ixName}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: "index",
            group: "Indexes",
          });
        }),
      });
    }
  }

  // 6. StateStore -> Fields & Actions
  if (nodeType === "state_store") {
    const fields = asArray(data?.fields);
    if (fields.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:fields`,
        label: "Fields",
        subtitle: `${fields.length} field(s)`,
        group: "Subgroups",
        children: fields.map((f, idx) => {
          const fid = strField(f, "id", "name") || `field_${idx + 1}`;
          const fname = strField(f, "name") || fid;
          return makeSubItem({
            subKind: "storeField",
            id: fid,
            name: fname,
            path: `${nodeLabel} > Fields > ${fname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: strField(f, "type") || "field",
            group: "Fields",
          });
        }),
      });
    }
    const actions = asArray(data?.actions);
    if (actions.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:storeActions`,
        label: "Actions",
        subtitle: `${actions.length} action(s)`,
        group: "Subgroups",
        children: actions.map((a, idx) => {
          const aid = strField(a, "id", "name") || `sact_${idx + 1}`;
          const aname = strField(a, "name") || aid;
          return makeSubItem({
            subKind: "storeAction",
            id: aid,
            name: aname,
            path: `${nodeLabel} > Actions > ${aname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: "action",
            group: "Actions",
          });
        }),
      });
    }
  }

  // 7. Browser Storage -> Keys
  if (nodeType === "browser_storage") {
    const keys = asArray(data?.keys);
    if (keys.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:keys`,
        label: "Keys",
        subtitle: `${keys.length} key(s)`,
        group: "Subgroups",
        children: keys.map((k, idx) => {
          const kid = strField(k, "id", "key", "name") || `key_${idx + 1}`;
          const kname = strField(k, "name", "key") || kid;
          return makeSubItem({
            subKind: "storageKey",
            id: kid,
            name: kname,
            path: `${nodeLabel} > Keys > ${kname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: strField(k, "type") || "key",
            group: "Keys",
          });
        }),
      });
    }
  }

  // 8. Types -> Types
  if (nodeType === "types") {
    const typesList = asArray(data?.types);
    if (typesList.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:types`,
        label: "Type Definitions",
        subtitle: `${typesList.length} type(s)`,
        group: "Subgroups",
        children: typesList.map((t, idx) => {
          const tid = strField(t, "id", "name") || `type_${idx + 1}`;
          const tname = strField(t, "name") || tid;
          return makeSubItem({
            subKind: "typeItem",
            id: tid,
            name: tname,
            path: `${nodeLabel} > Types > ${tname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: strField(t, "kind") || "type",
            group: "Types",
          });
        }),
      });
    }
  }

  // 9. Auth -> Identity Providers
  if (nodeType === "auth") {
    const nodeProvs = identityProviders.filter((p) => p.nodeId === node.id);
    if (nodeProvs.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:providers`,
        label: "Identity Providers",
        subtitle: `${nodeProvs.length} provider(s)`,
        group: "Subgroups",
        children: nodeProvs.map((p) => ({
          key: `idp:${node.id}:${p.id}`,
          label: p.name || p.provider || p.id,
          subtitle: p.provider || "provider",
          group: "Identity Providers",
          reference: {
            kind: "identityProvider",
            id: p.id,
            name: p.name || p.provider || p.id,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
          },
        })),
      });
    }
  }

  // 10. Payments -> Products, Discounts, Webhooks
  if (nodeType === "payments") {
    const plans = asArray(data?.plans);
    if (plans.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:plans`,
        label: "Products",
        subtitle: `${plans.length} product(s)`,
        group: "Subgroups",
        children: plans.map((p, idx) => {
          const pid = strField(p, "id") || `plan_${idx + 1}`;
          const pname = strField(p, "name") || pid;
          return makeSubItem({
            subKind: "paymentPlan",
            id: pid,
            name: pname,
            path: `${nodeLabel} > Products > ${pname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: "product",
            group: "Products",
          });
        }),
      });
    }
    const discounts = asArray(data?.discounts);
    if (discounts.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:discounts`,
        label: "Discounts",
        subtitle: `${discounts.length} discount(s)`,
        group: "Subgroups",
        children: discounts.map((d, idx) => {
          const did = strField(d, "id") || `disc_${idx + 1}`;
          const dname = strField(d, "code", "name") || did;
          return makeSubItem({
            subKind: "paymentDiscount",
            id: did,
            name: dname,
            path: `${nodeLabel} > Discounts > ${dname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: "discount",
            group: "Discounts",
          });
        }),
      });
    }
  }

  // 11. Email -> Templates
  if (nodeType === "email") {
    const templates = asArray(data?.templates);
    if (templates.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:templates`,
        label: "Templates",
        subtitle: `${templates.length} template(s)`,
        group: "Subgroups",
        children: templates.map((t, idx) => {
          const tid = strField(t, "id") || `tpl_${idx + 1}`;
          const tname = strField(t, "name") || tid;
          return makeSubItem({
            subKind: "emailTemplate",
            id: tid,
            name: tname,
            path: `${nodeLabel} > Templates > ${tname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: "template",
            group: "Templates",
          });
        }),
      });
    }
  }

  // 12. Kafka -> Topics; Storage -> Buckets
  if (nodeType === "kafka") {
    const topics = asArray(data?.topics);
    if (topics.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:topics`,
        label: "Topics",
        subtitle: `${topics.length} topic(s)`,
        group: "Subgroups",
        children: topics.map((t, idx) => {
          const tid = strField(t, "id", "name") || `topic_${idx + 1}`;
          const tname = strField(t, "name") || tid;
          return makeSubItem({
            subKind: "topic",
            id: tid,
            name: tname,
            path: `${nodeLabel} > Topics > ${tname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: "topic",
            group: "Topics",
          });
        }),
      });
    }
  }

  if (nodeType === "storage") {
    const buckets = asArray(data?.buckets);
    if (buckets.length > 0) {
      subgroups.push({
        key: `folder:${node.id}:buckets`,
        label: "Buckets",
        subtitle: `${buckets.length} bucket(s)`,
        group: "Subgroups",
        children: buckets.map((b, idx) => {
          const bid = strField(b, "id", "name") || `bucket_${idx + 1}`;
          const bname = strField(b, "name") || bid;
          return makeSubItem({
            subKind: "bucket",
            id: bid,
            name: bname,
            path: `${nodeLabel} > Buckets > ${bname}`,
            parentNodeId: node.id,
            parentNodeName: nodeLabel,
            parentNodeType: nodeType,
            subtitle: "bucket",
            group: "Buckets",
          });
        }),
      });
    }
  }

  // Node-level Test Cases (for any node targeted by test cases)
  const nodeTestCases = testCases.filter((tc) => tc.targetNodeId === node.id);
  if (nodeTestCases.length > 0 && nodeType !== "service") {
    subgroups.push({
      key: `folder:${node.id}:testCases`,
      label: "Test Cases",
      subtitle: `${nodeTestCases.length} test(s)`,
      group: "Subgroups",
      children: nodeTestCases.map((tc) => ({
        key: `tc:${tc.id}`,
        label: tc.name || tc.id,
        subtitle: "testCase",
        group: "Test Cases",
        reference: {
          kind: "testCase",
          id: tc.id,
          name: tc.name || tc.id,
          targetNodeId: tc.targetNodeId,
        },
      })),
    });
  }

  return subgroups;
}

/**
 * Builds a hierarchical tree of canvas nodes -> subgroups/sections -> items
 * for drill-down navigation (`@node:subgroup/section:item`).
 */
export function buildCanvasContextTree(
  input: BuildCanvasContextOptionsInput,
): PickerTreeItem[] {
  const tree: PickerTreeItem[] = [];

  for (const node of input.nodes) {
    if (!node?.id) continue;
    const nodeLabel = getNodeDisplayLabel(node);
    const nodeType = String(node.type || "node");
    const children = buildNodeSubgroups({
      node,
      nodeLabel,
      nodeType,
      endpoints: input.endpoints,
      events: input.events,
      identityProviders: input.identityProviders ?? [],
      testCases: input.testCases,
    });

    tree.push({
      key: `node:${node.id}`,
      label: nodeLabel,
      subtitle: nodeType,
      group: "Canvas Nodes",
      reference: {
        kind: "node",
        id: node.id,
        name: nodeLabel,
        nodeType,
      },
      ...(children.length > 0 ? { children } : {}),
    });
  }

  for (const tc of input.testCases) {
    if (!tc?.id) continue;
    tree.push({
      key: `tc:${tc.id}`,
      label: tc.name || tc.id,
      subtitle: "testCase",
      group: "Test Cases",
      reference: {
        kind: "testCase",
        id: tc.id,
        name: tc.name || tc.id,
        ...(tc.targetNodeId ? { targetNodeId: tc.targetNodeId } : {}),
      },
    });
  }

  return tree;
}

/**
 * Flat list of all selectable CanvasContextReferences (including nested sub-items).
 */
export function buildCanvasContextOptions(
  input: BuildCanvasContextOptionsInput,
): CanvasContextReference[] {
  const out: CanvasContextReference[] = [];
  const walk = (items: readonly PickerTreeItem[]) => {
    for (const item of items) {
      if (item.reference) out.push(item.reference);
      if (item.children) walk(item.children);
    }
  };
  walk(buildCanvasContextTree(input));
  return deduplicateCanvasContextReferences(out);
}

export function filterCanvasContextOptions(
  options: readonly CanvasContextReference[],
  query: string,
): CanvasContextReference[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  return options.filter((item) => {
    if (item.name.toLowerCase().includes(q)) return true;
    if (item.id.toLowerCase().includes(q)) return true;
    switch (item.kind) {
      case "node":
        return item.nodeType.toLowerCase().includes(q);
      case "endpoint":
      case "event":
      case "identityProvider":
        return item.parentNodeName.toLowerCase().includes(q);
      case "testCase":
        return (item.targetNodeId ?? "").toLowerCase().includes(q);
      case "subItem":
        return (
          item.path.toLowerCase().includes(q) ||
          item.subKind.toLowerCase().includes(q)
        );
    }
  });
}

export function filterPickerTreeItems(
  items: readonly PickerTreeItem[],
  query: string,
): PickerTreeItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];
  return items.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      (item.subtitle ?? "").toLowerCase().includes(q) ||
      (item.reference?.id ?? "").toLowerCase().includes(q),
  );
}

export function resolveTreePath(
  rootItems: readonly PickerTreeItem[],
  pathKeys: readonly string[],
): { breadcrumbs: PickerTreeItem[]; currentItems: PickerTreeItem[] } {
  const breadcrumbs: PickerTreeItem[] = [];
  let currentItems = [...rootItems];
  for (const key of pathKeys) {
    const found = currentItems.find((item) => item.key === key);
    if (!found || !found.children?.length) break;
    breadcrumbs.push(found);
    currentItems = found.children;
  }
  return { breadcrumbs, currentItems };
}

export interface MentionTriggerMatch {
  startIndex: number;
  endIndex: number;
  query: string;
  resolvedPathKeys: string[];
}

/**
 * Detects an active `@query` or `@node:subgroup:item` mention right before the cursor.
 * Supports spaces in node/item names and automatic drill-down via `:` or `/`.
 */
export function findMentionTriggerAtCursor(
  text: string,
  cursorPos: number,
  contextTree: readonly PickerTreeItem[] = [],
): MentionTriggerMatch | null {
  if (cursorPos < 0 || cursorPos > text.length) return null;
  const before = text.slice(0, cursorPos);
  const match = before.match(/(?:^|[\s(])@([^@\n]*)$/);
  if (!match) return null;

  const rawAfterAt = match[1] ?? "";
  const startIndex = cursorPos - rawAfterAt.length - 1;

  const resolvedPathKeys: string[] = [];
  let currentItems = [...contextTree];
  let remaining = rawAfterAt;

  while (remaining.length > 0 && currentItems.length > 0) {
    const lowerRem = remaining.toLowerCase();
    // Sort longer labels first so greedy prefix matching prefers exact longer names
    const candidates = [...currentItems]
      .filter((item) => Boolean(item.children?.length))
      .sort((a, b) => b.label.length - a.label.length);

    let matchedItem: PickerTreeItem | undefined;
    let consumedLen = 0;

    for (const item of candidates) {
      const lowerLabel = item.label.toLowerCase();
      if (!lowerRem.startsWith(lowerLabel)) continue;
      const afterLabel = remaining.slice(item.label.length);
      if (afterLabel.startsWith(":") || afterLabel.startsWith("/")) {
        matchedItem = item;
        consumedLen = item.label.length + 1;
        break;
      }
      if (afterLabel.startsWith(" > ")) {
        matchedItem = item;
        consumedLen = item.label.length + 3;
        break;
      }
    }

    if (!matchedItem) break;
    resolvedPathKeys.push(matchedItem.key);
    remaining = remaining.slice(consumedLen).replace(/^\s+/, "");
    currentItems = matchedItem.children ?? [];
  }

  if (resolvedPathKeys.length > 0) {
    const hasSpace = /\s/.test(remaining);
    if (!hasSpace) {
      return { startIndex, endIndex: cursorPos, query: remaining, resolvedPathKeys };
    }
    const lowerRem = remaining.toLowerCase();
    const matchesCurrentItem = currentItems.some((item) =>
      item.label.toLowerCase().startsWith(lowerRem),
    );
    return matchesCurrentItem
      ? { startIndex, endIndex: cursorPos, query: remaining, resolvedPathKeys }
      : null;
  }

  if (!/\s/.test(rawAfterAt)) {
    return { startIndex, endIndex: cursorPos, query: rawAfterAt, resolvedPathKeys: [] };
  }

  const lowerRaw = rawAfterAt.toLowerCase();
  const matchesRootItem = contextTree.some((item) =>
    item.label.toLowerCase().startsWith(lowerRaw),
  );
  return matchesRootItem
    ? { startIndex, endIndex: cursorPos, query: rawAfterAt, resolvedPathKeys: [] }
    : null;
}

const KIND_META: Record<
  CanvasContextRefKind,
  { label: string; badgeClass: string }
> = {
  node: {
    label: "Node",
    badgeClass:
      "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-300",
  },
  endpoint: {
    label: "Endpoint",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  },
  testCase: {
    label: "Test Case",
    badgeClass:
      "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300",
  },
  event: {
    label: "Event",
    badgeClass:
      "border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-300",
  },
  identityProvider: {
    label: "Provider",
    badgeClass:
      "border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300",
  },
  subItem: {
    label: "Item",
    badgeClass:
      "border-cyan-500/30 bg-cyan-500/10 text-cyan-600 dark:text-cyan-300",
  },
};

function ReferenceKindIcon({ kind }: { kind: CanvasContextRefKind }) {
  switch (kind) {
    case "node":
      return <Box className="w-3 h-3 shrink-0" />;
    case "endpoint":
      return <Route className="w-3 h-3 shrink-0" />;
    case "testCase":
      return <FlaskConical className="w-3 h-3 shrink-0" />;
    case "event":
      return <Radio className="w-3 h-3 shrink-0" />;
    case "identityProvider":
      return <KeyRound className="w-3 h-3 shrink-0" />;
    case "subItem":
      return <Layers className="w-3 h-3 shrink-0" />;
  }
}

export function getReferenceSubtitle(ref: CanvasContextReference): string {
  switch (ref.kind) {
    case "node":
      return ref.nodeType;
    case "endpoint":
      return ref.parentNodeName;
    case "event":
      return `${ref.variant === "consume" ? "consume" : "publish"} · ${ref.parentNodeName}`;
    case "identityProvider":
      return ref.parentNodeName;
    case "testCase":
      return ref.targetNodeId ? "Test Case" : "Project Test";
    case "subItem":
      return ref.parentNodeName;
  }
}

export function CanvasContextReferenceBadges({
  references,
  onRemove,
  compact = false,
}: {
  references: readonly CanvasContextReference[];
  onRemove?: (ref: CanvasContextReference) => void;
  compact?: boolean;
}) {
  if (!references || references.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {references.map((ref) => {
        const key = getCanvasContextReferenceKey(ref);
        const meta = KIND_META[ref.kind];
        const subtitle = getReferenceSubtitle(ref);
        const displayLabel = ref.kind === "subItem" ? ref.path : ref.name;
        return (
          <span
            key={key}
            title={`${meta.label}: ${displayLabel} (${ref.id})`}
            className={`inline-flex items-center gap-1 rounded-md border font-medium max-w-full ${
              compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"
            } ${meta.badgeClass}`}
          >
            <ReferenceKindIcon kind={ref.kind} />
            <span className="truncate max-w-[200px]">{displayLabel}</span>
            {ref.kind !== "subItem" && subtitle && (
              <span className="opacity-70 text-[9px] truncate max-w-[90px]">
                {subtitle}
              </span>
            )}
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(ref)}
                className="ml-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 p-0.5 cursor-pointer"
                aria-label={`Remove ${ref.name}`}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}

function PickerBreadcrumbBar({
  breadcrumbs,
  onNavigateRoot,
  onNavigateToIndex,
  onBack,
}: {
  breadcrumbs: readonly PickerTreeItem[];
  onNavigateRoot: () => void;
  onNavigateToIndex: (idx: number) => void;
  onBack: () => void;
}) {
  if (breadcrumbs.length === 0) return null;
  return (
    <div className="px-2 py-1 border-b border-border/60 bg-muted/30 flex items-center gap-1 text-[10px] overflow-x-auto">
      <button
        type="button"
        onMouseDown={(e) => {
          e.preventDefault();
          onBack();
        }}
        className="p-0.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
        title="Back (←)"
      >
        <ChevronLeft className="w-3 h-3" />
      </button>
      <button
        type="button"
        onMouseDown={(e) => {
          e.preventDefault();
          onNavigateRoot();
        }}
        className="text-muted-foreground hover:text-foreground font-medium shrink-0 cursor-pointer"
      >
        All
      </button>
      {breadcrumbs.map((bc, idx) => (
        <React.Fragment key={bc.key}>
          <ChevronRight className="w-2.5 h-2.5 text-muted-foreground/60 shrink-0" />
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onNavigateToIndex(idx);
            }}
            className={`truncate max-w-[100px] cursor-pointer ${
              idx === breadcrumbs.length - 1
                ? "text-foreground font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {bc.label}
          </button>
        </React.Fragment>
      ))}
    </div>
  );
}

function PickerTreeItemList({
  items,
  selectedKeys,
  onSelectRef,
  onDrillDown,
  activeIndex = -1,
}: {
  items: readonly PickerTreeItem[];
  selectedKeys: ReadonlySet<string>;
  onSelectRef: (ref: CanvasContextReference) => void;
  onDrillDown: (item: PickerTreeItem) => void;
  activeIndex?: number;
}) {
  if (items.length === 0) {
    return (
      <div className="px-3 py-4 text-center text-[11px] text-muted-foreground">
        No matching items at this level.
      </div>
    );
  }

  const groups = Array.from(new Set(items.map((i) => i.group)));
  let flatIdx = -1;

  return (
    <div className="max-h-60 overflow-y-auto p-1 space-y-1.5">
      {groups.map((group) => {
        const groupItems = items.filter((i) => i.group === group);
        return (
          <div key={group}>
            <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/75">
              {group}
            </div>
            <div className="space-y-0.5">
              {groupItems.map((item) => {
                flatIdx += 1;
                const refKey = item.reference
                  ? getCanvasContextReferenceKey(item.reference)
                  : "";
                const isSelected = Boolean(refKey && selectedKeys.has(refKey));
                const isHighlighted = flatIdx === activeIndex;
                const hasChildren = Boolean(item.children?.length);

                return (
                  <div
                    key={item.key}
                    className={`flex items-center justify-between gap-1 rounded-md text-xs transition-colors ${
                      isHighlighted
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-accent/70 text-foreground"
                    } ${isSelected ? "opacity-70" : ""}`}
                  >
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        if (item.reference) {
                          onSelectRef(item.reference);
                        } else if (hasChildren) {
                          onDrillDown(item);
                        }
                      }}
                      className="flex-1 flex items-center justify-between gap-2 px-2 py-1.5 text-left min-w-0 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {item.reference ? (
                          <ReferenceKindIcon kind={item.reference.kind} />
                        ) : (
                          <Folder className="w-3 h-3 shrink-0 text-muted-foreground" />
                        )}
                        <span className="truncate font-medium">{item.label}</span>
                      </span>
                      {item.subtitle && (
                        <span className="text-[10px] text-muted-foreground shrink-0 truncate max-w-[95px]">
                          {isSelected ? "Added" : item.subtitle}
                        </span>
                      )}
                    </button>

                    {hasChildren && (
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onDrillDown(item);
                        }}
                        title={`Explore ${item.label} subgroups (→)`}
                        className="px-1.5 py-1.5 mr-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CanvasContextInlineMentionMenu({
  open,
  items,
  breadcrumbs,
  selectedReferences,
  activeIndex,
  onSelectRef,
  onDrillDown,
  onNavigateRoot,
  onNavigateToIndex,
  onBack,
}: {
  open: boolean;
  items: readonly PickerTreeItem[];
  breadcrumbs: readonly PickerTreeItem[];
  selectedReferences: readonly CanvasContextReference[];
  activeIndex: number;
  onSelectRef: (ref: CanvasContextReference) => void;
  onDrillDown: (item: PickerTreeItem) => void;
  onNavigateRoot: () => void;
  onNavigateToIndex: (idx: number) => void;
  onBack: () => void;
}) {
  const selectedKeys = useMemo(
    () => new Set(selectedReferences.map(getCanvasContextReferenceKey)),
    [selectedReferences],
  );

  if (!open) return null;

  return (
    <div className="mb-1.5 rounded-xl border border-sidebar-border bg-popover text-popover-foreground shadow-lg overflow-hidden">
      <div className="px-2.5 py-1.5 border-b border-sidebar-border/60 flex items-center justify-between text-[10px] text-muted-foreground">
        <span className="font-medium">Reference Entity / Subgroup</span>
        <span>: or → drill in · ← back · Enter select</span>
      </div>
      <PickerBreadcrumbBar
        breadcrumbs={breadcrumbs}
        onNavigateRoot={onNavigateRoot}
        onNavigateToIndex={onNavigateToIndex}
        onBack={onBack}
      />
      <PickerTreeItemList
        items={items}
        selectedKeys={selectedKeys}
        onSelectRef={onSelectRef}
        onDrillDown={onDrillDown}
        activeIndex={activeIndex}
      />
    </div>
  );
}

export function CanvasContextPickerButton({
  tree,
  selectedReferences,
  onSelect,
  disabled,
}: {
  tree: readonly PickerTreeItem[];
  selectedReferences: readonly CanvasContextReference[];
  onSelect: (ref: CanvasContextReference) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pathKeys, setPathKeys] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const { breadcrumbs, currentItems } = useMemo(
    () => resolveTreePath(tree, pathKeys),
    [tree, pathKeys],
  );

  const filtered = useMemo(
    () => filterPickerTreeItems(currentItems, query),
    [currentItems, query],
  );
  const selectedKeys = useMemo(
    () => new Set(selectedReferences.map(getCanvasContextReferenceKey)),
    [selectedReferences],
  );

  useEffect(() => {
    if (open) {
      setQuery("");
      setPathKeys([]);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={disabled || tree.length === 0}
          title="Reference node, section, endpoint, event, or test case (@)"
          className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground gap-1 rounded-md shrink-0"
        >
          <AtSign className="w-3 h-3" />
          <span className="hidden sm:inline">Context</span>
          {selectedReferences.length > 0 && (
            <span className="px-1 rounded bg-primary/15 text-primary text-[10px] font-semibold tabular-nums">
              {selectedReferences.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-80 p-0">
        <div className="p-2 border-b border-border/60 flex items-center gap-1.5">
          <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search or click › to drill into subgroups..."
            className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
          />
        </div>
        <PickerBreadcrumbBar
          breadcrumbs={breadcrumbs}
          onNavigateRoot={() => {
            setPathKeys([]);
            setQuery("");
          }}
          onNavigateToIndex={(idx) => {
            setPathKeys((prev) => prev.slice(0, idx + 1));
            setQuery("");
          }}
          onBack={() => {
            setPathKeys((prev) => prev.slice(0, -1));
            setQuery("");
          }}
        />
        <PickerTreeItemList
          items={filtered}
          selectedKeys={selectedKeys}
          onSelectRef={(ref) => {
            onSelect(ref);
            setOpen(false);
          }}
          onDrillDown={(item) => {
            setPathKeys((prev) => [...prev, item.key]);
            setQuery("");
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
