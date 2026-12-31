import type { Frame, VideoSpec } from './encode';

// WebM BlockAdditional stores alpha in the VP9 luma plane. Supplying I420
// directly avoids RGB conversion compressing 0..255 to video range.
export function alphaPlane({ rgba }: Frame, { width, height }: VideoSpec) {
  const size = width * height;
  const plane = new Uint8Array(size * 3 / 2);
  for (let i = 0; i < size; i++) plane[i] = rgba[4 * i + 3];
  plane.fill(128, size);
  return plane;
}

export async function* controlFrame(spec: VideoSpec) {
  const pixels = new Uint32Array(spec.width * spec.height);
  pixels.fill(0xffffffff, pixels.length / 4, pixels.length * 3 / 4);
  pixels.fill(0x80ffffff, pixels.length * 3 / 4);
  yield { rgba: new Uint8Array(pixels.buffer), timestamp: 0 };
}

export async function verifyControl(file: File, spec: VideoSpec) {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  video.muted = true;
  video.playsInline = true;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Video decode timed out')), 15000);
      // loadeddata and seeked can precede presentation under GPU pressure.
      video.requestVideoFrameCallback(() => { clearTimeout(timer); resolve(); });
      video.onerror = () => { clearTimeout(timer); reject(Error('Cannot decode exported video')); };
      video.src = url;
      video.load();
    });
    if (video.videoWidth !== spec.width || video.videoHeight !== spec.height) {
      throw Error('Decoded dimensions differ from request');
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 16;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(video, 0, 0, 16, 16);
    for (const [fraction, expected] of [[1/8, 0], [1/2, 255], [7/8, 128]]) {
      const actual = context.getImageData(8, fraction * 16, 1, 1).data[3];
      const target = spec.alpha ? expected : 255;
      if (Math.abs(actual - target) > (target === 128 ? 2 : 0)) {
        throw Error('Decoded alpha mismatch at ' + fraction + ': expected ' + target + ', got ' + actual);
      }
    }
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
