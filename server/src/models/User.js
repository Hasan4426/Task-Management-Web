import mongoose from 'mongoose'

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true },
    passwordHash: { type: String, required() { return !this.googleSubject } },
    googleSubject: String,
    passwordVersion: Number,
    photo: String,
    createdAt: { type: Date, default: Date.now },
  },
  { collection: 'users', versionKey: false },
)
export const User = mongoose.model('User', userSchema)
