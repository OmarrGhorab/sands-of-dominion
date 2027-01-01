# 0037: The interface has its own workbench page

**Status:** accepted, 2027-01-01

**Decision.** `client/dev/interface.html` shows every screen over hand-written data, without engine, renderer or server.
`npm run dev`, then `/dev/interface.html?screen=hud&language=ar`. `npm run e2e:interface` drives the main flows there in
both languages and runs axe on every screen. The fixture is no model of the rules. The page is not part of the build.
