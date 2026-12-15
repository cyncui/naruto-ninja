# train a local seal classifier

run `npm run dev` at the repo root. open `/?record` on that server and start the camera.

1. enter a pseudonym, location and lighting. in browsers that offer **Choose autosave file**, choose a new file in `data/recordings/`. otherwise **Download .jsonl** once at the end of each session and put it there. keep only the latest copy per session. recordings contain landmarks, image embeddings and session metadata. keep them private.
2. for each of the twelve seals from rat through boar, select **Guide 5 holds**. hold steady, then lower both hands out of view between cues. the recorder accepts one tracked hand because clasped hands often overlap. it checks stability only. discard the last clip if you formed the wrong pose. timed **Record** also captures misses and movement. include some timed attempts to measure tracking failures.
3. record all three non-seal labels with timed clips. include hands in view, especially almost-correct poses and transitions. hands entirely out of view teach the network nothing. sequences and extra signs are excluded.
4. start a new session and vary lighting, distance or angle. collect at least three complete sessions. reserve one whole session for threshold selection and a different one for testing. the last eight characters before `.jsonl` in the suggested filename are the session id. keep test sessions untouched when iterating. use different participants for an unseen-person check.

from the repo root, substitute your own ids in both commands.

```sh
cd training
uv run export.py --validation aaaaaaaa --test bbbbbbbb
uv run export.py --validation aaaaaaaa --test bbbbbbbb --hybrid
```

all other sessions train the network. compare the first stable decision per clip, false triggers per minute and the confusion matrix. latency starts at the first scored frame after settling and includes the 350 ms hold. guided clips exclude failures to settle. a short negative clip gives a noisy false-trigger rate. if validation targets fail, the weights are experimental and use the fallback thresholds. collect the suggested examples in new training sessions.

open `/?trained` and choose `geometry.json` or `hybrid.json` from `data/recordings/` before starting the camera. hybrid needs the image worker and usable landmarks. both reject missing hands. reload to unload the model. the normal route still uses personal calibration.
