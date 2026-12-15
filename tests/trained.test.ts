import test from "node:test";
import assert from "node:assert/strict";
import {
  geometry,
  forward,
  infer,
  parseNetwork,
} from "../src/runtime/trained.ts";

test("one tracked hand leaves the second slot and pair distances empty", () => {
  const vector = geometry(Array(42).fill(1));
  assert.deepEqual(vector.slice(84, 86), [1, 0]);
  assert.ok(vector.slice(42, 84).every((n) => n === 0));
  assert.ok(vector.slice(101).every((n) => n === 0));
});

test("large logits stay finite and ambiguous predictions are rejected", () => {
  const layer = (n: number, m: number) => ({
    weights: Array(m).fill(Array(n).fill(0)),
    bias: Array(m).fill(0),
  });
  const last = layer(32, 13);
  last.bias[0] = last.bias[1] = 1000;
  const model = parseNetwork(
    JSON.stringify({
      version: 1,
      hybrid: false,
      labels:
        "rat ox tiger hare dragon snake horse ram monkey bird dog boar none".split(
          " ",
        ),
      mean: Array(141).fill(0),
      scale: Array(141).fill(1),
      layers: [layer(141, 64), layer(64, 32), last],
      p: 0.4,
      m: 0.1,
    }),
  );
  const hands = [
    Array.from({ length: 21 }, (_, i) => ({ x: 0.4, y: i * 0.01 })),
  ];
  assert.equal(forward(model, geometry(Array(42).fill(0)))[0], 0.5);
  assert.equal(infer(model, { hands, aspect: 1 }).reason, "rejected");
  assert.equal(
    infer({ ...model, hybrid: true }, { hands, aspect: 1 }).reason,
    "no-image",
  );
});
