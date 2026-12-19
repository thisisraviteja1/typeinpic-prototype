// TypeInPic prototype — replace text in an image, fully in the browser.
// How it works, in 4 steps:
//   1. Load the uploaded image onto a <canvas> (we keep a clean copy).
//   2. Tesseract.js OCR finds words and gives each word a bounding box.
//   3. Clicking a box lets the user type replacement text.
//   4. We repaint: clean image -> cover old word with sampled background
//      colour -> draw new text auto-sized to fit the box -> download PNG.

"use strict";

// --- Grab the page elements we need ---
const fileInput   = document.getElementById("fileInput");
const detectBtn   = document.getElementById("detectBtn");
const downloadBtn = document.getElementById("downloadBtn");
const statusEl    = document.getElementById("status");
const progressEl  = document.getElementById("progress");
const stage       = document.getElementById("stage");
const canvas      = document.getElementById("canvas");
const ctx         = canvas.getContext("2d", { willReadFrequently: true });
const boxesEl     = document.getElementById("boxes");
const editEmpty   = document.getElementById("editEmpty");
const editPanel   = document.getElementById("editPanel");
const originalText = document.getElementById("originalText");
const newTextInput = document.getElementById("newText");
const textColorInput = document.getElementById("textColor");
const bgSwatch = document.getElementById("bgSwatch");
const fgSwatch = document.getElementById("fgSwatch");

// --- App state ---
let originalImage = null; // clean copy of the uploaded image (never edited)
let regions = [];         // detected words: { text, x0,y0,x1,y1, confidence }
let edits = {};           // region index -> { text, color } replacements
let selectedIndex = -1;   // which region the user clicked

function setStatus(msg) { statusEl.textContent = msg; }

// --- Step 1: load the image ---
fileInput.addEventListener("change", () => {
  const file = fileInput.files[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    originalImage = img;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    regions = []; edits = {}; selectedIndex = -1;
    render(); // draws the clean image, clears old boxes
    stage.style.display = "block";
    detectBtn.disabled = false;
    downloadBtn.disabled = false;
    document.getElementById("compareBtn").disabled = false;
    editPanel.hidden = true; editEmpty.hidden = false;
    setStatus(`Image loaded (${img.naturalWidth} x ${img.naturalHeight}). Click "Detect text".`);
    URL.revokeObjectURL(img.src);
  };
  img.onerror = () => setStatus("Could not load that file. Please choose a PNG or JPG.");
  img.src = URL.createObjectURL(file);
});

// --- Step 2: run OCR with Tesseract.js ---
detectBtn.addEventListener("click", async () => {
  if (!originalImage) return;
  detectBtn.disabled = true;
  progressEl.hidden = false; progressEl.value = 0;
  setStatus("Detecting text... first run downloads the OCR engine, so it can take a few seconds.");
  try {
    // "eng" = English. Tesseract reports progress through the logger.
    const { data } = await Tesseract.recognize(canvas, "eng", {
      logger: (m) => { if (m.status === "recognizing text") progressEl.value = m.progress; }
    });
    // Keep words that look real: non-empty text, confidence at least 40%.
    regions = (data.words || [])
      .filter(w => w.text.trim() !== "" && w.confidence >= 40)
      .map(w => ({ text: w.text.trim(), confidence: Math.round(w.confidence),
                   x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }));
    edits = {}; selectedIndex = -1;
    render();
    setStatus(regions.length
      ? `Found ${regions.length} word(s). Click a blue box to replace it.`
      : "No text detected. Try a clearer, higher-contrast image.");
  } catch (err) {
    console.error(err);
    setStatus("OCR failed. Check your internet connection (the engine loads from a CDN) and try again.");
  } finally {
    progressEl.hidden = true;
    detectBtn.disabled = false;
  }
});

// --- Colour sampling helpers ---
// Average colour of the pixels on a rectangle's border. The border sits
// just outside the letters, so it estimates the background behind the word.
function sampleBackground(r) {
  const pad = 3; // sample a ring 3px outside the word box
  const x0 = Math.max(0, r.x0 - pad), y0 = Math.max(0, r.y0 - pad);
  const x1 = Math.min(canvas.width - 1, r.x1 + pad), y1 = Math.min(canvas.height - 1, r.y1 + pad);
  const px = ctx.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1).data;
  let R = 0, G = 0, B = 0, n = 0;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x > 1 && x < w - 2 && y > 1 && y < h - 2) continue; // border pixels only
    const i = (y * w + x) * 4; R += px[i]; G += px[i + 1]; B += px[i + 2]; n++;
  }
  return { r: Math.round(R / n), g: Math.round(G / n), b: Math.round(B / n) };
}

// Average colour of pixels inside the box that differ from the background.
// Those pixels are mostly the letters, so this estimates the text colour.
function sampleTextColor(r, bg) {
  const px = ctx.getImageData(r.x0, r.y0, r.x1 - r.x0 + 1, r.y1 - r.y0 + 1).data;
  let R = 0, G = 0, B = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const dist = Math.abs(px[i] - bg.r) + Math.abs(px[i + 1] - bg.g) + Math.abs(px[i + 2] - bg.b);
    if (dist > 90) { R += px[i]; G += px[i + 1]; B += px[i + 2]; n++; }
  }
  return n ? { r: Math.round(R / n), g: Math.round(G / n), b: Math.round(B / n) } : { r: 0, g: 0, b: 0 };
}

function toHex(c) {
  return "#" + [c.r, c.g, c.b].map(v => v.toString(16).padStart(2, "0")).join("");
}

// --- Auto-size: find the largest font size whose text fits the box ---
function fitFontSize(text, boxW, boxH) {
  let size = Math.max(8, Math.floor(boxH * 0.9));
  while (size > 6) {
    ctx.font = `bold ${size}px Arial, Helvetica, sans-serif`;
    if (ctx.measureText(text).width <= boxW * 0.96) return size;
    size -= 1;
  }
  return size;
}

// --- Step 4a: repaint the canvas from scratch ---
// Always start from the clean image, then apply every edit. This makes
// "undo" easy: remove the edit and repaint.
function render() {
  if (!originalImage) return;
  ctx.drawImage(originalImage, 0, 0);
  // Sample colours BEFORE painting any edit, so samples read original pixels.
  const samples = regions.map(r => {
    const bg = sampleBackground(r);
    return { bg, fg: sampleTextColor(r, bg) };
  });
  for (const [idx, edit] of Object.entries(edits)) {
    const r = regions[idx], bg = samples[idx].bg;
    const w = r.x1 - r.x0, h = r.y1 - r.y0;
    ctx.fillStyle = toHex(bg);                 // cover the old word
    ctx.fillRect(r.x0 - 2, r.y0 - 2, w + 4, h + 4);
    if (edit.text.trim() === "") continue;     // empty text = just erase
    const size = fitFontSize(edit.text, w, h); // auto-size to fit
    ctx.font = `bold ${size}px Arial, Helvetica, sans-serif`;
    ctx.fillStyle = edit.color;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(edit.text, r.x0 + w / 2, r.y0 + h / 2 + 1);
  }
  drawBoxes(samples);
  return samples;
}

// Draw clickable boxes over the canvas. Positions use % of image size,
// so boxes stay aligned when the canvas is scaled by CSS.
function drawBoxes(samples) {
  boxesEl.innerHTML = "";
  regions.forEach((r, i) => {
    const box = document.createElement("div");
    box.className = "box" + (i === selectedIndex ? " selected" : "") + (edits[i] ? " edited" : "");
    box.style.left   = (r.x0 / canvas.width * 100) + "%";
    box.style.top    = (r.y0 / canvas.height * 100) + "%";
    box.style.width  = ((r.x1 - r.x0) / canvas.width * 100) + "%";
    box.style.height = ((r.y1 - r.y0) / canvas.height * 100) + "%";
    box.title = `"${r.text}" (OCR confidence ${r.confidence}%)`;
    const label = document.createElement("span");
    label.textContent = edits[i] ? edits[i].text : r.text;
    box.appendChild(label);
    box.addEventListener("click", () => selectRegion(i, samples[i]));
    boxesEl.appendChild(box);
  });
}

// --- Step 3: user clicks a box, types replacement text ---
function selectRegion(i, sample) {
  selectedIndex = i;
  const r = regions[i];
  originalText.value = r.text;
  newTextInput.value = edits[i] ? edits[i].text : "";
  textColorInput.value = edits[i] ? edits[i].color : toHex(sample.fg);
  bgSwatch.style.background = toHex(sample.bg);
  fgSwatch.style.background = toHex(sample.fg);
  editEmpty.hidden = true; editPanel.hidden = false;
  render(); // redraw so the clicked box shows as selected (orange)
  newTextInput.focus();
}

document.getElementById("applyBtn").addEventListener("click", () => {
  if (selectedIndex < 0) return;
  edits[selectedIndex] = { text: newTextInput.value, color: textColorInput.value };
  render();
  setStatus(`Replaced "${regions[selectedIndex].text}" with "${newTextInput.value || "(erased)"}". Download when ready.`);
});

// Live preview while typing, so the user sees the fit immediately.
newTextInput.addEventListener("input", () => {
  if (selectedIndex < 0) return;
  edits[selectedIndex] = { text: newTextInput.value, color: textColorInput.value };
  render();
});
textColorInput.addEventListener("input", () => {
  if (selectedIndex < 0 || !edits[selectedIndex]) return;
  edits[selectedIndex].color = textColorInput.value;
  render();
});

document.getElementById("clearBtn").addEventListener("click", () => {
  if (selectedIndex < 0) return;
  delete edits[selectedIndex];
  newTextInput.value = "";
  render();
  setStatus("Edit removed. The original word is back.");
});

// --- Improvement: hold-to-compare (before / after) ---
// Holding the button paints the untouched original over the canvas and
// hides the boxes, so the user can prove nothing outside the edited
// word changed. Releasing repaints the edited version via render().
const compareBtn = document.getElementById("compareBtn");
function showOriginal() {
  if (!originalImage) return;
  ctx.drawImage(originalImage, 0, 0);
  boxesEl.style.display = "none";
  setStatus("Showing the original. Release the button to see your edit again.");
}
function showEdited() {
  boxesEl.style.display = "";
  render();
}
compareBtn.addEventListener("pointerdown", showOriginal);
compareBtn.addEventListener("pointerup", showEdited);
compareBtn.addEventListener("pointerleave", showEdited);

// --- Step 4b: download the edited image as PNG ---
downloadBtn.addEventListener("click", () => {
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = "typeinpic-edited.png";
  a.click();
  setStatus("Downloaded typeinpic-edited.png");
});
