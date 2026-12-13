const maxPhotoBytes = 256 * 1024
const maxPhotoDimension = 512
const jpegDataPrefix = 'data:image/jpeg;base64,'
const frameMarkers = new Set([0xc0, 0xc1, 0xc2])

export const profilePhotoBodyLimit = Math.ceil(maxPhotoBytes / 3) * 4 + 1024

function hasBoundedJpegFrame(jpeg) {
  if (jpeg.length < 4 || jpeg.readUInt16BE(0) !== 0xffd8
      || jpeg.readUInt16BE(jpeg.length - 2) !== 0xffd9) return false

  let foundFrame = false
  let offset = 2
  while (offset + 3 < jpeg.length && jpeg[offset] === 0xff) {
    const marker = jpeg[offset + 1]
    const length = jpeg.readUInt16BE(offset + 2)
    const nextOffset = offset + 2 + length
    if (length < 2 || nextOffset >= jpeg.length - 2) return false

    if (frameMarkers.has(marker)) {
      if (foundFrame || length < 8) return false
      const height = jpeg.readUInt16BE(offset + 5)
      const width = jpeg.readUInt16BE(offset + 7)
      if (height < 1 || width < 1 || height > maxPhotoDimension || width > maxPhotoDimension) return false
      foundFrame = true
    }
    if (marker === 0xda) return foundFrame
    offset = nextOffset
  }
  return false
}

export function isProfilePhoto(photo) {
  if (typeof photo !== 'string' || !photo.startsWith(jpegDataPrefix)) return false
  const encoded = photo.slice(jpegDataPrefix.length)
  const jpeg = Buffer.from(encoded, 'base64')
  return jpeg.length <= maxPhotoBytes && jpeg.toString('base64') === encoded && hasBoundedJpegFrame(jpeg)
}
