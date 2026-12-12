/**
 * Quy tắc rel cho link trong bài viết:
 * - Link nội bộ (q8design.vn, đường dẫn tương đối, #anchor): không nofollow
 * - Link đối tác tin cậy (Univi...): không nofollow
 * - Link ra trang ngoài khác: giữ nofollow
 */

const INTERNAL_HOSTS = ["q8design.vn"];
const TRUSTED_HOSTS = ["dongphucunivi.com"];

const matchesHost = (host: string, list: string[]) =>
  list.some((d) => host === d || host.endsWith(`.${d}`));

export type LinkKind = "internal" | "trusted" | "external";

export const getLinkKind = (href?: string | null): LinkKind => {
  if (!href) return "internal";
  const value = href.trim();
  // Đường dẫn tương đối, anchor, mailto/tel không phải link ra ngoài
  if (!/^(https?:)?\/\//i.test(value)) return "internal";
  try {
    const host = new URL(value, "https://q8design.vn").hostname
      .toLowerCase()
      .replace(/^www\./, "");
    if (matchesHost(host, INTERNAL_HOSTS)) return "internal";
    if (matchesHost(host, TRUSTED_HOSTS)) return "trusted";
    return "external";
  } catch {
    return "external";
  }
};

/** Trả về giá trị rel phù hợp, hoặc null nếu không cần rel. */
export const getLinkRel = (
  href?: string | null,
  target?: string | null
): string | null => {
  const kind = getLinkKind(href);
  const newTab = target === "_blank";
  if (kind === "external") return "noopener noreferrer nofollow";
  if (kind === "trusted") return "noopener";
  return newTab ? "noopener" : null;
};

const getAttr = (attrs: string, name: string) => {
  const m = attrs.match(new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, "i"));
  return m ? m[2] : null;
};

/** Sửa lại rel cho mọi thẻ <a> trong HTML đã lưu (áp dụng cho bài cũ). */
export const fixLinkRelsInHtml = (html: string): string => {
  if (!html) return html;
  return html.replace(/<a\b([^>]*)>/gi, (_match, attrs: string) => {
    const href = getAttr(attrs, "href");
    const target = getAttr(attrs, "target");
    const rel = getLinkRel(href, target);
    const cleaned = attrs.replace(/\srel\s*=\s*(["']).*?\1/gi, "");
    return rel ? `<a${cleaned} rel="${rel}">` : `<a${cleaned}>`;
  });
};
