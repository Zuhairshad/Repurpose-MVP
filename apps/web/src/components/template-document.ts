import type { TemplateLayerView, TemplateView } from "./product-data/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.length === 0) throw new Error(`Template ${key} must be a non-empty string.`);
  return value;
}

function parseLayer(value: unknown): TemplateLayerView {
  if (!isRecord(value)) throw new Error("Template layers must be objects.");
  const id = readString(value, "id");
  const label = readString(value, "label");
  const type = readString(value, "type");
  const zIndex = value.zIndex;
  if (!Number.isInteger(zIndex) || (zIndex as number) < 0) throw new Error(`Template layer ${id} has an invalid zIndex.`);
  const base = { id, label, zIndex: zIndex as number };
  if (type === "source_frame" || type === "captions" || type === "progress") return { ...base, type };
  if (type === "headline") {
    const binding = value.binding;
    if (binding !== "title" && binding !== "caption") throw new Error(`Template headline ${id} has an invalid binding.`);
    return { ...base, type, binding };
  }
  if (type === "static_text") return { ...base, type, text: readString(value, "text") };
  if (type === "shape") {
    const shape = value.shape;
    if (shape !== "rectangle" && shape !== "circle") throw new Error(`Template shape ${id} has an invalid shape.`);
    return { ...base, type, shape };
  }
  throw new Error(`Unsupported template layer type: ${type}`);
}

export function parseTemplateDocument(value: unknown): TemplateView {
  if (!isRecord(value)) throw new Error("Template document must be an object.");
  const aspectRatio = readString(value, "aspectRatio");
  if (aspectRatio !== "1:1" && aspectRatio !== "4:5" && aspectRatio !== "9:16" && aspectRatio !== "16:9") {
    throw new Error(`Unsupported template aspect ratio: ${aspectRatio}`);
  }
  const usage = readString(value, "usage");
  if (usage !== "workflow" && usage !== "post_override") throw new Error(`Unsupported template usage: ${usage}`);
  if (!Array.isArray(value.layers) || value.layers.length === 0) throw new Error("Template document must contain at least one layer.");
  const layers = value.layers.map(parseLayer);
  const ids = new Set(layers.map((layer) => layer.id));
  if (ids.size !== layers.length) throw new Error("Template layer IDs must be unique.");
  return {
    id: readString(value, "id"),
    name: readString(value, "name"),
    aspectRatio,
    updatedAt: readString(value, "updatedAt"),
    usage,
    layers,
  };
}
