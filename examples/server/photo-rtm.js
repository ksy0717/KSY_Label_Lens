/**
 * Resize the device photo in the relay browser to fit one RTM user message.
 * closeUp crops the central part of the frame and sends it in grayscale with stretched
 * contrast, so small printed text gets more pixels inside the same byte budget.
 */
export async function encodeForRtm(image, mimeType, { closeUp = false } = {}) {
  const source = new Image();
  source.src = `data:${mimeType};base64,${image}`;
  await source.decode();
  const crop = closeUp ? 0.5 : 1;
  const sw = source.naturalWidth * crop;
  const sh = source.naturalHeight * crop;
  const sx = (source.naturalWidth - sw) / 2;
  const sy = (source.naturalHeight - sh) / 2;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: closeUp });
  // Without high-quality filtering, a large downscale drops the thin strokes of small digits.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // The RTM payload has a 32 KiB ceiling, including the base64 text and its JSON envelope.
  for (const edge of [1280, 1024, 800, 640, 480, 320]) {
    const scale = Math.min(1, edge / Math.max(sw, sh));
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    if (closeUp) grayscale(ctx, canvas.width, canvas.height);
    // For text, more pixels at a lower quality read better than fewer pixels at a high one.
    for (const quality of closeUp ? [0.7, 0.5, 0.35, 0.25] : [0.8, 0.6, 0.42]) {
      const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      if (data && data.length <= 31 * 1024) return data;
    }
  }
  throw new Error('PHOTO_TOO_LARGE');
}

/** Convert to gray and stretch the 1st–99th luminance percentiles to the full range. */
function grayscale(ctx, width, height) {
  const pixels = ctx.getImageData(0, 0, width, height);
  const { data } = pixels;
  const histogram = new Uint32Array(256);
  for (let offset = 0; offset < data.length; offset += 4) {
    const luma = Math.round(
      0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2],
    );
    data[offset] = luma;
    histogram[luma]++;
  }
  const total = width * height;
  let low = 0;
  let high = 255;
  for (let sum = 0; low < 255 && (sum += histogram[low]) < total * 0.01; low++);
  for (let sum = 0; high > 0 && (sum += histogram[high]) < total * 0.01; high--);
  const range = high - low < 32 ? 0 : 255 / (high - low);
  for (let offset = 0; offset < data.length; offset += 4) {
    const value = range
      ? Math.min(255, Math.max(0, Math.round((data[offset] - low) * range)))
      : data[offset];
    data[offset] = data[offset + 1] = data[offset + 2] = value;
  }
  ctx.putImageData(pixels, 0, 0);
}

/** Return only aggregate luminance and dimensions for one decoded image. */
export async function measurePhoto(encoded, mimeType, checkDark = false) {
  const photo = new Image();
  photo.src = `data:${mimeType};base64,${encoded}`;
  await photo.decode();
  const scale = Math.min(1, 128 / Math.max(photo.naturalWidth, photo.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const lumas = new Uint8Array(rgba.length / 4);
  let sum = 0,
    dark = 0;
  for (let i = 0; i < lumas.length; i++) {
    const offset = i * 4;
    const luma = Math.round(
      0.2126 * rgba[offset] + 0.7152 * rgba[offset + 1] + 0.0722 * rgba[offset + 2],
    );
    lumas[i] = luma;
    sum += luma;
    if (luma < 20) dark++;
  }
  lumas.sort();
  const sample = {
    width: photo.naturalWidth,
    height: photo.naturalHeight,
    mean: Math.round(sum / lumas.length),
    p95: lumas[Math.floor(0.95 * lumas.length)],
    nearBlackPct: Math.round((100 * dark) / lumas.length),
  };
  if (checkDark) {
    // The glasses returned mean=1, p95=1 on a 0–255 scale for the failed shots.
    const nearlyBlack = sample.mean <= 2 && sample.p95 <= 3 && sample.nearBlackPct >= 98;
    sample.dark = nearlyBlack && !hasBrightDetail(photo);
  }
  return sample;
}

// The thumbnail can miss a small sign. Look for even a small cluster of brighter
// pixels at the highest RTM output resolution before declaring the frame empty.
function hasBrightDetail(photo) {
  const scale = Math.min(1, 1280 / Math.max(photo.naturalWidth, photo.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const columns = Math.ceil(canvas.width / 8);
  const tiles = new Uint8Array(columns * Math.ceil(canvas.height / 8));
  const scatteredLimit = Math.max(16, Math.ceil(canvas.width * canvas.height * 0.001));
  let bright = 0;
  let offset = 0;
  for (let y = 0; y < canvas.height; y++) {
    const row = Math.floor(y / 8) * columns;
    for (let x = 0; x < canvas.width; x++, offset += 4) {
      const luma = 0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2];
      if (luma < 32) continue;
      if (++tiles[row + Math.floor(x / 8)] >= 8 || ++bright >= scatteredLimit) return true;
    }
  }
  return false;
}

/** Reject only confidently empty frames on the newer native-camera path. */
export async function deliverPhoto(
  image,
  mimeType,
  sender,
  { report, checkDark = false, followUp, closeUp = false } = {},
) {
  let jpeg;
  try {
    jpeg = await encodeForRtm(image, mimeType);
  } catch {
    return 'invalid';
  }
  if (report || checkDark) {
    const samples = Promise.all([
      measurePhoto(image, mimeType, checkDark),
      measurePhoto(jpeg, 'image/jpeg', checkDark),
    ]);
    if (report) void samples.then(([source, sent]) => report(source, sent)).catch(() => {});
    if (checkDark) {
      // An unavailable measurement cannot establish darkness.
      const measured = await samples.catch(() => null);
      if (measured && measured.every((sample) => sample.dark)) return 'dark';
    }
  }
  const result = await sender.publish(jpeg);
  if (result !== 'received') return result;
  // The full frame is delivered. A failed close-up only loses the extra detail.
  if (closeUp) {
    const detail = await encodeForRtm(image, mimeType, { closeUp: true }).catch(() => null);
    if (detail) await sender.publish(detail).catch(() => {});
  }
  // Ask the agent to respond to the photo now. The photo itself stays delivered if this fails.
  if (followUp) await sender.think(followUp).catch(() => {});
  return result;
}

/** Resolve only after the agent acknowledges this photo in its conversation context. */
export function createPhotoSender(client, account, timeout = 12000) {
  let active;
  let closed = false;
  function onMessage(event) {
    if (!active || event.publisher !== account.agentUserId) return;
    if (event.channelType !== 'USER' && event.channelName !== account.channel) return;
    try {
      const data =
        typeof event.message === 'string' ? event.message : new TextDecoder().decode(event.message);
      const envelope = JSON.parse(data);
      if (
        envelope.module !== 'context' ||
        !['message.info', 'message.error'].includes(envelope.object)
      )
        return;
      const detail = JSON.parse(envelope.message);
      if (detail.uuid !== active.uuid) return;
      active.finish(envelope.object === 'message.info' ? 'received' : 'rejected');
    } catch {
      // Other RTM messages and malformed receipts do not acknowledge this image.
    }
  }
  client.addEventListener('message', onMessage);
  return {
    publish(image) {
      if (closed) return Promise.resolve('unavailable');
      if (active) return Promise.resolve('busy');
      const uuid = crypto.randomUUID();
      return new Promise((resolve) => {
        const finish = (result) => {
          if (active?.uuid !== uuid) return;
          clearTimeout(timer);
          active = undefined;
          resolve(result);
        };
        const timer = setTimeout(() => finish('timeout'), timeout);
        active = { uuid, finish };
        Promise.resolve()
          .then(() => {
            if (active?.uuid !== uuid) return;
            return client.publish(
              account.agentUserId,
              JSON.stringify({ uuid, image_url: '', image_base64: image }),
              { channelType: 'USER', customType: 'image.upload' },
            );
          })
          .catch(() => finish('unavailable'));
      });
    },
    /** Inject text as a user turn, like the Agora client toolkit's think(). */
    think(text) {
      if (closed) return Promise.resolve();
      return client.publish(
        account.agentUserId,
        JSON.stringify({
          message: text,
          on_listening_action: 'interrupt',
          on_thinking_action: 'append',
          on_speaking_action: 'append',
          interruptable: true,
        }),
        { channelType: 'USER', customType: 'user.transcription' },
      );
    },
    close() {
      closed = true;
      active?.finish('unavailable');
      client.removeEventListener('message', onMessage);
    },
  };
}
