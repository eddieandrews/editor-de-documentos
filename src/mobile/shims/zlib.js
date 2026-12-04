import pako from 'pako';
import { Buffer } from 'buffer';
export const inflateSync = (b) => Buffer.from(pako.inflate(b));
export const deflateSync = (b, o) => Buffer.from(pako.deflate(b, o && o.level != null ? { level: o.level } : undefined));
export const inflateRawSync = (b) => Buffer.from(pako.inflateRaw(b));
export const deflateRawSync = (b) => Buffer.from(pako.deflateRaw(b));
export const gunzipSync = (b) => Buffer.from(pako.ungzip(b));
export const gzipSync = (b) => Buffer.from(pako.gzip(b));
export default { inflateSync, deflateSync, inflateRawSync, deflateRawSync, gunzipSync, gzipSync };
