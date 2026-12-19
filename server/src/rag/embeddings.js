import { pipeline } from '@xenova/transformers'

let extractorPromise = null

function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2')
      // do not keep a failed load cached
      .catch((error) => {
        extractorPromise = null
        throw error
      })
  }
  return extractorPromise
}

export async function embedText(text) {
  const extractor = await getExtractor()
  const output = await extractor(text, { pooling: 'mean', normalize: true })
  return Array.from(output.data)
}