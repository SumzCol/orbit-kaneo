import { eq, inArray, isNotNull, sql } from "drizzle-orm";
import type db from "../database";
import { calendarFeedTable, labelTable, taskTable } from "../database/schema";
import { calendarLabelId, projectLabelSelector, projectPrefix } from "./labels";

type Database = Pick<
  typeof db,
  "select" | "selectDistinct" | "update" | "execute"
>;

export type MovedLabelScopes = { name: string; linked: boolean }[];

/**
 * How the project's tasks carry each label name: linked to a workspace
 * definition, on their own, or both. Read before a move re-scopes the
 * labels, which drops every link.
 */
export function readMovedLabelScopes(
  database: Database,
  projectId: string,
): Promise<MovedLabelScopes> {
  return database
    .selectDistinct({
      name: labelTable.name,
      linked: isNotNull(labelTable.workspaceLabelId).mapWith(Boolean),
    })
    .from(labelTable)
    .innerJoin(taskTable, eq(taskTable.id, labelTable.taskId))
    .where(eq(taskTable.projectId, projectId));
}

/**
 * Carries a moved project's feeds over to its new workspace.
 *
 * A move turns every label on the project's tasks into a project-only label
 * of the new workspace: it re-scopes the assignment and drops its link to a
 * workspace definition, which stays behind. A feed's stored selectors all
 * stop matching then -- a definition is in the old workspace, and a
 * project-only selector hashes the workspace it was made in. Left alone,
 * every kept feed would silently go empty.
 *
 * Each selector is resolved to the label name it stood for and stored again
 * as the new workspace's project-only selector for that name, which is how
 * the moved tasks now carry it. Run inside the move's transaction, after the
 * task labels are re-scoped and the feeds that lost their owner's access are
 * gone.
 *
 * Re-scoping also erases the difference between a label linked to a workspace
 * definition and a project-only label of the same name: afterwards one
 * selector matches both. `scopes` is that difference as read before the
 * move. A feed that told the two apart is left unmapped for such a name, so
 * it matches nothing instead of tasks it used to exclude.
 */
export async function remapMovedFeedLabels(
  database: Database,
  projectId: string,
  sourceWorkspaceId: string,
  targetWorkspaceId: string,
  scopes: MovedLabelScopes,
) {
  const feeds = await database
    .select({ id: calendarFeedTable.id, labelIds: calendarFeedTable.labelIds })
    .from(calendarFeedTable)
    .where(eq(calendarFeedTable.projectId, projectId));
  const selectors = [...new Set(feeds.flatMap((feed) => feed.labelIds))];
  if (selectors.length === 0) return;

  const nameBySelector = new Map<string, string>();
  const inBothScopes = new Set(
    scopes
      .filter(({ name, linked }) =>
        scopes.some((other) => other.name === name && other.linked !== linked),
      )
      .map(({ name }) => name),
  );

  // Workspace definitions, whether marked as such or stored bare by an older
  // feed -- one feed of each kind can name the same definition. The rows are
  // still in the source workspace.
  const definitionSelectors = selectors.filter(
    (selector) => !selector.startsWith(projectPrefix),
  );
  if (definitionSelectors.length > 0) {
    const definitions = await database
      .select({ id: labelTable.id, name: labelTable.name })
      .from(labelTable)
      .where(
        inArray(labelTable.id, [
          ...new Set(definitionSelectors.map(calendarLabelId)),
        ]),
      );
    const nameById = new Map(definitions.map(({ id, name }) => [id, name]));
    for (const selector of definitionSelectors) {
      const id = calendarLabelId(selector);
      const name = nameById.get(id);
      // A bare id has always matched by name, across both scopes, so only a
      // marked selector can be widened.
      if (name && (selector === id || !inBothScopes.has(name)))
        nameBySelector.set(selector, name);
    }
  }

  // Project-only selectors hash the workspace, so they cannot be read back.
  // Hash the project's own label names as the source workspace did instead.
  const projectSelectors = selectors.filter((selector) =>
    selector.startsWith(projectPrefix),
  );
  if (projectSelectors.length > 0) {
    const previous = projectLabelSelector(
      sql`${sourceWorkspaceId}::text`,
      projectId,
      labelTable.name,
    );
    const local = await database
      .selectDistinct({ name: labelTable.name, selector: previous })
      .from(labelTable)
      .innerJoin(taskTable, eq(taskTable.id, labelTable.taskId))
      .where(eq(taskTable.projectId, projectId));
    for (const { name, selector } of local) {
      if (projectSelectors.includes(selector) && !inBothScopes.has(name))
        nameBySelector.set(selector, name);
    }
  }

  const names = [...new Set(nameBySelector.values())];
  if (names.length === 0) return;
  // Computed for every name, not only those some task carries today: a label
  // with no task yet must start matching once one is added, as it did before.
  const moved = await database.execute<{ name: string; selector: string }>(
    sql`select label.name, ${projectLabelSelector(
      sql`${targetWorkspaceId}::text`,
      projectId,
      sql`label.name`,
    )} as selector from (values ${sql.join(
      names.map((name) => sql`(${name}::text)`),
      sql`, `,
    )}) as label(name)`,
  );
  const selectorByName = new Map(
    moved.rows.map(({ name, selector }) => [name, selector]),
  );

  for (const feed of feeds) {
    const remapped = [
      ...new Set(
        feed.labelIds.flatMap((selector) => {
          const name = nameBySelector.get(selector);
          const target = name ? selectorByName.get(name) : undefined;
          return target ? [target] : [];
        }),
      ),
    ];
    // An empty list means every scheduled task. A feed whose labels were all
    // deleted keeps its old selectors instead, which match nothing here, so a
    // move never widens it.
    if (remapped.length === 0) continue;
    await database
      .update(calendarFeedTable)
      .set({ labelIds: remapped })
      .where(eq(calendarFeedTable.id, feed.id));
  }
}
