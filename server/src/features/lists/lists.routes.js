import { Router } from 'express' //to handle the req
import { ObjectId } from 'mongodb' // for _id
import { ApiError } from '../../errors.js' //custom error class.
import { parseObjectId, requireBoardMember } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { MAX_LISTS_PER_BOARD, listInput, publicList } from './lists.shared.js'
import { MAX_TITLE_LENGTH } from '../boards/boards.shared.js'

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
  const { db, lists, statuses } = database

  const member = [...requireAuth, requireBoardMember] // ... like unpack in python
  // multiple middleware functions

  // Check whether a status is available for this user and this board
  async function findAvailableStatus(rawStatusId, boardId, userId) {
    // Validate the status ID before converting it to ObjectId
    if (
      typeof rawStatusId !== 'string' ||
      !/^[a-f\d]{24}$/i.test(rawStatusId)
    ) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Choose a valid status.',
        { statusId: 'Choose a valid status.' }
      )
    }

    const statusId = new ObjectId(rawStatusId)
    const ownerId = new ObjectId(userId)

    // Status must either be a built-in system status or belong to this user
    const status = await statuses.findOne({
      _id: statusId,
      $or: [
        { scope: 'system' },
        { scope: 'user', userId: ownerId }
      ]
    })

    if (!status) {
      throw new ApiError(
        400,
        'INVALID_STATUS',
        'This status does not exist or is not available to you.'
      )
    }

    // A status can only be assigned to one list on the same board
    const alreadyAssigned = await lists.findOne({
      boardId,
      statusId
    })

    if (alreadyAssigned) {
      throw new ApiError(
        409,
        'STATUS_ALREADY_ASSIGNED',
        'This status is already assigned to another list on this board.'
      )
    }

    return status
  }


  // 1. CREATE LIST
  router.post('/', member, requireJson, readJson, async (req, res) => {
    const { title, statusId } = listInput(req.body) //validate title and statusId

    const boardId = req.board._id //equivalent to ObjectId(req.params.id)

    // Make sure the selected status is available
    const status = await findAvailableStatus(
      statusId,
      boardId,
      req.user.id
    )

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
      statusId: status._id, //each list is connected to exactly one status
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
      new Set(listIds).size !== listIds.length //set counts unique elements only (check duplicates)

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


  // 4. UPDATE LIST LIMITS
  router.patch('/:listId/limits', member, requireJson, readJson, async (req, res) => {
    const boardId = req.board._id
    const listId = parseObjectId(req.params.listId, listNotFound())
    const { minLimit, maxLimit } = req.body

    function validLimit(value) {
      return value === null ||
        (Number.isInteger(value) && value >= 0)
    }

    if (
      !req.body ||
      typeof req.body !== 'object' ||
      Array.isArray(req.body) ||
      !Object.hasOwn(req.body, 'minLimit') || //object.hasOwn checks if the object has the property directly, not inherited
      !Object.hasOwn(req.body, 'maxLimit') || //checking for the presence of the properties in the request body
      !validLimit(minLimit) ||
      !validLimit(maxLimit)
    ) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Minimum and maximum limits must be non-negative integers or null.'
      )
    }

    if (
      minLimit !== null &&
      maxLimit !== null &&
      minLimit > maxLimit
    ) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Minimum limit cannot be greater than maximum limit.'
      )
    }

    const updatedList = await lists.findOneAndUpdate(
      { _id: listId, boardId }, //find list by id and boardId to ensure it belongs to the correct board
      {
        $set: {
          minLimit,
          maxLimit,
          updatedAt: new Date(),
        },
      },
      { returnDocument: 'after' }
    )

    if (!updatedList) {
      throw listNotFound()
    }

    res.json({ list: publicList(updatedList) })
  })


  // 5. RENAME LIST
  router.patch('/:listId', member, requireJson, readJson, async (req, res) => {
    // We only need to validate the title here, not statusId
    const title = typeof req.body?.title === 'string'
      ? req.body.title.trim()
      : ''

    if (!title || [...title].length > MAX_TITLE_LENGTH) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Check the submitted fields.',
        {
          title: `Enter a list title of 1 to ${MAX_TITLE_LENGTH} characters.`
        }
      )
    }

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


  // 6. DELETE LIST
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
    } else { //user chose another list
      const targetId = parseObjectId(
        targetListId,
        invalidTarget('Choose another list on this board.')
      )

      if (targetId.equals(listId)) { //not the old one
        throw invalidTarget('Choose a different list to move the cards to.')
      }

      const targetList = await lists.findOne( //Make sure the destination list exists on this board
        { _id: targetId, boardId },
        { projection: { _id: 1, statusId: 1 } }
      )

      if (!targetList) {
        throw invalidTarget('Choose another list on this board.')
      }

      // Move every card to the destination list AND update its status
      await cards.updateMany(
        { boardId, listId }, //Find every card belonging to this board and the list we're deleting
        {
          $set: {
            listId: targetId,
            statusId: targetList.statusId,
            updatedAt: new Date()
          }
        }
      )
    }

    // Delete the list only. Its status remains in the statuses collection.
    await lists.deleteOne({ _id: listId, boardId })

    res.status(204).end()
  })

  return router
}