# Poteto Pyramid review

## Scope

Reviewed the existing builders, package manifests, generated atlases, browser probe, and local Codex copies on December 27, 2026.
The current static installation format is documented in the [project specification](PROJECT_SPEC.md#文件约定).

## Findings and changes

### L1 codebase

- Existing builders are deterministic, but the repository had no single project entry point for package verification.
- Added `package.json` scripts and `src/qa/verify-project.cjs`.
- At the time of review, `umaru` and `umaru-live` were static atlases and `umaru-smooth` was an animated WebP with 34 complete atlas pages.
- The gate checked manifest path safety, package identity, exact geometry, unused cells, transparent RGB residue, animated-page timing, stable non-animated rows, and installed-copy byte equality.

### L2 static analysis and tests

- Before this review there was no repository test command and no mutation test.
- Added `npm run verify:self-test`.
- The gate included two negative cases for an animated atlas in a static package and a manifest ID mismatch.
- The initial gate needed an adjustment for a reference pet that intentionally repeated one frame and for the animated package built at that time.

### L3 runtime verification

- Existing `src/qa/browser-check.cjs` runs a real Chromium, checks visible idle/work changes, and checks the compact viewport.
- `npm run verify:browser` remains the runtime probe for the comparison page.
- The probe does not launch the installed Codex app, so actual client rendering remains outside automation.

### L4 prose

- Added `AGENTS.md` with the trust hierarchy, source/generated-file boundaries, commands, required evidence, negative cases, and legal release boundary.
- Added this review so future changes do not rely on an unrecorded audit.

### L5 human review

The following still require human judgment.

- Whether the animation feels smooth in the actual Codex window.
- Whether a pose preserves the intended character identity.
- Whether the derivative character may be shared or commercialized.

## Verification boundaries

The static gate passed the generated packages and local installed-copy checks. The browser probe is the real-browser check. Neither check grants copyright permission or proves the running Codex client will use a particular selected companion until a user opens that client and selects it.
