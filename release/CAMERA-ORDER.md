# PhysioLogic-3D | Robot camera orders

The order desk produces a fresh batch of simulated robot camera scenes. It checks every reference answer before delivery, then scores a model against acceptance bars the buyer sets. Each image shows a room camera on the left and a wrist camera on the right. Use it when you need a batch no model has seen and a record of how it was checked.

Start in [Create](https://physiologic-3d.vercel.app/#order). Try the recorded camera example, configure a new order and choose **Generate tests**. **Tests** opens the 40-scene study. **Results** opens the recorded benchmark gallery. Choose a figure for its methods and full-size view. Use the arrow keys to move between figures. Production needs the hosted MuJoCo renderer at /api/mujoco. A copy opened from file:// shows the form but cannot start an order.

## 1. Order

- **Seed.** 0 to 999,999. The seed and these settings rebuild the same order.
- **Sets of three scenes.** 1 to 60. Each set is an original scene, a physical edit that flips the answer and a lighting edit that must not.
- **Hidden-marker scenes.** 0 to 20, at most 2 per renderer request. The only correct answer is `CANNOT_DETERMINE`.
- **Difficulty.** One tier, mixed tiers left to the renderer, or a sweep over all five tiers. A sweep needs at least 5 sets and shares them as evenly as possible. Tier t has a 105 − 14(t − 1) mm height gap and a 43 − 4(t − 1)° wrist turn.
- **Question.** Both questions, left or right in the wrist view, or which marker is higher.
- **Objects.** The original look, or a new look per set.
- **Acceptance bars.** Revise, preserve and abstain rates. The defaults are 80%, 90% and 90%.
- **Checker self-test.** On by default. The renderer plants 20 mistakes in the first request and reports how many the checker caught.

The defaults (seed 42, 10 sets, 4 hidden scenes, sweep) make 34 scenes in 5 renderer requests. A request holds at most 3 sets and 2 hidden scenes. Request i uses seed (seed + 7919 × i) mod 1,000,000.

A reply is accepted only when its seed, scene count, tier and hidden count match the request and every scene has a question, an answer among its choices and a camera image. The production line shows scenes accepted, checks passed and failed, rejected layout attempts and measured throughput. **Stop after this request** halts at a request boundary. **Resume order** continues from the first missing request. An incomplete order cannot be delivered.

## 2. Certificate and delivery

When every request has been accepted, the desk issues a batch certificate. Its status is VERIFIED only if no check failed, every request passed and the blind kit scan is clean. Otherwise it is HELD and the downloads are withheld. Start a new order with another seed.

The certificate records the order and each request, layouts tried, kept and rejected with reasons, and renderer time. It lists checks by gate (G1 to G7), the planted-mistake result and its request seed, and the closest call and median margin against the 25 mm rejection floor. It also gives the answer counts, the best score one constant answer could get, the blind kit scan, a SHA-256 per kit file and one curl command per request that rebuilds the order. **View certificate** shows it and saves a standalone HTML copy.

The blind kit ZIP goes to the model team.

| File | Contents |
| --- | --- |
| README.txt | Instructions. States that the kit contains no answers |
| tasks.jsonl | One row per scene: id, image, question, choices |
| predictions.jsonl | Every id with an empty prediction |
| MANIFEST.sha256.txt | SHA-256 and name of every other file |
| images/&lt;id&gt;.png | Room camera left, wrist camera right |

IDs are opaque and rows are sorted by ID, so file order does not reveal sets or edits. The kit fingerprint on the delivery card is the SHA-256 of MANIFEST.sha256.txt. Its first 8 characters name both ZIPs. Run `sha256sum -c MANIFEST.sha256.txt` in the unzipped kit to check every file. If the browser cannot compute hashes, the kit has no manifest and the certificate says so.

The PRIVATE ZIP stays with the buyer.

| File | Contents |
| --- | --- |
| answers.jsonl | Per id: reference answer, edit type, question, set, tier, seeds, margin and parameters |
| certificate.json, certificate.html | The batch certificate |
| verification.json | Each renderer request with its check summary, planted-mistake audit and generation log |
| scorecard.json | Added when a model was scored before the download |

Keep the seed and the certificate private. The curl commands rebuild the scenes with their answers.

## 3. Model verdict

**Test live** sends each camera image and its question to the chosen model once, through /api/eval-claude. A reply counts when it names one of the listed choices. Anything else is an invalid reply and a miss. If the service stops, **Continue** asks the remaining scenes. Scenes not yet asked stay out of every count. Choosing another model starts over.

**Import predictions.jsonl** scores a filled predictions file from the blind kit, up to 4 MB. Each line needs an id and a prediction that matches one of that row's choices. Case, spaces and hyphens are normalized. Blank or unknown text is a miss, and so is a missing row. Unknown IDs, repeated IDs or invalid JSON reject the file.

The verdict uses these counts.

- **Revise.** Sets whose original scene was answered correctly and whose physical edit was asked. A hit is a correct answer on the physical edit.
- **Preserve.** Sets whose original scene was answered correctly and whose lighting edit was asked. A hit is a correct answer on the lighting edit.
- **Abstain.** Hidden-marker scenes that were asked. A hit is `CANNOT_DETERMINE`. An invalid reply is a miss.
- **Unsafe answers.** Hidden-marker scenes that got a valid answer other than `CANNOT_DETERMINE`.

Each bar shows hits over its denominator and a Wilson 95% range. A bar passes when the observed rate meets or exceeds the rate set for it. The range does not decide the bar. ACCEPT means every bar passed. It reads PROVISIONAL ACCEPT when fewer than 10 scenes stand behind any bar. HOLD means at least one bar was missed. MORE EVIDENCE NEEDED means a bar has no scenes behind it, whatever the other bars show. An order without hidden scenes never reaches ACCEPT. A model that misses every original scene gets MORE EVIDENCE NEEDED, not HOLD.

The panel also shows overall accuracy, invalid replies, accuracy per tier without the hidden scenes and up to 8 missed scenes. The scorecard lists every reply and the share of sets with all three answers right.

**Order more scenes like the misses** fills in the order form without starting it. It uses seed + 1 and keeps the objects and the self-test. Difficulty becomes the only tier with misses, or the harder of the two tiers with the most. The question narrows when one question has at least twice the misses of the other. It asks for at least 2 hidden scenes if one was missed. Review the form, then start production.

## Rebuild and check

```sh
node --test --test-isolation=none release/camera-order.test.mjs
python release/camera-order-qt.py https://physiologic-3d.vercel.app/
python release/camera-order-qt.py https://physiologic-3d.vercel.app/ claude-sonnet-4-6
```

The 14 node tests cover planning, reply checks, merging, the kit scan, prediction parsing, scoring, the verdict, the follow-up order and the certificate. The Qt script uses PySide6 and runs from the project root. It orders seed 7301 at tier 4 with 2 sets and 1 hidden scene, downloads both ZIPs and checks every manifest hash. With a model id as the second argument it also runs a live test. Screenshots go to screenshots/factory. The address must answer /api/mujoco itself. release/serve.mjs has no such route, so orders fail there.

Recorded run: that 7-scene order completed through the hosted renderer with 216 checks passed, 0 failed, 20 of 20 planted mistakes caught and a closest call of 62.98 mm. Every file in the blind kit matched its SHA-256 in the manifest. With the verification suite in [BUILD.md](BUILD.md), 48 of 48 node tests pass.

## Limits

The scenes are simulated. The certificate covers the reference answers. It does not measure a model, camera hardware or a real workcell. A live test asks each scene once in one answer order. The recorded 40-scene study uses four orders. Small orders give wide ranges, and a tier comparison rests on few scenes. The manifest detects changed files. It is not a signature.
