import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

const labelSchema = new mongoose.Schema(
    {
        boardId: {type: ObjectId,required: true},
        name: {type: String,required: true},
        color: {type: String, required: true}
    },
    {
        collection: 'labels',timestamps: true,
    }
)

export const Label = mongoose.model('Label', labelSchema)