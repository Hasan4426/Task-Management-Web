import { boardWrite } from '../agile/history.js'
import { Router } from 'express' 
import { ObjectId } from 'mongodb' // 
import { Status } from '../../models/Status.js'
import { Card } from '../../models/Card.js'
import { ApiError } from '../../errors.js' 
import { parseObjectId, requireBoardMember } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { MAX_LISTS_PER_BOARD, listInput, publicList } from './lists.shared.js'
import { MAX_TITLE_LENGTH, requireObject, normalizeTransition } from '../boards/boards.shared.js'
import { List } from '../../models/List.js' // Mongoose model
import { realtimeOf } from '../../realtime.js'
import { recordActivity } from '../boards/activity.js'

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
  
  const member = [...requireAuth, requireBoardMember]

  // Check whether a status is available for this user and this board
  async function findAvailableStatus(rawStatusId, boardId, userId) {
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

    // Board members can see statuses already used on this board, but each status
    // can be assigned only once. Unassigned private statuses belong to the caller.
    const alreadyAssigned = await List.exists({ boardId, statusId })

    if (alreadyAssigned) {
      throw new ApiError(
        409,
        'STATUS_ALREADY_ASSIGNED',
        'This status is already assigned to another list on this board.'
      )
    }

    const status = await Status.findOne({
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

    return status
  }


  // 1. CREATE LIST
  router.post('/', member, requireJson, readJson, async (req, res) => {
    const { title, statusId } = listInput(req.body) //validate title and statusId

    const boardId = req.board._id

    // Make sure the selected status is available
    const status = await findAvailableStatus(
      statusId,
      boardId,
      req.user.id
    )

    const count = await List.countDocuments({ boardId })

    if (count >= MAX_LISTS_PER_BOARD) {
      throw new ApiError(
        409,
        'LIST_LIMIT_REACHED',
        `A board can have at most ${MAX_LISTS_PER_BOARD} lists.`
      )
    }

    // last list of this board (highest position)
    const lastList = await List.findOne({ boardId })
      .sort({ position: -1 })
      .lean()

    // createdAt and updatedAt are added automatically (timestamps: true)
    const newList = await List.create({
      boardId,
      title,
      statusId: status._id, //each list is connected to exactly one status
      position: lastList ? lastList.position + 1 : 0
    })

    const createdList = publicList(newList.toObject())

    // Notify everyone viewing this board.
    realtimeOf(req)?.toBoard(
      boardId,
      'list:created',
      createdList
    )

    await recordActivity(req, boardId, 'list.created', { title })

    res.status(201).json({ list: createdList })
  })


  // 2. GET ALL LISTS
  router.get('/', member, async (req, res) => {
    const boardId = req.board._id

    const foundLists = await List.find({ boardId })
      .sort({ position: 1, _id: 1 }) //id if position is same accidentally
      .lean() // plain objects, same as before

    res.json({ lists: foundLists.map(publicList) })
  })


  // 3. REORDER LISTS
  router.patch('/reorder', member, requireJson, readJson, async (req, res) => {
    const { listIds } = req.body
    const invalidIds =
      !Array.isArray(listIds) ||
      listIds.length > MAX_LISTS_PER_BOARD ||
      listIds.some(id => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) ||
      new Set(listIds).size !== listIds.length //check duplicates

    if (invalidIds) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Send a valid ordered list of list IDs.')
    }
    const boardId = req.board._id
    const existingLists = await List.find({ boardId }).lean()
    const sameLists =
      existingLists.length === listIds.length &&
      existingLists.every(list => listIds.includes(list._id.toHexString()))

    // ensure the lists in the request match the existing lists on the board
    if (!sameLists) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'The submitted lists do not match this board.')
    }

    // Mongoose casts the string id to ObjectId and adds $set and updatedAt for us
    await Promise.all(
      listIds.map((id, position) =>
        List.updateOne({ _id: id, boardId }, { position })
      )
    )
    const updatedLists = await List.find({ boardId }).sort({ position: 1, _id: 1 }).lean()

    const publicLists = updatedLists.map(publicList)

    // Notify everyone viewing this board.
    realtimeOf(req)?.toBoard(
      boardId,
      'list:reordered',
      publicLists
    )

    res.json({ lists: publicLists })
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
      !Object.hasOwn(req.body, 'minLimit') ||
      !Object.hasOwn(req.body, 'maxLimit') ||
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

    const updatedList = await List.findOneAndUpdate(
      { _id: listId, boardId }, //find list by id and boardId to ensure it belongs to the correct board
      { minLimit, maxLimit },
      { returnDocument: 'after' } //return updated not old
    ).lean()

    if (!updatedList) {
      throw listNotFound()
    }

    const publicUpdatedList = publicList(updatedList)

    // Notify everyone viewing this board.
    realtimeOf(req)?.toBoard(
      boardId,
      'list:updated',
      publicUpdatedList
    )

    res.json({ list: publicUpdatedList })
  })


  // 5. RENAME LIST
  router.patch('/:listId', member, requireJson, readJson, async (req, res) => {
    requireObject(req.body, ['title'])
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
    const listId = parseObjectId(req.params.listId, listNotFound())

    const previousList = await List.findOneAndUpdate(
      { _id: listId, boardId },
      { title },
      { returnDocument: 'before' }
    ).lean()
    const updatedList = previousList && await List.findOne({ _id: listId, boardId }).lean()

    if (!updatedList) {
      throw listNotFound()
    }

    if (previousList.title !== title) {
      await recordActivity(req, boardId, 'list.renamed', { from: previousList.title, to: title })
    }

    const publicUpdatedList = publicList(updatedList)

    // Notify everyone viewing this board.
    realtimeOf(req)?.toBoard(
      boardId,
      'list:updated',
      publicUpdatedList
    )

    res.json({ list: publicList(updatedList) })
  })


  // 6. DELETE LIST
  router.delete('/:listId', member, async (req, res) => {
    const deleted = await boardWrite(req, async () => {
      const boardId = req.board._id
      const listId = parseObjectId(req.params.listId, listNotFound())

      const existingList = await List.findOne({ _id: listId, boardId }).select('title').lean()

      if (!existingList) {
        throw listNotFound()
      }

      const targetListId = req.query.moveCardsTo

      if (targetListId === undefined) { //user didn't choose another list
        const hasCards = await Card.exists({ boardId, listId })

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

        //Make sure the destination list exists on this board
        const targetList = await List.findOne({ _id: targetId, boardId })
          .select('statusId')
          .lean()

        if (!targetList) {
          throw invalidTarget('Choose another list on this board.')
        }

        if (req.board.workflowEnabled) {
          const sources = await Card.distinct('statusId', { boardId, listId })
          const target = String(targetList.statusId)
          const rules = (req.board.workflowTransitions ?? []).map(normalizeTransition).filter(Boolean)
          for (const source of sources.map(String)) {
            if (source !== target && !rules.some(rule => rule.toStatusId === target &&
              (rule.fromStatusIds.includes('any') || rule.fromStatusIds.includes(source)))) {
              throw new ApiError(403, 'WORKFLOW_TRANSITION_NOT_ALLOWED', 'Workflow prevents this bulk move.')
            }
          }
        }

        // Move every card to the destination list AND update its status
        await Card.updateMany(
          { boardId, listId },
          {
            $set: {
              listId: targetId,
              statusId: targetList.statusId,
              listEnteredAt: new Date(),
              updatedAt: new Date()
            }
          }
        )
      }

      // Delete the list only. Its status remains in the statuses collection.
      await List.deleteOne({ _id: listId, boardId })
      return { boardId, listId, targetListId, title: existingList.title }
    })

    // Notify everyone viewing this board after the transaction commits.
    realtimeOf(req)?.toBoard(
      deleted.boardId,
      'list:deleted',
      {
        listId: deleted.listId.toHexString(),
        movedCardsTo: deleted.targetListId ?? null
      }
    )

    await recordActivity(req, deleted.boardId, 'list.deleted', { title: deleted.title })

    res.status(204).end()
  })

  return router
}
