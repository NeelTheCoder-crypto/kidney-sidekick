import { Router, type IRouter, type Request, type Response } from "express";
import multer from "multer";
import { requireAuth } from "../middlewares/auth";
import { openai } from "@workspace/integrations-openai-ai-server";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

const router: IRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const ALLOWED_AUDIO_MIME = new Set([
  "audio/m4a",
  "audio/x-m4a",
  "audio/mp4",
  "audio/mpeg",
  "audio/webm",
  "audio/ogg",
  "audio/flac",
  "audio/wav",
  "audio/x-wav",
  "audio/aac",
]);

function mimeToExt(mimeType: string): string {
  if (mimeType.includes("m4a") || mimeType.includes("mp4") || mimeType.includes("mpeg") || mimeType.includes("aac")) return "m4a";
  if (mimeType.includes("webm")) return "webm";
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("flac")) return "flac";
  return "wav";
}

router.post(
  "/voice/transcribe",
  requireAuth,
  upload.single("audio"),
  async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "No audio file uploaded. Send multipart/form-data with field 'audio'." });
      return;
    }

    const mimeType = file.mimetype || "audio/m4a";

    if (!ALLOWED_AUDIO_MIME.has(mimeType.split(";")[0].trim())) {
      res.status(415).json({ error: `Unsupported media type: ${mimeType}. Accepted: ${[...ALLOWED_AUDIO_MIME].join(", ")}` });
      return;
    }
    const ext = mimeToExt(mimeType);
    const tmpPath = path.join(os.tmpdir(), `ks_voice_${Date.now()}.${ext}`);

    try {
      fs.writeFileSync(tmpPath, file.buffer);

      const fileStream = fs.createReadStream(tmpPath) as unknown as File;
      Object.defineProperty(fileStream, "name", { value: `audio.${ext}` });

      const result = await openai.audio.transcriptions.create({
        model: "gpt-4o-mini-transcribe",
        file: fileStream,
        language: "en",
      });

      res.json({ transcript: result.text });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Transcription failed";
      res.status(500).json({ error: msg });
    } finally {
      try { fs.unlinkSync(tmpPath); } catch { }
    }
  }
);

export default router;
