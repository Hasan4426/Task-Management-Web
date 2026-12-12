import mongoose from 'mongoose'

const boardInvitationSchema = new mongoose.Schema(
  {
    boardId: { type: mongoose.Schema.Types.ObjectId, required: true },
    email: { type: String, required: true },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, required: true },
    status: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    respondedAt: Date,
  },
  { collection: 'boardInvitations', versionKey: false },
)
export const BoardInvitation = mongoose.model('BoardInvitation', boardInvitationSchema)
