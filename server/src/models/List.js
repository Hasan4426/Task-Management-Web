import mongoose from 'mongoose'

const listSchema = new mongoose.Schema(
  {
    boardId: { type: mongoose.Schema.Types.ObjectId, required: true },
    title: { type: String, required: true },
    statusId: { type: mongoose.Schema.Types.ObjectId }, // old lists may not have it
    position: { type: Number, required: true },
    minLimit: { type: Number, default: null },
    maxLimit: { type: Number, default: null },
  },
  {
    collection: 'lists', // use the EXISTING collection, do not let Mongoose pick a name
    timestamps: true, // Mongoose fills createdAt and updatedAt by itself
    versionKey: false, // do not add the __v field
  },
)
listSchema.index({ boardId: 1, position: 1 })
export const List = mongoose.model('List', listSchema)