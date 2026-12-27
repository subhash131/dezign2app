import { BackendNode } from "@/types/canvas";
import {
  AUTH_REDIRECT_PAGE_FIELDS,
  getConfiguredAuthRedirectPages,
  getMissingAuthRedirectRoutes,
  matchConfiguredPageForRedirect,
  type MissingAuthRedirectRoute,
} from "@workspace/canvas";
import { ConfiguredPage } from "./types";

export {
  AUTH_REDIRECT_PAGE_FIELDS,
  getMissingAuthRedirectRoutes,
  matchConfiguredPageForRedirect,
  type MissingAuthRedirectRoute,
};

export const getConfiguredPages = (allNodes: BackendNode[]): ConfiguredPage[] =>
  getConfiguredAuthRedirectPages(allNodes);
