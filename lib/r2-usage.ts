import db from "../utils/db";
import Post from "../models/Post";
import R2Gallery from "../models/R2Gallery";
import Project from "../models/Project";

export interface ImageUsage {
  type: "post" | "project" | "gallery";
  label: string;
  title: string;
  slug?: string;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const LIMIT = 10;

/**
 * Tìm các bài viết / dự án / album đang dùng ảnh R2.
 * - Truyền URL đầy đủ của ảnh để kiểm tra một ảnh.
 * - Truyền URL thư mục (kết thúc bằng "/") để kiểm tra mọi ảnh trong thư mục đó.
 */
export const findImageUsage = async (urlOrPrefix: string): Promise<ImageUsage[]> => {
  if (!urlOrPrefix) return [];
  await db.connectDb();

  const isPrefix = urlOrPrefix.endsWith("/");
  // Với một ảnh: không khớp nhầm "anh.jpg" trong "anh.jpg.webp" hay "anh-1.jpg"
  const pattern = isPrefix
    ? escapeRegex(urlOrPrefix)
    : `${escapeRegex(urlOrPrefix)}(?![\\w.\\-/])`;
  const re = new RegExp(pattern);

  const [posts, projects, galleries] = await Promise.all([
    Post.find({ $or: [{ content: re }, { "thumbnail.url": re }] })
      .select("title slug")
      .limit(LIMIT)
      .lean(),
    Project.find({
      $or: [
        { content: re },
        { image: re },
        { mainImage: re },
        { "gallery.src": re },
        { images: re },
      ],
    })
      .select("title slug")
      .limit(LIMIT)
      .lean(),
    R2Gallery.find({ "images.src": re }).select("title").limit(LIMIT).lean(),
  ]);

  return [
    ...(posts as any[]).map((p) => ({ type: "post" as const, label: "Bài viết", title: p.title, slug: p.slug })),
    ...(projects as any[]).map((p) => ({ type: "project" as const, label: "Dự án", title: p.title, slug: p.slug })),
    ...(galleries as any[]).map((g) => ({ type: "gallery" as const, label: "Album ảnh", title: g.title })),
  ];
};

/** Câu cảnh báo gửi về client khi ảnh đang được dùng. */
export const describeUsage = (usage: ImageUsage[]) =>
  usage.map((u) => `${u.label}: ${u.title}`).join("\n");
