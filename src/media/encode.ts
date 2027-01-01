import { BlobSource, EncodedAudioPacketSource, EncodedPacketSink, Input, MP4, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, StreamTarget, WebMOutputFormat } from 'mediabunny';
import { alphaPlane } from './alpha';

export type Frame = { rgba: Uint8Array<ArrayBuffer> | Uint8ClampedArray<ArrayBuffer>; timestamp: number };
export type VideoSpec = { width: number; height: number; fps: number } & (
  { kind: 'A' | 'B'; alpha: false } | { kind: 'C'; alpha: true }
);

async function configuration(spec: VideoSpec): Promise<VideoEncoderConfig> {
  const { width, height, fps, alpha, kind } = spec;
  if (!['A','B','C'].includes(kind) || (kind === 'C') !== alpha ||
      !Number.isInteger(width) || !Number.isInteger(height) || width % 2 || height % 2 ||
      width < 2 || height < 2 || width * height > 3840 * 2160 ||
      !Number.isInteger(fps) || fps < 1 || fps > 30) {
    throw new RangeError('Invalid video kind, alpha, dimensions or frame rate');
  }
  if (!globalThis.VideoEncoder || !navigator.storage?.getDirectory) {
    throw new DOMException('WebCodecs and private file storage are required', 'NotSupportedError');
  }
  const uhd = width * height > 1920 * 1080;
  const config: VideoEncoderConfig = {
    codec: alpha ? (uhd ? 'vp09.00.51.08' : 'vp09.00.41.08') : (uhd ? 'avc1.420034' : 'avc1.42002a'),
    width, height, framerate: fps, bitrate: uhd ? 32000000 : 10000000, latencyMode: 'quality'
  };
  if (!(await VideoEncoder.isConfigSupported(config)).supported) {
    throw new DOMException('Unsupported ' + config.codec + ' at ' + width + 'x' + height, 'NotSupportedError');
  }
  return config;
}

type Packet = { chunk: EncodedVideoChunk; metadata?: EncodedVideoChunkMetadata };

async function mux(frames: AsyncIterable<Frame>, spec: VideoSpec, config: VideoEncoderConfig,
                   signal: AbortSignal, file: FileSystemWritableFileStream, soundtrack?:Blob) {
  const { alpha, width, height, fps } = spec;
  const source = new EncodedVideoPacketSource(alpha ? 'vp9' : 'avc');
  const output = new Output({
    format: alpha ? new WebMOutputFormat() : new Mp4OutputFormat({fastStart: false}),
    target: new StreamTarget(new WritableStream({ write: chunk => file.write(chunk) }))
  });
  output.addVideoTrack(source, { frameRate: fps, canBeTransparent: alpha });
  const audio=soundtrack?new EncodedAudioPacketSource('aac'):null;
  const input=soundtrack?new Input({formats:[MP4],source:new BlobSource(soundtrack)}):null;
  if(audio)output.addAudioTrack(audio);
  const colors: Packet[] = [];
  const masks: Packet[] = [];
  let failure: DOMException | undefined;
  const createEncoder = (queue: Packet[]) => new VideoEncoder({
    output: (chunk, metadata) => queue.push({chunk, metadata}),
    error: error => { failure = error; }
  });
  const color = createEncoder(colors);
  const mask = alpha ? createEncoder(masks) : undefined;
  let pending = 0;
  async function drain() {
    await Promise.all([color.flush(), mask?.flush()]);
    if (failure) throw failure;
    if (colors.length !== pending || (mask && masks.length !== pending)) throw Error('Missing video frame');
    for (const {chunk, metadata} of colors) {
      signal.throwIfAborted();
      let sideData;
      if (mask) {
        const paired = masks.find(item => item.chunk.timestamp === chunk.timestamp)?.chunk;
        if (!paired || (chunk.type === 'key' && paired.type !== 'key')) throw Error('Unpaired alpha frame');
        const data = new Uint8Array(paired.byteLength);
        paired.copyTo(data);
        sideData = { alpha: data };
      }
      await source.add(EncodedPacket.fromEncodedChunk(chunk, sideData), metadata);
    }
    colors.length = masks.length = pending = 0;
  }
  try {
    color.configure(config);
    mask?.configure(config);
    const track=await input?.getPrimaryAudioTrack();
    const decoderConfig=await track?.getDecoderConfig();
    if(audio&&(!track||!decoderConfig))throw Error('mediaDecode');
    const packets=track?new EncodedPacketSink(track).packets():null;
    let next=await packets?.next();
    await output.start();
    let index = 0;
    const time = (i: number) => Math.round(i * 1e6 / fps);
    for await (const frame of frames) {
      signal.throwIfAborted();
      const timestamp = time(index);
      while(next&&!next.done&&next.value.timestamp<(index+1)/fps){
        if(next.value.timestamp>=0)await audio!.add(next.value,{decoderConfig:decoderConfig!});
        next=await packets!.next();
      }
      if (frame.timestamp !== timestamp || frame.rgba.byteLength !== width * height * 4) {
        throw new RangeError('Unexpected timestamp or RGBA size at frame ' + index);
      }
      const init = { codedWidth: width, codedHeight: height, timestamp, duration: time(index + 1) - timestamp };
      const options = { keyFrame: index % (fps * 2) === 0 };
      const image = new VideoFrame(frame.rgba, { ...init, format: 'RGBX' });
      try { color.encode(image, options); } finally { image.close(); }
      if (mask) {
        const plane = new VideoFrame(alphaPlane(frame, spec), { ...init, format: 'I420' });
        try { mask.encode(plane, options); } finally { plane.close(); }
      }
      index++;
      if (++pending === 2) await drain();
    }
    signal.throwIfAborted();
    if (!index) throw new RangeError('No video frames');
    if (pending) await drain();
    audio?.close();
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => {});
    throw failure ?? error;
  } finally {
    input?.dispose();
    if (color.state !== 'closed') color.close();
    if (mask && mask.state !== 'closed') mask.close();
  }
}

export async function encode(frames: AsyncIterable<Frame>, spec: VideoSpec, signal: AbortSignal, soundtrack?:Blob): Promise<File> {
  signal.throwIfAborted();
  const config = await configuration(spec);
  const directory = await navigator.storage.getDirectory();
  const name = 'doidriver-' + crypto.randomUUID() + '.tmp';
  const handle = await directory.getFileHandle(name, { create: true });
  try {
    const file = await handle.createWritable();
    try {
      await mux(frames, spec, config, signal, file, soundtrack);
      signal.throwIfAborted();
      await file.close();
    } catch (error) {
      await file.abort().catch(() => {});
      throw error;
    }
    // Detach the returned Blob from OPFS before unlinking its backing file.
    const snapshot = await handle.getFile();
    const blob = await new Response(snapshot.stream().pipeThrough(new TransformStream(), { signal })).blob();
    signal.throwIfAborted();
    const extension = spec.alpha ? 'webm' : 'mp4';
    return new File([blob], 'DoiDriver-' + spec.kind + '.' + extension, { type: 'video/' + extension });
  } finally {
    await directory.removeEntry(name);
  }
}
