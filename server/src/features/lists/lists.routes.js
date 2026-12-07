import { Router } from 'express' //to handle the req
import { ObjectId } from 'mongodb' // for _id
import { ApiError } from '../../errors.js' //custom error class.
import { parseObjectId, requireBoardMember } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { MAX_LISTS_PER_BOARD, listInput, publicList } from './lists.shared.js'

function listNotFound() { //for reusability
  return new ApiError(404, 'LIST_NOT_FOUND', 'This list does not exist on this board.')
}

function invalidTarget(message) {
  return new ApiError(
    400,
    'VALIDATION_ERROR',
    'Check the submitted fields.',
    { moveCardsTo: message }
  )
}
// Main router
export function createListsRouter({ database, requireAuth }) {
  const router = Router({ mergeParams: true }) //merge because we need boardId from parent route
  const { db, lists } = database
  const member = [...requireAuth, requireBoardMember] // ... like unpack in python
  // multiple midddleware functions

  router.post('/', member, requireJson, readJson, async (req, res) => {
    const { title } = listInput(req.body) //validate the title(string with trim, length check)
    const boardId = req.board._id //equivelant to ObjectId(req.params.id)
    const count = await lists.countDocuments({ boardId })
    if (count >= MAX_LISTS_PER_BOARD) {
      throw new ApiError(
        409,
        'LIST_LIMIT_REACHED',
        `A board can have at most ${MAX_LISTS_PER_BOARD} lists.`
      )
    }
    const [lastList] = await lists //db query
      .find({ boardId }) //all lists of this board
      .sort({ position: -1 }) //descending 
      .limit(1) //return 1 list
      .toArray() //convert to js array
    const now = new Date()
    const newList = {
      _id: new ObjectId(),
      boardId,
      title,
      position: lastList ? lastList.position + 1 : 0,
      createdAt: now,
      updatedAt: now
    }
    await lists.insertOne(newList)
    res.status(201).json({ list: publicList(newList) })
  })

  // 2. GET ALL LISTS
  router.get('/', member, async (req, res) => {
    const boardId = req.board._id
    const foundLists = await lists
      .find({ boardId })
      .sort({ position: 1, _id: 1 }) //id if position is same accidentally
      .toArray()
    res.json({ lists: foundLists.map(publicList) })
    // map applies function to every element, convert mongo document to public format for the frontend
  })

  // 3. REORDER LISTS
  router.patch('/reorder', member, requireJson, readJson, async (req, res) => {
    const { listIds } = req.body
    const invalidIds =
      !Array.isArray(listIds) ||
      listIds.length > MAX_LISTS_PER_BOARD ||
      listIds.some(id => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) ||
       //ID must be 24 character hexadecimal string
       //some returns true if at least one element satisfies the condition
      new Set(listIds).size !== listIds.length //set counts unique elemnts only (check duplicates)
    if (invalidIds) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Send a valid ordered list of list IDs.')
    }
    const boardId = req.board._id
    const existingLists = await lists.find({ boardId }).toArray()
    const sameLists =
      existingLists.length === listIds.length &&
      existingLists.every(list => listIds.includes(list._id.toHexString()))
// ensure the lists in the request match the existing lists on the board
    if (!sameLists) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'The submitted lists do not match this board.')
    }
    const now = new Date()
    await Promise.all( //array of promises
      listIds.map((id, position) =>
        lists.updateOne(
          { _id: new ObjectId(id), boardId },
          { $set: { position, updatedAt: now } }
        )
      )
    )
    const updatedLists = await lists
      .find({ boardId })
      .sort({ position: 1 })
      .toArray()
    res.json({ lists: updatedLists.map(publicList) })
  })

  // 4. RENAME LIST
  router.patch('/:listId', member, requireJson, readJson, async (req, res) => {
    const { title } = listInput(req.body)
    const boardId = req.board._id
    const listId = parseObjectId(req.params.listId, listNotFound()) //parse to convert string to objectid
    const updatedList = await lists.findOneAndUpdate(
      { _id: listId, boardId },
      { $set: { title, updatedAt: new Date() } }, 
      { returnDocument: 'after' } //return updated not old
    )
    if (!updatedList) {
      throw listNotFound()
    }
    res.json({ list: publicList(updatedList) })
  })

  // 5. DELETE LIST
  router.delete('/:listId', member, async (req, res) => {
    const boardId = req.board._id
    const listId = parseObjectId(req.params.listId, listNotFound())
    const existingList = await lists.findOne(
      { _id: listId, boardId },
      { projection: { _id: 1 } }
    )
    if (!existingList) {
      throw listNotFound()
    }
    const cards = db.collection('cards')
    const targetListId = req.query.moveCardsTo
    if (targetListId === undefined) { //user didn't choose another list
      const hasCards = await cards.findOne(
        { boardId, listId },
        { projection: { _id: 1 } }
      ) 
      if (hasCards) {
        throw new ApiError(
          409,
          'LIST_NOT_EMPTY',
          'This list still has cards. Choose another list to move them to.'
        )
      }
    } else { //user choose
      const targetId = parseObjectId(
        targetListId,
        invalidTarget('Choose another list on this board.')
      )
      if (targetId.equals(listId)) {//not the old one
        throw invalidTarget('Choose a different list to move the cards to.')
      }
      const targetList = await lists.findOne( //Make sure the destination list exists on this board
        { _id: targetId, boardId },
        { projection: { _id: 1 } }
      )
      if (!targetList) {
        throw invalidTarget('Choose another list on this board.')
      }
      await cards.updateMany(
        { boardId, listId }, //Find every card belonging to this board and the list we're deleting
        { $set: { listId: targetId } }
      )
    }
    await lists.deleteOne({ _id: listId, boardId })
    res.status(204).end()
  })
  return router
}