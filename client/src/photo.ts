const LONGEST_SIDE = 800
const MAX_BYTES = 1_000_000
const UNREADABLE = 'That picture could not be read. Try another photo.'

/** The browser's own decoder, turned the way the camera says. An <img> reads what the first cannot. */
async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    const url = URL.createObjectURL(file)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      return image
    } catch {
      throw new Error(UNREADABLE)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

/** A JPEG with its longest side at most 800 px, under 1 MB. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const picture = await decode(file)
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  const context = canvas.getContext('2d')!
  // JPEG has no transparency, so clear parts become white rather than black.
  context.fillStyle = '#FFFFFF'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(picture, 0, 0, canvas.width, canvas.height)

  for (let quality = 0.85; quality > 0.2; quality -= 0.15) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality))
    if (blob && blob.size < MAX_BYTES) return blob
  }
  throw new Error(UNREADABLE)
}
