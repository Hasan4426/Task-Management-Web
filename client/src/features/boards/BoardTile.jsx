import React from 'react'
import { backgroundColor } from './backgrounds.js'
import StarButton from './StarButton.jsx'

export default function BoardTile({ board, onToggleStar }) {
  return (
    <li className="board-tile-wrapper">
      <a className="board-tile" href={`#/b/${board.id}`} style={{ background: backgroundColor(board.background) }}>
        <span className="board-tile-title">{board.title}</span>
        {board.role === 'member' && <span className="board-tile-badge">Shared with you</span>}
      </a>
      <StarButton
        className="board-tile-star"
        starred={Boolean(board.starred)}
        title={board.title}
        onToggle={() => onToggleStar(board)}
      />
    </li>
  )
}
