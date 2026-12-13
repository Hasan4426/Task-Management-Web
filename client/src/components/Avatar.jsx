import React, { useState } from 'react'

export default function Avatar({ name = '?', size = 'md', title, photo }) {
  const [failedPhoto, setFailedPhoto] = useState(null)
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?'
  const showPhoto = photo && photo !== failedPhoto
  return <span className={`avatar avatar-${size}`} title={title ?? name} aria-hidden="true">
    {showPhoto ? <img src={photo} alt="" onError={() => setFailedPhoto(photo)} /> : initials}
  </span>
}
