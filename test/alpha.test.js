import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { chromium } from 'playwright';

async function setup(t) {
  const { outputFiles } = await build({ stdin: {
    contents: "export * from './src/media/encode.ts'; export * from './src/media/probe.ts'",
    resolveDir: process.cwd()
  }, bundle: true, globalName: 'media', write: false });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('http://localhost/', r => r.fulfill({ contentType: 'text/html', body: '<body/>' }));
  await page.goto('http://localhost/');
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.context().setOffline(true);
  await page.evaluate(() => {
    window.control = async function* (spec) {
      const {width, height, fps} = spec;
      for (let index = 0; index < 3; index++) {
        const pixels = new Uint32Array(width * height);
        const rgb = 0x2020dc;
        pixels.fill(rgb, 0, pixels.length / 4);
        pixels.fill(rgb | (255 << 24), pixels.length / 4, pixels.length * 3 / 4);
        pixels.fill(rgb | ((64 + index * 64) << 24), pixels.length * 3 / 4);
        yield { rgba: new Uint8Array(pixels.buffer), timestamp: Math.round(index * 1e6 / fps) };
      }
    };
  });
  return page;
}

for (const offline of [true, false]) {
  test('alpha and opaque exports decode at requested size and duration ' + (offline ? 'offline' : 'online'), async t => {
    const page = await setup(t);
    const requests = [];
    page.on('request', request => requests.push(request.url()));
    await page.context().setOffline(offline);
    const cdp = await page.context().browser().newBrowserCDPSession();
    for (const width of [1920, 3840]) for (const kind of ['C', 'A', 'B']) {
      const height = width * 9 / 16;
      const alpha = kind === 'C';
      const result = await page.evaluate(async spec => {
        const capability = await media.probe(spec);
        if (!capability.supported) throw Error(capability.reason);
        const start = performance.now();
        const file = await media.encode(control(spec), spec, new AbortController().signal);
        const elapsed = Math.round(performance.now() - start);
        if (!(file instanceof File)) throw Error('Expected a single File');
        const reader = new FileReader();
        const url = await new Promise((resolve, reject) => {
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        return { base64: url.split(',')[1], type: file.type, elapsed };
      }, { width, height, kind, fps: 30, alpha });
      if (process.platform === 'win32' && process.env.G2_MEMORY) {
        const {processInfo} = await cdp.send('SystemInfo.getProcessInfo');
        const ids = processInfo.filter(p => p.type === 'renderer').map(p => p.id);
        const peak = execFileSync('powershell.exe', ['-NoProfile', '-Command',
          '(Get-Process -Id ' + ids.join(',') + ' | Measure-Object PeakWorkingSet64 -Maximum).Maximum']);
        t.diagnostic('Largest renderer peak working set so far (bytes) ' + peak.toString().trim());
      }
      const input = Buffer.from(result.base64, 'base64');
      t.diagnostic([page.context().browser().version(), kind, width, result.type, input.length, result.elapsed + 'ms'].join(' '));
      assert.equal(result.type, alpha ? 'video/webm' : 'video/mp4');
      const { streams, format } = JSON.parse(execFileSync('ffprobe',
        ['-v','error','-show_streams','-show_format','-of','json','pipe:0'], { input }));
      assert.equal(streams.length, 1);
      const stream = streams[0];
      assert.deepEqual([stream.width, stream.height, stream.codec_name], [width, height, alpha ? 'vp9' : 'h264']);
      assert.ok(Math.abs(Number(format.duration) - 0.1) < 0.002);
      const pixels = execFileSync('ffmpeg', ['-v','error', ...(alpha ? ['-c:v','libvpx-vp9'] : []),
        '-i','pipe:0','-vf','format=rgba,crop=2:ih:iw/2:0','-fps_mode','passthrough','-f','rawvideo','pipe:1'], { input });
      assert.equal(pixels.length, 3 * height * 8);
      for (let i = 0; i < 3; i++) {
        for (const [fraction, expected] of [[1/8, 0],[1/2, 255],[7/8, 64 + 64*i]]) {
          const offset = 8 * (height * i + Math.floor(height * fraction));
          const [r,g,b,a] = pixels.subarray(offset, offset + 4);
          const target = alpha ? expected : 255;
          assert.ok(Math.abs(a - target) <= (target === 0 || target === 255 ? 0 : 2), String([a,target]));
          for (const bg of [0,255]) for (const [actual, reference] of [[r,220],[g,32],[b,32]]) {
            const composite = (actual * a + bg * (255-a)) / 255;
            const ideal = (reference * target + bg * (255-target)) / 255;
            assert.ok(Math.abs(composite - ideal) < 12, String([r,g,b,a,reference]));
          }
        }
      }
    }
    assert.deepEqual(requests, []);
  });
}

test('alpha export rejects unavailable settings, cancellation and storage exhaustion without leftovers', async t => {
  const page = await setup(t);
  const outcomes = await page.evaluate(async () => {
    const spec = { width: 1920, height: 1080, kind: 'C', alpha: true, fps: 30 };
    const root = await navigator.storage.getDirectory();
    const invalid = await media.probe({...spec, alpha:false});
    const read = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function (...args) {
      const image = read.apply(this, args);
      image.data[3] = 255;
      return image;
    };
    const opaque = await media.probe(spec);
    CanvasRenderingContext2D.prototype.getImageData = read;
    const original = FileSystemWritableFileStream.prototype.write;
    const errors = [];
    for (const fault of ['abort','disk','timing']) {
      const controller = new AbortController();
      let writes = 0;
      FileSystemWritableFileStream.prototype.write = async function(chunk) {
        writes++;
        if (fault === 'disk') throw new DOMException('Full','QuotaExceededError');
        return original.call(this, chunk);
      };
      async function* frames() {
        let index = 0;
        for await (const frame of control(spec)) {
          if (++index === 3 && fault === 'abort') controller.abort();
          if (fault === 'timing') frame.timestamp++;
          yield frame;
        }
      }
      try { await media.encode(frames(), spec, controller.signal); }
      catch (error) { errors.push(error.name); }
      finally { FileSystemWritableFileStream.prototype.write = original; }
      if (fault === 'disk' && !writes) throw Error('No write attempted');
    }
    const names = [];
    for await (const name of root.keys()) names.push(name);
    return {errors, names, invalid, opaque};
  });
  assert.deepEqual(outcomes.errors, ['AbortError','QuotaExceededError','RangeError']);
  assert.deepEqual(outcomes.names, []);
  assert.equal(outcomes.invalid.supported, false);
  assert.ok(outcomes.invalid.reason);
  assert.equal(outcomes.opaque.supported, false);
  assert.match(outcomes.opaque.reason, /Decoded alpha mismatch/);
});
