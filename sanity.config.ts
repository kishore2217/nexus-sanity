import { AddIcon } from "@sanity/icons/Add";
import { DocumentsIcon } from "@sanity/icons/Documents";
import { ThLargeIcon } from "@sanity/icons/ThLarge";
import { EditIcon } from "@sanity/icons/Edit";
import { FolderIcon } from "@sanity/icons/Folder";
import { TrashIcon } from "@sanity/icons/Trash";
import { Card, Text } from "@sanity/ui";
import { visionTool } from "@sanity/vision";
import { createElement } from "react";
import { defineConfig, type DocumentActionComponent } from "sanity";
import { structureTool, type StructureBuilder } from "sanity/structure";
import {
  categoryTypeNames,
  docTypes,
  isNexusDocumentId,
  layoutTypeNames,
  nexusTypeNames,
  pageCategories,
  pageTypeNames,
  schemaTypes,
  STUDIO_PAGE_TYPE,
} from "./schemaTypes";
import { openBulkDelete } from "./components/BulkDelete";
import { ClearContentAction } from "./components/ClearContentAction";
import { StudioLayout } from "./components/StudioLayout";
import { UrlImagePreviewInput } from "./components/UrlImagePreview";

export default defineConfig({
  name: "default",
  title: "nexus-sanity",

  projectId: "vskzay3h",
  dataset: "production",

  // Offers a reload once CI deploys a new build (e.g. a new page or layout type from Nexus), and
  // hosts the lists' "Select & delete" dialog.
  studio: { components: { layout: StudioLayout } },

  // Image links (url fields) show a thumbnail under the input.
  form: { components: { input: UrlImagePreviewInput } },

  plugins: [
    structureTool({
      structure: (S) =>
        S.list()
          .title("Content")
          .items([
            S.listItem()
              .title("Pages")
              .icon(DocumentsIcon)
              .child(
                // Nexus pages without a category, plus pages created here (one shared type, see
                // schemaTypes/studioPage).
                nexusDocumentList(
                  S,
                  "pages",
                  "Pages",
                  new Set([...pageTypeNames].filter((type) => !categoryTypeNames.has(type))),
                  STUDIO_PAGE_TYPE,
                ),
              ),
            // One list per Nexus page category (e.g. PLP), holding its pages. Its "New" button adds
            // a document of the category's type: same schema as the pages Nexus exported to it.
            ...pageCategories.map((category) =>
              S.listItem()
                .id(category.typeName)
                .title(category.title)
                .icon(FolderIcon)
                .child(
                  nexusDocumentList(
                    S,
                    category.typeName,
                    category.title,
                    new Set([category.typeName]),
                    category.typeName,
                  ),
                ),
            ),
            S.listItem()
              .title("Layouts")
              .icon(ThLargeIcon)
              .child(nexusDocumentList(S, "layouts", "Layouts", layoutTypeNames)),
          ]),
    }),
    visionTool(),
  ],

  schema: {
    types: schemaTypes,
    // Layout and page documents come from the Nexus studio: editors fill them, never create them.
    // Category types are the exception: their lists create documents with the category's schema.
    templates: (templates) => templates.filter((t) => !isNexusOnly(t.schemaType)),
  },

  document: {
    // The global "Create" menu leaves categories out: a category document is added from its list.
    newDocumentOptions: (options) => options.filter((o) => !nexusTypeNames.has(o.templateId)),
    // Duplicating a document Nexus exported would create a copy Nexus doesn't know about. One
    // created here in a category can be duplicated: it's the studio's own.
    // Pages (Nexus and studio) and layouts also get "Clear content", which empties their fields but keeps the
    // document. Every type shows Delete in the header's "⋯" menu too.
    actions: (actions, { schemaType, documentId }) => {
      const resolved = nexusTypeNames.has(schemaType)
        ? [
            ...actions.filter(
              ({ action }) =>
                action !== "duplicate" ||
                (categoryTypeNames.has(schemaType) && !isNexusDocumentId(documentId ?? undefined)),
            ),
            alsoInHeaderMenu(ClearContentAction),
          ]
        : schemaType === STUDIO_PAGE_TYPE
          ? [...actions, alsoInHeaderMenu(ClearContentAction)]
          : actions;
      return resolved.map((Action) => (Action.action === "delete" ? alsoInHeaderMenu(Action) : Action));
    },
  },
});

/** Nexus types editors can't create documents of: all but the category types. */
const isNexusOnly = (type: string) => nexusTypeNames.has(type) && !categoryTypeNames.has(type);

/**
 * One pane listing every document of the given Nexus types. Each type holds a single document
 * (a page has one layout), so listing documents instead of types gives a search bar and opens the
 * document in one click. Nexus creates these documents, so they get no create button.
 *
 * `createType` adds a "New" button for one type: a studio-owned type (whose documents the list
 * then shows too) or a category type already in `types`.
 * The list updates live; the header menu sorts by title or creation time.
 */
function nexusDocumentList(
  S: StructureBuilder,
  id: string,
  title: string,
  types: Set<string>,
  createType?: string,
) {
  const listed = [...new Set(createType ? [...types, createType] : types)];
  return S.documentList()
    .id(id)
    .title(title)
    .apiVersion("2025-02-19")
    .filter("_type in $types")
    .params({ types: listed })
    .defaultOrdering([{ field: "title", direction: "asc" }])
    .initialValueTemplates(createType ? [S.initialValueTemplateItem(createType)] : [])
    // A new document opens in this list's editor pane rather than somewhere else in the desk.
    .canHandleIntent(
      (intent, params) => intent === "create" && !!createType && params.type === createType,
    )
    .menuItems([
      ...(createType
        ? [
            S.menuItem()
              .title(`New ${S.context.schema.get(createType)?.title ?? createType}`)
              .icon(AddIcon)
              .intent({ type: "create", params: { type: createType, template: createType } })
              .showAsAction(true),
          ]
        : []),
      // Lists select one document at a time; this opens a dialog with checkboxes.
      S.menuItem()
        .title("Select & delete…")
        .icon(TrashIcon)
        .action(() => openBulkDelete({ title, types: listed })),
      S.orderingMenuItem({
        title: "Sort by title",
        name: "titleAsc",
        by: [{ field: "title", direction: "asc" }],
      }),
      S.orderingMenuItem({
        title: "Sort by created (newest first)",
        name: "createdDesc",
        by: [{ field: "_createdAt", direction: "desc" }],
      }),
      S.orderingMenuItem({
        title: "Sort by created (oldest first)",
        name: "createdAsc",
        by: [{ field: "_createdAt", direction: "asc" }],
      }),
    ])
    .child(async (id) => {
      // Known at build time: open the document without a round trip to Sanity.
      const known = docTypes[id];
      if (known) return editor(S).schemaType(known).documentId(id);
      const client = S.context.getClient({ apiVersion: "2025-02-19" });
      // Older URLs (and links built from them) put the type name where the document id goes:
      // /structure/pages/page_blog_da4e69. Each such type holds one document, so open that one.
      if (types.has(id) && !categoryTypeNames.has(id)) {
        const docId = await client.fetch<string | null>(`*[_type == $type][0]._id`, { type: id });
        return docId
          ? editor(S).schemaType(id).documentId(docId.replace(/^drafts\./, ""))
          : S.documentTypeList(id);
      }
      // Synced after this build: look its type up. With several types in one list, the editor
      // needs the document's type up front.
      const type = await client.fetch<string | null>(
        `*[_id in [$id, "drafts." + $id]][0]._type`,
        { id },
      );
      if (!type) {
        // Not saved yet: a document just created with the "New" button. Nexus ids never land
        // here (they start with "nexus"), so a missing one still reports as deleted.
        if (createType && !id.startsWith("nexus")) {
          return editor(S).schemaType(createType).documentId(id);
        }
        // A pane, not an error: an error here replaces the whole desk, so a stale link (e.g. to a
        // page deleted in Nexus) would lock the editor out until they edit the URL by hand.
        return notFound(S, id);
      }
      return editor(S).schemaType(type).documentId(id);
    });
}

/** Shown in place of a document that no longer exists. */
function notFound(S: StructureBuilder, id: string) {
  return S.component(() =>
    createElement(
      Card,
      { padding: 4 },
      createElement(
        "div",
        { style: { display: "grid", gap: 12 } },
        createElement(Text, { weight: "semibold" }, "Document not found"),
        createElement(
          Text,
          { muted: true, size: 1 },
          `"${id}" may have been deleted in Nexus. Pick another document from the list.`,
        ),
      ),
    ),
  )
    .id("not-found")
    .title("Not found");
}

/** A page or layout editor: the form only. */
function editor(S: StructureBuilder) {
  return S.document().id("editor").views([S.view.form().icon(EditIcon)]);
}

/** Shows an action in the document header's "⋯" menu as well as the footer menu by Publish. */
function alsoInHeaderMenu(Action: DocumentActionComponent): DocumentActionComponent {
  const Wrapped: DocumentActionComponent = (props) => {
    const description = Action(props);
    return description && { ...description, group: ["default", "paneActions"] };
  };
  Wrapped.action = Action.action;
  Wrapped.displayName = Action.displayName;
  return Wrapped;
}
