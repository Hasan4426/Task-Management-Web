import { useState } from "react";
import { useCards } from "./CardsContext";

const initials = (name) =>
  name.trim().split(/\s+/)       // "Sara Ali" -> ["Sara", "Ali"]
    .slice(0, 2)                 // keep the first two words
    .map((word) => word[0])      // ["S", "A"]
    .join('')                    // "SA"
    .toUpperCase()

export default function AssigneeAvatars({card}){

    const {members=[]}= useCards()
    const assignedIds = card.assigneeId || []
    const assigned=members.filter((m)=>assignedIds.includes(m.id))
    
     return (
    <div className="tm-card__assignees">
      {assigned.map((m) => (     // 2. which method makes one item per member?
        <span className="tm-card__assignee-avatar" key={m.id} title={m.name}>{initials(m.name)}</span> // 3. something unique, then what to show
      ))}
    </div>
  )
}