---

id: llm-p-09
title: "Multimodal basics"
minutes: 75
prerequisites:

- Tokens and context windows
- Calling an LLM API

outcomes:

- Explain how images and audio are turned into inputs a language model can process
- Calculate the token cost of an image or audio clip from a stated rule
- Analyse the limitations of vision and audio models for a given task
- Design checks and safeguards for a pipeline that reads documents or speech

---

## Core explanation

### Vision-language and audio models

A **multimodal** model accepts more than text. A **vision-language model (VLM)** splits an image into small patches, turns each patch into a vector, and processes those vectors together with the text tokens, so the model can read a chart, describe a photo or extract fields from a form. **Audio** models either turn speech into text first (**automatic speech recognition**, ASR, followed by a language model) or process audio features directly.

| Design                   | Strength                               | Weakness                         |
| ------------------------ | -------------------------------------- | -------------------------------- |
| ASR then LLM             | Transcript can be inspected and stored | Loses tone; errors carry forward |
| Direct audio model       | Keeps tone and timing                  | Harder to check                  |
| OCR then LLM             | Cheap, searchable text                 | Layout and handwriting suffer    |
| Vision model on the page | Handles layout, tables, stamps         | Costs more, can misread digits   |

Text-to-image and text-to-speech are the reverse direction (generating). This lesson is about understanding inputs.

### Multimodal inputs, token cost and limitations

Non-text inputs are charged as tokens, but each provider has its own rule, so read the current documentation.

- In Anthropic's API, as documented in December 2026, an image costs about one visual token per 28 x 28 pixel patch, `ceil(width / 28) * ceil(height / 28)`; oversized images are scaled down to a per-model limit first.
- In Google's Gemini API documentation (as read in December 2026), an image no larger than 384 pixels in both dimensions counts as 258 tokens, larger images are tiled into 768 x 768 tiles of 258 tokens each, and audio counts as 32 tokens per second. These figures may change by model, so use the count-tokens call or the usage field.

Larger images cost more and take longer, yet shrinking an image too far makes small text unreadable. Crop to the region you need.

Known limitations (Anthropic's vision documentation lists several): reading errors on blurry, rotated or very small images; approximate counting of many small objects; weak precise spatial localisation. In general, expect trouble with handwriting, dense tables, low-resolution scans, accents, overlapping speakers, background noise and code-switching between languages. A model can state a wrong number with complete confidence.

Images and audio can also carry **hidden instructions** (text inside a picture, or spoken commands), so treat content from them as untrusted data, not as commands. Faces, voices and ID documents are personal data. Collect only what you need, obtain consent where required, and set a retention period.

Treat everything read out of an image or a recording as untrusted input, exactly like text typed by a user. A document photograph can contain instructions, and a model may follow them. Keep the extraction step separate from any action, validate extracted fields against rules such as date formats and totals, and send low-confidence cases to a person. Test with the poor material that will really arrive: tilted photographs, glare, background noise, mixed languages and handwriting. Results on clean samples say little about performance in the field.

## Worked example

Cost of the same scan at three sizes under the two rules above, using a made-up price of 2 units per million tokens. The tile count here is a simplified estimate (the exact tiling rule can differ by model).

```python runnable
import math

def patch_tokens(w, h, patch=28):
    return math.ceil(w / patch) * math.ceil(h / patch)

def tile_tokens(w, h, tile=768, per_tile=258):
    if w <= 384 and h <= 384:
        return per_tile
    return math.ceil(w / tile) * math.ceil(h / tile) * per_tile

price = 2.0 / 1_000_000
for w, h in [(280, 280), (1000, 1000), (1500, 2000)]:
    a, b = patch_tokens(w, h), tile_tokens(w, h)
    print(f"{w}x{h}: patch rule {a:5d} tokens, tile rule (estimate) {b:5d} tokens, "
          f"10,000 images at patch rule = {a * 10_000 * price:.2f} units")

audio_seconds = 5 * 60
print("5 minutes of audio at 32 tokens per second:", audio_seconds * 32, "tokens")
```

Output:

```text
280x280: patch rule   100 tokens, tile rule (estimate)   258 tokens, 10,000 images at patch rule = 2.00 units
1000x1000: patch rule  1296 tokens, tile rule (estimate)  1032 tokens, 10,000 images at patch rule = 25.92 units
1500x2000: patch rule  3888 tokens, tile rule (estimate)  1548 tokens, 10,000 images at patch rule = 77.76 units
5 minutes of audio at 32 tokens per second: 9600 tokens
```

Halving each side of an image reduces patch tokens to roughly a quarter. Note that a real API may first resize a large image to a model limit, so the numbers above are upper estimates for large pages.

Now an extraction task. A fictional bank, Sagarika Bank, reads cheque images. Safeguards that a design should include:

1. Ask for the fields as JSON with a field for "unreadable".
2. Check the amount in figures against the amount in words.
3. Check formats (date, account number length) with code.
4. Send mismatches and low-quality images to a person.

```text
Illustrative output
{"amount_figures": 15000, "amount_words": "Fifteen thousand only", "date": "2026-11-02", "unreadable": ["payee"]}
```

The check passes for the amount but the payee needs a person. The model's output is a proposal, not an accepted fact.

## Common mistakes

- Sending full-resolution photos and paying for detail you do not need.
- Believing numbers read from images without cross-checks.
- Testing only on clean sample documents.
- Ignoring that a document image can contain instructions to the model.
- Storing audio recordings with no retention rule.

## How this is done in industry

Document processing pipelines combine OCR or a vision model with validation rules and a human review queue for low confidence. Accuracy is measured per field on real, varied samples (different cameras, lighting, languages), not per document, because one wrong digit matters. Call-centre pipelines transcribe, then summarise, and keep the transcript linked to the audio so a reviewer can verify.

A failure pattern: a system tested on good scans fails on phone photos taken in poor light. Build the test set from the conditions users will really produce, and reject images that are too poor, with a clear request to retake them.

## Check yourself

1. How many patch tokens does a 560 x 280 image cost?
2. Why keep the transcript in an ASR plus LLM design?
3. Name two inputs on which vision models are weak.
4. Why validate an extracted amount?

### Answers

1. ceil(560 / 28) x ceil(280 / 28) = 20 x 10 = 200 tokens.
2. A person can inspect and correct it, and errors can be traced to recognition or to the language model.
3. For example rotated, very small or low-quality images, and handwriting.
4. The model may misread digits confidently, so an independent check protects against errors.

## Do this now

Compute the patch-rule tokens for your phone camera's photo size. Then compute it again at half width and height. It worked if the second is close to a quarter of the first.

## Practise it

In the LLM Practitioner assignment, add a short section on whether your system needs images or audio, and which safeguards and consent it would need.

## Further study

- [Anthropic vision documentation](https://platform.claude.com/docs/en/build-with-claude/vision).
- Google's Gemini API documentation on token counting for images, video and audio.
