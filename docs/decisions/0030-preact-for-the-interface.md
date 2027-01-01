# 0030: Preact and signals draw the interface

**Status:** accepted, 2027-01-01

The interface has some forty screens and panels over a canvas that gets twenty views a second. Hand-written DOM updates
for that much state are long and easy to get wrong. Canvas-drawn UI would lose text selection, screen readers and RTL layout.

**Decision.** Preact 11 with `@preact/signals`. Components are our own; no component library and no CSS framework.
`MatchModel` copies nothing per unit: it indexes the newest `View` and bumps one `frame` signal at most five times a
second. Only components that read `frame` render again. The last view before a pause always gets its frame.

**Consequences.** Two small runtime packages. JSX needs `jsxImportSource: preact` in `tsconfig.json`.
