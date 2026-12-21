import mongoose from 'mongoose'
const boardSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    background: String,
    workflowEnabled: { type: Boolean, default: false },
    workflowTransitions: { type: [mongoose.Schema.Types.Mixed], default: [] },
    ownerId: { type: mongoose.Schema.Types.ObjectId, required: true },
    agileRevision: Number,
    cardCounter: Number,
    key: String,
    archivedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { collection: 'boards', versionKey: false, minimize: false },
)
export const Board = mongoose.model('Board', boardSchema)
