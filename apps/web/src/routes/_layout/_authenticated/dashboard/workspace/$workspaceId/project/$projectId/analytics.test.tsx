import { render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { Route } from "./analytics";

const m = vi.hoisted(() => ({
  search: {} as { returnTo?: string },
  summary: { data: undefined as { total: number } | undefined },
  layout: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({
    ...options,
    useParams: () => ({ workspaceId: "w1", projectId: "p1" }),
    useSearch: () => m.search,
  }),
  retainSearchParams: () => undefined,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { count?: number }) =>
      values?.count === undefined ? key : `${key}:${values.count}`,
  }),
}));
vi.mock("@/components/common/project-layout", () => ({
  default: (props: { summary?: ReactNode; children: ReactNode }) => {
    m.layout(props);
    return <header data-testid="summary">{props.summary}</header>;
  },
}));
vi.mock("@/hooks/queries/analytics/use-get-project-summary", () => ({
  default: () => ({
    ...m.summary,
    isPending: !m.summary.data,
    isError: false,
  }),
}));
vi.mock("@/hooks/queries/analytics/use-get-project-breakdown", () => ({
  default: () => ({ data: undefined, isPending: true, isError: false }),
}));
vi.mock("@/hooks/queries/column/use-get-columns", () => ({
  useGetColumns: () => ({ data: undefined, isError: false }),
}));

const route = Route as unknown as {
  component: ComponentType;
  validateSearch: (search: Record<string, unknown>) => { returnTo?: string };
};
const Analytics = route.component;

beforeEach(() => {
  vi.clearAllMocks();
  m.search = {};
  m.summary = { data: undefined };
});

describe("project analytics header", () => {
  it("shows the project's task count beside the tabs, as Tasks and Backlog do", () => {
    m.summary = { data: { total: 69 } };
    render(<Analytics />);

    expect(screen.getByTestId("summary")).toHaveTextContent(
      "tasks:toolbar.taskCount:69",
    );
  });

  it("shows no count until the summary has loaded", () => {
    render(<Analytics />);

    expect(screen.getByTestId("summary")).toBeEmptyDOMElement();
  });

  it("counts an empty project as zero once it is known", () => {
    m.summary = { data: { total: 0 } };
    render(<Analytics />);

    expect(screen.getByTestId("summary")).toHaveTextContent(
      "tasks:toolbar.taskCount:0",
    );
  });
});

describe("project analytics return layout", () => {
  it("keeps a task layout to return to and drops anything else", () => {
    expect(route.validateSearch({ returnTo: "list" })).toEqual({
      returnTo: "list",
    });
    expect(route.validateSearch({ returnTo: "analytics" })).toEqual({
      returnTo: undefined,
    });
  });

  it("hands that layout to the project header", () => {
    m.search = { returnTo: "list" };
    render(<Analytics />);

    expect(m.layout.mock.lastCall?.[0]).toMatchObject({
      activeView: "analytics",
      tasksReturnTo: "list",
    });
  });
});
