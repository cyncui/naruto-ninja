import type { SessionRecorder } from "./recording";

type Picker = (options: {
  suggestedName: string;
}) => Promise<FileSystemFileHandle>;
export const pickFile = (
  window as Window & { showSaveFilePicker?: Picker }
).showSaveFilePicker?.bind(window);

export class SessionFile {
  private pending = Promise.resolve();
  private handle: FileSystemFileHandle;
  constructor(handle: FileSystemFileHandle) {
    this.handle = handle;
  }
  save(recorder: SessionRecorder) {
    this.pending = this.pending
      .catch(() => {})
      .then(async () => {
        const stream = await this.handle.createWritable();
        await stream.write(recorder.toJSONL());
        await stream.close();
      });
    return this.pending;
  }
}
