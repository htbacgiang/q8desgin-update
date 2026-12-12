import { Link } from "@tiptap/extension-link";
import { getLinkRel } from "../../utils/linkRel";

/**
 * Link mặc định của TipTap tự gắn rel="noopener noreferrer nofollow" cho mọi link.
 * SeoLink tính rel theo href: link nội bộ / Univi không nofollow, link ngoài giữ nofollow.
 */
export const SeoLink = Link.extend({
  renderHTML(props) {
    // Giữ nguyên logic kiểm tra URL (chặn javascript:...) của extension gốc
    const [tag, attrs, hole] = this.parent!(props) as [string, Record<string, any>, 0];
    const rel = getLinkRel(attrs.href, attrs.target);
    const next = { ...attrs };
    if (rel) next.rel = rel;
    else delete next.rel;
    if (!next.target) delete next.target;
    return [tag, next, hole];
  },
});

export default SeoLink;
