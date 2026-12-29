import fs from "fs";
import fsp from "fs/promises";
import path from "path";

const RECORDINGS_DIRECTORY = path.resolve(
  process.cwd(),
  "uploads",
  "call-recordings"
);

/**
 * Storage abstraction for call recordings.
 * Currently backed by local disk under `uploads/call-recordings/` (git-ignored).
 * Can be swapped for S3/GCS/Azure Blob Storage later without changing controllers.
 */
export const resolveSafeRecordingPath = (storageKey) => {
  if (!storageKey || typeof storageKey !== "string") {
    return null;
  }

  // Disallow any path separators or traversal sequences in storageKey
  if (
    storageKey.includes("/") ||
    storageKey.includes("\\") ||
    storageKey.includes("..")
  ) {
    return null;
  }

  const resolved = path.resolve(RECORDINGS_DIRECTORY, storageKey);
  const rootPrefix = `${RECORDINGS_DIRECTORY}${path.sep}`;

  if (!resolved.startsWith(rootPrefix)) {
    return null;
  }

  return resolved;
};

export const recordingFileExists = async (storageKey) => {
  const filePath = resolveSafeRecordingPath(storageKey);
  if (!filePath) return false;

  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
};

export const getRecordingFileStat = async (storageKey) => {
  const filePath = resolveSafeRecordingPath(storageKey);
  if (!filePath) return null;

  try {
    return await fsp.stat(filePath);
  } catch {
    return null;
  }
};

export const createRecordingReadStream = (storageKey, options = {}) => {
  const filePath = resolveSafeRecordingPath(storageKey);
  if (!filePath) {
    throw new Error("Invalid recording storage key.");
  }

  return fs.createReadStream(filePath, options);
};

export const deleteRecordingFile = async (storageKey) => {
  const filePath = resolveSafeRecordingPath(storageKey);
  if (!filePath) return;

  try {
    await fsp.unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Recording file deletion failed:", error.message);
    }
  }
};

export const deleteUploadedTempFile = async (filePath) => {
  if (!filePath) return;

  const resolved = path.resolve(filePath);
  const rootPrefix = `${RECORDINGS_DIRECTORY}${path.sep}`;
  if (!resolved.startsWith(rootPrefix)) return;

  try {
    await fsp.unlink(resolved);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Temp recording cleanup failed:", error.message);
    }
  }
};

/**
 * Inspects file magic bytes to verify the uploaded payload is genuinely audio
 * (not an executable, HTML, script, or text file renamed with an audio extension).
 */
export const detectAudioMimeType = async (filePath) => {
  let fileHandle;

  try {
    fileHandle = await fsp.open(filePath, "r");
    const buffer = Buffer.alloc(16);
    const { bytesRead } = await fileHandle.read(buffer, 0, 16, 0);

    if (bytesRead < 4) {
      return null;
    }

    const ascii = (start, end) => buffer.subarray(start, end).toString("ascii");

    // MP3 (ID3 tag)
    if (ascii(0, 3) === "ID3") {
      return "audio/mpeg";
    }

    // WAV (RIFF....WAVE)
    if (bytesRead >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") {
      return "audio/wav";
    }

    // OGG / Opus
    if (ascii(0, 4) === "OggS") {
      return "audio/ogg";
    }

    // FLAC
    if (ascii(0, 4) === "fLaC") {
      return "audio/flac";
    }

    // AMR
    if (bytesRead >= 5 && ascii(0, 5) === "#!AMR") {
      return "audio/amr";
    }

    // WebM (EBML header)
    if (
      buffer[0] === 0x1a &&
      buffer[1] === 0x45 &&
      buffer[2] === 0xdf &&
      buffer[3] === 0xa3
    ) {
      return "audio/webm";
    }

    // M4A / MP4 / 3GP container (ftyp box)
    if (bytesRead >= 12 && ascii(4, 8) === "ftyp") {
      const brand = ascii(8, 12).toLowerCase();
      if (brand.startsWith("3gp")) {
        return "audio/3gpp";
      }
      if (
        brand.startsWith("m4a") ||
        brand.startsWith("mp4") ||
        brand.startsWith("isom") ||
        brand.startsWith("qt")
      ) {
        return "audio/mp4";
      }
    }

    // AAC ADTS frame sync (0xFFF0/0xFFF1/0xFFF8/0xFFF9)
    if (buffer[0] === 0xff && (buffer[1] & 0xf6) === 0xf0) {
      return "audio/aac";
    }

    // MP3 raw MPEG frame sync
    if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) {
      return "audio/mpeg";
    }

    return null;
  } catch {
    return null;
  } finally {
    if (fileHandle) {
      await fileHandle.close().catch(() => {});
    }
  }
};
