# QAICK local package workflow

Proprietary QAICK packages are distributed only as versioned local `.tgz` archives. Public npm publication is prohibited. All producing manifests use `private: true`; third-party dependencies may still use npm.

## Use a committed checkout

Run `npm ci`, then the repository's normal build/dev command. Each consumer commits its required archives under `local-packages/`, exact `file:` dependency declarations, npm overrides for the internal transitive graph, and its lockfile. There are no sibling-source links, source aliases or edited installed packages. Archive checksums and build-base source commits are recorded in `local-packages/MANIFEST.json`.

Studio: `npm run desktop:build` builds the existing Electron composition and Mock Server. Mock Server's sibling source remains required for this existing build step. Nothing in this workflow creates an installer or publishes anything.

## Rebuild the local dependency chain

Keep the existing sibling repositories under the QAICK workspace. In Studio, run:

```
npm run build:local-packages
```

The existing build chain runs Contract → Executor → HTTP Executor → Runtime → Runner. It creates private archives with unchanged package interfaces and exact internal version requirements, installs them normally, copies required archives to each consumer, and updates locks. Studio remains the integrated application's existing host; the script is only a local build procedure, not a registry or service.

Verify the affected developer checks and normal applications before committing. Commit an archive in its producing repository together with its source/version changes, then commit consumer archive copies and dependency/lock updates. A committed released archive is immutable: later package changes require a new owner-approved version. A same-version rebuild must reproduce the recorded SHA-256; investigate any difference instead of silently replacing it.

The initial private migration retains current interface versions. Its archives are explicitly derived local distributions, with different metadata/checksums from the preserved public npm archives. Historical published bytes and failure evidence remain preserved separately; they are never overwritten by local packages.

## Registry-independent verification

For a clean install, use an empty npm cache and disable proprietary scope resolution:

```
npm ci --no-audit --no-fund --cache /path/to/fresh-cache --@qaick:registry=http://127.0.0.1:9/
```

All internal entries in `package-lock.json` must resolve to local `.tgz` files. Only third-party packages may be downloaded. Inspect actual installed versions and `npm ls`; then run normal builds. Do not use `npm publish`, `npm link`, source aliases or manual node_modules substitutions.

No Git push, deployment, installer or release is implied by a local package build or commit.
