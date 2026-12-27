"use client";

import { useEffect, useState } from "react";
import {
  cleanEnvVarName,
  fetchLocalEnvVariable,
  getLocalEnvVariable,
  LOCAL_ENV_CHANGED_EVENT,
} from "@/lib/utils/localEnvSync";

/**
 * Reactively reads and subscribes to a local `.env` variable value
 * (synced across `localStorage`, custom env-change events, and disk `.env`).
 */
export function useLocalEnvValue(key: string, projectId?: string): string {
  const cleanKey = cleanEnvVarName(key);
  const [value, setValue] = useState<string>(() =>
    cleanKey ? getLocalEnvVariable(cleanKey) : "",
  );

  useEffect(() => {
    if (!cleanKey) {
      setValue("");
      return;
    }

    let active = true;
    setValue(getLocalEnvVariable(cleanKey));

    fetchLocalEnvVariable(cleanKey, projectId)
      .then((val) => {
        if (active && val) {
          setValue(val);
        }
      })
      .catch(() => {});

    const onEnvChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string; value?: string }>).detail;
      if (detail?.key === cleanKey) {
        setValue(detail.value ?? "");
      }
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === `dezign2app_env_${cleanKey}`) {
        setValue(ev.newValue ?? "");
      }
    };

    window.addEventListener(LOCAL_ENV_CHANGED_EVENT, onEnvChanged);
    window.addEventListener("storage", onStorage);
    return () => {
      active = false;
      window.removeEventListener(LOCAL_ENV_CHANGED_EVENT, onEnvChanged);
      window.removeEventListener("storage", onStorage);
    };
  }, [cleanKey, projectId]);

  return value;
}
