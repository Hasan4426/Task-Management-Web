import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

const chunkSchema = new mongoose.Schema(
  {
    boardId: { type: ObjectId, required: true },
    cardId: { type: ObjectId, required: true },
    kind: { type: String, enum: ['card', 'comment'], required: true },
    sourceId: { type: ObjectId, required: true },
    text: { type: String, required: true },
    embedding: { type: [Number], required: true },
  },
  { collection: 'chunks', versionKey: false, timestamps: true },
)

chunkSchema.index({ boardId: 1, cardId: 1 })
chunkSchema.index({ cardId: 1, kind: 1, sourceId: 1 }, { unique: true })

export const Chunk = mongoose.model('Chunk', chunkSchema)