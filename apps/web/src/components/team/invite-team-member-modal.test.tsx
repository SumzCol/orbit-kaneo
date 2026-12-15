import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { PropsWithChildren } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import useInviteWorkspaceUser from "@/hooks/mutations/workspace-user/use-invite-workspace-user";
import { toast } from "@/lib/toast";
import queryClient from "@/query-client";
import InviteTeamMemberModal from "./invite-team-member-modal";

const { inviteMember } = vi.hoisted(() => ({ inviteMember: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({
  authClient: { organization: { inviteMember } },
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string) =>
      key === "settings:invitationEmailFailed"
        ? "The invitation email could not be sent."
        : key,
  }),
}));
vi.mock("@/hooks/queries/workspace/use-active-workspace", () => ({
  default: () => ({ data: { id: "workspace" } }),
}));
vi.mock("@/hooks/use-workspace-permission", () => ({
  useWorkspacePermission: () => ({ canInviteUsers: () => true }),
}));
const loadedProjects = {
  data: [
    { id: "project-a", name: "Alpha" },
    { id: "project-b", name: "Beta" },
  ] as { id: string; name: string }[] | undefined,
  isLoading: false,
};
const projectsResult = vi.fn(() => loadedProjects);
vi.mock("@/hooks/queries/project/use-get-projects", () => ({
  default: () => projectsResult(),
}));
const myAccess = vi.fn(() => ({
  isPending: false,
  isError: false,
  data: { projectAccess: "all", projectIds: [] as string[] },
}));
vi.mock("@/hooks/queries/workspace-users/use-get-my-project-access", () => ({
  default: () => myAccess(),
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./invitation-link-field", () => ({ default: () => null }));
function wrapper({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  projectsResult.mockReturnValue(loadedProjects);
  inviteMember.mockResolvedValue({
    data: null,
    error: { code: "INVITATION_EMAIL_FAILED", message: "Upstream failure" },
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});
describe("invitation email delivery errors", () => {
  it.each([false, true])(
    "rejects with a translated error when resend is %s",
    async (resend) => {
      const { result } = renderHook(useInviteWorkspaceUser, { wrapper });
      const invalidate = vi.spyOn(queryClient, "invalidateQueries");
      await act(async () => {
        await expect(
          result.current.mutateAsync({
            workspaceId: "workspace",
            email: "member@example.com",
            role: "member",
            resend,
          }),
        ).rejects.toThrow("The invitation email could not be sent.");
      });
      expect(inviteMember).toHaveBeenCalledWith({
        organizationId: "workspace",
        email: "member@example.com",
        role: "member",
        resend,
      });
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: ["workspace-invites", "workspace"],
      });
    },
  );
  it("refreshes the cached Members list when a sidebar invite fails to send", async () => {
    const queryKey = ["workspace", "full", "workspace"];
    const pending = { id: "invite-1", status: "pending" };
    const getWorkspace = vi
      .fn()
      .mockResolvedValueOnce({ invitations: [] })
      .mockResolvedValue({ invitations: [pending] });
    await queryClient.fetchQuery({ queryKey, queryFn: getWorkspace });
    const { result } = renderHook(useInviteWorkspaceUser, { wrapper });

    await act(async () => {
      await expect(
        result.current.mutateAsync({
          workspaceId: "workspace",
          email: "member@example.com",
          role: "member",
        }),
      ).rejects.toThrow("The invitation email could not be sent.");
    });

    await waitFor(() =>
      expect(queryClient.getQueryData(queryKey)).toEqual({
        invitations: [pending],
      }),
    );
  });

  it("shows an error instead of a success notification in the invite modal", async () => {
    const onClose = vi.fn();
    render(<InviteTeamMemberModal open onClose={onClose} />, { wrapper });
    fireEvent.change(
      await screen.findByPlaceholderText("team:inviteModal.emailPlaceholder"),
      {
        target: { value: "member@example.com" },
      },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "team:inviteModal.sendInvitation" }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "The invitation email could not be sent.",
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("invitation project access", () => {
  beforeEach(() => {
    inviteMember.mockResolvedValue({ data: { id: "invite-1" }, error: null });
  });

  async function fillEmail() {
    fireEvent.change(
      await screen.findByPlaceholderText("team:inviteModal.emailPlaceholder"),
      { target: { value: "member@example.com" } },
    );
  }

  function submit() {
    fireEvent.click(
      screen.getByRole("button", { name: "team:inviteModal.sendInvitation" }),
    );
  }

  it("starts on selected projects with none ticked", async () => {
    render(<InviteTeamMemberModal open onClose={vi.fn()} />, { wrapper });
    await fillEmail();

    expect(
      screen.getByRole("radio", {
        name: /team:projectAccess.selectedProjects/,
      }),
    ).toHaveAttribute("aria-checked", "true");
    submit();
    await waitFor(() =>
      expect(inviteMember).toHaveBeenCalledWith(
        expect.objectContaining({ projectAccess: "selected", projectIds: [] }),
      ),
    );
  });

  it("still invites with access to every project when chosen", async () => {
    render(<InviteTeamMemberModal open onClose={vi.fn()} />, { wrapper });
    await fillEmail();
    fireEvent.click(
      screen.getByRole("radio", { name: /team:projectAccess.allProjects/ }),
    );
    submit();
    await waitFor(() =>
      expect(inviteMember).toHaveBeenCalledWith(
        expect.objectContaining({ projectAccess: "all", projectIds: [] }),
      ),
    );
  });

  it("won't invite with selected access while the projects can't be loaded", async () => {
    projectsResult.mockReturnValue({ data: undefined, isLoading: false });
    render(<InviteTeamMemberModal open onClose={vi.fn()} />, { wrapper });
    await fillEmail();
    fireEvent.click(
      screen.getByRole("radio", {
        name: /team:projectAccess.selectedProjects/,
      }),
    );

    expect(
      screen.getByText("team:projectAccess.projectsUnavailable"),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "team:inviteModal.sendInvitation" }),
    ).toBeDisabled();
  });

  it("tells a limited inviter they can't access any project", async () => {
    myAccess.mockReturnValue({
      isPending: false,
      isError: false,
      data: { projectAccess: "selected", projectIds: [] },
    });
    projectsResult.mockReturnValue({ data: [], isLoading: false });
    render(<InviteTeamMemberModal open onClose={vi.fn()} />, { wrapper });

    // Other projects exist; they're just not ones this inviter can open.
    expect(
      screen.getByText("team:projectAccess.noAccessibleProjects"),
    ).toBeVisible();
    expect(
      screen.queryByText("team:projectAccess.noProjects"),
    ).not.toBeInTheDocument();
    myAccess.mockReturnValue({
      isPending: false,
      isError: false,
      data: { projectAccess: "all", projectIds: [] },
    });
  });

  it("starts a limited inviter on selected projects", async () => {
    myAccess.mockReturnValue({
      isPending: false,
      isError: false,
      data: { projectAccess: "selected", projectIds: ["project-a"] },
    });
    render(<InviteTeamMemberModal open onClose={vi.fn()} />, { wrapper });
    await fillEmail();

    expect(
      screen.getByRole("radio", { name: /team:projectAccess.allProjects/ }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("radio", {
        name: /team:projectAccess.selectedProjects/,
      }),
    ).toHaveAttribute("aria-checked", "true");
    myAccess.mockReturnValue({
      isPending: false,
      isError: false,
      data: { projectAccess: "all", projectIds: [] },
    });
  });

  it("waits for the inviter's own access before sending", async () => {
    myAccess.mockReturnValue({
      isPending: true,
      isError: false,
      data: undefined as unknown as {
        projectAccess: string;
        projectIds: string[];
      },
    });
    render(<InviteTeamMemberModal open onClose={vi.fn()} />, { wrapper });
    await fillEmail();

    expect(
      screen.getByRole("button", { name: "team:inviteModal.sendInvitation" }),
    ).toBeDisabled();
    myAccess.mockReturnValue({
      isPending: false,
      isError: false,
      data: { projectAccess: "all", projectIds: [] },
    });
  });

  it("invites with selected access and no projects yet", async () => {
    render(<InviteTeamMemberModal open onClose={vi.fn()} />, { wrapper });
    await fillEmail();
    fireEvent.click(
      screen.getByRole("radio", {
        name: /team:projectAccess.selectedProjects/,
      }),
    );
    expect(
      await screen.findByText("team:projectAccess.noneSelected"),
    ).toBeVisible();
    submit();
    await waitFor(() =>
      expect(inviteMember).toHaveBeenCalledWith(
        expect.objectContaining({
          projectAccess: "selected",
          projectIds: [],
        }),
      ),
    );
  });
});
