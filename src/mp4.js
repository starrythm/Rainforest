// mp4.js — a small MP4 writer: one H.264 track and one AAC track, as the
// browser's own encoders hand them over. Index first, then the samples in
// half-second runs of picture and sound.
const u8 = (...a) => new Uint8Array(a);
const str = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const u16 = (v) => u8((v >> 8) & 255, v & 255);
const u32 = (v) => u8((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
const zeros = (n) => new Uint8Array(n);
function cat(...parts) {
  const flat = parts.flat(Infinity);
  let n = 0; for (const p of flat) n += p.length;
  const out = new Uint8Array(n); let o = 0;
  for (const p of flat) { out.set(p, o); o += p.length; }
  return out;
}
const box = (type, ...payload) => { const body = cat(...payload); return cat(u32(body.length + 8), str(type), body); };
const full = (type, version, flags, ...payload) => box(type, u8(version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255), ...payload);
const desc = (tag, payload) => cat(u8(tag), payload.length < 128 ? u8(payload.length) : u8(0x80 | (payload.length >> 7), payload.length & 127), payload);
const MATRIX = cat(u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000));
const CODE = { primaries: { bt709: 1, bt470bg: 5, smpte170m: 6 }, transfer: { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 }, matrix: { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 } };

/**
 * video: { width, height, fps, description (avcC bytes), colorSpace, samples: [{ data: Uint8Array, key: bool }] }
 * audio: { sampleRate, channels, bitrate, description (AudioSpecificConfig) | null, samples: [{ data: Uint8Array }] }   (1024 frames each)
 * returns an array of byte blocks, ready for `new Blob(parts, { type: 'video/mp4' })`
 */
export function writeMp4(video, audio) {
  const vScale = video.fps * 1000, vDelta = 1000, aDelta = 1024;
  const vDur = video.samples.length * vDelta, aDur = audio ? audio.samples.length * aDelta : 0;
  const movieMs = Math.round(Math.max(vDur / vScale, audio ? aDur / audio.sampleRate : 0) * 1000);

  // interleave: half a second of picture, then the sound that goes with it
  const order = [];        // { track: 'v'|'a', first, count }
  const vPer = Math.max(1, Math.round(video.fps / 2));
  let ai = 0;
  for (let vi = 0; vi < video.samples.length; vi += vPer) {
    const n = Math.min(vPer, video.samples.length - vi);
    order.push({ track: 'v', first: vi, count: n });
    if (audio) {
      const until = Math.min(audio.samples.length, Math.ceil(((vi + n) / video.fps) * audio.sampleRate / aDelta));
      if (until > ai) { order.push({ track: 'a', first: ai, count: until - ai }); ai = until; }
    }
  }
  if (audio && ai < audio.samples.length) order.push({ track: 'a', first: ai, count: audio.samples.length - ai });

  const stbl = (entry, samples, delta, chunks, offsets, keys) => {
    const stsc = []; let last = -1;
    chunks.forEach((c, i) => { if (c.count !== last) { stsc.push(u32(i + 1), u32(c.count), u32(1)); last = c.count; } });
    return box('stbl',
      full('stsd', 0, 0, u32(1), entry),
      full('stts', 0, 0, u32(1), u32(samples.length), u32(delta)),
      keys ? full('stss', 0, 0, u32(keys.length), keys.map((k) => u32(k))) : [],
      full('stsc', 0, 0, u32(stsc.length / 3), stsc),
      full('stsz', 0, 0, u32(0), u32(samples.length), samples.map((s) => u32(s.data.length))),
      full('stco', 0, 0, u32(offsets.length), offsets.map((o) => u32(o))));
  };
  const trak = (id, isVideo, scale, dur, handler, name, mediaHeader, table) => box('trak',
    full('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(Math.round((dur / scale) * 1000)), zeros(8), u16(0), u16(0), u16(isVideo ? 0 : 0x0100), u16(0), MATRIX,
      u32(isVideo ? video.width * 65536 : 0), u32(isVideo ? video.height * 65536 : 0)),
    box('mdia',
      full('mdhd', 0, 0, u32(0), u32(0), u32(scale), u32(dur), u16(0x55c4), u16(0)),
      full('hdlr', 0, 0, u32(0), str(handler), zeros(12), str(name), u8(0)),
      box('minf', mediaHeader, box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), table)));

  const cs = video.colorSpace || {};
  const avc1 = box('avc1', zeros(6), u16(1), zeros(16), u16(video.width), u16(video.height), u32(0x00480000), u32(0x00480000), u32(0), u16(1), zeros(32), u16(0x18), u16(0xffff),
    box('avcC', video.description),
    box('colr', str('nclx'), u16(CODE.primaries[cs.primaries] || 1), u16(CODE.transfer[cs.transfer] || 1), u16(CODE.matrix[cs.matrix] ?? 1), u8(cs.fullRange ? 0x80 : 0)));
  const mp4a = audio && box('mp4a', zeros(6), u16(1), zeros(8), u16(audio.channels), u16(16), u32(0), u32((audio.sampleRate * 65536) >>> 0),
    full('esds', 0, 0, desc(3, cat(u16(2), u8(0),
      desc(4, cat(u8(0x40), u8(0x15), u8(0, 0, 0), u32(audio.bitrate), u32(audio.bitrate), desc(5, audio.description || u8(0x11, 0x90)))),
      desc(6, u8(2))))));

  const keys = []; video.samples.forEach((s, i) => { if (s.key) keys.push(i + 1); });
  const vChunks = order.filter((c) => c.track === 'v'), aChunks = order.filter((c) => c.track === 'a');
  const build = (vOff, aOff) => box('moov',
    full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieMs), u32(0x10000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(audio ? 3 : 2)),
    trak(1, true, vScale, vDur, 'vide', 'VideoHandler', full('vmhd', 0, 1, zeros(8)), stbl(avc1, video.samples, vDelta, vChunks, vOff, keys)),
    audio ? trak(2, false, audio.sampleRate, aDur, 'soun', 'SoundHandler', full('smhd', 0, 0, zeros(4)), stbl(mp4a, audio.samples, aDelta, aChunks, aOff, null)) : []);

  const ftyp = box('ftyp', str('isom'), u32(0x200), str('isom'), str('iso2'), str('avc1'), str('mp41'));
  const probe = build(vChunks.map(() => 0), aChunks.map(() => 0));
  let pos = ftyp.length + probe.length + 8;
  const vOff = [], aOff = [], body = [];
  for (const c of order) {
    (c.track === 'v' ? vOff : aOff).push(pos);
    const src = c.track === 'v' ? video.samples : audio.samples;
    for (let i = c.first; i < c.first + c.count; i++) { body.push(src[i].data); pos += src[i].data.length; }
  }
  const moov = build(vOff, aOff);
  const mdatLen = pos - ftyp.length - moov.length;
  return [ftyp, moov, cat(u32(mdatLen), str('mdat')), ...body];
}
