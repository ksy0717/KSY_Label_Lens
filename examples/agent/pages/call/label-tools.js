// KSY Label Lens actions the cloud LLM can call on the glasses. Every argument is a string:
// Agora fills tool arguments into an HTTP body template, so strings arrive unchanged.

// The glasses reject a call whose arguments break the schema, so limits stay generous and
// the panel trims text for display instead.
const text = (description) => ({ type: 'string', maxLength: 400, description });
const LIMITS = { product: 40, verdict: 16, fact: 24, row: 90 };

/** Trim to a display length. An unfilled "{{args.x}}" template placeholder counts as empty. */
function clean(value, limit = 400) {
  const result = String(value ?? '').trim();
  if (/^\{\{\s*args\./.test(result)) return '';
  const chars = [...result];
  return chars.length > limit ? `${chars.slice(0, limit - 1).join('')}…` : result;
}

// Labeled rows under the headline, in reading order. Empty rows are not shown.
const ROWS = [
  ['detail', '분석'],
  ['allergens', '알레르기'],
  ['expiry', '기한'],
  ['caution', '주의'],
  ['compare', '비교'],
  ['tip', '가이드'],
];

/** Parse "left,top,width,height" in 0–1 photo units. Returns null when absent or invalid. */
export function parseLabelBox(value) {
  const parts = clean(value)
    .split(',')
    .map((part) => Number.parseFloat(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) return null;
  const clamp = (number, min, max) => Math.min(max, Math.max(min, number));
  const left = clamp(parts[0], 0, 0.95);
  const top = clamp(parts[1], 0, 0.95);
  const width = clamp(parts[2], 0.05, 1 - left);
  const height = clamp(parts[3], 0.05, 1 - top);
  return { left, top, width, height };
}

/** Split "나트륨 1,790mg" into a small name and a large value, starting at the first number. */
export function splitFact(fact) {
  const value = clean(fact, LIMITS.fact);
  const words = value.split(/\s+/);
  const index = words.findIndex((word) => /\d/.test(word));
  if (index <= 0) return { label: '', value };
  return { label: words.slice(0, index).join(' '), value: words.slice(index).join(' ') };
}

/** Normalize the LLM's arguments into the panel the page renders. */
export function labelResultView(args) {
  return {
    product: clean(args.product, LIMITS.product),
    verdict: clean(args.verdict, LIMITS.verdict),
    level:
      ['good', 'caution', 'warning'].find((level) => clean(args.level).toLowerCase() === level) ??
      'caution',
    facts: [args.fact1, args.fact2, args.fact3]
      .map(splitFact)
      .filter((fact) => fact.value)
      .slice(0, 3),
    rows: ROWS.map(([key, label]) => ({ key, label, text: clean(args[key], LIMITS.row) })).filter(
      (row) => row.text,
    ),
    box: parseLabelBox(args.box),
  };
}

/**
 * Draw the scan view: the photo dimmed so the real world stays visible through the lens,
 * then bright corner brackets around the product. Returns false if nothing could be drawn.
 */
export function drawLabelScan(ctx, photo, box, { width, height, level = 'caution' }) {
  if (!ctx || !photo) return false;
  const scale = Math.min(width / photo.width, height / photo.height);
  const w = photo.width * scale;
  const h = photo.height * scale;
  const x = (width - w) / 2;
  const y = (height - h) / 2;
  ctx.clearRect(0, 0, width, height);
  ctx.globalAlpha = 0.5;
  ctx.drawImage(photo, x, y, w, h);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(64,255,94,0.48)';
  ctx.lineWidth = 1;
  ctx.setLineDash?.([]);
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  if (box) {
    const left = x + box.left * w;
    const top = y + box.top * h;
    const right = left + box.width * w;
    const bottom = top + box.height * h;
    const arm = Math.max(6, Math.min(16, (right - left) / 4, (bottom - top) / 4));
    ctx.strokeStyle = '#40ff5e';
    ctx.lineWidth = level === 'warning' ? 3 : 2;
    ctx.beginPath();
    for (const [cx, cy, dx, dy] of [
      [left, top, 1, 1],
      [right, top, -1, 1],
      [left, bottom, 1, -1],
      [right, bottom, -1, -1],
    ]) {
      ctx.moveTo(cx + dx * arm, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * arm);
    }
    ctx.stroke();
    // A caution or warning frame also gets a faint dashed outline between the brackets.
    if (level !== 'good') {
      ctx.lineWidth = 1;
      ctx.setLineDash?.([3, 3]);
      ctx.strokeRect(left, top, right - left, bottom - top);
      ctx.setLineDash?.([]);
    }
  }
  ctx.flush?.();
  return true;
}

/** Decode the captured Base64 photo into a small bitmap for the scan view, or null. */
export async function decodeScanPhoto(image, resizeWidth = 320) {
  const canBlob = typeof Blob === 'function';
  if (typeof createImageBitmap !== 'function' || (!canBlob && typeof File !== 'function'))
    return null;
  const binary = window.atob(image);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const type = bytes[0] === 0xff ? 'image/jpeg' : bytes[0] === 0x89 ? 'image/png' : 'image/webp';
  // An explicit lastModified avoids reading the clock, which panics in the WASM preview.
  const blob = canBlob
    ? new Blob([bytes], { type })
    : new File([bytes], 'photo', { type, lastModified: 0 });
  return createImageBitmap(blob, { resizeWidth });
}

export function createLabelLensTools({ startPhoto, showResult }) {
  return [
    {
      name: 'takePhoto',
      description:
        'Start the glasses camera to photograph the product or nutrition label in front of the wearer. Call when the wearer asks to take, scan, or look at a photo. Returns at once; the photo arrives separately.',
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
      execute(_, { signal }) {
        signal.throwIfAborted();
        return { started: startPhoto() };
      },
    },
    {
      name: 'showLabelResult',
      description:
        'Show the product analysis on the lens: the photo with a frame around the product, the verdict, key numbers, risks, comparison and guidance. Call once after reading a label, before speaking.',
      parameters: {
        type: 'object',
        properties: {
          product: text('Brand and product name printed on the package.'),
          verdict: text('Two to four words, e.g. 벌크업에 좋아요.'),
          level: text('good, caution, or warning for the goal.'),
          fact1: text('Name then value, e.g. 단백질 12g.'),
          fact2: text('Second fact, or empty.'),
          fact3: text('Third fact, or empty.'),
          detail: text('One or two sentences of analysis for the goal.'),
          allergens: text('Allergens printed on the package, or empty.'),
          expiry: text('Use-by date and days left, or empty.'),
          caution: text('A label trap or risk, or empty.'),
          compare: text('Comparison with earlier products, or empty.'),
          tip: text('One practical next step.'),
          box: text('left,top,width,height of the product in the first photo, 0 to 1.'),
        },
        required: [
          'product',
          'verdict',
          'level',
          'fact1',
          'fact2',
          'fact3',
          'detail',
          'allergens',
          'expiry',
          'caution',
          'compare',
          'tip',
          'box',
        ],
        additionalProperties: false,
      },
      execute(args, { signal }) {
        signal.throwIfAborted();
        showResult(labelResultView(args));
        return { shown: true };
      },
    },
  ];
}
