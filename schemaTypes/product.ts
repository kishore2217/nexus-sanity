import { BasketIcon } from "@sanity/icons/Basket";
import { defineArrayMember, defineField, defineType } from "sanity";
import { subtitle } from "./preview";

/** Products editors create in this studio, independent of Nexus. */
export const PRODUCT_TYPE = "product";

export const product = defineType({
  name: PRODUCT_TYPE,
  title: "Product",
  type: "document",
  icon: BasketIcon,
  groups: [
    { name: "details", title: "Details", default: true },
    { name: "pricing", title: "Pricing & stock" },
    { name: "seo", title: "SEO" },
  ],
  fields: [
    defineField({
      name: "title",
      title: "Title",
      type: "string",
      group: "details",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "slug",
      title: "URL",
      type: "slug",
      group: "details",
      options: { source: "title", maxLength: 96 },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "status",
      title: "Status",
      type: "string",
      group: "details",
      options: { list: ["active", "draft", "archived"], layout: "radio", direction: "horizontal" },
      initialValue: "active",
    }),
    defineField({
      name: "images",
      title: "Images",
      type: "array",
      group: "details",
      of: [defineArrayMember({ type: "image", options: { hotspot: true } })],
    }),
    defineField({
      name: "description",
      title: "Description",
      type: "array",
      group: "details",
      of: [defineArrayMember({ type: "block" })],
    }),
    defineField({
      name: "price",
      title: "Price",
      type: "number",
      group: "pricing",
      validation: (rule) => rule.required().min(0),
    }),
    defineField({
      name: "compareAtPrice",
      title: "Compare-at price",
      type: "number",
      group: "pricing",
      validation: (rule) => rule.min(0),
    }),
    defineField({ name: "sku", title: "SKU", type: "string", group: "pricing" }),
    defineField({
      name: "inventory",
      title: "Stock",
      type: "number",
      group: "pricing",
      validation: (rule) => rule.integer().min(0),
    }),
    defineField({
      name: "seo",
      title: "SEO",
      type: "object",
      group: "seo",
      fields: [
        defineField({ name: "title", title: "Title", type: "string", validation: (r) => r.max(70) }),
        defineField({
          name: "description",
          title: "Description",
          type: "text",
          rows: 3,
          validation: (r) => r.max(160),
        }),
        defineField({ name: "image", title: "Share image", type: "image" }),
      ],
    }),
  ],
  preview: {
    select: { title: "title", media: "images.0", price: "price", status: "status" },
    prepare: ({ title, media, price, status }) => ({
      title: title || "Untitled product",
      media,
      subtitle: subtitle(typeof price === "number" ? price.toFixed(2) : undefined, status),
    }),
  },
});
