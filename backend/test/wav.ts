/** A real (silent) WAV of `seconds`: 8 kHz, mono, 8-bit, so one second is 8,000 bytes. */
export function wav(seconds: number): Buffer {
  const data = Math.round(8000 * seconds);
  const b = Buffer.alloc(44 + data, 128);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(36 + data, 4);
  b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36, 'latin1');
  b.writeUInt32LE(data, 40);
  return b;
}
