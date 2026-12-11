/** Rules the generated schema (plain JSON) can't hold, added when the Studio loads it. */

type UrlRule = { uri: (options: { allowRelative: boolean; scheme: RegExp[] }) => unknown };
type AnyField = { type: string; fields?: AnyField[]; of?: AnyField[] };

/**
 * Sanity's `url` type only accepts absolute URLs by default, so a site link such as
 * "/product-category/plastic-products" fails with "Not a valid URL". Nexus widgets use URL props
 * for both, so every generated URL field, at any depth, also accepts relative ones, plus mailto:
 * and tel: links. The generated schema is JSON and can't hold this rule, so it's added here.
 */
export function withRelativeUrls<F extends AnyField>(fields: F[]): F[] {
  return fields.map((field) => {
    if (field.type === "url") {
      return {
        ...field,
        validation: (rule: UrlRule) =>
          rule.uri({ allowRelative: true, scheme: [/^https?$/, /^mailto$/, /^tel$/] }),
      };
    }
    return {
      ...field,
      ...(field.fields && { fields: withRelativeUrls(field.fields) }),
      ...(field.of && { of: withRelativeUrls(field.of) }),
    };
  });
}
