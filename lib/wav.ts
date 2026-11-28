// Turns decoded audio into a mono 16-bit WAV file. Browsers record in different
// formats (WebM in Chrome, MP4 in Safari), so in-app recordings are converted to
// WAV, which the analyzer and the upload checks already accept.
export function encodeWav(buffer: AudioBuffer): Blob {
  const { numberOfChannels, sampleRate, length } = buffer

  // Average the channels into one, since the analyzer works on mono audio.
  const mono = new Float32Array(length)
  for (let channel = 0; channel < numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel)
    for (let i = 0; i < length; i++) mono[i] += data[i] / numberOfChannels
  }

  const bytesPerSample = 2
  const dataSize = length * bytesPerSample
  const bytes = new ArrayBuffer(44 + dataSize)
  const view = new DataView(bytes)
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }

  // The 44-byte WAV header: file size, format (PCM, 1 channel, 16-bit) and data size.
  writeText(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * bytesPerSample, true)
  view.setUint16(32, bytesPerSample, true)
  view.setUint16(34, 16, true)
  writeText(36, 'data')
  view.setUint32(40, dataSize, true)

  // Samples go from -1..1 floats to 16-bit whole numbers.
  for (let i = 0; i < length; i++) {
    const sample = Math.max(-1, Math.min(1, mono[i]))
    view.setInt16(44 + i * bytesPerSample, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
  }
  return new Blob([bytes], { type: 'audio/wav' })
}
