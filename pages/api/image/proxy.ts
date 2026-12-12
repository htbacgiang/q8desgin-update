import type { NextApiRequest, NextApiResponse } from "next";
import { lookup } from "dns/promises";
import net from "net";
import { requireAdmin } from "../../../lib/adminAuth";
import { MAX_IMAGE_SIZE, isImageContentType } from "../../../utils/r2Limits";

/**
 * Proxy tải ảnh cho công cụ cắt ảnh (EditImage) khi ảnh gốc không cho phép CORS,
 * để canvas không bị "tainted" và xuất được ảnh đã cắt.
 *
 * Vì server tự đi tải URL, cần chặn lạm dụng (SSRF):
 * - chỉ admin, chỉ GET, chỉ http/https, cổng mặc định
 * - không cho trỏ tới IP nội bộ / localhost / metadata cloud (kiểm tra cả sau redirect)
 * - chỉ trả về nội dung là hình ảnh, tối đa 25MB, timeout 15 giây
 */

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15000;

const isPrivateIp = (ip: string): boolean => {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      (a === 169 && b === 254) || // link-local, metadata cloud
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224 // multicast, reserved
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return true;
    if (v.startsWith("fc") || v.startsWith("fd")) return true; // unique local
    if (/^fe[89ab]/.test(v)) return true; // link-local
    if (v.startsWith("ff")) return true; // multicast
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return false;
  }
  return true;
};

const assertPublicUrl = async (raw: string): Promise<URL> => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("URL không hợp lệ");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Chỉ hỗ trợ http/https");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new Error("Cổng không được phép");
  }
  if (url.username || url.password) {
    throw new Error("URL không hợp lệ");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(host)
    ? [{ address: host }]
    : await lookup(host, { all: true, verbatim: true });
  if (addresses.length === 0 || addresses.some((a) => isPrivateIp(a.address))) {
    throw new Error("Địa chỉ không được phép");
  }
  return url;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", ["GET"]);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  if (!(await requireAdmin(req, res))) return;

  const raw = typeof req.query.url === "string" ? req.query.url : "";
  if (!raw) return res.status(400).json({ error: "Thiếu tham số url" });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    // Tự xử lý redirect để kiểm tra từng điểm đến
    let current = await assertPublicUrl(raw);
    let upstream: Response | null = null;
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      upstream = await fetch(current, {
        redirect: "manual",
        signal: controller.signal,
        headers: { Accept: "image/*" },
      });
      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get("location");
        if (!location || i === MAX_REDIRECTS) throw new Error("Quá nhiều lần chuyển hướng");
        current = await assertPublicUrl(new URL(location, current).toString());
        continue;
      }
      break;
    }

    if (!upstream || !upstream.ok || !upstream.body) {
      return res.status(502).json({ error: `Không tải được ảnh (HTTP ${upstream?.status ?? "?"})` });
    }

    const contentType = (upstream.headers.get("content-type") || "").split(";")[0].trim();
    if (!isImageContentType(contentType)) {
      return res.status(415).json({ error: "URL không phải hình ảnh" });
    }

    const declared = Number(upstream.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_IMAGE_SIZE) {
      return res.status(413).json({ error: "Ảnh quá lớn" });
    }

    // Đọc có giới hạn dung lượng (phòng server nguồn không khai content-length)
    const reader = upstream.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_IMAGE_SIZE) {
        controller.abort();
        return res.status(413).json({ error: "Ảnh quá lớn" });
      }
      chunks.push(value);
    }

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Length", String(total));
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");
    // SVG có thể chứa script: buộc trình duyệt không chạy nếu mở trực tiếp
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    return res.status(200).send(Buffer.concat(chunks));
  } catch (err: any) {
    const message = err?.name === "AbortError" ? "Hết thời gian tải ảnh" : err?.message || "Lỗi tải ảnh";
    return res.status(400).json({ error: message });
  } finally {
    clearTimeout(timer);
  }
}
