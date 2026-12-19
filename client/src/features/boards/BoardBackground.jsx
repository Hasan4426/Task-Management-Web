import './BoardBackground.css'

// each blob drifts to (dx, dy) and back, very slowly
const BLOBS = [
  { size: 520, left: '-8%', top: '-10%', color: 'rgba(255, 255, 255, 0.30)', dx: '90px', dy: '60px', duration: 28, delay: 0 },
  { size: 420, left: '55%', top: '5%', color: 'rgba(253, 224, 71, 0.24)', dx: '-80px', dy: '70px', duration: 34, delay: -8 },
  { size: 600, left: '25%', top: '45%', color: 'rgba(167, 243, 208, 0.28)', dx: '70px', dy: '-90px', duration: 38, delay: -15 },
  { size: 360, left: '80%', top: '55%', color: 'rgba(255, 255, 255, 0.26)', dx: '-60px', dy: '-50px', duration: 30, delay: -5 },
  { size: 460, left: '-5%', top: '65%', color: 'rgba(125, 211, 252, 0.22)', dx: '80px', dy: '-60px', duration: 32, delay: -20 },
]

function BoardBackground() {
  return (
    <div className="board-bg" aria-hidden="true">
      {BLOBS.map((blob, index) => (
        <span
          key={index}
          className="board-blob"
          style={{
            width: blob.size,
            height: blob.size,
            left: blob.left,
            top: blob.top,
            '--c': blob.color,
            '--dx': blob.dx,
            '--dy': blob.dy,
            animationDuration: blob.duration + 's',
            animationDelay: blob.delay + 's',
          }}
        />
      ))}
    </div>
  )
}

export default BoardBackground