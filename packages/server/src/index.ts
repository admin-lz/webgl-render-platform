import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import { apiRouter } from './routes/api.js'
import { attachAgentWebSocket } from './ws/agentSocket.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// Load monorepo root .env even when cwd is packages/server
dotenv.config({ path: path.resolve(__dirname, '../../../.env') })

const app = express()
const port = Number(process.env.PORT || 8787)
const host = process.env.HOST || '0.0.0.0'

app.use(cors())
app.use(express.json({ limit: '4mb' }))
app.use('/api', apiRouter)

const webDist = path.resolve(__dirname, '../../web/dist')
app.use(express.static(webDist))
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next()
  res.sendFile(path.join(webDist, 'index.html'), (err) => {
    if (err) next()
  })
})

const server = app.listen(port, host, () => {
  console.log(`[prp-server] http://localhost:${port}`)
  console.log(`[prp-server] agent WS  ws://localhost:${port}/ws/agent`)
  console.log(`[prp-server] agent SSE POST /api/agent/generate (legacy)`)
})

attachAgentWebSocket(server)
