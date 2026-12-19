// The notification bell (header) and the dashboard's Invitations section show the same
// invitations. When one of them answers an invitation it tells the other with this event,
// so both stay in step without extra state or changes to the API.
export const INVITATIONS_CHANGED = 'tm:invitations-changed'

export function notifyInvitationsChanged(source) {
  window.dispatchEvent(new CustomEvent(INVITATIONS_CHANGED, { detail: { source } }))
}
