import mongoose from 'mongoose'

const { ObjectId, Mixed } = mongoose.Schema.Types

const activitySchema = new mongoose.Schema(
  {
    boardId: { type: ObjectId, required: true },
    actorId: { type: ObjectId, required: true },
    action: { type: String, required: true },
    details: { type: Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: 'activities', versionKey: false, minimize: false },
)
export const Activity = mongoose.model('Activity', activitySchema)
