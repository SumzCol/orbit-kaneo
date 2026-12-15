import { trackEventWork } from "../events/pending";
import { syncLabelToGitea } from "../plugins/gitea/utils/sync-label-to-gitea";
import { syncLabelToGitHub } from "../plugins/github/utils/sync-label-to-github";
import { syncLabelToGitlab } from "../plugins/gitlab/utils/sync-label-to-gitlab";

export function syncNewTaskLabel(
  taskId: string,
  label: { name: string; color: string },
) {
  // Detached from the request, but tracked: each provider reads the database
  // first, and the shutdown and test-reset drains must wait for that.
  for (const sync of [syncLabelToGitHub, syncLabelToGitea, syncLabelToGitlab])
    void trackEventWork(sync(taskId, label.name, label.color)).catch(() => {
      console.error("Failed to synchronize a label with an external provider");
    });
}
