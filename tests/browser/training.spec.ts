import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

async function camera(page: Page) {
  await page.addInitScript(() => {
    window.Worker = class extends EventTarget {
      onmessage?: (e: { data: unknown }) => void;
      postMessage(data: { type: string; bitmap?: ImageBitmap }) {
        data.bitmap?.close();
        const hands = [
          Array.from({ length: 21 }, (_, i) => ({ x: 0.5, y: 0.6 - i * 0.01 })),
        ];
        setTimeout(
          () =>
            this.onmessage?.({
              data:
                data.type === "init"
                  ? { type: "ready" }
                  : { type: "result", hands, face: [] },
            }),
          10,
        );
      }
      terminate() {}
    } as unknown as typeof Worker;
  });
}
test("guided recording waits for release and saves a settled clip", async ({
  page,
}, info) => {
  await camera(page);
  await page.goto("/?record");
  const panel = page.getByRole("region", { name: "Recorder" });
  await page.getByRole("button", { name: /Start camera/ }).click();
  await panel.getByLabel("Label").selectOption("tiger");
  const start = panel.getByRole("button", { name: "Guide 5 holds" });
  await expect(start).toBeEnabled();
  await start.focus();
  await expect(start).toBeFocused();
  await page.screenshot({ path: info.outputPath("studio.png") });
  await start.press("Enter");
  await expect(panel).toContainText("Lower hands out of view");
  await page.setViewportSize({ width: 375, height: 760 });
  await page.screenshot({ path: info.outputPath("narrow.png") });
  await expect(panel).toContainText("1 / 5");
  await panel.getByRole("button", { name: "Stop", exact: true }).click();
  const download = page.waitForEvent("download");
  await panel.getByText("Download .jsonl").click();
  const lines = (await (await (await download).createReadStream()).toArray())
    .join("")
    .split("\n");
  expect(JSON.parse(lines[1])).toMatchObject({ label: "tiger", settled: true });
});

test("autosave recovers after a failed write and persists a discarded clip", async ({
  page,
}) => {
  await camera(page);
  await page.addInitScript(() => {
    let failed = false;
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async () => ({
        createWritable: async () => {
          if (!failed) {
            failed = true;
            throw new Error("unavailable");
          }
          return {
            write: async (data: string) => sessionStorage.setItem("file", data),
            close: async () => {},
          };
        },
      }),
    });
  });
  await page.goto("/?record");
  const panel = page.getByRole("region", { name: "Recorder" });
  await panel.getByText("Choose autosave file").click();
  await page.getByRole("button", { name: /Start camera/ }).click();
  await panel.getByText("Guide 5 holds", { exact: true }).click();
  await expect(panel).toContainText("Lower hands out of view");
  await panel.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(panel).toContainText("Save failed");
  await panel.getByText("Choose autosave file").click();
  await expect(panel).toContainText("Saved locally");
  const file = () => page.evaluate(() => sessionStorage.getItem("file"));
  expect(await file()).toContain('"type":"clip"');
  await panel.getByText("Discard last clip").click();
  await expect.poll(file).not.toContain('"type":"clip"');
});
