import { useState } from "react";
import { useCards } from "./CardsContext";

export default function AssigneeMenu({card}){//for prop
    const {members=[], changeCard}= useCards()
    const [open , setopen]=useState(false)
    //const assignedIds=card.assignedId ||[]//this cards assigned ids
    const assignedIds = card.assigneeId || []
    const assigned=members.filter((m)=>assignedIds.includes(m.id))//objects

   function toggle(userId){
   const next = assignedIds.includes(userId) ? assignedIds.filter((id) => id !== userId):[...assignedIds, userId]                     // add
   changeCard(card.id, { assigneeId: next }) 
    }
    console.log(members)

    const initials = (name) =>
  name.trim().split(/\s+/)       // "Sara Ali" -> ["Sara", "Ali"]
    .slice(0, 2)                 // keep the first two words
    .map((word) => word[0])      // ["S", "A"]
    .join('')                    // "SA"
    .toUpperCase()
//make every member into a button 
console.log(members[0])
    return (<div className="tm-assignee">
        <button type="button" className="tm-assignee__button" onClick={()=>setopen(!open)}>
         <span className="tm-assignee__value">
          {assigned.length === 0 ? 'Unassigned' : assigned.map((m) => (
                <span key={m.id} className="tm-avatar" title={m.name}>{initials(m.name)}</span>))}
        </span>
         <span> {open ? '▴' : '▾'}</span>
        </button>
        {open && (<div className="tm-assignee__menu">
            {members.map((m)=>(<button key={m.id} type="button" className={`tm-assignee__option ${assignedIds.includes(m.id) ? 'selected' : ''}`}
             onClick={()=>toggle(m.id)}>
                <span className="tm-avatar">{initials(m.name)}</span>
                <span className="tm-assignee__name">{m.name}</span>
                {assignedIds.includes(m.id) && <span>✓</span>}
                {/*{m.name} {assignedIds.includes(m.id)&&'✓'}*/}
            </button>))}
        </div>)}
    </div>)
}