import Estimate from '../agile/Estimate.jsx'
import { useCards } from './CardsContext.jsx'
import CardComments from './CardComments.jsx'
import AssigneeMenu from './AssigneeMenu.jsx'
import { useState } from 'react'
import { CARD_TYPES} from './TypeIcon.jsx'
import TypeIcon from './TypeIcon.jsx'


export default function CardDetails({ card, statuses = [], onClose }) {
  const status = statuses.find((s) => s.id === card.statusId)
  const { changeCard, labels, addLabel } = useCards()
  const [title, setTitle] = useState(card.title)
  const [description, setDescription] = useState(card.description || '')
  const [labelName, setLabelName] = useState('')
  if (card.dueDate< card.created ){

  }

  function save() {
  if (!title.trim()) 
    return                      // your route refuses empty titles
  changeCard(card.id, { title, description })    // the same function everything else uses
  //onClose()
 }
 function toggleLabel(labelId) {
  const currentLabels = card.labelIds || []

  let newLabels

  if (currentLabels.includes(labelId)) {
    // Remove the label if it is already assigned
    newLabels = currentLabels.filter((id) => id !== labelId)
  } else {
    // Add the label
    newLabels = [...currentLabels, labelId]
  }

  changeCard(card.id, { labelIds: newLabels })
}

 async function handleCreateLabel() {
  if (!labelName.trim()) return

  await addLabel(labelName.trim())
  setLabelName('')
 }

  return (
    <div className="tm-modal" onClick={onClose}>
      <div className="tm-modal__box" onClick={(e) => e.stopPropagation()}>

        <div className="tm-modal__header">
          <span>{card.key}</span>   <span><TypeIcon type={card.type} /> {card.key}</span>
          <button type="button" onClick={onClose}>✕</button>
        </div>

        <div className="tm-modal__body">
          <div className="tm-modal__main">
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea
              placeholder="Add a description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <button type="button" onClick={save}>Save</button>
            <CardComments card={card}/>
          </div>

          <div className="tm-modal__side">
            <Estimate card={card} changeCard={changeCard} />
            <label>
              Status
              <select
                value={card.statusId}
                onChange={(e) => changeCard(card.id, { statusId: e.target.value })}
              >
                {statuses.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>

            <label>
              Priority
              <select
                value={card.priority || 'medium'}
                onChange={(e) => changeCard(card.id, { priority: e.target.value })}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </label>

            <label>
              Due date
              <input
                type="date"
                value={card.dueDate ? card.dueDate.slice(0, 10) : ''}
                onChange={(e) => changeCard(card.id, { dueDate: e.target.value })}
              />
            </label>
            <label>
              Type
            <select value={card.type || 'task'}
             onChange={(e) => changeCard(card.id, { type: e.target.value })}
            >
           {['task', 'bug', 'story'].map((t) => (
           <option key={t} value={t}>{CARD_TYPES[t].label}</option>
            ))}
          </select>
          </label>

            <div>
              Assignee
              <AssigneeMenu card={card} />
            </div>

                 <div className="tm-label-section">
                     <p>Labels</p>

                    <div className="tm-label-list">
                        {labels.map((label) => (
                           <button key={label.id} type="button"
                             className={`tm-label ${(card.labelIds || []).includes(label.id) ? 'selected' : ''}`}
                             style={{ backgroundColor: label.color }}
                            onClick={() => toggleLabel(label.id)}>
                       {label.name}
                      {(card.labelIds || []).includes(label.id) && ' ✓'}
                     </button>))}
             </div>

                <div className="tm-label-create">
                   <input
                    type="text"
                    placeholder="New label name"
                    value={labelName}
                   onChange={(e) => setLabelName(e.target.value)}
                    />

            <button type="button" onClick={handleCreateLabel} disabled={!labelName.trim()}>
                 Add
             </button>
                </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  )
}