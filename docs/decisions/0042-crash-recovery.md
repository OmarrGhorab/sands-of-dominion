# 0042: Matches resume only on the same rules

**Status:** accepted, 2027-01-01

**Decision.** Commands go to PostgreSQL every second and a saved world to the object storage every minute. After a
crash or restart the server loads the last checkpoint and repeats the commands after it, as fast as it can. It does so
only if the WebAssembly module has the same hash. Otherwise the match ends as `failed`, without a rating change.

**Consequences.** A crash costs players at most a second of commands. Deploying new rules ends running matches, so do
it when few are running; a deployment with the same rules interrupts them for some seconds.
