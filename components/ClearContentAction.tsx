import { ResetIcon } from "@sanity/icons/Reset";
import { useState } from "react";
import { useDocumentOperation, useSchema, type DocumentActionComponent } from "sanity";
import { NEXUS_LAYOUT_ID_FIELD } from "./LayoutPicker";

/**
 * Fields "Clear content" keeps: they say which page or layout the document is (Nexus metadata,
 * the title and URL), rather than hold its content.
 */
const KEPT_FIELDS = new Set(["title", "slug", "metaData"]);

/** A studio page's layouts: the array of attached layouts, each holding its widgets. */
const STUDIO_LAYOUTS_FIELD = "layout";

/** What an attached layout keeps when cleared: which layout it is, not what's filled in. */
const KEPT_IN_LAYOUT = new Set(["_key", "_type", NEXUS_LAYOUT_ID_FIELD]);

type Patch = { set?: Record<string, unknown>; unset?: string[] };

/**
 * The patches that empty a document's content: every content field unset, except a studio
 * page's layouts, which stay attached (a page needs at least one) with their widgets emptied.
 */
function clearPatches(doc: Record<string, unknown> | null, fieldNames: string[]): Patch[] {
  if (!doc) return [];
  const unset: string[] = [];
  const set: Record<string, unknown> = {};
  for (const name of fieldNames) {
    if (KEPT_FIELDS.has(name) || doc[name] === undefined) continue;
    const layouts = doc[name];
    if (name === STUDIO_LAYOUTS_FIELD && Array.isArray(layouts)) {
      const emptied = layouts.map((item: Record<string, unknown>) =>
        Object.fromEntries(Object.entries(item).filter(([key]) => KEPT_IN_LAYOUT.has(key))),
      );
      const hasWidgets = layouts.some((item: Record<string, unknown>) =>
        Object.keys(item).some((key) => !KEPT_IN_LAYOUT.has(key)),
      );
      if (hasWidgets) set[name] = emptied;
    } else {
      unset.push(name);
    }
  }
  return [
    ...(unset.length ? [{ unset }] : []),
    ...(Object.keys(set).length ? [{ set }] : []),
  ];
}

/**
 * "Clear content": empties a page's or layout's content, keeping the document itself. Deleting a
 * document Nexus exported only lasts until its next sync; clearing it leaves the page in place
 * with nothing filled in. The change lands in a draft: nothing is live until Publish, and the
 * document's history can bring the old content back.
 */
export const ClearContentAction: DocumentActionComponent = ({ id, type, draft, published, onComplete }) => {
  const { patch } = useDocumentOperation(id, type);
  const schemaType = useSchema().get(type);
  const [confirming, setConfirming] = useState(false);

  const fieldNames = ((schemaType as { fields?: { name: string }[] } | undefined)?.fields ?? []).map(
    (field) => field.name,
  );
  const patches = clearPatches((draft ?? published) as Record<string, unknown> | null, fieldNames);

  return {
    label: "Clear content",
    icon: ResetIcon,
    tone: "critical",
    disabled: !!patch.disabled || patches.length === 0,
    title: patches.length === 0 ? "No content to clear" : undefined,
    onHandle: () => setConfirming(true),
    dialog: confirming && {
      type: "confirm",
      tone: "critical",
      message:
        "Clear all content on this document? Title, URL and attached layouts stay; what's filled " +
        "in is emptied. The change is a draft until you publish, and History can restore it.",
      onCancel: () => {
        setConfirming(false);
        onComplete();
      },
      onConfirm: () => {
        patch.execute(patches);
        setConfirming(false);
        onComplete();
      },
    },
  };
};
