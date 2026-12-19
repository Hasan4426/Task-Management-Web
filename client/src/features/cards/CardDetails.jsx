import Estimate from '../agile/Estimate.jsx'
import { useCards } from './CardsContext.jsx'
import CardComments from './CardComments.jsx'
import AssigneeMenu from './AssigneeMenu.jsx'
import { useState } from 'react'
import { CARD_TYPES} from './TypeIcon.jsx'
import TypeIcon from './TypeIcon.jsx'


export default function CardDetails({ card, statuses = [], onClose }) {
  const status = statuses.find((s) => s.id === card.statusId)
  const { changeCard } = useCards()
  const [title, setTitle] = useState(card.title)
  const [description, setDescription] = useState(card.description || '')
  if (card.dueDate< card.created ){

  }

  function save() {
  if (!title.trim()) 
    return                      // your route refuses empty titles
  changeCard(card.id, { title, description })    // the same function everything else uses
  //onClose()
}
//   return (

//     <div className="tm-modal" onClick={onClose}>
//       <div className="tm-modal__box" onClick={(e) => e.stopPropagation()}>
//         <button type="button" onClick={onClose}>✕</button>

//         <p>{card.key}</p>

//         <input value={title} onChange={(e) => setTitle(e.target.value)} />

//         <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
//             <button type="button" onClick={save}>Save</button>

//         <p>Status: {status?.name}</p>

//         <select value={card.priority || 'medium'} onChange={(e) => changeCard(card.id, { priority: e.target.value })}>
//     {['low', 'medium', 'high'].map((p) => (<option key={p} value={p}>{p}</option> ))}
//         </select>
//         {/*<p>Priority: {card.priority ||"Medium"}</p>*/}
//         <input type="date" value={card.dueDate ? card.dueDate.slice(0, 10) : ''}
//   onChange={(e) => changeCard(card.id, { dueDate: e.target.value })}/>
//   {/*<p>Due: {card.dueDate ? card.dueDate.slice(0, 10) : 'None'}</p> */}
//         <AssigneeMenu card={card} />
     
//       </div>
//     </div>
//   )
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
          </div>
        </div>

      </div>
    </div>
  )
}