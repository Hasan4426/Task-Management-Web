import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types
const cardSchema = new mongoose.Schema(
  {
    key: String,
    title: { type: String, required: true },
    description: { type: String, default: '' },
    boardId: { type: ObjectId, required: true },
    listId: { type: ObjectId, required: true },
    statusId: ObjectId,
    type: { type: String, default: 'task' },
    priority: { type: String, default: 'medium' },
    dueDate: { type: Date, default: null },
    parentId: { type: ObjectId, default: null },
    rank: { type: Number, default: 0 },
    assigneeIds: [ObjectId],
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { collection: 'cards', versionKey: false },
)
export const Card = mongoose.model('Card', cardSchema)
