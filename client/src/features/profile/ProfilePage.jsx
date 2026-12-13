import React, { useEffect, useRef, useState } from 'react'
import Avatar from '../../components/Avatar.jsx'
import { useAuth } from '../auth/AuthContext.jsx'
import GoogleButton, { googleClientId } from '../auth/GoogleButton.jsx'
import ProfileBoards from './ProfileBoards.jsx'

const imageTypes = ['image/jpeg', 'image/png', 'image/webp']
const maxImageSize = 5 * 1024 * 1024
const photoSize = 256
const blankPasswords = { currentPassword: '', newPassword: '', confirmPassword: '' }

async function preparePhoto(file) {
  if (!imageTypes.includes(file.type) || file.size > maxImageSize) {
    throw new Error('Choose a JPEG, PNG, or WebP image up to 5 MB.')
  }

  let bitmap
  try {
    bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = photoSize
    const context = canvas.getContext('2d', { alpha: false })
    const side = Math.min(bitmap.width, bitmap.height)
    context.fillStyle = '#fffcf8'
    context.fillRect(0, 0, photoSize, photoSize)
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, photoSize, photoSize)
    return canvas.toDataURL('image/jpeg', 0.85)
  } catch {
    throw new Error('This image could not be opened. Choose another photo.')
  } finally {
    bitmap?.close()
  }
}

function Feedback({ error, notice }) {
  return <>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="form-success" role="status">{notice}</p>}
  </>
}

function PhotoSettings({ user, updatePhoto }) {
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function choosePhoto(event) {
    const file = event.currentTarget.files[0]
    event.currentTarget.value = ''
    if (!file) return

    setPreview(null)
    setBusy('Preparing photo…')
    setError('')
    setNotice('')
    try {
      setPreview(await preparePhoto(file))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy('')
    }
  }

  async function savePhoto(photo) {
    setBusy(photo ? 'Saving photo…' : 'Removing photo…')
    setError('')
    setNotice('')
    try {
      if (await updatePhoto(photo)) {
        setPreview(null)
        setNotice(photo ? 'Profile photo saved.' : 'Profile photo removed.')
      }
    } catch (failure) {
      setError(failure.fields?.photo ?? failure.message)
    } finally {
      setBusy('')
    }
  }

  return <section className="profile-card" aria-labelledby="profile-photo-heading">
    <h2 id="profile-photo-heading">Profile photo</h2>
    <div className="profile-photo">
      <Avatar name={user.name} photo={preview ?? user.photo} size="profile" />
      <div>
        <input className="visually-hidden profile-file" id="profile-photo-file" type="file" accept={imageTypes.join(',')}
          aria-describedby="profile-photo-hint" disabled={Boolean(busy)} onChange={choosePhoto} />
        <label className="button subtle profile-file-label" htmlFor="profile-photo-file">Choose photo</label>
        <p className="hint" id="profile-photo-hint">JPEG, PNG, or WebP. Up to 5 MB.</p>
      </div>
    </div>
    <div className="profile-actions">
      {preview && <>
        <button className="button primary" type="button" disabled={Boolean(busy)} onClick={() => void savePhoto(preview)}>Save photo</button>
        <button className="button subtle" type="button" disabled={Boolean(busy)} onClick={() => { setPreview(null); setError('') }}>Discard preview</button>
      </>}
      {user.photo && !preview && <button className="button subtle" type="button" disabled={Boolean(busy)} onClick={() => void savePhoto(null)}>Remove photo</button>}
    </div>
    <Feedback error={error} notice={busy || notice || (preview && !error ? 'Photo preview ready to save.' : '')} />
  </section>
}

function NameSettings({ user, updateName }) {
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const name = draft ?? user.name

  async function saveName(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (await updateName(name)) {
        setDraft(null)
        setNotice('Display name saved.')
      }
    } catch (failure) {
      setError(failure.fields?.name ?? failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <section className="profile-card" aria-labelledby="profile-details-heading">
    <h2 id="profile-details-heading">Account details</h2>
    <form onSubmit={saveName} aria-busy={busy}>
      <label className="field-label" htmlFor="profile-name">Display name</label>
      <input className="text-input" id="profile-name" name="name" autoComplete="name" required value={name}
        readOnly={busy} aria-invalid={Boolean(error)} aria-describedby={error ? 'profile-name-error' : undefined}
        onChange={event => { setDraft(event.target.value); setError(''); setNotice('') }} />
      {error && <p className="form-error" id="profile-name-error" role="alert">{error}</p>}
      <label className="field-label" htmlFor="profile-email">Email</label>
      <input className="text-input" id="profile-email" type="email" value={user.email} readOnly />
      <div className="profile-actions">
        <button className="button primary" type="submit" disabled={busy || !name.trim() || name.trim() === user.name}>
          {busy ? 'Saving…' : 'Save name'}
        </button>
      </div>
      <Feedback notice={notice} />
    </form>
  </section>
}

function PasswordSettings({ changePassword }) {
  const [values, setValues] = useState(blankPasswords)
  const [fields, setFields] = useState({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function savePassword(event) {
    event.preventDefault()
    if (busy) return
    setNotice('')
    setError('')
    const { currentPassword, newPassword, confirmPassword } = values
    const errors = {}
    const length = [...newPassword].length
    if (!currentPassword) errors.currentPassword = 'Enter your current password.'
    if (length < 8 || length > 128 || !newPassword.isWellFormed()) {
      errors.newPassword = 'Enter a password of 8 to 128 characters.'
    }
    if (newPassword !== confirmPassword) errors.confirmPassword = 'Passwords must match.'
    setFields(errors)
    if (Object.keys(errors).length) {
      event.currentTarget.elements[Object.keys(errors)[0]].focus()
      return
    }
    setBusy(true)
    try {
      if (await changePassword(currentPassword, newPassword)) {
        setValues(blankPasswords)
        setNotice('Password changed.')
      }
    } catch (failure) {
      setFields(failure.fields ?? {})
      if (!Object.keys(failure.fields ?? {}).length) setError(failure.message)
      setValues(previous => ({ ...previous, currentPassword: '' }))
    } finally {
      setBusy(false)
    }
  }

  function passwordInput(name, label, autoComplete) {
    const id = `profile-${name}`
    const description = [
      name === 'newPassword' ? 'profile-password-hint' : null,
      fields[name] ? `${id}-error` : null,
    ].filter(Boolean).join(' ')
    return <>
      <label className="field-label" htmlFor={id}>{label}</label>
      <input className="text-input" id={id} name={name} type="password" autoComplete={autoComplete} required
        value={values[name]} readOnly={busy} aria-invalid={Boolean(fields[name])} aria-describedby={description || undefined}
        onChange={event => {
          setValues(previous => ({ ...previous, [name]: event.target.value }))
          setFields(previous => ({ ...previous, [name]: undefined }))
          setError('')
          setNotice('')
        }} />
      {name === 'newPassword' && <p className="hint" id="profile-password-hint">Use 8–128 characters.</p>}
      {fields[name] && <p className="form-error" id={`${id}-error`} role="alert">{fields[name]}</p>}
    </>
  }

  return <section className="profile-card" aria-labelledby="profile-password-heading">
    <h2 id="profile-password-heading">Change password</h2>
    <form onSubmit={savePassword} noValidate aria-busy={busy}>
      {passwordInput('currentPassword', 'Current password', 'current-password')}
      {passwordInput('newPassword', 'New password', 'new-password')}
      {passwordInput('confirmPassword', 'Confirm new password', 'new-password')}
      <div className="profile-actions">
        <button className="button primary" type="submit" disabled={busy}>{busy ? 'Changing…' : 'Change password'}</button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  </section>
}

function GoogleSettings({ linked, linkGoogle }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  async function confirmLink(credential) {
    setBusy(true)
    try {
      return await linkGoogle(credential, password)
    } finally {
      setPassword('')
      setBusy(false)
    }
  }

  if (!linked && !googleClientId()) return null

  return <section className="profile-card" aria-labelledby="profile-google-heading">
    <h2 id="profile-google-heading">Google sign-in</h2>
    {linked ? <p className="form-success" role="status">Your Google account is linked.</p> :
      <form onSubmit={event => event.preventDefault()}>
        <p className="hint" id="profile-google-hint">Confirm your password to enable Google sign-in for this account.</p>
        <label className="field-label" htmlFor="profile-google-password">Current password to link Google</label>
        <input className="text-input" id="profile-google-password" type="password" autoComplete="current-password"
          aria-describedby="profile-google-hint" value={password} readOnly={busy}
          onChange={event => setPassword(event.target.value)} />
        <GoogleButton mode="link" disabled={busy || [...password].length < 8} onCredential={confirmLink} />
      </form>}
  </section>
}

export default function ProfilePage() {
  const { user, updateName, updatePhoto, changePassword, linkGoogle } = useAuth()
  const heading = useRef(null)
  useEffect(() => { heading.current?.focus() }, [])

  return <main className="profile-page" aria-labelledby="profile-heading">
    <div className="profile-content">
      <a className="link-button profile-back" href="#/">Back to boards</a>
      <h1 id="profile-heading" tabIndex={-1} ref={heading}>Profile settings</h1>
      <div className="profile-grid">
        <div className="profile-column">
          <PhotoSettings user={user} updatePhoto={updatePhoto} />
          <NameSettings user={user} updateName={updateName} />
        </div>
        <div className="profile-column">
          {user.hasPassword === false ? <section className="profile-card" aria-labelledby="profile-password-heading">
            <h2 id="profile-password-heading">Password</h2>
            <p className="hint">You sign in with Google. Manage your password in your Google Account.</p>
          </section> : <PasswordSettings changePassword={changePassword} />}
          <GoogleSettings linked={user.googleLinked} linkGoogle={linkGoogle} />
        </div>
      </div>
      <ProfileBoards />
    </div>
  </main>
}
