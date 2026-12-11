import { LaunchIcon } from "@sanity/icons/Launch";
import { Box, Button, Card, Flex, Stack, Text } from "@sanity/ui";
import { useEffect, useState } from "react";
import type { InputProps, SchemaType } from "sanity";

const IMAGE_EXTENSION = /\.(avif|bmp|gif|jpe?g|png|svg|webp)(\?|#|$)/i;

/** Image links: Sanity's image CDN, or any URL ending in an image extension. */
function isImageUrl(value: unknown): value is string {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.hostname === "cdn.sanity.io" ? url.pathname.startsWith("/images/") : IMAGE_EXTENSION.test(url.pathname);
  } catch {
    return false;
  }
}

function isUrlType(type: SchemaType | undefined): boolean {
  for (let t = type; t; t = t.type) if (t.name === "url") return true;
  return false;
}

/**
 * Nexus stores images as plain `url` fields, which Studio shows as text only. This keeps the
 * default input and adds a thumbnail under it when the link points at an image.
 */
export function UrlImagePreviewInput(props: InputProps) {
  const rendered = props.renderDefault(props);
  if (!isUrlType(props.schemaType) || !isImageUrl(props.value)) return rendered;
  return (
    <Stack gap={2}>
      {rendered}
      <Thumbnail src={props.value} />
    </Stack>
  );
}

const THUMB_SIZE = 72;

/** File name and, for Sanity CDN links (`…-800x600.webp`), the pixel size. */
function describe(src: string) {
  const file = decodeURIComponent(new URL(src).pathname.split("/").pop() ?? src);
  const match = /-(\d+)x(\d+)\.(\w+)$/.exec(file);
  return match
    ? { name: file, detail: `${match[1]} × ${match[2]} · ${match[3].toUpperCase()}` }
    : { name: file, detail: file.split(".").pop()?.toUpperCase() ?? "" };
}

function Thumbnail({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  // Sanity's CDN resizes on request: fetch a small square copy rather than the full image.
  const thumb = src.startsWith("https://cdn.sanity.io/images/")
    ? `${src}${src.includes("?") ? "&" : "?"}w=${THUMB_SIZE * 2}&h=${THUMB_SIZE * 2}&fit=max&auto=format`
    : src;
  const { name, detail } = describe(src);
  return (
    <Card padding={2} radius={2} border tone={failed ? "critical" : "default"}>
      <Flex align="center" gap={3}>
        <Box
          style={{
            width: THUMB_SIZE,
            height: THUMB_SIZE,
            flex: "none",
            borderRadius: 3,
            overflow: "hidden",
            // Checkerboard, so transparent images stay visible.
            background:
              "repeating-conic-gradient(var(--card-muted-bg-color, #8882) 0% 25%, transparent 0% 50%) 50% / 12px 12px",
          }}
        >
          {!failed && (
            <img
              src={thumb}
              alt=""
              onError={() => setFailed(true)}
              style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
            />
          )}
        </Box>
        <Stack gap={2} flex={1} style={{ minWidth: 0 }}>
          <Text size={1} weight="medium" textOverflow="ellipsis" title={name}>
            {name}
          </Text>
          <Text size={1} muted>
            {failed ? "Image could not be loaded" : detail}
          </Text>
        </Stack>
        <Button
          as="a"
          href={src}
          target="_blank"
          rel="noreferrer"
          mode="bleed"
          icon={LaunchIcon}
          title="Open full image"
          aria-label="Open full image"
        />
      </Flex>
    </Card>
  );
}
