# 0041: Views are differences against the last one sent

**Status:** accepted, 2027-01-01

The plan was to encode against the last *acknowledged* view, as games on UDP do. That needs several old views in memory
for each player, and every view repeats all changes of a whole round trip.

**Decision.** Encode against the last view sent. A WebSocket delivers everything in order, so the client always has it.
Acknowledgements only control the pace: with too many outstanding, no view is made. Records are matched by id and written column by column before
deflate, because similar values next to each other compress best.

**Consequences.** Stale views are never in a queue to be dropped; they are not created. A view the client cannot read
is repaired by joining again, which brings a full one. Moving to WebTransport datagrams would need the old plan.
