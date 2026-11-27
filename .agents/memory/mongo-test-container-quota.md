---
name: Mongo test-container quota
description: Docker overlay storage can block disposable Mongo tests despite free workspace space.
---

Disposable Mongo containers can fail during replica-set initialization with a disk-quota error even when the workspace filesystem has ample free space. Mounting `/data/db` as tmpfs reduces database writes, but Docker may still fail while allocating the container overlay layer. Do not run broad Docker prune commands to work around this; inactive volumes may belong to unrelated project data.

**Why:** Docker's overlay quota is separate from the workspace filesystem, and cleanup could destroy unrelated persistent volumes.

**How to apply:** Check Docker/container state and quota first. Use tmpfs for disposable Mongo data; if container creation still hits the overlay quota, stop and report the blocker rather than pruning volumes or switching to an unverified database.
