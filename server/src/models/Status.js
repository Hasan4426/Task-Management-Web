import mongoose from 'mongoose'

const statusSchema = new mongoose.Schema(
  {
    key: String,
    name: { type: String, required: true },
    normalizedName: String,
    category: String,
    scope: { type: String, required: true },
    userId: mongoose.Schema.Types.ObjectId,
    createdAt: { type: Date, default: Date.now },
    updatedAt: Date,
  },
  { collection: 'statuses', versionKey: false },
)
export const Status = mongoose.model('Status', statusSchema)
