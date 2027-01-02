# 0040: One process owns rooms, queue and matches

**Status:** accepted, 2027-01-01

Rooms, parties, matchmaking, presence and chat need a consistent view of everyone online. Spreading them over several
processes needs a message bus and distributed locks.

**Decision.** One process keeps them in memory behind one lock that is never held while waiting. Redis keeps request
limits and a copy of the rooms for the next start. Each match has its own thread, because a tick is pure computation
and must not wait behind other tasks. New matches are refused when those that run would grow to need more than four
fifths of the cores, or above `MAX_MATCHES` where that is set.

**Consequences.** There are no tables for lobbies, parties or match results in progress. Growth means a larger machine,
or separate servers by region with their own `SERVER_NAME`. Sharing one queue between processes would be new work.
