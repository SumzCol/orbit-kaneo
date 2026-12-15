import {
  isPluginLayoutId,
  parsePluginLayoutId,
} from "@/lib/plugins/plugin-layout-id";
import {
  type BoardLayout,
  PLUGIN_VIEW_PATH,
  PROJECT_ROUTE_PATHS,
  type ProjectRoute,
  type ProjectView,
} from "./project-views";

export function viewLocation(
  route: ProjectRoute,
  workspaceId: string,
  projectId: string,
  {
    currentView,
    layout,
  }: { currentView?: ProjectView; layout?: BoardLayout } = {},
) {
  if (isPluginLayoutId(route)) {
    const plugin = parsePluginLayoutId(route);
    return {
      to: PLUGIN_VIEW_PATH,
      params: {
        workspaceId,
        projectId,
        pluginId: plugin?.pluginId ?? "",
        viewId: plugin?.viewId ?? "",
      },
    };
  }
  // Orbit: analytics is a scope like the backlog, so it also remembers the
  // layout the Tasks link goes back to. A caller already in a scope passes
  // that layout as `currentView`, since the scope itself is not one.
  if (route === "backlog" || route === "analytics") {
    return {
      to: PROJECT_ROUTE_PATHS[route],
      params: { workspaceId, projectId },
      search:
        currentView === "backlog" || currentView === "analytics"
          ? undefined
          : { returnTo: currentView },
    };
  }
  if (route === "board" && layout) {
    return {
      to: PROJECT_ROUTE_PATHS.board,
      params: { workspaceId, projectId },
      search: { layout },
    };
  }
  return {
    to: PROJECT_ROUTE_PATHS[route],
    params: { workspaceId, projectId },
  };
}
