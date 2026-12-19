import { loadConfig } from '../config.js'
import { connectDatabase } from '../database.js'
import { indexAll } from '../rag/indexing.js'

async function run() {
  let database

  try {
    // Load the same configuration used by the main application.
    const config = loadConfig()

    // Initialize MongoDB using the existing database connection.
    database = await connectDatabase(config)

    // Generate and save embeddings for all existing cards.
    await indexAll()

    console.log('Card indexing finished successfully.')
  } catch (error) {
    console.error('Card indexing failed:', error)
    process.exitCode = 1
  } finally {
    // Close both MongoDB connections.
    if (database) {
      await database.close().catch((error) => {
        console.error('Database shutdown failed:', error)
        process.exitCode = 1
      })
    }
  }
}

run()