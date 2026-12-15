import { setImmediate } from "node:timers/promises";
import { beforeEach, expect, it, vi } from "vite-plus/test";
import { drainEventWork } from "../events/pending";
import { syncNewTaskLabel } from "./sync-new-task-label";

const m = vi.hoisted(() => ({
  github: vi.fn(),
  gitea: vi.fn(),
  gitlab: vi.fn(),
}));
vi.mock("../plugins/github/utils/sync-label-to-github", () => ({
  syncLabelToGitHub: m.github,
}));
vi.mock("../plugins/gitea/utils/sync-label-to-gitea", () => ({
  syncLabelToGitea: m.gitea,
}));
vi.mock("../plugins/gitlab/utils/sync-label-to-gitlab", () => ({
  syncLabelToGitlab: m.gitlab,
}));

beforeEach(() => {
  vi.clearAllMocks();
  for (const sync of [m.github, m.gitea, m.gitlab])
    sync.mockResolvedValue(undefined);
});

it("keeps the event drain waiting until every provider has finished", async () => {
  let finishGitlab = () => {};
  m.gitlab.mockReturnValue(
    new Promise<void>((resolve) => {
      finishGitlab = resolve;
    }),
  );

  syncNewTaskLabel("task-1", { name: "Release", color: "red" });
  let drained = false;
  const drain = drainEventWork().then(() => {
    drained = true;
  });
  await setImmediate();
  expect(drained).toBe(false);

  finishGitlab();
  await drain;
  expect(drained).toBe(true);
  for (const sync of [m.github, m.gitea, m.gitlab])
    expect(sync).toHaveBeenCalledWith("task-1", "Release", "red");
});

it("still lets the drain finish when a provider fails", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  m.gitea.mockRejectedValue(new Error("offline"));

  syncNewTaskLabel("task-1", { name: "Release", color: "red" });
  await drainEventWork();

  expect(logged).toHaveBeenCalledWith(
    "Failed to synchronize a label with an external provider",
  );
  logged.mockRestore();
});
