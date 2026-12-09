import type { SchemaTypeDefinition } from "sanity";
import {
  docTypes,
  layoutTypes,
  pageCategories,
  pageSubtitles,
  pageTypes,
} from "./layouts.generated";
import { createdLabel, subtitle } from "./preview";
import { STUDIO_PAGE_TYPE, studioPageTypes } from "./studioPage";
import { product, PRODUCT_TYPE } from "./product";

export { docTypes, pageCategories, PRODUCT_TYPE, STUDIO_PAGE_TYPE };

type PreviewSelection = { title?: string; createdAt?: string };

/** Layout types list as "<layout>" with "Created <date, time>" under it. */
const layoutTypesWithPreview = layoutTypes.map(
  (type) =>
    ({
      ...type,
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
// deploy, plus the Page and Product types editors create in this studio (see ./studioPage, ./product).
export const schemaTypes = [
  ...layoutTypesWithPreview,
  ...pageTypesWithPreview,
  ...studioPageTypes,
  product,
];

/** Names of the generated layout types, for the desk structure. */
export const layoutTypeNames = new Set(layoutTypes.map((type) => type.name));

/** Names of the generated page types (category types included), for the desk structure. */
export const pageTypeNames = new Set(pageTypes.map((type) => type.name));

/** Page types the desk lists under a category of their own (e.g. PLP) rather than "Pages". */
export const categoryTypeNames = new Set(pageCategories.map((category) => category.typeName));

/** Every type Nexus owns: editors fill these documents, never create or duplicate them. */
export const nexusTypeNames = new Set([...layoutTypeNames, ...pageTypeNames]);
