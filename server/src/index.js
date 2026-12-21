import { createServer } from 'node:http'
import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { clientDist, createApp } from './app.js'
import { loadConfig } from './config.js'
import { connectDatabase } from './database.js'
import { logFailure } from './errors.js'
import { registerRoutes } from './routes.js'
import { createRealtime } from './realtime.js'




async function start() {
  let config
  
  try {
    config = loadConfig()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
    return
  }

  if (config.serveClient) {
    await access(join(clientDist, 'index.html')).catch(() => {
      throw new Error('The frontend build is missing. Run npm run build --prefix client before starting the server.')
    })
  }
  const database = await connectDatabase(config)
  try {
    const app = createApp({ config, database, registerRoutes })
    const server = createServer(app)
    server.requestTimeout = 15000
    server.headersTimeout = 10000
    // Socket.IO shares the HTTP server; routes reach it through app.locals.realtime.
    app.locals.realtime = createRealtime({ server, config, loadSession: app.locals.loadSession })
    let stopping = false

    async function shutdown(exitCode) {
      if (stopping) return
      stopping = true
      app.locals.realtime.disconnectAll() // open sockets would otherwise keep the server from closing
      const deadline = setTimeout(() => server.closeAllConnections(), 10000)
      deadline.unref()
      await new Promise((resolve) => server.close(resolve))
      clearTimeout(deadline)
      try {
        await database.close()
      } catch (error) {
        logFailure(console, 'shutdown_failed', error)
        exitCode = 1
      }
      process.exitCode = exitCode
    }

    server.on('error', (error) => {
      logFailure(console, 'server_failed', error)
      void shutdown(1)
    })
    process.once('SIGINT', () => { void shutdown(0) })
    process.once('SIGTERM', () => { void shutdown(0) })
    server.listen(config.port, config.host, () => {
      console.info({ event: 'server_listening', host: config.host, port: config.port })
    })
  } catch (error) {
    await database.close().catch(() => {})
    throw error
  }
}
// start().catch((err) => {
//   console.error('FULL STARTUP ERROR:')
//   console.error(err.stack || err)
//   logFailure(err, 'startup_failed')
// })
start().catch((error) => {
  logFailure(console, 'startup_failed', error)
  process.exitCode = 1
})
