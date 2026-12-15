import json
import random
import subprocess

import numpy as np
import pytest

from dataset import CLASSES
from export import ROOT, fit_browser, partitions, predict, weights
from load import read_session
from tests.test_baseline import hand


def session(key):
    rng = random.Random(3)
    lines = [dict(type="session", version=1, session=key)]
    for i, label in enumerate(CLASSES):
        lines.append(dict(type="clip", clip=i, start=0, settled=True, label=label))
        hands = [hand(.65, .5, rng), hand(.35, .5, rng)][:1 + i % 2]
        lines.append(dict(type="frame", clip=i, t=100, hands=hands, aspect=1.5,
                          embedding=[rng.random() for _ in range(1024)]))
    return read_session("\n".join(map(json.dumps, lines)))


def test_split_rejects_duplicate_sessions_and_missing_negatives():
    sessions = [session(key) for key in "abc"]
    with pytest.raises(ValueError, match="duplicate"):
        partitions(sessions + sessions[:1], "b", "c", False)
    sessions[0].clips.pop()
    with pytest.raises(ValueError, match="none"):
        partitions(sessions, "b", "c", False)


@pytest.mark.parametrize("hybrid", [False, True])
def test_browser_predictions_match_python(hybrid):
    fit, val, test = partitions([session(key) for key in "abc"], "b", "c", hybrid)
    assert [rows[0].session for rows in (fit, val, test)] == list("abc")
    model = fit_browser(fit, hybrid)
    data = weights(model, hybrid, 0.5, 0.1)
    assert len(data["mean"]) == (1165 if hybrid else 141)
    assert len(data["layers"][-1]["bias"]) == len(CLASSES)
    data = dict(model=weights(model, hybrid, 0.5, 0.1), frames=[vars(r.frame) for r in test])
    script = """
    import {readFileSync} from "node:fs";
    import {features} from "./src/runtime/recognition.ts";
    import {geometry,parseNetwork,forward} from "./src/runtime/trained.ts";
    const {model,frames}=JSON.parse(readFileSync(0,"utf8"));
    const net=parseNetwork(JSON.stringify(model));
    console.log(JSON.stringify(frames.map(frame=>{
      const x=geometry(features(frame.hands,frame.aspect));
      return forward(net,net.hybrid?x.concat(frame.embedding):x);
    })));
    """
    result = subprocess.run(["node", "--input-type=module", "-e", script], input=json.dumps(data),
                            cwd=ROOT, text=True, capture_output=True, check=True)
    np.testing.assert_allclose(json.loads(result.stdout), predict(model, test, hybrid), atol=1e-5)


def test_first_stable_decision_includes_wrong_and_silent_holds():
    from dataset import Sample
    from export import hold_results
    from load import Frame

    rows = [Sample("a", clip, "rat", Frame(t, [], 1))
            for clip in range(3) for t in (0, 200, 400)]
    counts, latency = hold_results(rows, ["rat"] * 3 + ["ox"] * 3 + ["none"] * 3)
    assert counts == {("rat", "rat"): 1, ("rat", "ox"): 1, ("rat", "none"): 1}
    assert latency == [400]
