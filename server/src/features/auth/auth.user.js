export const publicProjection = { _id: 1, name: 1, email: 1, createdAt: 1 }
export const profileProjection = { ...publicProjection, photo: 1, googleSubject: 1, passwordHash: 1 }

export function publicUser(user) {
  return {
    id: user._id.toHexString(),
    name: user.name,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
  }
}

export function profileUser(user) {
  const profile = publicUser(user)
  if (user.photo) profile.photo = user.photo
  if (user.googleSubject) {
    profile.googleLinked = true
    if (!user.passwordHash) profile.hasPassword = false
  }
  return profile
}
