import { AddIcon } from "@sanity/icons/Add";
import { ArrowDownIcon } from "@sanity/icons/ArrowDown";
import { ArrowUpIcon } from "@sanity/icons/ArrowUp";
import { CheckmarkIcon } from "@sanity/icons/Checkmark";
import { ChevronDownIcon } from "@sanity/icons/ChevronDown";
import { ChevronRightIcon } from "@sanity/icons/ChevronRight";
import { CloseIcon } from "@sanity/icons/Close";
import { CopyIcon } from "@sanity/icons/Copy";
import { EllipsisVerticalIcon } from "@sanity/icons/EllipsisVertical";
import { ErrorOutlineIcon } from "@sanity/icons/ErrorOutline";
import { SearchIcon } from "@sanity/icons/Search";
import { SyncIcon } from "@sanity/icons/Sync";
import { ThLargeIcon } from "@sanity/icons/ThLarge";
import { TrashIcon } from "@sanity/icons/Trash";
import { WarningOutlineIcon } from "@sanity/icons/WarningOutline";
import { Box, Button, Card, Checkbox, Flex, Stack, Text } from "@sanity/ui";
import { Autocomplete } from "@sanity/ui/autocomplete";
import { Menu, MenuButton, MenuDivider, MenuItem } from "@sanity/ui/menu";
import { type ComponentType, type ReactNode, useEffect, useId, useMemo, useState } from "react";
import {
  type ArrayOfObjectsInputProps,
  FormInput,
  insert,
  type ObjectSchemaType,
  set,
  setIfMissing,
  unset,
  useClient,
} from "sanity";

/** A layout choice's object type on a page: `<layoutType>_content` (see schemaTypes/studioPage). */
const CONTENT_SUFFIX = "_content";

/** Most layouts one page holds; the schema's validation uses the same limit. */
export const MAX_LAYOUTS = 20;

/** Field on each layout of a page holding its Nexus layout id (see schemaTypes/studioPage). */
export const NEXUS_LAYOUT_ID_FIELD = "nexusLayoutId";

/** A layout type's Nexus layout id, from its schema options. */
const nexusLayoutIdOf = (type?: ObjectSchemaType): string | undefined =>
  (type?.options as { nexusLayoutId?: string } | undefined)?.nexusLayoutId;

/** A layout type's widget fields: all but its Nexus layout id. */
const widgetCount = (type: ObjectSchemaType) =>
  type.fields.filter((field) => field.name !== NEXUS_LAYOUT_ID_FIELD).length;

/** A new layout item's fields: its type and Nexus layout id, then any content. */
const layoutItem = (type: ObjectSchemaType, content: Record<string, unknown> = {}) => {
  const nexusLayoutId = nexusLayoutIdOf(type);
  return {
    _type: type.name,
    ...content,
    ...(nexusLayoutId ? { [NEXUS_LAYOUT_ID_FIELD]: nexusLayoutId } : {}),
  };
};

type LayoutItem = { _type: string; _key: string; [field: string]: unknown };

/** A 12-character key, unique within the page's layouts. */
function newKey(taken: Set<string>): string {
  let key: string;
  do {
    key = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  } while (taken.has(key));
  return key;
}

/**
 * Input for a studio page's Layouts field: an ordered list of layouts, each with its widgets shown
 * expanded right on the page. Editors add layouts (empty, or copying the content filled in under
 * Layouts), replace one with another, move them up and down, and remove them. Layouts whose type
 * no longer exists (deleted in Nexus) are flagged so they can be removed.
 */
export function LayoutPickerInput(props: ArrayOfObjectsInputProps) {
  const { value, onChange, schemaType, readOnly, members, onItemExpand } = props;
  // Layouts in the schema, narrowed to those that still have a document under Layouts: deleting a
  // layout there removes it from the choices right away, before the next build drops its type.
  const schemaChoices = schemaType.of as ObjectSchemaType[];
  const existing = useExistingLayoutTypes(schemaChoices);
  const loading = existing === null;
  const choices = useMemo(
    () => (existing ? schemaChoices.filter((type) => existing.has(layoutTypeOf(type.name))) : []),
    [existing, schemaChoices],
  );
  const items = (value ?? []) as LayoutItem[];
  const keys = items.map((item) => item._key);

  const [adding, setAdding] = useState(false);
  const [replacingKey, setReplacingKey] = useState<string | null>(null);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const menuId = useId();
  // Layouts the editor collapsed; all are open by default, like a Nexus page's layouts.
  const [closedKeys, setClosedKeys] = useState<Set<string>>(() => new Set());
  const toggle = (key: string) =>
    setClosedKeys((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const openKey = (key: string) =>
    setClosedKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });

  // Widgets render inline below each layout, which needs its item expanded: a collapsed item has
  // no fields to show.
  const collapsedKeys = members
    .filter((m) => m.kind === "item" && m.collapsed)
    .map((m) => m.key)
    .join(",");
  useEffect(() => {
    if (collapsedKeys) collapsedKeys.split(",").forEach((key) => onItemExpand(key));
  }, [collapsedKeys, onItemExpand]);

  // Layouts saved before pages stored each layout's Nexus layout id get it filled in once.
  const missingIds = readOnly
    ? []
    : items.flatMap((item) => {
        const id = nexusLayoutIdOf(schemaChoices.find((type) => type.name === item._type));
        return id && item[NEXUS_LAYOUT_ID_FIELD] !== id ? [[item._key, id] as const] : [];
      });
  const missingIdsKey = missingIds.map(([key, id]) => `${key}:${id}`).join(",");
  useEffect(() => {
    if (!missingIdsKey) return;
    onChange(
      missingIdsKey.split(",").map((entry) => {
        const [key, id] = entry.split(":");
        return set(id, [{ _key: key }, NEXUS_LAYOUT_ID_FIELD]);
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per missing id set
  }, [missingIdsKey]);

  const add = (item: Omit<LayoutItem, "_key">) => {
    const next = { ...item, _key: newKey(new Set(keys)) };
    // A new page has no layouts array yet; -1 appends after the last layout.
    onChange([setIfMissing([]), insert([next], "after", [-1])]);
    setAdding(false);
  };

  const replace = (key: string, item: Omit<LayoutItem, "_key">) => {
    onChange(set({ ...item, _key: key }, [{ _key: key }]));
    setReplacingKey(null);
  };

  const remove = (key: string) => {
    onChange(items.length === 1 ? unset() : unset([{ _key: key }]));
    setRemovingKey(null);
    if (replacingKey === key) setReplacingKey(null);
  };

  const move = (index: number, by: -1 | 1) => {
    const item = items[index];
    const neighbour = items[index + by];
    if (!item || !neighbour) return;
    onChange([
      unset([{ _key: item._key }]),
      insert([item], by < 0 ? "before" : "after", [{ _key: neighbour._key }]),
    ]);
  };

  if (!loading && choices.length === 0 && items.length === 0) {
    return (
      <Notice tone="caution" icon={WarningOutlineIcon}>
        No layouts with widgets yet. Create one in Nexus first.
      </Notice>
    );
  }

  const canAdd = !readOnly && choices.length > 0 && items.length < MAX_LAYOUTS;
  const count = members.length;

  return (
    <Stack gap={4}>
      {members.map((member, index) => {
        const key = member.key;
        const broken = member.kind === "error";
        const title = broken
          ? "Unknown layout"
          : (member.item.schemaType.title ?? member.item.schemaType.name);

        const open = !closedKeys.has(key);

        return (
          <Stack key={key} gap={3}>
            {/* Like a Nexus page's layout field: "▾ Layout title", its widgets indented below. */}
            <Flex align="center" gap={1}>
              <Button
                mode="bleed"
                padding={1}
                icon={open ? ChevronDownIcon : ChevronRightIcon}
                aria-expanded={open}
                aria-label={`${open ? "Collapse" : "Expand"} ${title}`}
                onClick={() => toggle(key)}
              />
              <Box flex={1} style={{ minWidth: 0 }}>
                <Text
                  size={1}
                  weight="medium"
                  textOverflow="ellipsis"
                  muted={broken}
                  style={{ cursor: "pointer" }}
                  onClick={() => toggle(key)}
                >
                  {broken && <ErrorOutlineIcon style={{ marginRight: 4 }} />}
                  {title}
                  {!broken &&
                    existing &&
                    !existing.has(layoutTypeOf(member.item.schemaType.name)) && (
                      <span style={{ fontWeight: 400, opacity: 0.6 }}> · deleted from Layouts</span>
                    )}
                </Text>
              </Box>
              {!readOnly && (
                <MenuButton
                  id={`${menuId}-${key}`}
                  button={
                    <Button
                      icon={EllipsisVerticalIcon}
                      mode="bleed"
                      padding={2}
                      fontSize={1}
                      title="Layout actions"
                      aria-label={`Actions for ${title}`}
                    />
                  }
                  menu={
                    <Menu>
                      <MenuItem
                        icon={ArrowUpIcon}
                        text="Move up"
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      />
                      <MenuItem
                        icon={ArrowDownIcon}
                        text="Move down"
                        disabled={index === count - 1}
                        onClick={() => move(index, 1)}
                      />
                      {!broken && choices.length > 0 && (
                        <MenuItem
                          icon={SyncIcon}
                          text="Replace with another layout…"
                          onClick={() => {
                            setRemovingKey(null);
                            setReplacingKey(key);
                            openKey(key);
                          }}
                        />
                      )}
                      <MenuDivider />
                      <MenuItem
                        icon={TrashIcon}
                        text="Remove layout…"
                        tone="critical"
                        onClick={() => {
                          setReplacingKey(null);
                          setRemovingKey(key);
                          openKey(key);
                        }}
                      />
                    </Menu>
                  }
                  popover={{ portal: true, placement: "bottom-end" }}
                />
              )}
            </Flex>

            {open && (
              <Stack
                gap={4}
                paddingLeft={3}
                marginLeft={2}
                style={{ borderLeft: "1px solid var(--card-border-color)" }}
              >
                {removingKey === key && (
                  <Card padding={3} radius={2} tone="critical" border>
                    <Stack gap={3}>
                      <Flex gap={2} align="flex-start">
                        <Text size={1}>
                          <TrashIcon />
                        </Text>
                        <Text size={1}>
                          Remove <strong>{title}</strong> and everything filled in for it on this
                          page?
                        </Text>
                      </Flex>
                      <Flex gap={2} justify="flex-end">
                        <Button
                          icon={CloseIcon}
                          text="Cancel"
                          mode="ghost"
                          fontSize={1}
                          padding={2}
                          onClick={() => setRemovingKey(null)}
                        />
                        <Button
                          icon={TrashIcon}
                          text="Remove"
                          tone="critical"
                          fontSize={1}
                          padding={2}
                          onClick={() => remove(key)}
                        />
                      </Flex>
                    </Stack>
                  </Card>
                )}

                {replacingKey === key && (
                  <LayoutChooser
                    mode="replace"
                    choices={choices}
                    loading={loading}
                    initialType={items.find((item) => item._key === key)?._type}
                    warning={`Replacing discards what's filled in for ${title} on this page.`}
                    onPick={(item) => replace(key, item)}
                    onCancel={() => setReplacingKey(null)}
                  />
                )}

                {broken ? (
                  <Notice tone="critical" icon={ErrorOutlineIcon}>
                    This layout no longer exists in this studio (it may have been deleted or renamed
                    in Nexus), so its content can&apos;t be edited. Remove it, then add another
                    layout.
                  </Notice>
                ) : (
                  <FormInput {...props} relativePath={[{ _key: key }]} />
                )}
              </Stack>
            )}
          </Stack>
        );
      })}

      {items.length === 0 && !readOnly ? (
        <LayoutChooser mode="attach" choices={choices} loading={loading} onPick={add} />
      ) : adding ? (
        <LayoutChooser
          mode="add"
          choices={choices}
          loading={loading}
          onPick={add}
          onCancel={() => setAdding(false)}
        />
      ) : (
        canAdd && (
          <Button
            icon={AddIcon}
            text="Add layout"
            mode="ghost"
            padding={3}
            width="fill"
            style={{ borderStyle: "dashed" }}
            onClick={() => setAdding(true)}
          />
        )
      )}
      {!readOnly && items.length >= MAX_LAYOUTS && (
        <Notice tone="caution" icon={WarningOutlineIcon}>
          A page holds at most {MAX_LAYOUTS} layouts.
        </Notice>
      )}
    </Stack>
  );
}

/** A small tinted square holding an icon. */
function IconTile({
  icon: Icon,
  tone,
}: {
  icon: ComponentType;
  tone: "primary" | "critical" | "default";
}) {
  return (
    <Card tone={tone} radius={2} padding={2} style={{ display: "flex", flexShrink: 0 }}>
      <Text size={2}>
        <Icon />
      </Text>
    </Card>
  );
}

/** A tinted message with an icon. */
function Notice({
  tone,
  icon: Icon,
  children,
}: {
  tone: "caution" | "critical";
  icon: ComponentType;
  children: ReactNode;
}) {
  return (
    <Card padding={3} radius={2} tone={tone} border>
      <Flex gap={3} align="flex-start">
        <Text size={1}>
          <Icon />
        </Text>
        <Box flex={1}>
          <Text size={1}>{children}</Text>
        </Box>
      </Flex>
    </Card>
  );
}

/**
 * The layout's content as filled in under Layouts: its published document, else its draft. Only
 * the widget fields the page's layout type has are kept, so system fields and the layout's own
 * title and URL stay behind.
 */
async function fetchLayoutContent(
  client: ReturnType<typeof useClient>,
  contentType: ObjectSchemaType,
): Promise<Record<string, unknown>> {
  const layoutType = layoutTypeOf(contentType.name);
  const doc = await client.fetch<Record<string, unknown> | null>(
    `coalesce(
      *[_type == $type && !(_id in path("drafts.**"))] | order(_updatedAt desc)[0],
      *[_type == $type] | order(_updatedAt desc)[0]
    )`,
    { type: layoutType },
  );
  if (!doc) return {};
  const widgetNames = new Set(
    contentType.fields.map((field) => field.name).filter((name) => name !== NEXUS_LAYOUT_ID_FIELD),
  );
  return Object.fromEntries(Object.entries(doc).filter(([name]) => widgetNames.has(name)));
}

/** A layout choice's object type → its layout document type: `<layoutType>_content` → `<layoutType>`. */
const layoutTypeOf = (contentTypeName: string) => contentTypeName.slice(0, -CONTENT_SUFFIX.length);

/**
 * The layout document types (of the given choices) that have a document, published or draft:
 * null while loading. Kept current as layouts are created or deleted.
 */
function useExistingLayoutTypes(choices: ObjectSchemaType[]): Set<string> | null {
  const client = useClient({ apiVersion: "2025-02-19" });
  const [existing, setExisting] = useState<Set<string> | null>(null);
  const typesKey = choices.map((type) => layoutTypeOf(type.name)).join(",");

  useEffect(() => {
    const types = typesKey ? typesKey.split(",") : [];
    if (types.length === 0) {
      setExisting(new Set());
      return;
    }
    let cancelled = false;
    const load = () =>
      client
        .fetch<string[]>(
          `array::unique(*[_type in $types && !(_id in path("versions.**"))]._type)`,
          {
            types,
          },
        )
        .then((found) => !cancelled && setExisting(new Set(found)))
        // Offline or failing: offer every layout rather than none.
        .catch(() => !cancelled && setExisting((prev) => prev ?? new Set(types)));
    load();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const subscription = client
      .listen(`*[_type in $types]`, { types }, { includeResult: false, visibility: "query" })
      .subscribe({
        // A burst of mutations (e.g. a bulk delete) reloads once.
        next: () => {
          clearTimeout(timer);
          timer = setTimeout(load, 300);
        },
        // Live updates dropped: keep the last list; a reopened page picks up changes.
        error: () => clearTimeout(timer),
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [client, typesKey]);

  return existing;
}

/** How many matching layouts the search list shows at once. */
const MAX_OPTIONS_SHOWN = 50;

type LayoutOption = { value: string; title: string; widgets: number; search: string };

const titleOf = (type?: ObjectSchemaType) => (type ? (type.title ?? type.name) : undefined);

const CHOOSER_TEXT = {
  attach: { title: "Attach a layout", submit: "Attach layout", icon: AddIcon },
  add: { title: "Add a layout", submit: "Add layout", icon: AddIcon },
  replace: { title: "Replace layout", submit: "Replace layout", icon: SyncIcon },
} as const;

/**
 * Picks a layout to add (or swap in). It starts empty unless the editor ticks "Copy existing
 * content", which fills it with the content filled in for that layout under Layouts.
 */
function LayoutChooser({
  mode,
  choices,
  loading = false,
  initialType,
  warning,
  onPick,
  onCancel,
}: {
  mode: keyof typeof CHOOSER_TEXT;
  choices: ObjectSchemaType[];
  loading?: boolean;
  initialType?: string;
  warning?: string;
  onPick: (item: Omit<LayoutItem, "_key">) => void;
  onCancel?: () => void;
}) {
  const client = useClient({ apiVersion: "2025-02-19" });
  const [picked, setTypeName] = useState(initialType ?? "");
  // The picked layout while it's still a choice (choices load, and change as layouts are deleted).
  const typeName = choices.some((type) => type.name === picked) ? picked : (choices[0]?.name ?? "");
  const [copyContent, setCopyContent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkboxId = useId();
  const searchId = useId();
  const [query, setQuery] = useState("");
  const contentType = choices.find((type) => type.name === typeName);

  // Every layout as a searchable option, built once per schema.
  const options = useMemo<LayoutOption[]>(
    () =>
      choices.map((type) => ({
        value: type.name,
        title: titleOf(type) ?? type.name,
        widgets: widgetCount(type),
        search: `${titleOf(type) ?? ""} ${type.name}`.toLowerCase(),
      })),
    [choices],
  );
  // Only the first few matches render, so the list stays fast with thousands of layouts.
  const { matches, totalMatches } = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const all = words.length
      ? options.filter((option) => words.every((word) => option.search.includes(word)))
      : options;
    return { matches: all.slice(0, MAX_OPTIONS_SHOWN), totalMatches: all.length };
  }, [options, query]);
  const text = CHOOSER_TEXT[mode];

  const pick = async () => {
    if (!contentType) return;
    if (!copyContent) {
      onPick(layoutItem(contentType));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onPick(layoutItem(contentType, await fetchLayoutContent(client, contentType)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card radius={3} border overflow="hidden">
      <Card paddingX={3} paddingY={3} borderBottom tone="transparent">
        <Flex align="center" gap={3}>
          <IconTile icon={text.icon} tone="primary" />
          <Stack gap={2} flex={1}>
            <Text size={1} weight="semibold">
              {text.title}
            </Text>
            <Text size={0} muted>
              {loading
                ? "Loading layouts…"
                : `${choices.length} layout${choices.length === 1 ? "" : "s"} available`}
            </Text>
          </Stack>
          {onCancel && (
            <Button
              icon={CloseIcon}
              mode="bleed"
              padding={2}
              title="Cancel"
              aria-label="Cancel"
              disabled={busy}
              onClick={onCancel}
            />
          )}
        </Flex>
      </Card>

      <Stack gap={4} padding={3}>
        <Stack gap={2}>
          <Text as="label" htmlFor={searchId} size={1} weight="semibold">
            Layout
          </Text>
          <Autocomplete<LayoutOption>
            id={searchId}
            icon={SearchIcon}
            placeholder="Search layouts…"
            openButton
            openOnFocus
            padding={3}
            radius={2}
            disabled={busy || loading}
            loading={loading}
            value={typeName}
            options={matches}
            filterOption={() => true}
            onQueryChange={(q) => setQuery(q ?? "")}
            onSelect={(name) => {
              setTypeName(name);
              setQuery("");
            }}
            renderValue={(name) => titleOf(choices.find((type) => type.name === name)) ?? ""}
            renderOption={(option) => (
              <Card
                as="button"
                type="button"
                padding={3}
                radius={2}
                selected={option.value === typeName}
              >
                <Flex align="center" gap={3}>
                  <Text size={1} muted>
                    <ThLargeIcon />
                  </Text>
                  <Stack gap={2} flex={1} style={{ minWidth: 0 }}>
                    <Text size={1} weight="medium" textOverflow="ellipsis">
                      {option.title}
                    </Text>
                    <Text size={0} muted>
                      {option.widgets} widget{option.widgets === 1 ? "" : "s"}
                    </Text>
                  </Stack>
                  {option.value === typeName && (
                    <Text size={1}>
                      <CheckmarkIcon />
                    </Text>
                  )}
                </Flex>
              </Card>
            )}
          />
          <Text size={0} muted>
            {totalMatches > matches.length
              ? `Showing ${matches.length} of ${totalMatches} matches. Type to narrow the list.`
              : query && totalMatches === 0
                ? "No layouts match your search."
                : contentType
                  ? `Selected: ${titleOf(contentType)} · ${widgetCount(contentType)} widget${widgetCount(contentType) === 1 ? "" : "s"}`
                  : "Pick a layout."}
          </Text>
        </Stack>

        <Card padding={3} radius={2} border tone={copyContent ? "primary" : "default"}>
          <Flex gap={3} align="flex-start">
            <Box paddingTop={1}>
              <Checkbox
                id={checkboxId}
                checked={copyContent}
                disabled={busy}
                onChange={(e) => setCopyContent(e.currentTarget.checked)}
              />
            </Box>
            <Stack gap={2} flex={1} as="label" htmlFor={checkboxId} style={{ cursor: "pointer" }}>
              <Flex gap={2} align="center">
                <Text size={1}>
                  <CopyIcon />
                </Text>
                <Text size={1} weight="medium">
                  Copy existing content (from Layouts)
                </Text>
              </Flex>
              <Text size={1} muted>
                {copyContent
                  ? "The page gets its own copy: later edits under Layouts don't change it."
                  : "Leave unticked to start with an empty layout."}
              </Text>
            </Stack>
          </Flex>
        </Card>

        {warning && (
          <Notice tone="caution" icon={WarningOutlineIcon}>
            {warning}
          </Notice>
        )}
        {error && (
          <Notice tone="critical" icon={ErrorOutlineIcon}>
            Couldn&apos;t load the layout&apos;s content: {error}
          </Notice>
        )}

        <Flex gap={2} justify="flex-end">
          {onCancel && (
            <Button
              icon={CloseIcon}
              text="Cancel"
              mode="ghost"
              disabled={busy}
              onClick={onCancel}
            />
          )}
          <Button
            icon={text.icon}
            text={text.submit}
            tone="primary"
            loading={busy}
            disabled={!contentType || busy}
            onClick={pick}
          />
        </Flex>
      </Stack>
    </Card>
  );
}
