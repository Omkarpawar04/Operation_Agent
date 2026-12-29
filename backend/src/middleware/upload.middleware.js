
import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";

const uploadDirectory = path.join(
  process.cwd(),
  "uploads",
  "lead-imports"
);

if (!fs.existsSync(uploadDirectory)) {
  fs.mkdirSync(uploadDirectory, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDirectory);
  },

  filename: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const uniqueName = `${crypto.randomUUID()}${extension}`;

    cb(null, uniqueName);
  },
});

const allowedExtensions = [".csv", ".xlsx", ".xls"];

const fileFilter = (req, file, cb) => {
  const extension = path.extname(file.originalname).toLowerCase();

  if (!allowedExtensions.includes(extension)) {
    return cb(
      new Error("Only CSV, XLSX and XLS files are allowed.")
    );
  }

  cb(null, true);
};

export const uploadLeadFile = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
}).single("file");

const recordingsDirectory = path.join(
  process.cwd(),
  "uploads",
  "call-recordings"
);

if (!fs.existsSync(recordingsDirectory)) {
  fs.mkdirSync(recordingsDirectory, { recursive: true });
}

const allowedAudioExtensions = [
  ".mp3",
  ".wav",
  ".m4a",
  ".aac",
  ".ogg",
  ".opus",
  ".amr",
  ".3gp",
  ".flac",
  ".webm",
  ".mp4",
];

const recordingStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, recordingsDirectory);
  },

  filename: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const uniqueName = `${crypto.randomUUID()}${extension}`;
    cb(null, uniqueName);
  },
});

const recordingFileFilter = (req, file, cb) => {
  const extension = path.extname(file.originalname).toLowerCase();

  if (!allowedAudioExtensions.includes(extension)) {
    return cb(
      new Error(
        `Unsupported audio format. Allowed formats: ${allowedAudioExtensions.join(", ")}.`
      )
    );
  }

  cb(null, true);
};

export const uploadCallRecording = multer({
  storage: recordingStorage,
  fileFilter: recordingFileFilter,
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 1,
  },
}).single("recording");
