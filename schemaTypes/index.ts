import type { SchemaTypeDefinition } from "sanity";
import {
  docTypes,
  layoutTypes,
  pageCategories,
  pageSubtitles,
  pageTypes,
} from "./layouts.generated";
import { withRelativeUrls } from "./fields";
import { createdLabel, subtitle } from "./preview";
import { STUDIO_PAGE_TYPE, studioPageTypes } from "./studioPage";

export { docTypes, pageCategories, STUDIO_PAGE_TYPE };

type PreviewSelection = { title?: string; createdAt?: string };

/** Page types the desk lists under a category of their own (e.g. PLP) rather than "Pages". */
export const categoryTypeNames = new Set(pageCategories.map((category) => category.typeName));

/** Nexus writes its documents with ids starting "nexus" (`nexusPage-…`). */
export const isNexusDocumentId = (id?: string) =>
  !!id && id.replace(/^drafts\./, "").startsWith("nexus");

/**
 * Category documents created in this studio (with the category's "New" button) share the schema
 * Nexus exported for the category, but have no Nexus page behind them: the editor names them and
 * sets their URL. On documents Nexus exported, both stay read-only, as Nexus owns them.
 */
function editableWhenStudioMade<F extends { name: string }>(field: F): F {
  if (field.name === "title") {
    return {
      ...field,
      readOnly: ({ document }: { document?: { _id?: string } }) => isNexusDocumentId(document?._id),
      validation: (rule: { required: () => unknown }) => rule.required(),
    };
  }
  if (field.name === "slug") {
    return {
      ...field,
      readOnly: ({ document }: { document?: { _id?: string } }) => isNexusDocumentId(document?._id),
      options: { source: "title", slugify: (input: string) => `/${slugify(input)}` },
    };
  }
  return field;
}

/**
 * Nexus metadata (layout, version and page ids) is for the Nexus sync and the frontend, not for
 * editors: the field stays in the schema, so its data is kept, but the form doesn't show it.
 */
const withHiddenMetaData = <F extends { name: string }>(fields: F[]): F[] =>
  fields.map((field) => (field.name === "metaData" ? { ...field, hidden: true } : field));

type Fields = { fields: { name: string; type: string }[] };

const slugify = (input: string) =>
  input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);

/** Layout types list as "<layout>" with "Created <date, time>" under it. */
const layoutTypesWithPreview = layoutTypes.map(
  (type) =>
    ({
      ...type,
      fields: withRelativeUrls(withHiddenMetaData((type as Fields).fields)),
      preview: {
        select: { title: "title", createdAt: "_createdAt" },
        prepare: ({ title, createdAt }: PreviewSelection) => ({
          title: title || type.title || type.name,
          subtitle: createdLabel(createdAt),
        }),
      },
    }) as SchemaTypeDefinition,
);

/**
 * Page types list as "<page>" with "Created <date, time> · <layout> (vN) · <widgets>" under it.
 * The date goes first: the widget list can be long and the pane cuts the line off at its end.
 */
const pageTypesWithPreview = pageTypes.map(
  (type) =>
    ({
      ...type,
      fields: withRelativeUrls(
        withHiddenMetaData(
          categoryTypeNames.has(type.name)
            ? (type as Fields).fields.map(editableWhenStudioMade)
            : (type as Fields).fields,
        ),
      ),
      preview: {
        select: { title: "title", createdAt: "_createdAt" },
        prepare: ({ title, createdAt }: PreviewSelection) => ({
          title: title || type.title || type.name,
          subtitle: subtitle(createdLabel(createdAt), pageSubtitles[type.name]),
        }),
      },
    }) as SchemaTypeDefinition,
);

// One document type per Nexus layout and per Nexus page, generated before every dev, build and
// deploy, plus the Page type editors create in this studio (see ./studioPage).
export const schemaTypes = [
  ...layoutTypesWithPreview,
  ...pageTypesWithPreview,
  ...studioPageTypes,
];

/** Names of the generated layout types, for the desk structure. */
export const layoutTypeNames = new Set(layoutTypes.map((type) => type.name));

/** Names of the generated page types (category types included), for the desk structure. */
export const pageTypeNames = new Set(pageTypes.map((type) => type.name));

/**
 * Every type Nexus owns: editors fill these documents, never create or duplicate them. Category
 * types are the exception: editors add documents to a category from its list (see
 * `categoryTypeNames`).
 */
export const nexusTypeNames = new Set([...layoutTypeNames, ...pageTypeNames]);
