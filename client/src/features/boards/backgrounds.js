// Board colours. The NAMES are what the server stores, so they stay exactly the same.
// What each name looks like lives in theme.css (--board-<name> is the gradient and
// --board-<name>-solid is a single colour), with one version for light and one for dark.
export const BOARD_COLORS = ['blue', 'orange', 'green', 'red', 'purple', 'pink', 'lime', 'sky', 'grey']

export const BACKGROUNDS = Object.fromEntries(BOARD_COLORS.map((name) => [name, `var(--board-${name})`]))

export const backgroundColor = (name) => BACKGROUNDS[name] ?? BACKGROUNDS.blue

// A single colour for places that mix colours, such as the workflow editor.
export const backgroundAccent = (name) => `var(--board-${BACKGROUNDS[name] ? name : 'blue'}-solid)`
