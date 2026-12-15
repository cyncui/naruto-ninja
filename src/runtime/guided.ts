import { features } from "./recognition.ts";
import { rms } from "./teach.ts";
import type { SessionRecorder } from "./recording.ts";

export class GuidedHolds {
  private anchor: number[] | null = null;
  private start = 0;
  private last = -Infinity;
  private release = false;
  private away = 0;
  count = 0;
  cue = "Form the seal";
  constructor(target: number) {
    this.target = target;
  }
  readonly target: number;

  update(
    frame: Parameters<SessionRecorder["frame"]>[0],
    now: number,
    recorder: SessionRecorder,
    label: string,
  ) {
    const vector = features(frame.hands, frame.aspect);
    const gap = now - this.last > 250;
    this.last = now;
    if (this.release) {
      if (gap || frame.hands.length) this.away = now;
      if (now - this.away < 350) return;
      this.release = false;
      this.cue = "Form the seal again";
    }
    if (!vector) {
      this.anchor = null;
      this.cue = frame.hands.length ? "Move closer" : "Form the seal";
      recorder.cancelClip();
      return;
    }
    // Anchor the whole hold so slow drift cannot pass as a stable pose.
    if (
      gap ||
      !this.anchor ||
      this.anchor.length !== vector.length ||
      rms(this.anchor, vector) > 0.14
    ) {
      recorder.cancelClip();
      this.anchor = vector;
      this.start = now;
      this.cue = "Hold still";
    }
    const elapsed = now - this.start;
    if (elapsed < 350) return;
    if (!recorder.recording) recorder.startClip(label, now, undefined, true);
    recorder.frame(frame, now);
    if (elapsed < 1250) return;
    recorder.endClip(now);
    this.count++;
    this.anchor = null;
    this.release = true;
    this.away = now;
    this.cue = "Lower hands out of view";
  }
}
