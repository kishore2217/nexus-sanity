import { AddIcon } from "@sanity/icons/Add";
import { ArrowDownIcon } from "@sanity/icons/ArrowDown";
import { ArrowUpIcon } from "@sanity/icons/ArrowUp";
import { CheckmarkIcon } from "@sanity/icons/Checkmark";
import { CloseIcon } from "@sanity/icons/Close";
import { CopyIcon } from "@sanity/icons/Copy";
import { EllipsisVerticalIcon } from "@sanity/icons/EllipsisVertical";
import { ErrorOutlineIcon } from "@sanity/icons/ErrorOutline";
import { SearchIcon } from "@sanity/icons/Search";
import { SyncIcon } from "@sanity/icons/Sync";
import { ThLargeIcon } from "@sanity/icons/ThLarge";
import { TrashIcon } from "@sanity/icons/Trash";
import { WarningOutlineIcon } from "@sanity/icons/WarningOutline";
import {
  Badge,
  Box,
  Button,
  Card,
  Checkbox,
  Flex,
  Stack,
  Text,
} from "@sanity/ui";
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
  const choices = schemaType.of as ObjectSchemaType[];
  const items = (value ?? []) as LayoutItem[];
  const keys = items.map((item) => item._key);

  const [adding, setAdding] = useState(false);
  const [replacingKey, setReplacingKey] = useState<string | null>(null);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const menuId = useId();

  // Widgets render inline below each layout, which needs its item expanded: a collapsed item has
  // no fields to show.
  const collapsedKeys = members
    .filter((m) => m.kind === "item" && m.collapsed)
    .map((m) => m.key)
    .join(",");
  useEffect(() => {
    if (collapsedKeys) collapsedKeys.split(",").forEach((key) => onItemExpand(key));
  }, [collapsedKeys, onItemExpand]);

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

  if (choices.length === 0 && items.length === 0) {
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
        const widgets = broken ? 0 : (member.item.schemaType as ObjectSchemaType).fields.length;

        return (
          <Card key={key} radius={3} border tone={broken ? "critical" : "default"} overflow="hidden">
            <Card paddingX={3} paddingY={2} borderBottom tone={broken ? "critical" : "transparent"}>
              <Flex align="center" gap={3}>
                <Badge tone={broken ? "critical" : "primary"} fontSize={1} padding={2}>
                  {index + 1}
                </Badge>
                <IconTile icon={broken ? ErrorOutlineIcon : ThLargeIcon} tone={broken ? "critical" : "primary"} />
                <Stack gap={2} flex={1} style={{ minWidth: 0 }}>
                  <Text size={1} weight="semibold" textOverflow="ellipsis">
                    {title}
                  </Text>
                  <Text size={0} muted>
                    {broken
                      ? "Removed from Nexus"
                      : `${widgets} widget${widgets === 1 ? "" : "s"}${count > 1 ? ` · ${index + 1} of ${count}` : ""}`}
                  </Text>
                </Stack>
                {!readOnly && (
                  <MenuButton
                    id={`${menuId}-${key}`}
                    button={
                      <Button
                        icon={EllipsisVerticalIcon}
                        mode="bleed"
                        padding={2}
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
                          }}
                        />
                      </Menu>
                    }
                    popover={{ portal: true, placement: "bottom-end" }}
                  />
                )}
              </Flex>
            </Card>

            <Stack gap={4} padding={3}>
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
          </Card>
        );
      })}

      {items.length === 0 && !readOnly ? (
        <LayoutChooser mode="attach" choices={choices} onPick={add} />
      ) : adding ? (
        <LayoutChooser mode="add" choices={choices} onPick={add} onCancel={() => setAdding(false)} />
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
function IconTile({ icon: Icon, tone }: { icon: ComponentType; tone: "primary" | "critical" | "default" }) {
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
  const layoutType = contentType.name.slice(0, -CONTENT_SUFFIX.length);
  const doc = await client.fetch<Record<string, unknown> | null>(
    `coalesce(
      *[_type == $type && !(_id in path("drafts.**"))] | order(_updatedAt desc)[0],
      *[_type == $type] | order(_updatedAt desc)[0]
    )`,
    { type: layoutType },
  );
  if (!doc) return {};
  const widgetNames = new Set(contentType.fields.map((field) => field.name));
  return Object.fromEntries(Object.entries(doc).filter(([name]) => widgetNames.has(name)));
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
  initialType,
  warning,
  onPick,
  onCancel,
}: {
  mode: keyof typeof CHOOSER_TEXT;
  choices: ObjectSchemaType[];
  initialType?: string;
  warning?: string;
  onPick: (item: Omit<LayoutItem, "_key">) => void;
  onCancel?: () => void;
}) {
  const client = useClient({ apiVersion: "2025-02-19" });
  const [typeName, setTypeName] = useState(
    choices.some((type) => type.name === initialType) ? initialType! : (choices[0]?.name ?? ""),
  );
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
        widgets: type.fields.length,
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
      onPick({ _type: contentType.name });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onPick({ _type: contentType.name, ...(await fetchLayoutContent(client, contentType)) });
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
              {choices.length} layout{choices.length === 1 ? "" : "s"} available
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
            disabled={busy}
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
              <Card as="button" type="button" padding={3} radius={2} selected={option.value === typeName}>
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
                  ? `Selected: ${titleOf(contentType)} · ${contentType.fields.length} widget${contentType.fields.length === 1 ? "" : "s"}`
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
            <Button icon={CloseIcon} text="Cancel" mode="ghost" disabled={busy} onClick={onCancel} />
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
