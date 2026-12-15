import { features } from "./recognition.ts";
import type { Diagnosis, Point } from "./recognition.ts";

const labels = [
  "rat",
  "ox",
  "tiger",
  "hare",
  "dragon",
  "snake",
  "horse",
  "ram",
  "monkey",
  "bird",
  "dog",
  "boar",
  "none",
];
export type Network = {
  version: 1;
  labels: string[];
  hybrid: boolean;
  p: number;
  m: number;
  mean: number[];
  scale: number[];
  layers: { weights: number[][]; bias: number[] }[];
};

function valid(row: number[], size: number) {
  return (
    Array.isArray(row) && row.length === size && row.every(Number.isFinite)
  );
}

export function parseNetwork(text: string): Network {
  const model: Network = JSON.parse(text);
  const size = model.hybrid ? 1165 : 141;
  if (
    model.version !== 1 ||
    typeof model.hybrid !== "boolean" ||
    JSON.stringify(model.labels) !== JSON.stringify(labels) ||
    ![model.p, model.m].every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ||
    !valid(model.mean, size) ||
    !valid(model.scale, size) ||
    model.scale.some((s) => s <= 0) ||
    !Array.isArray(model.layers) ||
    model.layers.length !== 3
  )
    throw Error("Invalid seal model");
  let width = size;
  for (const [index, layer] of model.layers.entries()) {
    const count = [64, 32, 13][index];
    if (
      !valid(layer.bias, count) ||
      !Array.isArray(layer.weights) ||
      layer.weights.length !== count ||
      !layer.weights.every((row) => valid(row, width))
    )
      throw Error("Invalid layer");
    width = count;
  }
  return model;
}

// Keep slot order and signed bends identical to training/dataset.py.
export function geometry(points: number[]) {
  const out = Array<number>(141).fill(0);
  points.forEach((v, i) => (out[i] = v));
  const tips = [4, 8, 12, 16, 20];
  for (let h = 0; h < points.length / 42; h++) {
    out[84 + h] = 1;
    let offset = 86 + h * 15;
    for (const tip of tips) {
      for (let j = tip - 3; j < tip; j++) {
        out[offset++] = bend(points, h, j, tip);
      }
    }
  }
  if (points.length === 84) {
    let offset = 116;
    for (const a of tips)
      for (const b of tips)
        out[offset++] = Math.hypot(
          points[a * 2] - points[42 + b * 2],
          points[a * 2 + 1] - points[43 + b * 2],
        );
  }
  return out;
}

export function forward(model: Network, vector: number[]) {
  let input = vector.map(
    (v, i) => (Math.fround(v) - model.mean[i]) / model.scale[i],
  );
  for (const [index, layer] of model.layers.entries()) {
    input = layer.weights.map((row, j) => {
      let sum = layer.bias[j];
      for (let i = 0; i < row.length; i++) sum += row[i] * input[i];
      return index === 2 ? sum : Math.max(0, sum);
    });
  }
  const max = Math.max(...input);
  const exp = input.map((n) => Math.exp(n - max));
  const total = exp.reduce((a, b) => a + b);
  return exp.map((n) => n / total);
}

export function infer(
  model: Network,
  frame: { hands: Point[][]; aspect: number; embedding?: number[] },
): Diagnosis {
  if (!frame.hands.length) return { reason: "no-hands" };
  const points = features(frame.hands, frame.aspect);
  if (!points) return { reason: "too-small" };
  const vector = geometry(points);
  if (model.hybrid) {
    if (!frame.embedding || frame.embedding.length !== 1024)
      return { reason: "no-image" };
    vector.push(...frame.embedding);
  }
  const probs = forward(model, vector);
  const [first, second] = labels
    .map((_, i) => i)
    .sort((a, b) => probs[b] - probs[a]);
  const score = probs[first];
  if (
    !Number.isFinite(score) ||
    labels[first] === "none" ||
    score < model.p ||
    score - probs[second] < model.m
  )
    return { reason: "rejected" };
  return {
    reason: "match",
    best: labels[first],
    distance: 1 - score,
    trained: true,
  };
}

function bend(points: number[], h: number, j: number, tip: number) {
  const a = h * 42 + (j === tip - 3 ? 0 : j - 1) * 2;
  const b = h * 42 + j * 2;
  const x = points[b] - points[a],
    y = points[b + 1] - points[a + 1];
  const u = points[b + 2] - points[b],
    v = points[b + 3] - points[b + 1];
  return Math.atan2(x * v - y * u, x * u + y * v);
}
