import { controlFrame, verifyControl } from './alpha';
import { encode, type VideoSpec } from './encode';

export type Capability = { supported: true; type: string } | { supported: false; reason: string };

export async function probe(spec: VideoSpec): Promise<Capability> {
  try {
    const file = await encode(controlFrame(spec), spec, new AbortController().signal);
    await verifyControl(file, spec);
    return { supported: true, type: file.type };
  } catch (error) {
    return { supported: false, reason: error instanceof Error ? error.name + ': ' + error.message : String(error) };
  }
}
