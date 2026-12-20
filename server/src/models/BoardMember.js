import mongoose from 'mongoose'

const boardMemberSchema = new mongoose.Schema(
  {
    boardId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId,ref:'User', required: true },
    role: { type: String, required: true },
    starred: Boolean,
    joinedAt: { type: Date, default: Date.now },
  },
  { collection: 'boardMembers', versionKey: false },
)
export const BoardMember = mongoose.model('BoardMember', boardMemberSchema)
