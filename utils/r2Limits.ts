// Giới hạn upload ảnh lên R2, dùng chung cho client và server
export const MAX_IMAGE_SIZE = 25 * 1024 * 1024; // 25MB
export const MAX_IMAGE_SIZE_LABEL = "25MB";

export const isImageContentType = (type?: string | null): boolean =>
  typeof type === "string" && /^image\/[a-z0-9.+-]+$/i.test(type.trim());
