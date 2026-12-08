/**
 * A photo made small enough to send: phones take 3 to 8 MB pictures, over
 * the 4 MB limit (and Vercel's 4.5 MB request cap). Anything that isn't a
 * JPEG, PNG or WebP photo, or is already small, is sent as it is.
 */
export async function shrinkPhoto(f: File, maxSide = 2400, under = 1_500_000): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size <= under || typeof document === "undefined") return f;
  try {
    const bitmap = await createImageBitmap(f);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (!blob || blob.size >= f.size) return f;
    return new File([blob], f.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return f;
  }
}
