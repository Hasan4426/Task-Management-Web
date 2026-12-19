import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types
const cardSchema = new mongoose.Schema(
  {
    storyPoints: { type: Number, default: null, enum: [0, 1, 2, 3, 5, 8, 13, 21, null] },
    key: String,
    title: { type: String, required: true },
    description: { type: String, default: '' },
    boardId: { type: ObjectId, required: true },
    listId: { type: ObjectId, required: true },
    listEnteredAt: {type: Date,default: Date.now}, //by Malak
    statusId: ObjectId,
    type: {
    type: String, enum: ['task', 'story', 'subtask','bug'],default: 'task'},
    priority: {type: String, enum: ['low', 'medium', 'high'],default: 'medium'},
    dueDate: { type: Date, default: null },
    parentId: { type: ObjectId, default: null },
    rank: { type: Number, default: 0 },
    assigneeId: [ObjectId],
  },
  { collection: 'cards', versionKey: false },
  { timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' } }
)
export const Card = mongoose.model('Card', cardSchema)
