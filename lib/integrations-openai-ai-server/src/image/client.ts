import fs from "node:fs";
import { toFile } from "openai";
import { openai } from "../client";
import { Buffer } from "node:buffer";

export { openai };

// gpt-image-1 was shut down on 2026-10-23; override when this model is retired too.
function imageModel(): string {
  return process.env.OPENAI_IMAGE_MODEL || "gpt-image-2";
}

export async function generateImageBuffer(
  prompt: string,
  size: "1024x1024" | "512x512" | "256x256" = "1024x1024",
  quality?: "low" | "medium" | "high",
): Promise<Buffer> {
  const response = await openai.images.generate({
    model: imageModel(),
    prompt,
    size,
    ...(quality ? { quality } : {}),
  });
  const base64 = response.data?.[0]?.b64_json ?? "";
  return Buffer.from(base64, "base64");
}

export async function editImages(
  imageFiles: string[],
  prompt: string,
  outputPath?: string
): Promise<Buffer> {
  const images = await Promise.all(
    imageFiles.map((file) =>
      toFile(fs.createReadStream(file), file, {
        type: "image/png",
      })
    )
  );

  const response = await openai.images.edit({
    model: imageModel(),
    image: images,
    prompt,
  });

  const imageBase64 = response.data?.[0]?.b64_json ?? "";
  const imageBytes = Buffer.from(imageBase64, "base64");

  if (outputPath) {
    fs.writeFileSync(outputPath, imageBytes);
  }

  return imageBytes;
}
