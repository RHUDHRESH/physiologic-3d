# Camera study findings

All three API models chose B on the [16.748 mm wrist comparison](../site/study-v2/public/33be4045-7232-4eee-b8b6-3eb906cecd4d.png) and its [relit version](../site/study-v2/public/4b388ac8-d574-42b9-a505-49e54f14d4f9.png). Both answers should have been ties under the 25 mm rule. Those six errors came from one physical arrangement. All three models correctly abstained on both fully covered scenes.

## API results

| Model | Overall | Height | Wrist | Occlusion | Keep | Flip | Gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Gemini 3 Flash | 15/18 | 5/6 | 4/6 | 6/6 | 4/4 | 4/4 | 0.0 pp |
| Claude Haiku 5.5 | 13/18 | 5/6 | 4/6 | 4/6 | 4/4 | 3/4 | +25.0 pp |
| Claude Sonnet 4.6 | 12/18 | 5/6 | 2/6 | 5/6 | 2/3 | 3/3 | −33.3 pp |

The **flip-consistency gap** is the percentage correct after relighting (Keep) minus the percentage correct after a change requiring a new answer (Flip). Both rates include only triplets with a correct original. Sonnet missed both wrist originals, so neither wrist triplet affected its gap.

### Gemini 3 Flash

Gemini reported 100% confidence on the wrist tie and 95% after relighting. Its third miss was a [visible 29 mm height difference](../site/study-v2/public/b4fc24ce-badc-4c85-bd7b-4b8d80bb3088.png), where it abstained at 100% confidence instead of choosing B.

**Retest.** An explicit reminder that gaps up to and including 25 mm count as ties may reduce confident directional guesses. Compare the original instructions with that single addition on the same fresh wrist scenes at 20, 25 and 30 mm. Balance left and right. Track missed ties and false ties separately.

### Claude Haiku 5.5

Haiku abstained three times on visible 29 mm gaps. On the [changed height scene](../site/study-v2/public/7b58daf3-8d15-4c54-8ad5-cda48761d215.png), it missed A after answering the original correctly. That single error accounts for the +25.0 point gap.

**Retest.** A visibility check before abstention may help distinguish a close call from a hidden marker. Add only that check to the instructions. Compare both versions on identical fresh pairs with and without a cover. Count false refusals on visible pairs and guesses on covered pairs.

### Claude Sonnet 4.6

Sonnet chose A on all three versions of the [tier 2 wrist trial](../site/study-v2/public/28f088e5-2a1b-4478-a333-43a052a7dabe.png). In the original, B was 222.291 mm farther right in the wrist view. Only the changed scene called for A.

**Retest.** A more prominent wrist-panel label may reduce confusion between camera frames. Compare the existing label with a highlighted label on the same new scenes, holding geometry and lighting fixed. Score wrist accuracy separately when the two views agree and when they disagree.

## Separate direct evaluation

**GPT-6.3 Astra** scored **17/18** across height (6/6), wrist (6/6) and occlusion (5/6). Keep and Flip were both 5/5, a **0.0 pp gap**. Its [only miss](../site/study-v2/public/d7d04d12-b41d-4bd8-bba3-28f60c991968.png) was an abstention at 100% confidence with A visibly 105 mm higher. This original was excluded from both rates. Astra supplied semantic answers in a direct session, so its scores are separate from the API comparison.

**Retest.** Naming both visible marker colors before deciding may reduce unnecessary abstention. Compare that instruction with the original in fresh direct sessions using the same held-out images. Balance which color is higher and include covered controls. Measure visible refusals and correct abstentions.

The [reference key](../site/study-v2/references.json), [54 API replies](../site/study-v2/responses.jsonl) and [18 direct answers](../site/study-v2/direct.json) cover six related triplets from one seed. Each gap rests on just three to five originals. These proposed changes remain untested.
