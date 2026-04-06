import { Router, type IRouter } from "express";
import { requireAuth } from "../middlewares/auth";
import { openai } from "@workspace/integrations-openai-ai-server";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

const router: IRouter = Router();

router.post("/voice/transcribe", requireAuth, async (req, res) => {
  const { audio_base64, mime_type } = req.body as { audio_base64?: string; mime_type?: string };

  if (!audio_base64 || typeof audio_base64 !== "string") {
    res.status(400).json({ error: "audio_base64 is required" });
    return;
  }

  const buffer = Buffer.from(audio_base64, "base64");
  const ext = mime_type?.includes("mp4") ? "m4a" : "wav";
  const tmpPath = path.join(os.tmpdir(), `ks_voice_${Date.now()}.${ext}`);

  try {
    fs.writeFileSync(tmpPath, buffer);

    const fileStream = fs.createReadStream(tmpPath) as unknown as File;
    Object.defineProperty(fileStream, "name", { value: `audio.${ext}` });

    const result = await openai.audio.transcriptions.create({
      model: "whisper-1",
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
});

export default router;
