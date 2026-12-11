import { DocumentIcon } from "@sanity/icons/Document";
import { defineArrayMember, defineField, defineType, type SchemaTypeDefinition } from "sanity";
import { LayoutPickerInput, MAX_LAYOUTS, NEXUS_LAYOUT_ID_FIELD } from "../components/LayoutPicker";
import { withRelativeUrls } from "./fields";
import { layoutIds, layoutTypes } from "./layouts.generated";
import { createdLabel, subtitle } from "./preview";

/**
 * Pages editors create in this studio, independent of Nexus: a title, a URL and one or more
 * layouts. Unlike Nexus pages (one generated type per page), these share one document type, so a
 * new page needs no rebuild — only a new layout does, since its widgets come from the generated
 * layout types.
 */
export const STUDIO_PAGE_TYPE = "studioPage";

/** The object type that holds a layout's widgets on a studio page: `<layoutType>_content`. */
const toLayoutContentName = (layoutType: string) => `${layoutType}_content`;

/** How many of a page's layouts its list preview names; more show as "…". */
const PREVIEW_LAYOUTS = 3;

/** Fields every generated layout document has; on a page they're the page's own. */
const LAYOUT_DOC_FIELDS = new Set(["title", "slug", NEXUS_LAYOUT_ID_FIELD]);

type GeneratedType = {
  name: string;
  title?: string;
  /** One tab per widget; each widget field names its tab in `group`. */
  groups?: { name: string; title?: string }[];
  fields?: { name: string; hidden?: boolean }[];
};

/**
 * One object type per Nexus layout, with the layout's widgets as its fields: the choices for a
 * page's layout. A layout without widgets has nothing to fill in, so it isn't offered.
 *
 * Each also stores its Nexus layout id (`nexusLayoutId`, hidden), so the frontend knows which
 * Nexus layout renders it. The id is in `options.nexusLayoutId` for LayoutPickerInput to set.
 */
const layoutContentTypes = (layoutTypes as unknown as GeneratedType[])
  .map((layout) => ({
    name: toLayoutContentName(layout.name),
    title: layout.title ?? layout.name,
    type: "object",
    options: { nexusLayoutId: layoutIds[layout.name] },
    // The layout's widget tabs, as on the layout itself.
    groups: layout.groups ?? [],
    widgets: (layout.fields ?? []).filter((field) => !LAYOUT_DOC_FIELDS.has(field.name)),
    // The attached layout shows by name in the page's Layout field.
    preview: { prepare: () => ({ title: layout.title ?? layout.name, subtitle: "Layout" }) },
  }))
  // Widgets without props are generated hidden: they give an editor nothing to fill in.
  .filter((type) => type.widgets.some((widget) => !widget.hidden))
  .map(({ widgets, ...type }) => ({
    ...type,
    fields: [
      {
        name: NEXUS_LAYOUT_ID_FIELD,
        title: "Nexus layout id",
        type: "string",
        readOnly: true,
        hidden: true,
      },
      ...withRelativeUrls(widgets as unknown as { name: string; type: string }[]),
    ],
  }));

const layoutTitles: Record<string, string> = Object.fromEntries(
  layoutContentTypes.map((type) => [type.name, type.title]),
);

const studioPage = defineType({
  name: STUDIO_PAGE_TYPE,
  title: "Page",
  type: "document",
  icon: DocumentIcon,
  fields: [
    defineField({
      name: "title",
      title: "Title",
      type: "string",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "slug",
      title: "Page URL",
      type: "slug",
      options: { source: "title", maxLength: 96 },
      validation: (rule) => rule.required(),
    }),
    // The page's layouts, top to bottom. The same layout may appear more than once (each copy has
    // its own content). Layouts are added, replaced, reordered and removed through
    // LayoutPickerInput (empty, or copying the content filled in under Layouts), so the array's own
    // add actions are turned off. The field name stays `layout` so pages saved when a page held
    // one layout keep working unchanged.
    ...(layoutContentTypes.length > 0
      ? [
          defineField({
            name: "layout",
            title: "Layouts",
            description:
              "The layouts this page uses, top to bottom. Add one or more, then fill in their widgets.",
            type: "array",
            of: layoutContentTypes.map((type) => defineArrayMember({ type: type.name })),
            options: { disableActions: ["add", "addBefore", "addAfter", "duplicate", "copy"] },
            components: { input: LayoutPickerInput },
            validation: (rule) => [
              rule.required().min(1).error("Attach at least one layout"),
              rule.max(MAX_LAYOUTS).error(`A page holds at most ${MAX_LAYOUTS} layouts`),
            ],
          }),
        ]
      : []),
  ],
  preview: {
    select: {
      title: "title",
      createdAt: "_createdAt",
      ...Object.fromEntries(
        Array.from({ length: PREVIEW_LAYOUTS + 1 }, (_, i) => [`layout${i}`, `layout.${i}._type`]),
      ),
    },
    prepare: ({ title, createdAt, ...selected }: Record<string, string | undefined>) => {
      const types = Array.from({ length: PREVIEW_LAYOUTS + 1 }, (_, i) => selected[`layout${i}`]);
      const names = types
        .slice(0, PREVIEW_LAYOUTS)
        .filter((type): type is string => !!type)
        .map((type) => layoutTitles[type] ?? "Unknown layout");
      const more = types[PREVIEW_LAYOUTS] ? ", …" : "";
      return {
        title: title || "Untitled page",
        subtitle: subtitle(
          createdLabel(createdAt),
          names.length ? names.join(", ") + more : "No layout attached",
        ),
      };
    },
  },
});

/** The studio page type and the layout content types it uses. */
export const studioPageTypes = [
  ...(layoutContentTypes as SchemaTypeDefinition[]),
  studioPage,
] as SchemaTypeDefinition[];
