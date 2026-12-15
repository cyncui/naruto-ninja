import type { AppModel } from "./app-model";
import { useState } from "react";
import { parseNetwork, type Network } from "./runtime/trained";

export default function ModelPicker({
  onLoad,
  model,
}: {
  onLoad: (model: Network | null) => void;
  model: AppModel;
}) {
  const [message, setMessage] = useState(
    "Choose a local model before starting the camera.",
  );
  const [loading, setLoading] = useState(false);
  async function load(file: File) {
    setLoading(true);
    onLoad(null);
    try {
      if (file.size > 5000000) throw Error();
      const network = parseNetwork(await file.text());
      onLoad(network);
      setMessage(
        network.hybrid ? "Hybrid model active" : "Geometry model active",
      );
    } catch {
      setMessage("Invalid model. Choose a JSON file from export.py.");
    } finally {
      setLoading(false);
    }
  }
  const locked =
    model.cameraStatus === "live" || model.cameraStatus === "requesting";
  return (
    <section
      className="record-panel record-body"
      aria-label="Experimental classifier"
    >
      {locked ? (
        <strong role="status">{liveCue(model)}</strong>
      ) : (
        <label>
          <span>Local seal model</span>
          <input
            type="file"
            accept=".json"
            disabled={loading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void load(file);
            }}
          />
        </label>
      )}
      <p className="record-foot">
        {locked && !model.trainedLabels?.length
          ? "Local model required"
          : message}
      </p>
    </section>
  );
}

function liveCue(model: AppModel) {
  if (!model.trainedLabels?.length) return "Stop camera to choose a model";
  if (model.trackerStatus !== "ready")
    return model.trackerMessage || "Starting tracker…";
  if (model.match.reason === "no-image") return "Waiting for image features";
  if (model.match.reason === "too-small") return "Move closer";
  return (
    model.detectedSeal ??
    (model.handsDetected ? "No confident seal" : "Bring hands into view")
  );
}
