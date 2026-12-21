let extractorPromise = null

function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = import('@huggingface/transformers')
      .then(({ pipeline }) => pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
        device: 'cpu',
        dtype: 'q8',
        // Keep the model weights stable so existing card vectors remain comparable.
        revision: '751bff37182d3f1213fa05d7196b954e230abad9',
      }))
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