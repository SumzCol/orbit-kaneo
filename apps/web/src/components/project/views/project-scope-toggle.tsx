import { useTranslation } from "react-i18next";
import { ProjectScopeLink } from "./project-scope-link";
import type { ProjectView } from "./project-views";

type ProjectScopeToggleProps = {
  workspaceId: string;
  projectId: string;
  currentView: ProjectView;
  tasksView: ProjectView;
  onSelect: (view: ProjectView) => void;
};

export function ProjectScopeToggle({
  workspaceId,
  projectId,
  currentView,
  tasksView,
  onSelect,
}: ProjectScopeToggleProps) {
  const { t } = useTranslation();
  const onBacklog = currentView === "backlog";
  const onAnalytics = currentView === "analytics";

  return (
    <nav
      aria-label={t("tasks:view.heading")}
      className="flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-border/80 bg-background p-0.5 dark:bg-input/32"
    >
      <ProjectScopeLink
        view={tasksView}
        currentView={currentView}
        workspaceId={workspaceId}
        projectId={projectId}
        active={!onBacklog && !onAnalytics}
        onSelect={onSelect}
      >
        {t("tasks:title")}
      </ProjectScopeLink>
      <ProjectScopeLink
        view="backlog"
        // The layout to come back to, which in a scope is not the scope.
        currentView={tasksView}
        workspaceId={workspaceId}
        projectId={projectId}
        active={onBacklog}
        onSelect={onSelect}
      >
        {t("tasks:view.backlog")}
      </ProjectScopeLink>
      <ProjectScopeLink
        view="analytics"
        currentView={tasksView}
        workspaceId={workspaceId}
        projectId={projectId}
        active={onAnalytics}
        onSelect={onSelect}
      >
        {t("analytics:title")}
      </ProjectScopeLink>
    </nav>
  );
}
