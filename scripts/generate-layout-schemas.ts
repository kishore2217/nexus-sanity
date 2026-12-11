/**
 * Generates the Studio's schema from the layouts and pages the Nexus studio sync wrote to Sanity.
 *
 * Every Nexus layout is its own document type. On Submit, the sync saves the layout's schema in a
 * `nexusLayoutType` document (type name, and one object field per widget with its prop fields).
 *
 * Every Nexus page is its own document type too. When a page is created (or its layout or layout
 * version changes), the sync saves its schema in a `nexusPageType` document: Page → Layouts →
 * Widgets, i.e. one object field per layout, holding one object field per widget.
 *
 * Pages are grouped by their Nexus category: every page is a document of its category's type
 * (pages without a category are under the default "Pages" category, type `pages`). The sync keeps
 * each category's schema in a `nexusCategoryType` document: the union of its pages' layout fields.
 * A `nexusPageType` document with a `categoryId` belongs to that category and gets no type of its
 * own; older ones without it (exported before categories) still do.
 *
 * This script reads all three and writes `schemaTypes/layouts.generated.ts` (`layoutTypes`,
 * `pageTypes` with one type per category, and `pageCategories` for the desk).
 *
 * Runs before `dev`, `build` and `deploy` (see package.json), as the signed-in Sanity user:
 *   sanity exec scripts/generate-layout-schemas.ts --with-user-token
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { getCliClient } from "sanity/cli";

/** A field as the Nexus sync stores it (`SanityField` in Nexus `cms/sanity/schema.ts`). */
type StoredField = {
  name: string;
  type: string;
  title?: string;
  description?: string;
  placeholder?: string;
  rows?: number;
  readOnly?: boolean;
  hidden?: boolean;
  deprecated?: { reason: string };
  initialValue?: unknown;
  options?: Record<string, unknown>;
  /** object: its fields. */
  fields?: StoredField[];
  /** array: what it holds. */
  of?: StoredArrayMember[];
  /** reference: allowed document types. */
  to?: { type: string }[];
  weak?: boolean;
  nexusJson?: boolean;
};
type StoredArrayMember = { type: string; name?: string; title?: string; fields?: StoredField[] };
type StoredWidget = { fieldName: string; title?: string; fields?: StoredField[] };
type StoredLayout = { layoutId?: string; typeName: string; title?: string; widgets?: StoredWidget[] };
type StoredPageLayout = {
  fieldName: string;
  title?: string;
  versionNumber?: number;
  widgets?: StoredWidget[];
};
type StoredPage = {
  pageId?: string;
  /** Set once the page is exported into a category: its documents are of that category's type. */
  categoryId?: string;
  typeName: string;
  title?: string;
  layouts?: StoredPageLayout[];
};

/** A page category's type (`nexusCategoryType`): its pages' layout fields, merged by the sync. */
type StoredCategory = {
  categoryId: string;
  typeName: string;
  title?: string;
  layouts?: StoredPageLayout[];
};

/** The category of pages without one; listed as the desk's "Pages". Same id as the sync's. */
const DEFAULT_CATEGORY_ID = "pages";

const OUTPUT = resolve(process.cwd(), "schemaTypes/layouts.generated.ts");
const JSON_ROWS = 6;

/**
 * Leaf field types the generator emits as-is. `object`, `array` and `reference` are built below.
 * Anything else (e.g. cross-dataset references, which need Studio config) is skipped with a
 * warning: an unknown type would break the whole Studio schema.
 */
const LEAF_FIELD_TYPES = new Set([
  "string", "text", "number", "boolean", "date", "datetime", "url", "email", "image", "file",
  "slug", "geopoint",
]);
/** Field options Sanity reads from data; other stored options are dropped. */
const FIELD_OPTION_KEYS = [
  "list", "layout", "direction", "accept", "hotspot", "dateFormat", "timeFormat", "timeStep",
];
/** Sanity type and field names: a letter or underscore, then letters, digits or underscores. */
const VALID_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Keeps items with a valid, unique name and warns about the rest. One bad or duplicate name in
 * Sanity data would otherwise stop the Studio from loading for everyone.
 */
function validNamed<T>(items: T[] | undefined, nameOf: (item: T) => unknown, where: string): T[] {
  const seen = new Set<string>();
  return (items ?? []).filter((item) => {
    const name = nameOf(item);
    if (typeof name !== "string" || !VALID_NAME.test(name)) {
      console.warn(`Skipping ${where}: invalid name ${JSON.stringify(name)}`);
      return false;
    }
    if (seen.has(name)) {
      console.warn(`Skipping ${where}: duplicate name "${name}"`);
      return false;
    }
    seen.add(name);
    return true;
  });
}

/** "New page layout1 (v2)": a page layout's title with its version. */
function layoutLabel(layout: StoredPageLayout): string {
  const title = layout.title ?? layout.fieldName;
  return layout.versionNumber ? `${title} (v${layout.versionNumber})` : title;
}

const QUERY = `{
  "layouts": *[_type == "nexusLayoutType" && !(_id in path("drafts.**"))]
    | order(title asc){layoutId, typeName, title, widgets},
  "pages": *[_type == "nexusPageType" && !(_id in path("drafts.**"))]
    | order(title asc){pageId, categoryId, typeName, title, layouts},
  "categories": *[_type == "nexusCategoryType" && !(_id in path("drafts.**"))]
    | order(title asc){categoryId, typeName, title, layouts}
}`;

/** Same rule as the Nexus sync (`toIdPart`): characters outside `[A-Za-z0-9_-]` become `_`. */
const toIdPart = (value: string) => value.trim().replace(/[^\w-]/g, "_").slice(0, 100);

/** Content document id → its type, so the desk opens a document without querying for its type. */
function toDocTypes(layouts: StoredLayout[], pages: StoredPage[]): Record<string, string> {
  const entries = [
    ...layouts.map((l) => [l.layoutId && `nexusLayout-${toIdPart(l.layoutId)}`, l.typeName]),
    ...pages.map((p) => [p.pageId && `nexusPage-${toIdPart(p.pageId)}`, p.typeName]),
  ];
  return Object.fromEntries(entries.filter(([id]) => id));
}

/** Document types a reference may point at: those this Studio defines. */
type FieldContext = { documentTypes: Set<string> };

type GeneratedField = Record<string, unknown> & { name: string; type: string };

function pickOptions(options: StoredField["options"]) {
  const picked = Object.fromEntries(
    FIELD_OPTION_KEYS.filter((key) => options?.[key] !== undefined).map((key) => [
      key,
      options?.[key],
    ]),
  );
  return Object.keys(picked).length > 0 ? picked : undefined;
}

/** What an array field holds: strings, Portable Text blocks, or objects with their fields. */
function toArrayMembers(field: StoredField, where: string, ctx: FieldContext) {
  return (field.of ?? []).flatMap((member) => {
    if (member.type === "string" || member.type === "block") return [{ type: member.type }];
    if (member.type === "object") {
      const fields = toFields(member.fields, `${where} › ${field.name}[]`, ctx);
      if (fields.length === 0) return [];
      return [{ type: "object", name: member.name || "item", title: member.title, fields }];
    }
    console.warn(`Skipping "${member.type}" items of "${field.name}" in ${where}`);
    return [];
  });
}

/**
 * The type-specific part of a field: nested fields, array members or reference targets. Null
 * when Sanity couldn't render it (unknown type, empty object, reference to a type this Studio
 * doesn't define), so the field is skipped.
 */
function toTypeParts(field: StoredField, where: string, ctx: FieldContext) {
  if (LEAF_FIELD_TYPES.has(field.type)) return {};
  if (field.type === "object") {
    const fields = toFields(field.fields, `${where} › ${field.name}`, ctx);
    return fields.length > 0 ? { fields } : null;
  }
  if (field.type === "array") {
    const of = toArrayMembers(field, where, ctx);
    return of.length > 0 ? { of } : null;
  }
  if (field.type === "reference") {
    const to = (field.to ?? []).filter((target) => ctx.documentTypes.has(target.type));
    return to.length > 0 ? { to, ...(field.weak && { weak: true }) } : null;
  }
  return null;
}

function toField(field: StoredField, where: string, ctx: FieldContext): GeneratedField | null {
  const parts = toTypeParts(field, where, ctx);
  if (!parts) {
    console.warn(`Skipping field "${field.name}" in ${where}: unsupported type "${field.type}"`);
    return null;
  }
  const options = pickOptions(field.options);
  return {
    name: field.name,
    title: field.title ?? field.name,
    type: field.type,
    ...parts,
    ...(field.description && { description: field.description }),
    ...(field.placeholder && { placeholder: field.placeholder }),
    ...(field.rows && { rows: field.rows }),
    ...(field.readOnly && { readOnly: true }),
    ...(field.hidden && { hidden: true }),
    ...(field.deprecated?.reason && { deprecated: { reason: field.deprecated.reason } }),
    ...(field.initialValue !== undefined && { initialValue: field.initialValue }),
    ...(options && { options }),
    ...(field.nexusJson && { description: "JSON", rows: JSON_ROWS }),
  };
}

/**
 * Fields Sanity can render: a valid, unique name and a supported type, at any depth. Every field
 * the Nexus sync writes content for must be here, or the Studio reports it as an unknown field.
 */
function toFields(fields: StoredField[] | undefined, where: string, ctx: FieldContext) {
  return validNamed(fields, (f) => f.name, `field in ${where}`)
    .map((field) => toField(field, where, ctx))
    .filter((field): field is GeneratedField => field !== null);
}

/**
 * Stands in for the fields of a widget without props (e.g. Sitechrome): Sanity objects need at
 * least one field, and the Nexus sync still writes the widget (as `{}`), so it must be declared.
 */
const NO_PROPS_FIELD = { name: "noProps", title: "No props", type: "string", hidden: true };

/**
 * One object field per widget. A widget without props is declared, hidden, with a placeholder
 * field: the sync writes it as `{}`, which the Studio would otherwise flag as an unknown field.
 */
function toWidgetFields(widgets: StoredWidget[] | undefined, where: string, ctx: FieldContext) {
  return validNamed(widgets, (w) => w.fieldName, `widget in ${where}`).map((widget) => {
    const fields = toFields(widget.fields, `${where} › ${widget.fieldName}`, ctx);
    return {
      name: widget.fieldName,
      title: widget.title ?? widget.fieldName,
      type: "object",
      options: { collapsible: true, collapsed: false },
      ...(fields.length > 0 ? { fields } : { fields: [NO_PROPS_FIELD], hidden: true }),
    };
  });
}

type Groupable = { name: string; title?: string; hidden?: boolean };

/**
 * One tab (field group) per visible field, e.g. a widget, so the form shows "All fields | SEO |
 * Hero Banner | …" and an editor can open one at a time. Hidden fields get no tab; Sanity adds
 * "All fields" itself. The fields come back with their `group` set.
 */
function withGroups<F extends Groupable>(fields: F[]) {
  const visible = fields.filter((field) => !field.hidden);
  return {
    groups: visible.map((field) => ({ name: field.name, title: field.title ?? field.name })),
    fields: fields.map((field) => (field.hidden ? field : { ...field, group: field.name })),
  };
}

/** One read-only id inside `metaData`. */
const metaId = (name: string, title: string) => ({ name, title, type: "string", readOnly: true });

/**
 * `metaData`: the studio ids the Nexus sync writes on layout and page documents (the layout, the
 * layout version the content was exported from and, on pages, the `streak_pages` row and its
 * render id). Declared read-only so the Studio shows them and doesn't flag unknown fields.
 */
function metaDataField(kind: "layout" | "page") {
  return {
    name: "metaData",
    title: "Nexus metadata",
    type: "object",
    readOnly: true,
    options: { collapsible: true, collapsed: true },
    fields: [
      metaId("layoutId", "Layout id"),
      metaId("layoutVersionId", "Layout version id"),
      ...(kind === "page"
        ? [metaId("streakPageId", "Streak page id"), metaId("renderId", "Render id")]
        : []),
    ],
  };
}

/** Layout → one object field per widget, one tab per widget. */
function toDocumentType(layout: StoredLayout, ctx: FieldContext) {
  const widgets = withGroups(toWidgetFields(layout.widgets, layout.typeName, ctx));
  return {
    name: layout.typeName,
    title: layout.title ?? layout.typeName,
    type: "document",
    groups: widgets.groups,
    fields: [
      { name: "title", title: "Title", type: "string", readOnly: true },
      { name: "slug", title: "Layout id", type: "slug", readOnly: true, hidden: true },
      metaDataField("layout"),
      ...widgets.fields,
    ],
  };
}

/**
 * Page → one object field per layout → one object field per widget. The page has one tab per
 * layout, and each layout one tab per widget.
 */
function toPageDocumentType(page: StoredPage, ctx: FieldContext) {
  const layouts = withGroups(
    validNamed(page.layouts, (l) => l.fieldName, `layout in ${page.typeName}`)
      .map((layout) => ({
        layout,
        widgets: toWidgetFields(layout.widgets, `${page.typeName} › ${layout.fieldName}`, ctx),
      }))
      .filter(({ widgets }) => widgets.length > 0)
      .map(({ layout, widgets }) => {
        const grouped = withGroups(widgets);
        return {
          name: layout.fieldName,
          title: layoutLabel(layout),
          type: "object",
          options: { collapsible: true, collapsed: false },
          groups: grouped.groups,
          fields: grouped.fields,
        };
      }),
  );
  return {
    name: page.typeName,
    title: page.title ?? page.typeName,
    type: "document",
    groups: layouts.groups,
    fields: [
      { name: "title", title: "Title", type: "string", readOnly: true },
      { name: "slug", title: "Page URL", type: "slug", readOnly: true },
      metaDataField("page"),
      ...layouts.fields,
    ],
  };
}

/** "New page layout1 (v2) · All Type, All Type 2" for a page's list preview. */
function toPageSubtitle(page: StoredPage): string {
  return (page.layouts ?? [])
    .map((layout) => {
      const name = layoutLabel(layout);
      const widgets = (layout.widgets ?? []).map((w) => w.title ?? w.fieldName).join(", ");
      return widgets ? `${name} · ${widgets}` : name;
    })
    .join(" | ");
}

async function main() {
  const client = getCliClient({ apiVersion: "2025-02-19" });
  const result = await client.fetch<{
    layouts: StoredLayout[];
    pages: StoredPage[];
    categories: StoredCategory[];
  }>(QUERY);
  const layouts = validNamed(result.layouts, (l) => l.typeName, "layout type");
  // Every page, for its document id → type; pages in a category share their category's type.
  const allPages = result.pages ?? [];
  // Category types, then the pages exported before categories (each its own type).
  const pageLikeTypes: StoredPage[] = [
    ...(result.categories ?? []).map((c) => ({
      typeName: c.typeName,
      title: c.title,
      layouts: c.layouts,
    })),
    ...allPages.filter((p) => !p.categoryId),
  ];
  // Layout and page types share one schema namespace, so a page can't reuse a layout's name.
  const layoutNames = new Set(layouts.map((l) => l.typeName));
  const pages = validNamed(pageLikeTypes, (p) => p.typeName, "page type").filter((page) => {
    if (!layoutNames.has(page.typeName)) return true;
    console.warn(`Skipping page type: name "${page.typeName}" is already a layout type`);
    return false;
  });
  const pageTypeNames = new Set(pages.map((p) => p.typeName));
  // The desk lists each named category on its own; the default one is "Pages".
  const pageCategories = (result.categories ?? [])
    .filter((c) => c.categoryId !== DEFAULT_CATEGORY_ID && pageTypeNames.has(c.typeName))
    .map((c) => ({ typeName: c.typeName, title: c.title ?? c.typeName }));
  const ctx: FieldContext = {
    documentTypes: new Set([...layoutNames, ...pages.map((p) => p.typeName)]),
  };
  const layoutTypes = layouts.map((layout) => toDocumentType(layout, ctx));
  const pageTypes = pages.map((page) => toPageDocumentType(page, ctx));
  const pageSubtitles = Object.fromEntries(pages.map((p) => [p.typeName, toPageSubtitle(p)]));
  const docTypes = toDocTypes(
    layouts,
    allPages.filter((p) => pageTypeNames.has(p.typeName)),
  );
  const layoutIds = Object.fromEntries(
    layouts.filter((l) => l.layoutId).map((l) => [l.typeName, l.layoutId]),
  );

  const source = [
    "// Generated by scripts/generate-layout-schemas.ts. Do not edit: run `npm run generate`.",
    "import type {SchemaTypeDefinition} from 'sanity'",
    "",
    `export const layoutTypes = ${JSON.stringify(layoutTypes, null, 2)} as SchemaTypeDefinition[]`,
    "",
    `export const pageTypes = ${JSON.stringify(pageTypes, null, 2)} as SchemaTypeDefinition[]`,
    "",
    "/** Per page type: its layout and widgets, shown under the page in document lists. */",
    `export const pageSubtitles: Record<string, string> = ${JSON.stringify(pageSubtitles, null, 2)}`,
    "",
    "/** Content document id → its type: the desk opens documents without a type lookup. */",
    `export const docTypes: Record<string, string> = ${JSON.stringify(docTypes, null, 2)}`,
    "",
    "/** Nexus page categories (not the default \"Pages\"): one desk list each, e.g. PLP. */",
    `export const pageCategories: {typeName: string; title: string}[] = ${JSON.stringify(pageCategories, null, 2)}`,
    "",
    "/** Layout type → its Nexus layout id, stored with each layout a studio page uses. */",
    `export const layoutIds: Record<string, string> = ${JSON.stringify(layoutIds, null, 2)}`,
    "",
  ].join("\n");
  // Unchanged output: skip the write so `sanity dev` doesn't hot-reload for nothing.
  if (!existsSync(OUTPUT) || readFileSync(OUTPUT, "utf8") !== source) writeFileSync(OUTPUT, source);
  const names = (types: { name: string }[]) => types.map((t) => t.name).join(", ");
  console.log(`Generated ${layoutTypes.length} layout type(s): ${names(layoutTypes)}`);
  console.log(`Generated ${pageTypes.length} page type(s): ${names(pageTypes)}`);
  console.log(`Page categories: ${pageCategories.map((c) => c.title).join(", ") || "none"}`);
}

main().catch((error) => {
  console.error("Could not generate layout schemas:", error);
  process.exit(1);
});
