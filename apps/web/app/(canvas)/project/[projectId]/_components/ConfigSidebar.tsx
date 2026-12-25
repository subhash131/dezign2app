import React, { useState, useEffect, useRef } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@workspace/ui/components/sheet";
import { ChevronLeft, X } from "lucide-react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useSidebarStore, getEffectiveConfigSidebarWidth } from "@/lib/stores/sidebarStore";
import { EndpointConfig } from "./config-sidebar/EndpointConfig";
import { WebPageEventConfig } from "./config-sidebar/WebPageEventConfig";
import { EventConfig } from "./config-sidebar/EventConfig";
import { TaskConfig } from "./config-sidebar/TaskConfig";
import { SearchIndexConfig } from "./config-sidebar/SearchIndexConfig";
import { AuthRuleConfig } from "./config-sidebar/AuthRuleConfig";
import { IdentityProviderConfig } from "./config-sidebar/IdentityProviderConfig";
import { AuthConfig } from "./config-sidebar/AuthConfig";
import { ServiceConfig } from "./config-sidebar/ServiceConfig";
import { WebAppConfig } from "./config-sidebar/WebAppConfig";
import { WebPageConfig } from "./config-sidebar/WebPageConfig";
import { WebPageUnmountCleanupConfig } from "./config-sidebar/web-page-config";
import { WebPageSectionConfig } from "./config-sidebar/WebPageSectionConfig";
import { PaymentsConfig } from "./config-sidebar/PaymentsConfig";
import { PaymentsProductConfig } from "./config-sidebar/PaymentsProductConfig";
import { PaymentsDiscountConfig } from "./config-sidebar/PaymentsDiscountConfig";
import { PaymentsWebhookConfig } from "./config-sidebar/PaymentsWebhookConfig";
import { EmailConfig } from "./config-sidebar/EmailConfig";
import { EmailTemplateConfig } from "./config-sidebar/EmailTemplateConfig";
import { EmailWebhookConfig } from "./config-sidebar/EmailWebhookConfig";
import { ExternalConfig } from "./config-sidebar/ExternalConfig";
import { ZoneConfig } from "./config-sidebar/ZoneConfig";
import { EventTestingConfig } from "./config-sidebar/EventTestingConfig";

import { LangGraphRouteConfig } from "./config-sidebar/LangGraphRouteConfig";
import { EntityFunctionsConfig } from "./config-sidebar/EntityFunctionsConfig";
import { DatabaseConfig } from "./config-sidebar/DatabaseConfig";
import { TestUsersConfig } from "./config-sidebar/TestUsersConfig";
import { RedisSchemaConfig } from "./config-sidebar/RedisSchemaConfig";
import { TransformerConfig } from "./config-sidebar/TransformerConfig";
import { DatabaseTableRefConfig } from "./config-sidebar/DatabaseTableRefConfig";
import { RedisCacheRefConfig } from "./config-sidebar/RedisCacheRefConfig";
import { HookConfig } from "./config-sidebar/HookConfig";
import { TypesConfig } from "./config-sidebar/TypesConfig";
import { WebPageRealtimeConnectionConfig } from "./config-sidebar/WebPageRealtimeConnectionConfig";
import { WebPageWebSocketListenerConfig } from "./config-sidebar/WebPageWebSocketListenerConfig";
import { WebPageWebRtcListenerConfig } from "./config-sidebar/WebPageWebRtcListenerConfig";
import { ServiceWebSocketConfig } from "./config-sidebar/ServiceWebSocketConfig";
import { ServiceWebRtcConfig } from "./config-sidebar/ServiceWebRtcConfig";
import { WebSocketNodeConfig } from "./config-sidebar/WebSocketNodeConfig";
import { WebSocketEventConfig } from "./config-sidebar/WebSocketEventConfig";
import { WebRtcNodeConfig } from "./config-sidebar/WebRtcNodeConfig";
import { WebRtcEventConfig } from "./config-sidebar/WebRtcEventConfig";
import { WebPageStateConfig } from "./config-sidebar/WebPageStateConfig";
import { WebPageComponentConfig } from "./config-sidebar/WebPageComponentConfig";
import { StateStoreConfig } from "./config-sidebar/StateStoreConfig";
import { BrowserStorageConfig } from "./config-sidebar/BrowserStorageConfig";
import { StorageNodeConfig } from "./config-sidebar/StorageNodeConfig";
import { StorageOperationRefConfig } from "./config-sidebar/StorageOperationRefConfig";

export const ConfigSidebar = () => {
  const activeConfigItem = useBackendCanvasStore((s) => s.activeConfigItem);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const width = useSidebarStore((s) => s.configSidebarWidth);
  const setWidth = useSidebarStore((s) => s.setConfigSidebarWidth);
  const setConfigSidebarOpen = useSidebarStore((s) => s.setConfigSidebarOpen);
  const isDragging = useRef(false);

  type ConfigItem = NonNullable<typeof activeConfigItem>;
  const [history, setHistory] = useState<ConfigItem[]>([]);

  useEffect(() => {
    if (!activeConfigItem) {
      setHistory([]);
      return;
    }

    setHistory((prev) => {
      if (
        prev.length > 1 &&
        prev[prev.length - 2]?.id === activeConfigItem.id &&
        prev[prev.length - 2]?.type === activeConfigItem.type
      ) {
        return prev.slice(0, prev.length - 1);
      }

      if (
        prev.length > 0 &&
        prev[prev.length - 1]?.id === activeConfigItem.id &&
        prev[prev.length - 1]?.type === activeConfigItem.type
      ) {
        return prev;
      }

      if (
        prev.length > 0 &&
        prev[prev.length - 1]?.nodeId !== activeConfigItem.nodeId
      ) {
        return [activeConfigItem];
      }

      return [...prev, activeConfigItem];
    });
  }, [activeConfigItem]);

  const cleanupIfUnconfigured = (item: ConfigItem | null) => {
    if (item && item.type === "event") {
      const ev = useBackendCanvasStore
        .getState()
        .events.find((e) => e.id === item.id);
      if (ev && ev.variant === "consume") {
        const isConfigured = Boolean(
          (ev.name && ev.name.trim().length > 0) ||
          (ev.messagingResourceId && ev.messagingResourceId !== "none"),
        );
        if (!isConfigured) {
          useBackendCanvasStore.getState().deleteEvent(item.id);
        }
      }
    }
  };

  const handleBack = () => {
    if (history.length > 1) {
      cleanupIfUnconfigured(activeConfigItem);
      setActiveConfigItem(history[history.length - 2] ?? null);
    }
  };

  // Compute effective width: matches layout spacer exactly
  const effectiveWidth = React.useMemo(() => {
    return getEffectiveConfigSidebarWidth(width);
  }, [width]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      const newWidth = e.clientX;
      const minW = Math.max(360, Math.round(window.innerWidth * 0.18));
      const maxW = Math.round(window.innerWidth * 0.70);
      const clamped = Math.max(minW, Math.min(maxW, newWidth));
      setWidth(clamped);
    };
    const handleMouseUp = () => {
      if (isDragging.current) {
        isDragging.current = false;
        document.body.style.userSelect = "";
      }
    };
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.body.style.userSelect = "";
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [setWidth]);

  const open = activeConfigItem !== null;

  useEffect(() => {
    setConfigSidebarOpen(open);
    return () => {
      setConfigSidebarOpen(false);
    };
  }, [open, setConfigSidebarOpen]);

  if (!open) return null;

  const type = activeConfigItem.type;
  const id = activeConfigItem.id;
  const nodeId = activeConfigItem.nodeId || "";

  return (
    <Sheet
      modal={false}
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          cleanupIfUnconfigured(activeConfigItem);
          setActiveConfigItem(null);
        }
      }}
    >
      <SheetContent
        side="left"
        hideOverlay
        showCloseButton={false}
        onPointerDownOutside={(e) => {
          e.preventDefault();
        }}
        onInteractOutside={(e) => {
          e.preventDefault();
        }}
        className="p-0 bg-background/80 backdrop-blur-xl border-r border-border/50 shadow-2xl transition-none flex flex-col"
        style={{ maxWidth: "70vw", width: effectiveWidth }}
      >
        {/* Resize handle */}
        <div
          className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-primary/20 z-50 transition-colors"
          onMouseDown={(e) => {
            e.preventDefault();
            isDragging.current = true;
            document.body.style.userSelect = "none";
          }}
        />

        {/* Close button — on the resize handle edge, translated right so it sits on the handle */}
        <button
          type="button"
          className="absolute top-3.5 right-0 translate-x-3.5 w-7 h-7 rounded-full bg-background/90 hover:bg-destructive/15 text-muted-foreground hover:text-destructive border border-border/50 shadow-md flex items-center justify-center transition-all cursor-pointer z-[60] hover:scale-110 active:scale-95"
          onClick={() => {
            cleanupIfUnconfigured(activeConfigItem);
            setActiveConfigItem(null);
          }}
          onMouseDown={(e) => e.stopPropagation()}
          title="Close sidebar (Esc)"
          aria-label="Close config sidebar"
        >
          <X className="w-3.5 h-3.5" />
        </button>

        <div className="hide-scrollbar flex-1 overflow-y-auto p-6 sm:p-8">
          <SheetHeader className="hidden">
            <SheetTitle>Configuration</SheetTitle>
            <SheetDescription>
              {type === "endpoint"
                ? "Configure endpoint properties."
                : type === "task"
                  ? "Configure task properties."
                  : type === "searchIndex"
                    ? "Configure search index properties."
                    : type === "authRule"
                      ? "Configure reusable authentication policy."
                      : type === "identityProvider"
                        ? "Configure identity provider."
                        : type === "database"
                          ? "Configure database connection properties."
                          : type === "webPageUnmountCleanup"
                            ? "Configure state variables to reset when leaving this page."
                            : type === "serviceWebSocket"
                              ? "Configure server WebSocket event listener and pipeline."
                              : type === "websocket"
                                ? "Configure WebSocket server instance, emitters, and listeners."
                                : type === "webSocketEvent"
                                  ? "Configure reusable WebSocket event contract and schema."
                                  : type === "webrtc"
                                    ? "Configure WebRTC signaling, ICE servers, media, and channels."
                                    : type === "webRtcEvent"
                                      ? "Configure reusable WebRTC channel, listener, and schema."
                                      : type === "serviceWebRtc"
                                        ? "Configure server WebRTC listener and pipeline."
                                        : type === "webPageWebRtcListener"
                                          ? "Configure WebPage WebRTC peer consumer subscription."
                                          : type === "storage"
                                ? "Configure storage provider connection and buckets."
                                : "Configure event and messaging properties."}
            </SheetDescription>
          </SheetHeader>

          {history.length > 1 && (
            <div
              onClick={handleBack}
              className="flex items-center text-sm text-muted-foreground hover:text-foreground cursor-pointer mb-6 transition-colors"
            >
              <ChevronLeft size={14} className="mr-0.5" />
              Back
            </div>
          )}

          {type === "endpoint" ? (
            <EndpointConfig id={id} nodeId={nodeId} />
          ) : type === "task" ? (
            <TaskConfig id={id} nodeId={nodeId} />
          ) : type === "searchIndex" ? (
            <SearchIndexConfig
              id={id}
              nodeId={nodeId}
              sourceId={activeConfigItem.sourceId}
            />
          ) : type === "authRule" ? (
            <AuthRuleConfig id={id} nodeId={nodeId} />
          ) : type === "identityProvider" ? (
            <IdentityProviderConfig id={id} nodeId={nodeId} />
          ) : type === "auth" ? (
            <AuthConfig id={id} nodeId={nodeId} />
          ) : type === "service" ? (
            <ServiceConfig id={id} nodeId={nodeId} />
          ) : type === "external" ? (
            <ExternalConfig id={id} nodeId={nodeId} />
          ) : type === "webApp" ? (
            <WebAppConfig id={id} nodeId={nodeId} />
          ) : type === "webPage" ? (
            <WebPageConfig id={id} nodeId={nodeId} />
          ) : type === "webPageUnmountCleanup" ? (
            <WebPageUnmountCleanupConfig nodeId={nodeId} />
          ) : type === "pageSection" ? (
            <WebPageSectionConfig id={id} nodeId={nodeId} />
          ) : type === "pageState" ? (
            <WebPageStateConfig
              key={`${nodeId}-${id}`}
              id={id}
              nodeId={nodeId}
              sectionId={activeConfigItem.sectionId}
            />
          ) : type === "sectionComponent" ? (
            <WebPageComponentConfig
              key={`${nodeId}-${id}`}
              id={id}
              nodeId={nodeId}
              sectionId={activeConfigItem.sectionId}
              initialElementId={activeConfigItem.selectedElementId}
            />
          ) : type === "payments" ? (
            <PaymentsConfig id={id} nodeId={nodeId} />
          ) : type === "paymentsProduct" ? (
            <PaymentsProductConfig id={id} nodeId={nodeId} />
          ) : type === "paymentsDiscount" ? (
            <PaymentsDiscountConfig id={id} nodeId={nodeId} />
          ) : type === "paymentsWebhook" ? (
            <PaymentsWebhookConfig id={id} nodeId={nodeId} />
          ) : type === "email" ? (
            <EmailConfig id={id} nodeId={nodeId} />
          ) : type === "emailTemplate" ? (
            <EmailTemplateConfig id={id} nodeId={nodeId} />
          ) : type === "emailWebhook" ? (
            <EmailWebhookConfig id={id} nodeId={nodeId} />
          ) : type === "zone" ? (
            <ZoneConfig id={id} nodeId={nodeId} />
          ) : type === "pageEvent" ? (
            <WebPageEventConfig id={id} nodeId={nodeId} />
          ) : type === "eventTesting" ? (
            <EventTestingConfig
              id={id}
              nodeId={nodeId}
              targetNodeId={activeConfigItem.targetNodeId!}
              endpointId={activeConfigItem.endpointId!}
              initialTab={
                activeConfigItem.initialTab === "test-cases"
                  ? "test-cases"
                  : "trigger"
              }
            />
          ) : type === "langgraphRoute" ? (
            <LangGraphRouteConfig id={id} nodeId={nodeId} />
          ) : type === "entityFunctions" ? (
            <EntityFunctionsConfig id={id} nodeId={nodeId} />
          ) : type === "database" ? (
            <DatabaseConfig id={id} nodeId={nodeId} />
          ) : type === "testUsers" ? (
            <TestUsersConfig id={id} nodeId={nodeId} />
          ) : type === "redisSchema" ? (
            <RedisSchemaConfig id={id} nodeId={nodeId} />
          ) : type === "db_ref" ? (
            <DatabaseTableRefConfig id={id} nodeId={nodeId} />
          ) : type === "redis_cache" ? (
            <RedisCacheRefConfig id={id} nodeId={nodeId} />
          ) : type === "transformer" || type === "transformer_ref" ? (
            <TransformerConfig
              id={id}
              nodeId={nodeId}
              initialTab={activeConfigItem.initialTab}
            />
          ) : type === "hook" ? (
            <HookConfig
              id={id}
              nodeId={nodeId}
              selectedHookId={activeConfigItem.selectedHookId}
            />
          ) : type === "state_store" ? (
            <StateStoreConfig id={id} nodeId={nodeId} />
          ) : type === "browser_storage" ? (
            <BrowserStorageConfig id={id} nodeId={nodeId} />
          ) : type === "types" ? (
            <TypesConfig
              id={id}
              nodeId={nodeId}
              selectedTypeId={
                activeConfigItem.selectedTypeId || activeConfigItem.sectionId
              }
            />
          ) : type === "realtimeConnection" ? (
            <WebPageRealtimeConnectionConfig id={id} nodeId={nodeId} />
          ) : type === "webPageWebSocketListener" ? (
            <WebPageWebSocketListenerConfig id={id} nodeId={nodeId} />
          ) : type === "webPageWebRtcListener" ? (
            <WebPageWebRtcListenerConfig id={id} nodeId={nodeId} />
          ) : type === "serviceWebSocket" ? (
            <ServiceWebSocketConfig id={id} nodeId={nodeId} />
          ) : type === "serviceWebRtc" ? (
            <ServiceWebRtcConfig id={id} nodeId={nodeId} />
          ) : type === "websocket" ? (
            <WebSocketNodeConfig
              id={id}
              nodeId={nodeId}
              initialTab={activeConfigItem.sectionId}
            />
          ) : type === "webSocketEvent" ? (
            <WebSocketEventConfig
              id={id}
              nodeId={nodeId}
              sectionId={activeConfigItem.sectionId}
            />
          ) : type === "webrtc" ? (
            <WebRtcNodeConfig
              id={id}
              nodeId={nodeId}
              initialTab={activeConfigItem.sectionId}
            />
          ) : type === "webRtcEvent" ? (
            <WebRtcEventConfig
              id={id}
              nodeId={nodeId}
              sectionId={activeConfigItem.sectionId}
            />
          ) : type === "storage" ? (
            <StorageNodeConfig id={id} nodeId={nodeId} />
          ) : type === "storage_ref" ||
            type === "storage_operation_ref" ||
            type === "bucket_ref" ? (
            <StorageOperationRefConfig id={id} nodeId={nodeId} />
          ) : (
            <EventConfig id={id} nodeId={nodeId} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};
