# TypeInPic — Replace Text in an Image (Prototype)

A small web app that detects text in an uploaded image, lets you click a
word, type replacement text, and download the edited image as a PNG.
Everything runs in the browser: no backend, no API keys, no build step.

## How to run

Option A (simplest): open `index.html` directly in Chrome.

Option B (recommended if Option A blocks the CDN or file access):

```bash
cd prototype
python3 -m http.server 8000
```

Then open http://localhost:8000 in your browser.

Note: the first OCR run downloads the Tesseract.js engine and English
language data from a CDN, so you need internet for that first run. It can
take a few seconds.

## How it works (step by step)

1. **Load** — the uploaded image is drawn onto an HTML `<canvas>`. A clean
   copy is kept untouched, so edits can always be undone by repainting.
2. **Detect (OCR)** — [Tesseract.js](https://tesseract.projectnaptha.com/)
   reads the canvas and returns each detected word with a bounding box
   (`x0, y0, x1, y1`) and a confidence score. Words under 40% confidence
   are filtered out as noise.
3. **Show boxes** — each word gets a clickable box positioned over the
   canvas using percentage coordinates, so boxes stay aligned at any
   screen size.
4. **Sample colours** — when you click a word, the app averages the
   pixels on the border just outside the box to estimate the background
   colour, and averages the "non-background" pixels inside the box to
   estimate the original text colour. You can override the text colour
   with the colour picker.
5. **Replace** — the canvas is repainted from the clean image: the old
   word is covered with the sampled background colour, then the new text
   is drawn centred in the box. The font size is auto-fitted — it starts
   near the box height and shrinks until the text fits the box width.
6. **Download** — the canvas is exported as `typeinpic-edited.png`.

Files:

- `index.html` — page structure and styling
- `app.js` — all logic (image load, OCR, colour sampling, rendering)
- `test-image.png` — a sample image ("SALE 50% OFF") for quick testing
- `example-edited.png` — the test image after replacing SALE → MEGA,
  so you can see the expected result before you run it

## Honest limitations

- **Background fill is a flat colour.** It paints one average colour over
  the old word. Clean on solid backgrounds; it will look wrong on
  gradients, textures, and photos. There is no inpainting.
- **Font is generic sans-serif (Arial/Helvetica, bold).** There is no
  true font matching, so replacement text will not copy the original
  font, weight, or style exactly.
- **OCR accuracy depends on image clarity.** Clear, straight,
  high-contrast English text works best. Blurry, rotated, handwritten,
  or heavily stylised text may be missed or misread. English (`eng`) is
  the default and only language loaded.
- **One word at a time.** Each box is a single detected word, so a
  phrase must be replaced word by word, and a much longer replacement
  will shrink to a small font to fit.
- **First load needs internet** to fetch the OCR engine from the CDN.

## Three improvements I would make next

1. **Better background repair** — instead of a flat fill, use inpainting
   (for example OpenCV inpainting or a small diffusion model) so replaced
   text blends into gradients and photos.
2. **Font matching** — estimate the original font's weight, size, and
   style from the detected word (or let the user pick from a font list),
   and support multi-word phrase boxes with text wrapping.
3. **Stronger OCR** — add image pre-processing (upscaling, contrast,
   de-skewing), let the user draw a manual box when OCR misses a word,
   and offer more languages.

## 60-second explain-aloud outline (prompts, not a script)

- **Problem:** "Editing text inside an image normally means redoing the
  whole design. I built a tool that finds the text and swaps it."
- **Flow:** upload → OCR detection → click a word → type → download.
- **Detection:** "Tesseract.js runs OCR in the browser and gives me each
  word's bounding box and confidence; I filter out low-confidence noise."
- **Replacement trick:** "I sample the background colour from the pixels
  around the word, paint over it, then auto-size the new text to fit the
  same box. The text colour is sampled from the original letters."
- **Why repaint from a clean copy:** "Undo is free — I redraw the
  original and re-apply the edits list."
- **Honest limits:** flat-colour fill, generic font, OCR quality depends
  on the image. Name one improvement (inpainting) as the next step.
- **Close:** "No backend, no API key — it all runs client-side, which
  keeps it private and free to run."

## 2-minute click-test checklist (Saturday, before submitting)

1. Open `index.html` (or serve with `python3 -m http.server 8000`).
2. Upload `test-image.png` → image appears, "Detect text" enables.
3. Click **Detect text** → wait for progress → blue boxes appear over
   SALE, 50%, OFF. Hover a box: tooltip shows the word + confidence.
4. Click the **SALE** box → right panel shows detected text, colour
   swatches (white background, black text).
5. Type `MEGA` → canvas updates live: SALE is covered, MEGA fits the box.
6. Change the text colour with the picker → text recolours.
7. Click **Undo this edit** → SALE comes back.
8. Re-apply an edit, click **Download edited PNG** → open the download
   and confirm the replacement is in the saved file.
9. Try one real image of your own (a poster or screenshot) and note
   honestly where it works and where the flat-fill limitation shows.

## What was verified when this starter was built

- `app.js` passes a Node syntax check (`node --check app.js`), and every
  element ID the JS looks up exists in `index.html`.
- **Real OCR test passed:** Tesseract.js (same engine + version the page
  loads) read `test-image.png` headlessly and detected SALE, 50% and OFF,
  each at 96% confidence with correct bounding boxes.
- **Full pipeline test passed:** applying the app's exact steps to the
  SALE box (sample background → cover → auto-fit "MEGA" → draw) produced
  `example-edited.png`, and OCR on that edited image reads "MEGA 50% OFF".
- Colour sampling was unit-tested on synthetic pixels: white/black,
  red-on-white, and white-on-blue all sampled exactly; font fitting
  shrinks long words and keeps short words large.
- What remains for you: the 2-minute browser click-test above (upload →
  detect → click → type → download), because the in-page button flow can
  only be exercised in a real browser.
