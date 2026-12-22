import { mkdir, cp, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const visionPackage = join(root, "node_modules", "@mediapipe", "tasks-vision");
const vendor = join(root, "public", "game", "vendor");
const modelsDir = join(vendor, "models");

const models = [
  ["pose_landmarker_lite.task", "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"],
  ["hand_landmarker.task", "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"],
  ["blaze_face_short_range.tflite", "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite"]
];

await mkdir(modelsDir, { recursive: true });
await cp(join(visionPackage, "vision_bundle.mjs"), join(vendor, "vision_bundle.mjs"));
await cp(join(visionPackage, "wasm"), join(vendor, "wasm"), { recursive: true });

for (const [filename, url] of models) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No se pudo descargar el modelo ${filename}: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength < 1024) throw new Error(`El modelo ${filename} llegó incompleto.`);
  await writeFile(join(modelsDir, filename), bytes);
  console.log(`MediaPipe: ${filename} listo (${bytes.byteLength} bytes)`);
}

console.log("MediaPipe local preparado en public/game/vendor.");
